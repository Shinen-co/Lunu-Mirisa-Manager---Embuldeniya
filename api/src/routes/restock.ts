import { Hono } from "hono"
import { drizzle } from "drizzle-orm/d1"
import { asc, eq } from "drizzle-orm"
import { suppliers, type Role } from "../db/schema"
import { logAudit } from "../lib/audit"
import { requireRole, type AuthEnv } from "../lib/auth"
import { loadStock, shape } from "./stock"

export const restockRoutes = new Hono<AuthEnv>()

type Actor = AuthEnv["Variables"]["actor"]

const BOSS: Role[] = ["owner", "manager"]
const MAX_QTY = 100_000_000
const MAX_CENTS = 10_000_000_000
const EXPENSE_CATEGORY = "Ingredients & stock"
const COVER_DAYS = 4 // how many days of stock a suggested order should cover
const USAGE_DAYS = 14 // days of sales used to work out daily use
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function whole(value: unknown, max: number): number | null {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= max
    ? value
    : null
}

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null
  const text = value.trim()
  return text.length >= 1 && text.length <= max ? text : null
}

// Blank means none; too long or not text is "bad"
function optionalText(value: unknown, max: number): string | null | "bad" {
  if (value === undefined || value === null || value === "") return null
  return cleanText(value, max) ?? "bad"
}

// 0771234567 or +94 77 123 4567 -> 94771234567 (digits only, for WhatsApp links)
function normalizePhone(value: unknown): string | null | "bad" {
  if (value === undefined || value === null || value === "") return null
  if (typeof value !== "string") return "bad"
  let digits = value.replace(/[\s\-()]/g, "")
  if (digits.startsWith("+")) digits = digits.slice(1)
  if (!/^\d+$/.test(digits)) return "bad"
  if (digits.startsWith("00")) digits = digits.slice(2)
  if (digits.length === 10 && digits.startsWith("0")) digits = "94" + digits.slice(1)
  return digits.length >= 9 && digits.length <= 15 ? digits : "bad"
}

// Today's date in Sri Lanka (UTC+5:30)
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

function movementStmt(
  d1: D1Database,
  m: {
    itemId: string
    type: "purchase" | "reversal"
    qty: number
    value: number
    purchaseId: string
    refKey: string
    note: string | null
    actor: Actor
  }
) {
  return d1
    .prepare(
      `INSERT INTO stock_movements
         (item_id, created_at, type, qty_delta, value_delta, note,
          ref_type, ref_id, ref_key, actor_id, actor_name)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'purchase', ?7, ?8, ?9, ?10)`
    )
    .bind(
      m.itemId,
      Date.now(),
      m.type,
      m.qty,
      m.value,
      m.note,
      m.purchaseId,
      m.refKey,
      m.actor.id,
      m.actor.name
    )
}

// ---------- Suppliers ----------

restockRoutes.get("/suppliers", requireRole(BOSS), async (c) => {
  const db = drizzle(c.env.DB)
  const rows = await db.select().from(suppliers).orderBy(asc(suppliers.name))
  return c.json(
    rows.map((s) => ({
      id: s.id,
      name: s.name,
      phone: s.phone,
      notes: s.notes,
      active: s.active,
    }))
  )
})

async function supplierNameTaken(db: ReturnType<typeof drizzle>, name: string, exceptId?: string) {
  const rows = await db.select().from(suppliers).where(eq(suppliers.active, true))
  const wanted = name.toLowerCase()
  return rows.some((s) => s.id !== exceptId && s.name.toLowerCase() === wanted)
}

restockRoutes.post("/suppliers", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const body = (await c.req.json().catch(() => null)) as {
    name?: unknown
    phone?: unknown
    notes?: unknown
  } | null
  const name = cleanText(body?.name, 60)
  if (!name) return c.json({ error: "bad_name" }, 400)
  const phone = normalizePhone(body?.phone)
  if (phone === "bad") return c.json({ error: "bad_phone" }, 400)
  const notes = optionalText(body?.notes, 200)
  if (notes === "bad") return c.json({ error: "bad_note" }, 400)

  const db = drizzle(c.env.DB)
  if (await supplierNameTaken(db, name)) return c.json({ error: "name_taken" }, 409)
  const [row] = await db
    .insert(suppliers)
    .values({ name, phone, notes })
    .returning({ id: suppliers.id })
  await logAudit(db, actor, {
    action: "restock.supplier_create",
    targetType: "supplier",
    targetId: row.id,
    targetName: name,
  })
  return c.json({ id: row.id }, 201)
})

restockRoutes.post("/suppliers/:id/update", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const db = drizzle(c.env.DB)
  const [sup] = await db
    .select()
    .from(suppliers)
    .where(eq(suppliers.id, c.req.param("id")))
    .limit(1)
  if (!sup) return c.json({ error: "not_found" }, 404)

  const body = (await c.req.json().catch(() => null)) as {
    name?: unknown
    phone?: unknown
    notes?: unknown
    active?: unknown
  } | null
  const patch: {
    name?: string
    phone?: string | null
    notes?: string | null
    active?: boolean
  } = {}

  if (body?.name !== undefined) {
    const name = cleanText(body.name, 60)
    if (!name) return c.json({ error: "bad_name" }, 400)
    patch.name = name
  }
  if (body?.phone !== undefined) {
    const phone = normalizePhone(body.phone)
    if (phone === "bad") return c.json({ error: "bad_phone" }, 400)
    patch.phone = phone
  }
  if (body?.notes !== undefined) {
    const notes = optionalText(body.notes, 200)
    if (notes === "bad") return c.json({ error: "bad_note" }, 400)
    patch.notes = notes
  }
  if (body?.active !== undefined) {
    if (typeof body.active !== "boolean") return c.json({ error: "bad_request" }, 400)
    patch.active = body.active
  }
  if (Object.keys(patch).length === 0) return c.json({ error: "nothing_to_change" }, 400)

  if (
    (patch.name || patch.active) &&
    (patch.active ?? sup.active) &&
    (await supplierNameTaken(db, patch.name ?? sup.name, sup.id))
  ) {
    return c.json({ error: "name_taken" }, 409)
  }

  await db.update(suppliers).set(patch).where(eq(suppliers.id, sup.id))
  await logAudit(db, actor, {
    action: "restock.supplier_update",
    targetType: "supplier",
    targetId: sup.id,
    targetName: patch.name ?? sup.name,
  })
  return c.json({ ok: true })
})

// ---------- Purchases (deliveries) ----------

restockRoutes.post("/purchases", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const body = (await c.req.json().catch(() => null)) as {
    id?: unknown
    purchasedOn?: unknown
    supplierId?: unknown
    invoiceNo?: unknown
    paid?: unknown
    note?: unknown
    lines?: unknown
  } | null

  const id = typeof body?.id === "string" && UUID.test(body.id) ? body.id : null
  if (!id) return c.json({ error: "bad_request" }, 400)

  // The same delivery sent twice (a retry, a double tap) is saved only once
  const already = await d1
    .prepare(`SELECT total_cents FROM purchases WHERE id = ?1`)
    .bind(id)
    .first<{ total_cents: number }>()
  if (already) return c.json({ id, totalCents: already.total_cents, duplicate: true })

  const purchasedOn =
    body?.purchasedOn === undefined ? colomboDate() : validDate(body.purchasedOn)
  if (!purchasedOn) return c.json({ error: "bad_date" }, 400)
  const invoiceNo = optionalText(body?.invoiceNo, 40)
  if (invoiceNo === "bad") return c.json({ error: "bad_invoice" }, 400)
  const note = optionalText(body?.note, 200)
  if (note === "bad") return c.json({ error: "bad_note" }, 400)
  const paid = body?.paid === undefined ? true : body.paid
  if (typeof paid !== "boolean") return c.json({ error: "bad_request" }, 400)

  let supplierId: string | null = null
  let supplierName: string | null = null
  if (body?.supplierId !== undefined && body.supplierId !== null && body.supplierId !== "") {
    if (typeof body.supplierId !== "string") return c.json({ error: "bad_supplier" }, 400)
    const sup = await d1
      .prepare(`SELECT id, name FROM suppliers WHERE id = ?1 AND active = 1`)
      .bind(body.supplierId)
      .first<{ id: string; name: string }>()
    if (!sup) return c.json({ error: "bad_supplier" }, 400)
    supplierId = sup.id
    supplierName = sup.name
  }

  const rawLines = body?.lines
  if (!Array.isArray(rawLines) || rawLines.length < 1 || rawLines.length > 30) {
    return c.json({ error: "bad_lines" }, 400)
  }
  const lines: { itemId: string; qty: number; costCents: number }[] = []
  const seen = new Set<string>()
  for (const raw of rawLines) {
    const l = raw as { itemId?: unknown; qty?: unknown; costCents?: unknown } | null
    const qty = whole(l?.qty, MAX_QTY)
    const cost = whole(l?.costCents, MAX_CENTS)
    if (
      typeof l?.itemId !== "string" ||
      qty === null ||
      qty < 1 ||
      cost === null ||
      seen.has(l.itemId)
    ) {
      return c.json({ error: "bad_lines" }, 400)
    }
    seen.add(l.itemId)
    lines.push({ itemId: l.itemId, qty, costCents: cost })
  }
  const total = lines.reduce((sum, l) => sum + l.costCents, 0)
  if (total > MAX_CENTS) return c.json({ error: "bad_lines" }, 400)

  const marks = lines.map((_, i) => `?${i + 1}`).join(",")
  const found = await d1
    .prepare(`SELECT id, name, reorder_level, active FROM stock_items WHERE id IN (${marks})`)
    .bind(...lines.map((l) => l.itemId))
    .all<{ id: string; name: string; reorder_level: number; active: number }>()
  const byId = new Map(found.results.map((r) => [r.id, r]))
  if (lines.some((l) => byId.get(l.itemId)?.active !== 1)) {
    return c.json({ error: "bad_item" }, 400)
  }

  const now = Date.now()
  const expenseId = crypto.randomUUID()
  const description = ["Restock", supplierName, invoiceNo ? `#${invoiceNo}` : null]
    .filter(Boolean)
    .join(" · ")

  const stmts: D1PreparedStatement[] = []
  stmts.push(
    d1
      .prepare(
        `INSERT INTO expenses
           (id, spent_on, category, description, amount_cents, paid, supplier_id,
            source_type, source_id, status, created_at, created_by_id, created_by_name)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'purchase', ?8, 'active', ?9, ?10, ?11)`
      )
      .bind(
        expenseId, purchasedOn, EXPENSE_CATEGORY, description, total,
        paid ? 1 : 0, supplierId, id, now, actor.id, actor.name
      )
  )
  stmts.push(
    d1
      .prepare(
        `INSERT INTO purchases
           (id, purchased_on, supplier_id, invoice_no, paid, total_cents, note,
            expense_id, status, created_at, created_by_id, created_by_name)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'active', ?9, ?10, ?11)`
      )
      .bind(
        id, purchasedOn, supplierId, invoiceNo, paid ? 1 : 0, total, note,
        expenseId, now, actor.id, actor.name
      )
  )

  const limitsSet: { itemId: string; name: string; reorderLevel: number }[] = []
  for (const l of lines) {
    const lineId = crypto.randomUUID()
    const item = byId.get(l.itemId)!
    stmts.push(
      d1
        .prepare(
          `INSERT INTO purchase_lines (id, purchase_id, item_id, qty, cost_cents)
           VALUES (?1, ?2, ?3, ?4, ?5)`
        )
        .bind(lineId, id, l.itemId, l.qty, l.costCents)
    )
    stmts.push(
      movementStmt(d1, {
        itemId: l.itemId,
        type: "purchase",
        qty: l.qty,
        value: l.costCents,
        purchaseId: id,
        refKey: `purchase:${id}:${lineId}`,
        note: null,
        actor,
      })
    )
    // A new ingredient with no warning limit gets 20% of its first delivery
    if (item.reorder_level === 0) {
      const limit = Math.floor(l.qty * 0.2)
      if (limit > 0) {
        stmts.push(
          d1
            .prepare(`UPDATE stock_items SET reorder_level = ?1 WHERE id = ?2 AND reorder_level = 0`)
            .bind(limit, l.itemId)
        )
        limitsSet.push({ itemId: l.itemId, name: item.name, reorderLevel: limit })
      }
    }
  }

  try {
    // One transaction: the delivery, its expense and every stock entry, or nothing
    await d1.batch(stmts)
  } catch (err) {
    const again = await d1
      .prepare(`SELECT total_cents FROM purchases WHERE id = ?1`)
      .bind(id)
      .first<{ total_cents: number }>()
    if (again) return c.json({ id, totalCents: again.total_cents, duplicate: true })
    return c.json({ error: "stock_rule", detail: String(err) }, 409)
  }

  await logAudit(drizzle(d1), actor, {
    action: "restock.purchase",
    targetType: "purchase",
    targetId: id,
    targetName: supplierName ?? "",
    details: {
      totalCents: total,
      items: lines.length,
      ...(limitsSet.length > 0 ? { warningLimitsSet: limitsSet.map((s) => s.name) } : {}),
    },
  })
  return c.json({ id, totalCents: total, warningLimitsSet: limitsSet }, 201)
})

// Deliveries for one month (default: this month), with their lines
restockRoutes.get("/purchases", requireRole(BOSS), async (c) => {
  const d1 = c.env.DB
  const month = c.req.query("month") ?? colomboDate().slice(0, 7)
  if (!/^\d{4}-\d{2}$/.test(month)) return c.json({ error: "bad_request" }, 400)

  const rows = await d1
    .prepare(
      `SELECT p.id, p.purchased_on, p.supplier_id, p.invoice_no, p.paid, p.total_cents, p.note, p.status,
              p.created_by_name, p.voided_by_name, p.void_reason, s.name AS supplier_name
       FROM purchases p LEFT JOIN suppliers s ON s.id = p.supplier_id
       WHERE substr(p.purchased_on, 1, 7) = ?1
       ORDER BY p.purchased_on DESC, p.created_at DESC`
    )
    .bind(month)
    .all<{
      id: string
      purchased_on: string
            invoice_no: string | null
      supplier_id: string | null
      paid: number
      total_cents: number
      note: string | null
      status: string
      created_by_name: string
      voided_by_name: string | null
      void_reason: string | null
      supplier_name: string | null
    }>()

  const lineRows = await d1
    .prepare(
      `SELECT pl.purchase_id, pl.item_id, pl.qty, pl.cost_cents, i.name, i.unit
       FROM purchase_lines pl
       JOIN stock_items i ON i.id = pl.item_id
       JOIN purchases p ON p.id = pl.purchase_id
       WHERE substr(p.purchased_on, 1, 7) = ?1`
    )
    .bind(month)
    .all<{
      purchase_id: string
      item_id: string
      qty: number
      cost_cents: number
      name: string
      unit: string
    }>()

  const linesBy = new Map<string, unknown[]>()
  for (const l of lineRows.results) {
    const list = linesBy.get(l.purchase_id) ?? []
    list.push({
      itemId: l.item_id,
      name: l.name,
      unit: l.unit,
      qty: l.qty,
      costCents: l.cost_cents,
    })
    linesBy.set(l.purchase_id, list)
  }

  const active = rows.results.filter((p) => p.status === "active")
  return c.json({
    month,
    summary: {
      spentCents: active.reduce((sum, p) => sum + p.total_cents, 0),
      count: active.length,
      unpaidCents: active
        .filter((p) => p.paid === 0)
        .reduce((sum, p) => sum + p.total_cents, 0),
    },
    purchases: rows.results.map((p) => ({
      id: p.id,
      purchasedOn: p.purchased_on,
      supplierName: p.supplier_name,
            invoiceNo: p.invoice_no,
      supplierId: p.supplier_id,
      paid: p.paid === 1,
      totalCents: p.total_cents,
      note: p.note,
      status: p.status,
      createdByName: p.created_by_name,
      voidedByName: p.voided_by_name,
      voidReason: p.void_reason,
      lines: linesBy.get(p.id) ?? [],
    })),
  })
})

// Cancel a delivery: reverses its stock and its expense. Only allowed while none of
// that stock has been sold, wasted or counted since, so costs can never get distorted.
restockRoutes.post("/purchases/:id/cancel", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const id = c.req.param("id")
  const body = (await c.req.json().catch(() => null)) as { reason?: unknown } | null
  const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 200) : ""

  const p = await d1
    .prepare(`SELECT id, status, expense_id FROM purchases WHERE id = ?1`)
    .bind(id)
    .first<{ id: string; status: string; expense_id: string | null }>()
  if (!p) return c.json({ error: "not_found" }, 404)
  if (p.status !== "active") return c.json({ error: "already_void" }, 409)

  const lines = (
    await d1
      .prepare(`SELECT id, item_id, qty, cost_cents FROM purchase_lines WHERE purchase_id = ?1`)
      .bind(id)
      .all<{ id: string; item_id: string; qty: number; cost_cents: number }>()
  ).results

  for (const l of lines) {
    const used = await d1
      .prepare(
        `SELECT COUNT(*) AS n FROM stock_movements
         WHERE item_id = ?1 AND type IN ('sale', 'waste', 'count')
           AND id > (SELECT id FROM stock_movements WHERE ref_key = ?2)`
      )
      .bind(l.item_id, `purchase:${id}:${l.id}`)
      .first<{ n: number }>()
    if ((used?.n ?? 0) > 0) return c.json({ error: "already_used" }, 409)
  }

  const now = Date.now()
  const stmts: D1PreparedStatement[] = [
    d1
      .prepare(
        `UPDATE purchases SET status = 'void', voided_at = ?2, voided_by_name = ?3, void_reason = ?4
         WHERE id = ?1 AND status = 'active'`
      )
      .bind(id, now, actor.name, reason || null),
  ]
  if (p.expense_id) {
    stmts.push(
      d1.prepare(`UPDATE expenses SET status = 'void', voided_at = ?2, voided_by_name = ?3 WHERE id = ?1`).bind(p.expense_id, Date.now(), actor.name)
    )
  }
  for (const l of lines) {
    stmts.push(
      movementStmt(d1, {
        itemId: l.item_id,
        type: "reversal",
        qty: -l.qty,
        value: -l.cost_cents,
        purchaseId: id,
        refKey: `purchase-void:${id}:${l.id}`, // unique: it can only be reversed once
        note: reason || null,
        actor,
      })
    )
  }

  try {
    await d1.batch(stmts)
  } catch (err) {
    return c.json({ error: "cannot_cancel", detail: String(err) }, 409)
  }

  await logAudit(drizzle(d1), actor, {
    action: "restock.cancel",
    targetType: "purchase",
    targetId: id,
    details: reason ? { reason } : undefined,
  })
  return c.json({ ok: true })
})

// ---------- What to order ----------

restockRoutes.get("/order-list", requireRole(BOSS), async (c) => {
  const d1 = c.env.DB
  const db = drizzle(d1)
  const stock = (await loadStock(d1)).map(shape).filter((i) => i.active)

  const since = Date.now() - USAGE_DAYS * 86_400_000
  const usage = await d1
    .prepare(
      `SELECT item_id, -SUM(qty_delta) AS used FROM stock_movements
       WHERE type = 'sale' AND created_at >= ?1 GROUP BY item_id`
    )
    .bind(since)
    .all<{ item_id: string; used: number }>()
  const usedBy = new Map(usage.results.map((u) => [u.item_id, u.used]))

  // The latest price paid, for ingredients with nothing left to average from
  const last = await d1
    .prepare(
      `SELECT item_id, qty, cost_cents FROM (
         SELECT pl.item_id AS item_id, pl.qty AS qty, pl.cost_cents AS cost_cents,
                ROW_NUMBER() OVER (PARTITION BY pl.item_id ORDER BY p.created_at DESC) AS rn
         FROM purchase_lines pl JOIN purchases p ON p.id = pl.purchase_id
         WHERE p.status = 'active'
       ) WHERE rn = 1`
    )
    .all<{ item_id: string; qty: number; cost_cents: number }>()
  const lastBy = new Map(last.results.map((r) => [r.item_id, r]))

  const supplierRows = await db.select().from(suppliers)
  const supplierBy = new Map(supplierRows.map((s) => [s.id, s]))

  const RANK = { finished: 0, low: 1, soon: 2, ok: 3 } as const

  const items = stock
    .map((i) => {
      const dailyUse = (usedBy.get(i.id) ?? 0) / USAGE_DAYS
      const daysLeft = dailyUse > 0 ? i.qty / dailyUse : null
      let status = i.status as "finished" | "low" | "soon" | "ok"
      if (status === "ok" && daysLeft !== null && daysLeft <= i.deliveryDays + 1) {
        status = "soon"
      }

      const target = i.orderUpTo ?? (i.reorderLevel > 0 ? i.reorderLevel * 2 : 0)
      const byLimit = Math.max(0, target - i.qty)
      const byUsage = Math.max(0, Math.ceil(dailyUse * COVER_DAYS) - i.qty)
      let suggestedQty = status === "ok" ? 0 : Math.max(byLimit, byUsage)
      // Weights and liquids are ordered in whole kg / litres
      if (suggestedQty > 0 && i.unit !== "pcs") {
        suggestedQty = Math.ceil(suggestedQty / 1000) * 1000
      }

      // An estimate for the order list only: the books never use this number
      let estCostCents: number | null = null
      if (suggestedQty > 0) {
        if (i.qty > 0) {
          estCostCents = Math.round((i.valueCents / i.qty) * suggestedQty)
        } else {
          const lp = lastBy.get(i.id)
          if (lp && lp.qty > 0) {
            estCostCents = Math.round((lp.cost_cents / lp.qty) * suggestedQty)
          }
        }
      }

      const sup = i.supplierId ? supplierBy.get(i.supplierId) : undefined
      return {
        id: i.id,
        name: i.name,
        unit: i.unit,
        qty: i.qty,
        reorderLevel: i.reorderLevel,
        status,
        dailyUse,
        daysLeft,
        deliveryDays: i.deliveryDays,
        suggestedQty,
        estCostCents,
        supplierId: sup?.id ?? null,
        supplierName: sup?.name ?? null,
        supplierPhone: sup?.phone ?? null,
      }
    })
    .filter((i) => i.status !== "ok")
    .sort((a, b) => RANK[a.status] - RANK[b.status] || a.name.localeCompare(b.name))

  return c.json({
    items,
    counts: {
      finished: items.filter((i) => i.status === "finished").length,
      low: items.filter((i) => i.status === "low").length,
      soon: items.filter((i) => i.status === "soon").length,
    },
    coverDays: COVER_DAYS,
    usageDays: USAGE_DAYS,
  })
})





// ---------- Edit a delivery ----------
// The date, supplier, invoice, note and paid status can always change. Items and amounts can
// change only while none of that stock has been sold, wasted or counted since (the same rule as
// cancelling), so costs can never get distorted. The old entries are reversed and new ones are
// written, so the stock history keeps both.

restockRoutes.post("/purchases/:id/edit", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const id = c.req.param("id")
  const body = (await c.req.json().catch(() => null)) as {
    purchasedOn?: unknown
    supplierId?: unknown
    invoiceNo?: unknown
    paid?: unknown
    note?: unknown
    lines?: unknown
  } | null

  const p = await d1
    .prepare(`SELECT id, status, expense_id, paid FROM purchases WHERE id = ?1`)
    .bind(id)
    .first<{ id: string; status: string; expense_id: string | null; paid: number }>()
  if (!p) return c.json({ error: "not_found" }, 404)
  if (p.status !== "active") return c.json({ error: "already_void" }, 409)

  const purchasedOn = validDate(body?.purchasedOn)
  if (!purchasedOn) return c.json({ error: "bad_date" }, 400)
  const invoiceNo = optionalText(body?.invoiceNo, 40)
  if (invoiceNo === "bad") return c.json({ error: "bad_invoice" }, 400)
  const note = optionalText(body?.note, 200)
  if (note === "bad") return c.json({ error: "bad_note" }, 400)
  const paid = body?.paid === undefined ? p.paid === 1 : body.paid
  if (typeof paid !== "boolean") return c.json({ error: "bad_request" }, 400)

  let supplierId: string | null = null
  let supplierName: string | null = null
  if (body?.supplierId !== undefined && body.supplierId !== null && body.supplierId !== "") {
    if (typeof body.supplierId !== "string") return c.json({ error: "bad_supplier" }, 400)
    const sup = await d1
      .prepare(`SELECT id, name FROM suppliers WHERE id = ?1 AND active = 1`)
      .bind(body.supplierId)
      .first<{ id: string; name: string }>()
    if (!sup) return c.json({ error: "bad_supplier" }, 400)
    supplierId = sup.id
    supplierName = sup.name
  }

  const rawLines = body?.lines
  if (!Array.isArray(rawLines) || rawLines.length < 1 || rawLines.length > 30) {
    return c.json({ error: "bad_lines" }, 400)
  }
  const lines: { itemId: string; qty: number; costCents: number }[] = []
  const seen = new Set<string>()
  for (const raw of rawLines) {
    const l = raw as { itemId?: unknown; qty?: unknown; costCents?: unknown } | null
    const qty = whole(l?.qty, MAX_QTY)
    const cost = whole(l?.costCents, MAX_CENTS)
    if (
      typeof l?.itemId !== "string" ||
      qty === null ||
      qty < 1 ||
      cost === null ||
      seen.has(l.itemId)
    ) {
      return c.json({ error: "bad_lines" }, 400)
    }
    seen.add(l.itemId)
    lines.push({ itemId: l.itemId, qty, costCents: cost })
  }
  const total = lines.reduce((sum, l) => sum + l.costCents, 0)
  if (total > MAX_CENTS) return c.json({ error: "bad_lines" }, 400)

  const oldLines = (
    await d1
      .prepare(`SELECT id, item_id, qty, cost_cents FROM purchase_lines WHERE purchase_id = ?1`)
      .bind(id)
      .all<{ id: string; item_id: string; qty: number; cost_cents: number }>()
  ).results
  const unchanged =
    oldLines.length === lines.length &&
    lines.every((l) =>
      oldLines.some(
        (o) => o.item_id === l.itemId && o.qty === l.qty && o.cost_cents === l.costCents
      )
    )

  if (!unchanged) {
    const marks = lines.map((_, i) => `?${i + 1}`).join(",")
    const found = await d1
      .prepare(`SELECT id, active FROM stock_items WHERE id IN (${marks})`)
      .bind(...lines.map((l) => l.itemId))
      .all<{ id: string; active: number }>()
    const activeBy = new Map(found.results.map((r) => [r.id, r.active]))
    if (lines.some((l) => activeBy.get(l.itemId) !== 1)) {
      return c.json({ error: "bad_item" }, 400)
    }
    for (const o of oldLines) {
      const used = await d1
        .prepare(
          `SELECT COUNT(*) AS n FROM stock_movements
           WHERE item_id = ?1 AND type IN ('sale', 'waste', 'count')
             AND id > (SELECT id FROM stock_movements WHERE ref_key = ?2)`
        )
        .bind(o.item_id, `purchase:${id}:${o.id}`)
        .first<{ n: number }>()
      if ((used?.n ?? 0) > 0) return c.json({ error: "already_used" }, 409)
    }
  }

  const stmts: D1PreparedStatement[] = [
    d1
      .prepare(
        `UPDATE purchases
         SET purchased_on = ?2, supplier_id = ?3, invoice_no = ?4, paid = ?5,
             total_cents = ?6, note = ?7
         WHERE id = ?1 AND status = 'active'`
      )
      .bind(id, purchasedOn, supplierId, invoiceNo, paid ? 1 : 0, total, note),
  ]
  if (p.expense_id) {
    const description = ["Restock", supplierName, invoiceNo ? `#${invoiceNo}` : null]
      .filter(Boolean)
      .join(" · ")
    stmts.push(
      d1
        .prepare(
          `UPDATE expenses
           SET spent_on = ?2, description = ?3, amount_cents = ?4, paid = ?5, supplier_id = ?6
           WHERE id = ?1`
        )
        .bind(p.expense_id, purchasedOn, description, total, paid ? 1 : 0, supplierId)
    )
  }
  if (!unchanged) {
    for (const o of oldLines) {
      stmts.push(
        movementStmt(d1, {
          itemId: o.item_id,
          type: "reversal",
          qty: -o.qty,
          value: -o.cost_cents,
          purchaseId: id,
          refKey: `purchase-edit:${id}:${o.id}`, // old lines are deleted, so this is used once
          note: "Delivery edited",
          actor,
        })
      )
    }
    stmts.push(d1.prepare(`DELETE FROM purchase_lines WHERE purchase_id = ?1`).bind(id))
    for (const l of lines) {
      const lineId = crypto.randomUUID()
      stmts.push(
        d1
          .prepare(
            `INSERT INTO purchase_lines (id, purchase_id, item_id, qty, cost_cents)
             VALUES (?1, ?2, ?3, ?4, ?5)`
          )
          .bind(lineId, id, l.itemId, l.qty, l.costCents)
      )
      stmts.push(
        movementStmt(d1, {
          itemId: l.itemId,
          type: "purchase",
          qty: l.qty,
          value: l.costCents,
          purchaseId: id,
          refKey: `purchase:${id}:${lineId}`,
          note: null,
          actor,
        })
      )
    }
  }

  try {
    // One transaction: the delivery, its expense and every stock entry, or nothing
    await d1.batch(stmts)
  } catch (err) {
    return c.json({ error: "cannot_edit", detail: String(err) }, 409)
  }

  await logAudit(drizzle(d1), actor, {
    action: "restock.edit",
    targetType: "purchase",
    targetId: id,
    targetName: supplierName ?? "",
    details: { totalCents: total, itemsChanged: !unchanged },
  })
  return c.json({ ok: true, totalCents: total })
})