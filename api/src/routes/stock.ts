import { Hono } from "hono"
import { drizzle } from "drizzle-orm/d1"
import { eq } from "drizzle-orm"
import { stockItems, type Role } from "../db/schema"
import { logAudit } from "../lib/audit"
import { requireRole, type AuthEnv } from "../lib/auth"

export const stockRoutes = new Hono<AuthEnv>()

const BOSS: Role[] = ["owner", "manager"]
const UNITS = ["g", "ml", "pcs"] as const
type Unit = (typeof UNITS)[number]

// Limits keep every calculation inside exact whole-number range
const MAX_QTY = 100_000_000 // 100 tonnes, or 100,000 litres, per entry
const MAX_CENTS = 10_000_000_000 // LKR 100,000,000 per entry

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

export type Row = {
  id: string
  name: string
  unit: Unit
  category: string | null
  reorder_level: number
    order_up_to: number | null
  supplier_id: string | null
  delivery_days: number
  active: number
  qty: number
  value: number
}

// Quantity and value are always added up from the ledger, never stored twice
export async function loadStock(d1: D1Database, itemId?: string): Promise<Row[]> {
  const sql = `
        SELECT i.id, i.name, i.unit, i.category, i.reorder_level, i.order_up_to,
           i.supplier_id, i.delivery_days, i.active,
           COALESCE(SUM(m.qty_delta), 0) AS qty,
           COALESCE(SUM(m.value_delta), 0) AS value
    FROM stock_items i
    LEFT JOIN stock_movements m ON m.item_id = i.id
    ${itemId ? "WHERE i.id = ?1" : ""}
    GROUP BY i.id
    ORDER BY i.name COLLATE NOCASE`
  const stmt = d1.prepare(sql)
  const res = await (itemId ? stmt.bind(itemId) : stmt).all<Row>()
  return res.results
}

export function shape(r: Row) {
  const status =
    r.qty <= 0
      ? "finished"
      : r.reorder_level > 0 && r.qty <= r.reorder_level
        ? "low"
        : "ok"
  return {
    id: r.id,
    name: r.name,
    unit: r.unit,
    category: r.category,
    reorderLevel: r.reorder_level,
        orderUpTo: r.order_up_to,
    supplierId: r.supplier_id,
    deliveryDays: r.delivery_days,
    active: r.active === 1,
    qty: r.qty,
    valueCents: r.value,
    status,
  }
}

async function nameTaken(d1: D1Database, name: string, exceptId?: string) {
  const rows = await loadStock(d1)
  const wanted = name.toLowerCase()
  return rows.some(
    (r) => r.active === 1 && r.id !== exceptId && r.name.toLowerCase() === wanted
  )
}

// A supplier id from the screen: empty means none, otherwise it must be an active supplier
async function checkSupplier(
  d1: D1Database,
  value: unknown
): Promise<string | null | "bad"> {
  if (value === undefined || value === null || value === "") return null
  if (typeof value !== "string") return "bad"
  const row = await d1
    .prepare(`SELECT id FROM suppliers WHERE id = ?1 AND active = 1`)
    .bind(value)
    .first<{ id: string }>()
  return row ? row.id : "bad"
}

// ---------- Overview ----------

stockRoutes.get("/", requireRole(BOSS), async (c) => {
  const rows = await loadStock(c.env.DB)
  const items = rows.map(shape)
  const active = items.filter((i) => i.active)
  return c.json({
    items,
    totals: {
      valueCents: items.reduce((sum, i) => sum + i.valueCents, 0),
      lowCount: active.filter((i) => i.status === "low").length,
      finishedCount: active.filter((i) => i.status === "finished").length,
    },
  })
})

// Small numbers for the menu badge and alerts
stockRoutes.get("/summary", requireRole(BOSS), async (c) => {
  const active = (await loadStock(c.env.DB)).map(shape).filter((i) => i.active)
  return c.json({
    lowCount: active.filter((i) => i.status === "low").length,
    finishedCount: active.filter((i) => i.status === "finished").length,
  })
})

// Re-adds the whole ledger and reports anything that breaks the rules
stockRoutes.get("/check", requireRole(BOSS), async (c) => {
  const d1 = c.env.DB
  const rows = await loadStock(d1)
  const problems: string[] = []
  for (const r of rows) {
    if (r.qty < 0) problems.push(`${r.name}: negative quantity (${r.qty})`)
    if (r.value < 0) problems.push(`${r.name}: negative value (${r.value})`)
    if (r.qty === 0 && r.value !== 0) {
      problems.push(`${r.name}: no stock but ${r.value} cents of value left`)
    }
  }
  const orphans = await d1
    .prepare(
      `SELECT COUNT(*) AS n FROM stock_movements m
       LEFT JOIN stock_items i ON i.id = m.item_id WHERE i.id IS NULL`
    )
    .first<{ n: number }>()
  if ((orphans?.n ?? 0) > 0) problems.push(`${orphans?.n} entries point at a missing item`)
  const moves = await d1
    .prepare(`SELECT COUNT(*) AS n FROM stock_movements`)
    .first<{ n: number }>()
  return c.json({
    ok: problems.length === 0,
    items: rows.length,
    movements: moves?.n ?? 0,
    totalValueCents: rows.reduce((sum, r) => sum + r.value, 0),
    problems,
  })
})

// ---------- Ingredients ----------

stockRoutes.post("/items", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const body = (await c.req.json().catch(() => null)) as {
    name?: unknown
    unit?: unknown
    category?: unknown
    reorderLevel?: unknown
        orderUpTo?: unknown
    supplierId?: unknown
    deliveryDays?: unknown
  } | null

  const name = cleanText(body?.name, 60)
  if (!name) return c.json({ error: "bad_name" }, 400)
  const unit = body?.unit
  if (typeof unit !== "string" || !(UNITS as readonly string[]).includes(unit)) {
    return c.json({ error: "bad_unit" }, 400)
  }
  const reorderLevel = body?.reorderLevel === undefined ? 0 : whole(body.reorderLevel, MAX_QTY)
  if (reorderLevel === null) return c.json({ error: "bad_qty" }, 400)
  let orderUpTo: number | null = null
  if (body?.orderUpTo !== undefined && body.orderUpTo !== null) {
    orderUpTo = whole(body.orderUpTo, MAX_QTY)
    if (orderUpTo === null) return c.json({ error: "bad_qty" }, 400)
    if (orderUpTo < reorderLevel) return c.json({ error: "bad_levels" }, 400)
  }
  const category =
    body?.category === undefined || body.category === null
      ? null
      : cleanText(body.category, 40)
  if (body?.category && category === null) return c.json({ error: "bad_category" }, 400)
    if (await nameTaken(d1, name)) return c.json({ error: "name_taken" }, 409)
  const supplierId = await checkSupplier(d1, body?.supplierId)
  if (supplierId === "bad") return c.json({ error: "bad_supplier" }, 400)
  const deliveryDays =
    body?.deliveryDays === undefined ? 1 : whole(body.deliveryDays, 60)
  if (deliveryDays === null) return c.json({ error: "bad_qty" }, 400)

  const db = drizzle(d1)
  const [row] = await db
    .insert(stockItems)
    .values({
      name,
      unit: unit as Unit,
      category,
      reorderLevel,
      orderUpTo,
      supplierId,
      deliveryDays,
    })
    .returning({ id: stockItems.id })
  await logAudit(db, actor, {
    action: "stock.item_create",
    targetType: "stock_item",
    targetId: row.id,
    targetName: name,
    details: { unit, reorderLevel },
  })
  return c.json({ id: row.id }, 201)
})

stockRoutes.post("/items/:id/update", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const [row] = await loadStock(d1, c.req.param("id"))
  if (!row) return c.json({ error: "not_found" }, 404)

  const body = (await c.req.json().catch(() => null)) as {
    name?: unknown
    unit?: unknown
    category?: unknown
    reorderLevel?: unknown
        orderUpTo?: unknown
    supplierId?: unknown
    deliveryDays?: unknown
    active?: unknown
  } | null

  const patch: {
    name?: string
    unit?: Unit
    category?: string | null
    reorderLevel?: number
        orderUpTo?: number | null
    supplierId?: string | null
    deliveryDays?: number
    active?: boolean
  } = {}
  const details: Record<string, unknown> = {}

  if (body?.name !== undefined) {
    const name = cleanText(body.name, 60)
    if (!name) return c.json({ error: "bad_name" }, 400)
    if (await nameTaken(d1, name, row.id)) return c.json({ error: "name_taken" }, 409)
    patch.name = name
    details.name = { from: row.name, to: name }
  }
  if (body?.unit !== undefined && body.unit !== row.unit) {
    if (typeof body.unit !== "string" || !(UNITS as readonly string[]).includes(body.unit)) {
      return c.json({ error: "bad_unit" }, 400)
    }
    // Changing g to pieces after stock moved would corrupt every number
    const used = await d1
      .prepare(`SELECT COUNT(*) AS n FROM stock_movements WHERE item_id = ?1`)
      .bind(row.id)
      .first<{ n: number }>()
    if ((used?.n ?? 0) > 0) return c.json({ error: "unit_locked" }, 409)
    patch.unit = body.unit as Unit
    details.unit = { from: row.unit, to: body.unit }
  }
  if (body?.category !== undefined) {
    if (body.category === null || body.category === "") {
      patch.category = null
    } else {
      const category = cleanText(body.category, 40)
      if (!category) return c.json({ error: "bad_category" }, 400)
      patch.category = category
    }
  }
  if (body?.reorderLevel !== undefined) {
    const level = whole(body.reorderLevel, MAX_QTY)
    if (level === null) return c.json({ error: "bad_qty" }, 400)
    patch.reorderLevel = level
    details.reorderLevel = { from: row.reorder_level, to: level }
  }
  if (body?.orderUpTo !== undefined) {
    if (body.orderUpTo === null) {
      patch.orderUpTo = null
    } else {
      const upTo = whole(body.orderUpTo, MAX_QTY)
      if (upTo === null) return c.json({ error: "bad_qty" }, 400)
      patch.orderUpTo = upTo
    }
  }
    if (body?.supplierId !== undefined) {
    const supplierId = await checkSupplier(d1, body.supplierId)
    if (supplierId === "bad") return c.json({ error: "bad_supplier" }, 400)
    patch.supplierId = supplierId
  }
  if (body?.deliveryDays !== undefined) {
    const days = whole(body.deliveryDays, 60)
    if (days === null) return c.json({ error: "bad_qty" }, 400)
    patch.deliveryDays = days
  }
  if (body?.active !== undefined) {
    if (typeof body.active !== "boolean") return c.json({ error: "bad_request" }, 400)
    // An item with stock still on the shelf cannot be switched off on the shelf cannot be switched off
    if (!body.active && (row.qty !== 0 || row.value !== 0)) {
      return c.json({ error: "has_stock" }, 409)
    }
    if (body.active && (await nameTaken(d1, patch.name ?? row.name, row.id))) {
      return c.json({ error: "name_taken" }, 409)
    }
    patch.active = body.active
    details.active = body.active
  }
  if (Object.keys(patch).length === 0) {
    return c.json({ error: "nothing_to_change" }, 400)
  }
  const finalLevel = patch.reorderLevel ?? row.reorder_level
  const finalUpTo = patch.orderUpTo === undefined ? row.order_up_to : patch.orderUpTo
  if (finalUpTo !== null && finalUpTo < finalLevel) {
    return c.json({ error: "bad_levels" }, 400)
  }

  const db = drizzle(d1)
  await db.update(stockItems).set(patch).where(eq(stockItems.id, row.id))
  await logAudit(db, actor, {
    action: "stock.item_update",
    targetType: "stock_item",
    targetId: row.id,
    targetName: patch.name ?? row.name,
    details,
  })
  return c.json({ ok: true })
})

// ---------- Counting stock ----------

// One statement reads the stock, works out the difference and writes the entry, so
// nothing can change in between. Removing stock takes its exact share of the value
// (rounded to the nearest cent); removing the last unit takes all that is left.
const COUNT_SQL = `
INSERT INTO stock_movements
  (item_id, created_at, type, qty_delta, value_delta, note, actor_id, actor_name)
SELECT ?1, ?2, ?3,
  CAST(?4 AS INTEGER) - s.q,
  CASE
    WHEN CAST(?4 AS INTEGER) < s.q THEN
      -(CASE WHEN CAST(?4 AS INTEGER) = 0 THEN s.v
             ELSE (s.v * (s.q - CAST(?4 AS INTEGER)) * 2 + s.q) / (2 * s.q) END)
    WHEN CAST(?4 AS INTEGER) > s.q THEN
      CASE WHEN s.q > 0
           THEN (s.v * (CAST(?4 AS INTEGER) - s.q) * 2 + s.q) / (2 * s.q)
           ELSE CAST(?5 AS INTEGER) END
    ELSE 0
  END,
  ?6, ?7, ?8
FROM (
  SELECT COALESCE(SUM(qty_delta), 0) AS q, COALESCE(SUM(value_delta), 0) AS v
  FROM stock_movements WHERE item_id = ?1
) s
WHERE s.q = CAST(?9 AS INTEGER) AND CAST(?4 AS INTEGER) <> s.q`

stockRoutes.post("/items/:id/count", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const id = c.req.param("id")
  const body = (await c.req.json().catch(() => null)) as {
    countedQty?: unknown
    expectedQty?: unknown
    valueCents?: unknown
    note?: unknown
  } | null

  const counted = whole(body?.countedQty, MAX_QTY)
  const expected = whole(body?.expectedQty, MAX_QTY)
  if (counted === null || expected === null) return c.json({ error: "bad_qty" }, 400)
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, 200) : ""

  const [row] = await loadStock(d1, id)
  if (!row || row.active !== 1) return c.json({ error: "not_found" }, 404)
  // The person counted against the number on their screen. If it moved, they must look again.
  if (row.qty !== expected) {
    return c.json({ error: "changed_meanwhile", qty: row.qty }, 409)
  }
  if (counted === row.qty) return c.json({ error: "no_difference" }, 400)

  // Stock appearing from nothing (the very first count) needs its cost
  let valueForNew = 0
  if (row.qty === 0 && counted > 0) {
    const cost = whole(body?.valueCents, MAX_CENTS)
    if (cost === null) return c.json({ error: "cost_needed" }, 400)
    valueForNew = cost
  }

  const used = await d1
    .prepare(`SELECT COUNT(*) AS n FROM stock_movements WHERE item_id = ?1`)
    .bind(id)
    .first<{ n: number }>()
  const type = (used?.n ?? 0) === 0 ? "opening" : "count"

  let inserted: number
  try {
    const res = await d1
      .prepare(COUNT_SQL)
      .bind(id, Date.now(), type, counted, valueForNew, note || null, actor.id, actor.name, expected)
      .run()
    if (res.meta.changes === 0) return c.json({ error: "changed_meanwhile" }, 409)
    inserted = res.meta.last_row_id
  } catch (err) {
    // The database refused an entry that would break its rules
    return c.json({ error: "stock_rule", detail: String(err) }, 409)
  }

  const movement = await d1
    .prepare(
      `SELECT id, created_at, type, qty_delta, value_delta, note, actor_name
       FROM stock_movements WHERE id = ?1`
    )
    .bind(inserted)
    .first<{
      id: number
      created_at: number
      type: string
      qty_delta: number
      value_delta: number
      note: string | null
      actor_name: string
    }>()
  const [after] = await loadStock(d1, id)

  await logAudit(drizzle(d1), actor, {
    action: "stock.count",
    targetType: "stock_item",
    targetId: id,
    targetName: row.name,
    details: {
      expected,
      counted,
      qtyDelta: movement?.qty_delta,
      valueDelta: movement?.value_delta,
    },
  })
  return c.json({ item: shape(after), movement })
})

// The last 100 entries for one ingredient, newest first, with the balance after each
stockRoutes.get("/items/:id/movements", requireRole(BOSS), async (c) => {
  const d1 = c.env.DB
  const id = c.req.param("id")
  const [row] = await loadStock(d1, id)
  if (!row) return c.json({ error: "not_found" }, 404)

  const res = await d1
    .prepare(
      `SELECT id, created_at, type, qty_delta, value_delta, note, actor_name
       FROM stock_movements WHERE item_id = ?1 ORDER BY id DESC LIMIT 100`
    )
    .bind(id)
    .all<{
      id: number
      created_at: number
      type: string
      qty_delta: number
      value_delta: number
      note: string | null
      actor_name: string
    }>()

  let after = row.qty
  const movements = res.results.map((m) => {
    const entry = {
      id: m.id,
      createdAt: m.created_at,
      type: m.type,
      qtyDelta: m.qty_delta,
      valueDelta: m.value_delta,
      note: m.note,
      actorName: m.actor_name,
      qtyAfter: after,
    }
    after -= m.qty_delta
    return entry
  })
  return c.json({ item: shape(row), movements })
})