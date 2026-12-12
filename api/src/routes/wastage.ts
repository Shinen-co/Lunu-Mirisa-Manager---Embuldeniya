import { Hono } from "hono"
import { drizzle } from "drizzle-orm/d1"
import type { Role } from "../db/schema"
import { logAudit } from "../lib/audit"
import { requireRole, type AuthEnv } from "../lib/auth"
import { loadStock } from "./stock"

export const wastageRoutes = new Hono<AuthEnv>()

const BOSS: Role[] = ["owner", "manager"]
const MAX_QTY = 100_000_000
const REASONS = ["spoiled", "dropped", "kitchen_error", "returned", "other"] as const
type Reason = (typeof REASONS)[number]
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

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

// One statement reads the stock, takes this amount's exact share of the money and writes
// the entry, only if there is enough stock. Wasting the last unit takes all that is left.
const WASTE_SQL = `
INSERT INTO stock_movements
  (item_id, created_at, type, qty_delta, value_delta, note,
   ref_type, ref_id, ref_key, actor_id, actor_name)
SELECT ?1, ?2, 'waste', -CAST(?3 AS INTEGER),
  -(CASE WHEN s.q = CAST(?3 AS INTEGER) THEN s.v
         ELSE (s.v * CAST(?3 AS INTEGER) * 2 + s.q) / (2 * s.q) END),
  ?4, 'waste', ?5, ?6, ?7, ?8
FROM (
  SELECT COALESCE(SUM(qty_delta), 0) AS q, COALESCE(SUM(value_delta), 0) AS v
  FROM stock_movements WHERE item_id = ?1
) s
WHERE s.q >= CAST(?3 AS INTEGER) AND s.q > 0`

wastageRoutes.post("/", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const body = (await c.req.json().catch(() => null)) as {
    id?: unknown
    itemId?: unknown
    qty?: unknown
    reason?: unknown
    note?: unknown
    wastedOn?: unknown
  } | null

  const id = typeof body?.id === "string" && UUID.test(body.id) ? body.id : null
  if (!id) return c.json({ error: "bad_request" }, 400)

  // The same entry sent twice (a retry, a double tap) is saved only once
  const already = await d1
    .prepare(`SELECT cost_cents FROM wastage WHERE id = ?1`)
    .bind(id)
    .first<{ cost_cents: number }>()
  if (already) return c.json({ id, costCents: already.cost_cents, duplicate: true })

  if (typeof body?.itemId !== "string") return c.json({ error: "bad_item" }, 400)
  const qty = body.qty
  if (typeof qty !== "number" || !Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) {
    return c.json({ error: "bad_qty" }, 400)
  }
  const reason = body.reason
  if (typeof reason !== "string" || !(REASONS as readonly string[]).includes(reason)) {
    return c.json({ error: "bad_reason" }, 400)
  }
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 200) : ""
  const wastedOn = body.wastedOn === undefined ? colomboDate() : validDate(body.wastedOn)
  if (!wastedOn) return c.json({ error: "bad_date" }, 400)

  const item = await d1
    .prepare(`SELECT id, name, active FROM stock_items WHERE id = ?1`)
    .bind(body.itemId)
    .first<{ id: string; name: string; active: number }>()
  if (!item || item.active !== 1) return c.json({ error: "bad_item" }, 400)

  const key = `waste:${id}`
  try {
    await d1.batch([
      d1
        .prepare(WASTE_SQL)
        .bind(item.id, Date.now(), qty, note || null, id, key, actor.id, actor.name),
      // If the stock entry above wrote nothing, this has no cost to read and fails,
      // which cancels the whole batch
      d1
        .prepare(
          `INSERT INTO wastage
             (id, wasted_on, item_id, qty, reason, note, cost_cents, status,
              created_at, created_by_id, created_by_name)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6,
                   (SELECT -value_delta FROM stock_movements WHERE ref_key = ?7),
                   'active', ?8, ?9, ?10)`
        )
        .bind(id, wastedOn, item.id, qty, reason, note || null, key, Date.now(), actor.id, actor.name),
    ])
  } catch (err) {
    const again = await d1
      .prepare(`SELECT cost_cents FROM wastage WHERE id = ?1`)
      .bind(id)
      .first<{ cost_cents: number }>()
    if (again) return c.json({ id, costCents: again.cost_cents, duplicate: true })
    const [row] = await loadStock(d1, item.id)
    if (row && row.qty < qty) {
      return c.json({ error: "not_enough_stock", qty: row.qty }, 409)
    }
    return c.json({ error: "stock_rule", detail: String(err) }, 409)
  }

  const saved = await d1
    .prepare(`SELECT cost_cents FROM wastage WHERE id = ?1`)
    .bind(id)
    .first<{ cost_cents: number }>()
  await logAudit(drizzle(d1), actor, {
    action: "wastage.log",
    targetType: "wastage",
    targetId: id,
    targetName: item.name,
    details: { qty, reason, costCents: saved?.cost_cents },
  })
  return c.json({ id, costCents: saved?.cost_cents ?? 0 }, 201)
})

// One month of entries (default: this month)
wastageRoutes.get("/", requireRole(BOSS), async (c) => {
  const d1 = c.env.DB
  const month = c.req.query("month") ?? colomboDate().slice(0, 7)
  if (!/^\d{4}-\d{2}$/.test(month)) return c.json({ error: "bad_request" }, 400)

  const rows = await d1
    .prepare(
      `SELECT w.id, w.wasted_on, w.item_id, w.qty, w.reason, w.note, w.cost_cents,
              w.status, w.created_by_name, i.name AS item_name, i.unit
       FROM wastage w JOIN stock_items i ON i.id = w.item_id
       WHERE substr(w.wasted_on, 1, 7) = ?1
       ORDER BY w.wasted_on DESC, w.created_at DESC`
    )
    .bind(month)
    .all<{
      id: string
      wasted_on: string
      item_id: string
      qty: number
      reason: Reason
      note: string | null
      cost_cents: number
      status: string
      created_by_name: string
      item_name: string
      unit: string
    }>()

  const active = rows.results.filter((r) => r.status === "active")
  const byReason = REASONS.map((reason) => {
    const list = active.filter((r) => r.reason === reason)
    return {
      reason,
      count: list.length,
      costCents: list.reduce((sum, r) => sum + r.cost_cents, 0),
    }
  }).filter((r) => r.count > 0)

  return c.json({
    month,
    summary: {
      count: active.length,
      costCents: active.reduce((sum, r) => sum + r.cost_cents, 0),
      byReason,
    },
    entries: rows.results.map((r) => ({
      id: r.id,
      wastedOn: r.wasted_on,
      itemId: r.item_id,
      itemName: r.item_name,
      unit: r.unit,
      qty: r.qty,
      reason: r.reason,
      note: r.note,
      costCents: r.cost_cents,
      status: r.status,
      createdByName: r.created_by_name,
    })),
  })
})

// Deleting an entry puts the food (and its money) back in stock
wastageRoutes.post("/:id/cancel", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const id = c.req.param("id")

  const row = await d1
    .prepare(`SELECT id, item_id, qty, cost_cents, status FROM wastage WHERE id = ?1`)
    .bind(id)
    .first<{ id: string; item_id: string; qty: number; cost_cents: number; status: string }>()
  if (!row) return c.json({ error: "not_found" }, 404)
  if (row.status !== "active") return c.json({ error: "already_void" }, 409)

  const item = await d1
    .prepare(`SELECT name, active FROM stock_items WHERE id = ?1`)
    .bind(row.item_id)
    .first<{ name: string; active: number }>()
  if (!item || item.active !== 1) return c.json({ error: "item_off" }, 409)

  const now = Date.now()
  try {
    await d1.batch([
      d1
        .prepare(
          `UPDATE wastage SET status = 'void', voided_at = ?2, voided_by_name = ?3
           WHERE id = ?1 AND status = 'active'`
        )
        .bind(id, now, actor.name),
      d1
        .prepare(
          `INSERT INTO stock_movements
             (item_id, created_at, type, qty_delta, value_delta, note,
              ref_type, ref_id, ref_key, actor_id, actor_name)
           VALUES (?1, ?2, 'reversal', ?3, ?4, NULL, 'waste', ?5, ?6, ?7, ?8)`
        )
        .bind(row.item_id, now, row.qty, row.cost_cents, id, `waste-void:${id}`, actor.id, actor.name),
    ])
  } catch (err) {
    return c.json({ error: "stock_rule", detail: String(err) }, 409)
  }

  await logAudit(drizzle(d1), actor, {
    action: "wastage.cancel",
    targetType: "wastage",
    targetId: id,
    targetName: item.name,
  })
  return c.json({ ok: true })
})