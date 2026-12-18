import { Hono } from "hono"
import { drizzle } from "drizzle-orm/d1"
import type { Role } from "../db/schema"
import { logAudit } from "../lib/audit"
import { requireRole, type AuthEnv } from "../lib/auth"

export const expenseRoutes = new Hono<AuthEnv>()

const BOSS: Role[] = ["owner", "manager"]
const MAX_CENTS = 10_000_000_000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// The kinds of bill you add by hand. Salaries, advances and restock arrive by themselves.
const BILL_CATEGORIES = [
  "Rent",
  "Electricity",
  "Water",
  "Gas",
  "Internet & phone",
  "Repairs & maintenance",
  "Packaging",
  "Cleaning supplies",
  "Marketing",
  "Transport & fuel",
  "Licenses & taxes",
  "Other",
]

// A custom type typed under "Other" may not copy these system names
const RESERVED = ["salaries", "ingredients & stock"]

// A manager must not see what other manager accounts are paid
export const HIDE_BOSS_PAY = `
  AND NOT (x.source_type = 'salary' AND EXISTS (
    SELECT 1 FROM salary_payments sp
    JOIN employees e ON e.id = sp.employee_id
    JOIN staff st ON st.id = e.staff_id
    WHERE sp.id = x.source_id AND st.role IN ('owner', 'manager')))
  AND NOT (x.source_type = 'advance' AND EXISTS (
    SELECT 1 FROM salary_advances sa
    JOIN employees e ON e.id = sa.employee_id
    JOIN staff st ON st.id = e.staff_id
    WHERE sa.id = x.source_id AND st.role IN ('owner', 'manager')))`

// ---------- small checks ----------

function colomboDate(ms = Date.now()): string {
  return new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 10)
}

// A real calendar date, not in the future
function validDate(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const d = new Date(value + "T00:00:00Z")
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) return null
  return value <= colomboDate() ? value : null
}

function validMonth(value: unknown): string | null {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : null
}

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7)
}

function whole(value: unknown, min: number, max: number): number | null {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
    ? value
    : null
}

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null
  const text = value.trim()
  return text.length >= 1 && text.length <= max ? text : null
}

// "Other" plus a typed name becomes that name. Anything else must be a known kind.
function resolveCategory(category: unknown, custom: unknown): string | null {
  if (typeof category !== "string" || !BILL_CATEGORIES.includes(category)) return null
  if (category !== "Other") return category
  if (custom === undefined || custom === null || custom === "") return "Other"
  const name = cleanText(custom, 30)
  if (!name) return null
  const known = BILL_CATEGORIES.find((c) => c.toLowerCase() === name.toLowerCase())
  if (known) return known
  if (RESERVED.includes(name.toLowerCase())) return null
  return name
}

async function findSupplier(d1: D1Database, value: unknown): Promise<string | "bad"> {
  if (typeof value !== "string") return "bad"
  const sup = await d1
    .prepare(`SELECT id FROM suppliers WHERE id = ?1 AND active = 1`)
    .bind(value)
    .first<{ id: string }>()
  return sup ? sup.id : "bad"
}

// ---------- the month ----------

type Row = {
  id: string
  spent_on: string
  category: string
  description: string | null
  amount_cents: number
  paid: number
  supplier_id: string | null
  source_type: string | null
  source_id: string | null
  status: string
  created_by_name: string
  voided_by_name: string | null
  void_reason: string | null
  supplier_name: string | null
}

// Cancelled entries stay for the month they were cancelled in (the Cancelled archive on the
// Expenses page) and are cleared once a new month starts. Cancelled salary, advance and
// delivery rows are only mirrors: the full history stays in Staff, Restock and the audit log.
export async function clearOldCancelled(d1: D1Database) {
  try {
    const [y, m] = colomboDate().slice(0, 7).split("-").map(Number)
    const monthStart = Date.UTC(y, m - 1, 1) - 5.5 * 3_600_000 // 12:00 am on the 1st, Sri Lanka
    await d1
      .prepare(
        `DELETE FROM expenses
         WHERE status = 'void' AND COALESCE(voided_at, created_at) < ?1`
      )
      .bind(monthStart)
      .run()
  } catch {
    // never let a clean-up problem break the page
  }
}

expenseRoutes.get("/", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const month = c.req.query("month") ?? colomboDate().slice(0, 7)
  if (!validMonth(month)) return c.json({ error: "bad_request" }, 400)

  await clearOldCancelled(d1)
  const hide = actor.role === "owner" ? "" : HIDE_BOSS_PAY
  const keys = Array.from({ length: 6 }, (_, i) =>
    shiftMonth(colomboDate().slice(0, 7), i - 5)
  )
  const marks = keys.map((_, i) => `?${i + 1}`).join(",")

  const [rows, trend, customRows] = await Promise.all([
    d1
      .prepare(
        `SELECT x.id, x.spent_on, x.category, x.description, x.amount_cents, x.paid,
                x.supplier_id, x.source_type, x.source_id, x.status, x.created_by_name,
                x.voided_by_name, x.void_reason, s.name AS supplier_name
         FROM expenses x LEFT JOIN suppliers s ON s.id = x.supplier_id
         WHERE substr(x.spent_on, 1, 7) = ?1 ${hide}
         ORDER BY x.spent_on DESC, x.created_at DESC`
      )
      .bind(month)
      .all<Row>(),
    d1
      .prepare(
        `SELECT substr(x.spent_on, 1, 7) AS month, SUM(x.amount_cents) AS total
         FROM expenses x
         WHERE x.status = 'active' AND substr(x.spent_on, 1, 7) IN (${marks}) ${hide}
         GROUP BY substr(x.spent_on, 1, 7)`
      )
      .bind(...keys)
      .all<{ month: string; total: number }>(),
    d1
      .prepare(
        `SELECT DISTINCT category FROM expenses
         WHERE source_type = 'manual' AND status = 'active'`
      )
      .all<{ category: string }>(),
  ])

  const active = rows.results.filter((r) => r.status === "active")
  const byCat = new Map<string, { totalCents: number; count: number }>()
  for (const r of active) {
    const cur = byCat.get(r.category) ?? { totalCents: 0, count: 0 }
    cur.totalCents += r.amount_cents
    cur.count += 1
    byCat.set(r.category, cur)
  }
  const trendBy = new Map(trend.results.map((t) => [t.month, t.total]))

  return c.json({
    month,
    summary: {
      totalCents: active.reduce((s, r) => s + r.amount_cents, 0),
      unpaidCents: active.filter((r) => r.paid === 0).reduce((s, r) => s + r.amount_cents, 0),
      count: active.length,
    },
    categories: Array.from(byCat.entries())
      .map(([category, v]) => ({ category, ...v }))
      .sort((a, b) => b.totalCents - a.totalCents),
    trend: keys.map((k) => ({ month: k, totalCents: trendBy.get(k) ?? 0 })),
    billCategories: BILL_CATEGORIES,
    customCategories: customRows.results
      .map((r) => r.category)
      .filter((cat) => !BILL_CATEGORIES.includes(cat))
      .sort((a, b) => a.localeCompare(b)),
    items: rows.results.map((r) => {
      const manual = (r.source_type ?? "manual") === "manual"
      return {
        id: r.id,
        spentOn: r.spent_on,
        category: r.category,
        description: r.description,
        amountCents: r.amount_cents,
        paid: r.paid === 1,
        sourceType: r.source_type ?? "manual",
        supplierId: r.supplier_id,
        status: r.status,
        supplierName: r.supplier_name,
        createdByName: r.created_by_name,
        voidedByName: r.voided_by_name,
        voidReason: r.void_reason,
        canVoid: r.status === "active" && manual,
        canPay: r.status === "active" && manual && r.paid === 0,
        canEdit: r.status === "active" && manual && r.paid === 0,
      }
    }),
  })
})

// ---------- add a bill by hand ----------

expenseRoutes.post("/", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null

  const id = typeof body?.id === "string" && UUID.test(body.id) ? body.id : null
  if (!id) return c.json({ error: "bad_request" }, 400)

  // The same bill sent twice (a retry, a double tap) is saved only once
  const already = await d1.prepare(`SELECT id FROM expenses WHERE id = ?1`).bind(id).first()
  if (already) return c.json({ id, duplicate: true })

  const category = resolveCategory(body?.category, body?.customCategory)
  if (!category) return c.json({ error: "bad_category" }, 400)
  const description = cleanText(body?.description, 100)
  if (!description) return c.json({ error: "bad_description" }, 400)
  const amount = whole(body?.amountCents, 1, MAX_CENTS)
  if (amount === null) return c.json({ error: "bad_amount" }, 400)
  const spentOn = body?.spentOn === undefined ? colomboDate() : validDate(body.spentOn)
  if (!spentOn) return c.json({ error: "bad_date" }, 400)
  const paid = body?.paid === undefined ? true : body.paid
  if (typeof paid !== "boolean") return c.json({ error: "bad_request" }, 400)

  let supplierId: string | null = null
  if (body?.supplierId !== undefined && body.supplierId !== null && body.supplierId !== "") {
    const found = await findSupplier(d1, body.supplierId)
    if (found === "bad") return c.json({ error: "bad_supplier" }, 400)
    supplierId = found
  }

  await d1
    .prepare(
      `INSERT INTO expenses
         (id, spent_on, category, description, amount_cents, paid, supplier_id,
          source_type, source_id, status, created_at, created_by_id, created_by_name)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'manual', NULL, 'active', ?8, ?9, ?10)`
    )
    .bind(
      id, spentOn, category, description, amount, paid ? 1 : 0, supplierId,
      Date.now(), actor.id, actor.name
    )
    .run()
  await logAudit(drizzle(d1), actor, {
    action: "expense.create",
    targetType: "expense",
    targetId: id,
    targetName: description,
    details: { category, amountCents: amount, paid },
  })
  return c.json({ id }, 201)
})

// ---------- change an unpaid bill ----------
// Only bills added by hand and not paid yet. Once a bill is paid it is part of the
// books, so a wrong one is cancelled and added again instead of being rewritten.

expenseRoutes.post("/:id/update", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const row = await d1
    .prepare(
      `SELECT id, description, amount_cents, category, source_type, status, paid
       FROM expenses WHERE id = ?1`
    )
    .bind(c.req.param("id"))
    .first<{
      id: string
      description: string | null
      amount_cents: number
      category: string
      source_type: string | null
      status: string
      paid: number
    }>()
  if (!row) return c.json({ error: "not_found" }, 404)
  if (row.status !== "active") return c.json({ error: "already_void" }, 409)
  if ((row.source_type ?? "manual") !== "manual") return c.json({ error: "not_manual" }, 409)
  if (row.paid === 1) return c.json({ error: "paid_locked" }, 409)

  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
  const sets: string[] = []
  const vals: unknown[] = []
  const add = (col: string, v: unknown) => {
    vals.push(v)
    sets.push(`${col} = ?${vals.length}`)
  }

  if (body?.category !== undefined) {
    const category = resolveCategory(body.category, body.customCategory)
    if (!category) return c.json({ error: "bad_category" }, 400)
    add("category", category)
  }
  if (body?.description !== undefined) {
    const description = cleanText(body.description, 100)
    if (!description) return c.json({ error: "bad_description" }, 400)
    add("description", description)
  }
  if (body?.amountCents !== undefined) {
    const amount = whole(body.amountCents, 1, MAX_CENTS)
    if (amount === null) return c.json({ error: "bad_amount" }, 400)
    add("amount_cents", amount)
  }
  if (body?.spentOn !== undefined) {
    const spentOn = validDate(body.spentOn)
    if (!spentOn) return c.json({ error: "bad_date" }, 400)
    add("spent_on", spentOn)
  }
  if (body?.supplierId !== undefined) {
    if (body.supplierId === null || body.supplierId === "") add("supplier_id", null)
    else {
      const found = await findSupplier(d1, body.supplierId)
      if (found === "bad") return c.json({ error: "bad_supplier" }, 400)
      add("supplier_id", found)
    }
  }
  if (sets.length === 0) return c.json({ error: "nothing_to_change" }, 400)

  vals.push(row.id)
  await d1
    .prepare(
      `UPDATE expenses SET ${sets.join(", ")}
       WHERE id = ?${vals.length} AND status = 'active' AND paid = 0`
    )
    .bind(...vals)
    .run()
  await logAudit(drizzle(d1), actor, {
    action: "expense.update",
    targetType: "expense",
    targetId: row.id,
    targetName: row.description ?? "",
    details: {
      was: { amountCents: row.amount_cents, category: row.category },
      fields: sets.map((s) => s.split(" ")[0]),
    },
  })
  return c.json({ ok: true })
})

// ---------- mark a bill paid ----------

expenseRoutes.post("/:id/pay", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const row = await d1
    .prepare(`SELECT id, description, source_type, status, paid FROM expenses WHERE id = ?1`)
    .bind(c.req.param("id"))
    .first<{
      id: string
      description: string | null
      source_type: string | null
      status: string
      paid: number
    }>()
  if (!row) return c.json({ error: "not_found" }, 404)
  if (row.status !== "active") return c.json({ error: "already_void" }, 409)
  if ((row.source_type ?? "manual") !== "manual") return c.json({ error: "not_manual" }, 409)
  if (row.paid === 1) return c.json({ error: "already_paid" }, 409)

  await d1.prepare(`UPDATE expenses SET paid = 1 WHERE id = ?1 AND status = 'active'`).bind(row.id).run()
  await logAudit(drizzle(d1), actor, {
    action: "expense.pay",
    targetType: "expense",
    targetId: row.id,
    targetName: row.description ?? "",
  })
  return c.json({ ok: true })
})

// ---------- cancel a bill ----------
// Only bills added by hand. Salary, advance and restock rows are cancelled where they were
// made (Team and Restock), which keeps the stock and the pay records in step.

expenseRoutes.post("/:id/void", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const body = (await c.req.json().catch(() => null)) as { reason?: unknown } | null
  const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 200) : ""

  const row = await d1
    .prepare(`SELECT id, description, amount_cents, source_type, status FROM expenses WHERE id = ?1`)
    .bind(c.req.param("id"))
    .first<{
      id: string
      description: string | null
      amount_cents: number
      source_type: string | null
      status: string
    }>()
  if (!row) return c.json({ error: "not_found" }, 404)
  if (row.status !== "active") return c.json({ error: "already_void" }, 409)
  const source = row.source_type ?? "manual"
  if (source !== "manual") return c.json({ error: "cancel_at_source", source }, 409)

  await d1
    .prepare(
      `UPDATE expenses SET status = 'void', voided_at = ?2, voided_by_name = ?3, void_reason = ?4
       WHERE id = ?1 AND status = 'active'`
    )
    .bind(row.id, Date.now(), actor.name, reason || null)
    .run()
  await logAudit(drizzle(d1), actor, {
    action: "expense.void",
    targetType: "expense",
    targetId: row.id,
    targetName: row.description ?? "",
    details: { amountCents: row.amount_cents, ...(reason ? { reason } : {}) },
  })
  return c.json({ ok: true })
})