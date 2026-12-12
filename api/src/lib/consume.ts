import type { Actor } from "./auth"

export type Deduction = {
  stockItemId: string
  name: string
  unit: string
  qty: number
  valueCents: number
}

export type SaleResult =
  | { status: "ok"; deductions: Deduction[]; costCents: number }
  | { status: "no_recipe" | "duplicate" | "bad_dish" }
  | { status: "short"; missing: string[] }

const KEY = /^[A-Za-z0-9-]{8,64}$/

// One statement reads the stock, takes this amount's exact share of the money and writes
// the entry, only if there is enough. Using the last unit takes all that is left, so no
// cent is ever stranded.
const SALE_SQL = `
INSERT INTO stock_movements
  (item_id, created_at, type, qty_delta, value_delta, note,
   ref_type, ref_id, ref_key, actor_id, actor_name)
SELECT ?1, ?2, 'sale', -CAST(?3 AS INTEGER),
  -(CASE WHEN s.q = CAST(?3 AS INTEGER) THEN s.v
         ELSE (s.v * CAST(?3 AS INTEGER) * 2 + s.q) / (2 * s.q) END),
  NULL, 'sale', ?4, ?5, ?6, ?7
FROM (
  SELECT COALESCE(SUM(qty_delta), 0) AS q, COALESCE(SUM(value_delta), 0) AS v
  FROM stock_movements WHERE item_id = ?1
) s
WHERE s.q >= CAST(?3 AS INTEGER) AND s.q > 0`

// If the entry above was not written (not enough stock), this fails and cancels the batch
const GUARD_SQL = `
INSERT INTO stock_guard (ok)
SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM stock_movements WHERE ref_key = ?1)`

// Takes the ingredients of `qty` portions of a dish off stock, all together or not at all.
// lineKey identifies this sale line (e.g. an order line), so it can only be applied once.
export async function consumeDish(
  d1: D1Database,
  actor: Actor,
  input: { lineKey: string; itemId: string; portionId: string | null; qty: number }
): Promise<SaleResult> {
  const { lineKey, itemId, portionId, qty } = input
  if (!KEY.test(lineKey) || !Number.isInteger(qty) || qty < 1 || qty > 1000) {
    return { status: "bad_dish" }
  }

  // A dish with sizes needs one of its sizes; a dish without sizes must not name one
  const sizes = await d1
    .prepare(`SELECT id FROM menu_portions WHERE item_id = ?1 AND active = 1`)
    .bind(itemId)
    .all<{ id: string }>()
  const sizeIds = new Set(sizes.results.map((p) => p.id))
  if (sizeIds.size > 0 ? portionId === null || !sizeIds.has(portionId) : portionId !== null) {
    return { status: "bad_dish" }
  }

  const lines = (
    await d1
      .prepare(
        `SELECT rl.stock_item_id AS id, rl.qty AS qty, si.name AS name, si.unit AS unit
         FROM recipe_lines rl JOIN stock_items si ON si.id = rl.stock_item_id
         WHERE rl.item_id = ?1 AND rl.portion_id IS ?2`
      )
      .bind(itemId, portionId)
      .all<{ id: string; qty: number; name: string; unit: string }>()
  ).results
  if (lines.length === 0) return { status: "no_recipe" }

  const already = () =>
    d1
      .prepare(`SELECT 1 AS x FROM stock_movements WHERE type = 'sale' AND ref_id = ?1 LIMIT 1`)
      .bind(lineKey)
      .first()
  if (await already()) return { status: "duplicate" }

  const now = Date.now()
  const stmts: D1PreparedStatement[] = []
  for (const l of lines) {
    const key = `sale:${lineKey}:${l.id}`
    stmts.push(d1.prepare(SALE_SQL).bind(l.id, now, l.qty * qty, lineKey, key, actor.id, actor.name))
    stmts.push(d1.prepare(GUARD_SQL).bind(key))
  }

  try {
    await d1.batch(stmts)
  } catch (err) {
    if (await already()) return { status: "duplicate" }
    const missing: string[] = []
    for (const l of lines) {
      const row = await d1
        .prepare(`SELECT COALESCE(SUM(qty_delta), 0) AS q FROM stock_movements WHERE item_id = ?1`)
        .bind(l.id)
        .first<{ q: number }>()
      if ((row?.q ?? 0) < l.qty * qty) missing.push(l.name)
    }
    if (missing.length > 0) return { status: "short", missing }
    throw err
  }

  const rows = await d1
    .prepare(
      `SELECT m.item_id AS id, -m.qty_delta AS qty, -m.value_delta AS value,
              si.name AS name, si.unit AS unit
       FROM stock_movements m JOIN stock_items si ON si.id = m.item_id
       WHERE m.type = 'sale' AND m.ref_id = ?1 ORDER BY si.name`
    )
    .bind(lineKey)
    .all<{ id: string; qty: number; value: number; name: string; unit: string }>()
  const deductions = rows.results.map((r) => ({
    stockItemId: r.id,
    name: r.name,
    unit: r.unit,
    qty: r.qty,
    valueCents: r.value,
  }))
  return {
    status: "ok",
    deductions,
    costCents: deductions.reduce((sum, d) => sum + d.valueCents, 0),
  }
}

// Puts a sale back exactly (same grams, same money), once. For cancelled orders and tests.
export async function restoreDish(
  d1: D1Database,
  actor: Actor,
  lineKey: string
): Promise<"ok" | "nothing" | "already"> {
  if (!KEY.test(lineKey)) return "nothing"
  const rows = (
    await d1
      .prepare(
        `SELECT item_id, qty_delta, value_delta FROM stock_movements
         WHERE type = 'sale' AND ref_id = ?1`
      )
      .bind(lineKey)
      .all<{ item_id: string; qty_delta: number; value_delta: number }>()
  ).results
  if (rows.length === 0) return "nothing"

  const back = await d1
    .prepare(
      `SELECT 1 AS x FROM stock_movements WHERE type = 'reversal' AND ref_key LIKE ?1 LIMIT 1`
    )
    .bind(`sale-void:${lineKey}:%`)
    .first()
  if (back) return "already"

  const now = Date.now()
  await d1.batch(
    rows.map((r) =>
      d1
        .prepare(
          `INSERT INTO stock_movements
             (item_id, created_at, type, qty_delta, value_delta, note,
              ref_type, ref_id, ref_key, actor_id, actor_name)
           VALUES (?1, ?2, 'reversal', ?3, ?4, NULL, 'sale', ?5, ?6, ?7, ?8)`
        )
        .bind(
          r.item_id,
          now,
          -r.qty_delta,
          -r.value_delta,
          lineKey,
          `sale-void:${lineKey}:${r.item_id}`,
          actor.id,
          actor.name
        )
    )
  )
  return "ok"
}