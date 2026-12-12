import { Hono } from "hono"
import { drizzle } from "drizzle-orm/d1"
import type { Role } from "../db/schema"
import { logAudit } from "../lib/audit"
import { requireRole, type AuthEnv } from "../lib/auth"
import { loadStock } from "./stock"

export const recipeRoutes = new Hono<AuthEnv>()

const BOSS: Role[] = ["owner", "manager"]
const MAX_QTY = 100_000_000

// All recipes, plus the ingredients with what is on hand and what they cost
recipeRoutes.get("/", requireRole(BOSS), async (c) => {
  const d1 = c.env.DB
  const lines = await d1
    .prepare(`SELECT item_id, portion_id, stock_item_id, qty FROM recipe_lines`)
    .all<{ item_id: string; portion_id: string | null; stock_item_id: string; qty: number }>()

  const stock = (await loadStock(d1)).filter((r) => r.active === 1)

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

  return c.json({
    lines: lines.results.map((l) => ({
      itemId: l.item_id,
      portionId: l.portion_id,
      stockItemId: l.stock_item_id,
      qty: l.qty,
    })),
    // costPerBase is cents per gram / ml / piece, for showing costs only
    ingredients: stock.map((r) => {
      const lp = lastBy.get(r.id)
      return {
        id: r.id,
        name: r.name,
        unit: r.unit,
        qty: r.qty,
        valueCents: r.value,
        costPerBase:
          r.qty > 0 ? r.value / r.qty : lp && lp.qty > 0 ? lp.cost_cents / lp.qty : null,
      }
    }),
  })
})

// Replace the recipe of one dish. Each scope is one size (or the whole dish if it has none).
recipeRoutes.post("/items/:id", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const itemId = c.req.param("id")

  const item = await d1
    .prepare(`SELECT id, name FROM menu_items WHERE id = ?1`)
    .bind(itemId)
    .first<{ id: string; name: string }>()
  if (!item) return c.json({ error: "not_found" }, 404)

  const portions = await d1
    .prepare(`SELECT id FROM menu_portions WHERE item_id = ?1 AND active = 1`)
    .bind(itemId)
    .all<{ id: string }>()
  const portionIds = new Set(portions.results.map((p) => p.id))

  const body = (await c.req.json().catch(() => null)) as { scopes?: unknown } | null
  if (!Array.isArray(body?.scopes) || body.scopes.length < 1 || body.scopes.length > 9) {
    return c.json({ error: "bad_scope" }, 400)
  }

  const scopes: { portionId: string | null; lines: { stockItemId: string; qty: number }[] }[] = []
  const seenScopes = new Set<string>()
  for (const raw of body.scopes) {
    const s = raw as { portionId?: unknown; lines?: unknown } | null
    const portionId = s?.portionId === null ? null : typeof s?.portionId === "string" ? s.portionId : undefined
    if (portionId === undefined) return c.json({ error: "bad_scope" }, 400)
    if (portionIds.size > 0) {
      if (portionId === null || !portionIds.has(portionId)) return c.json({ error: "bad_scope" }, 400)
    } else if (portionId !== null) {
      return c.json({ error: "bad_scope" }, 400)
    }
    if (seenScopes.has(String(portionId))) return c.json({ error: "bad_scope" }, 400)
    seenScopes.add(String(portionId))

    if (!Array.isArray(s?.lines) || s.lines.length > 30) return c.json({ error: "bad_lines" }, 400)
    const lines: { stockItemId: string; qty: number }[] = []
    const seenIngredients = new Set<string>()
    for (const rawLine of s.lines) {
      const l = rawLine as { stockItemId?: unknown; qty?: unknown } | null
      if (
        typeof l?.stockItemId !== "string" ||
        typeof l.qty !== "number" ||
        !Number.isInteger(l.qty) ||
        l.qty < 1 ||
        l.qty > MAX_QTY ||
        seenIngredients.has(l.stockItemId)
      ) {
        return c.json({ error: "bad_lines" }, 400)
      }
      seenIngredients.add(l.stockItemId)
      lines.push({ stockItemId: l.stockItemId, qty: l.qty })
    }
    scopes.push({ portionId, lines })
  }

  const wanted = [...new Set(scopes.flatMap((s) => s.lines.map((l) => l.stockItemId)))]
  if (wanted.length > 0) {
    const marks = wanted.map((_, i) => `?${i + 1}`).join(",")
    const found = await d1
      .prepare(`SELECT id FROM stock_items WHERE active = 1 AND id IN (${marks})`)
      .bind(...wanted)
      .all<{ id: string }>()
    if (found.results.length !== wanted.length) return c.json({ error: "bad_item" }, 400)
  }

  const stmts: D1PreparedStatement[] = []
  for (const s of scopes) {
    stmts.push(
      d1
        .prepare(`DELETE FROM recipe_lines WHERE item_id = ?1 AND portion_id IS ?2`)
        .bind(itemId, s.portionId)
    )
    for (const l of s.lines) {
      stmts.push(
        d1
          .prepare(
            `INSERT INTO recipe_lines (id, item_id, portion_id, stock_item_id, qty)
             VALUES (?1, ?2, ?3, ?4, ?5)`
          )
          .bind(crypto.randomUUID(), itemId, s.portionId, l.stockItemId, l.qty)
      )
    }
  }
  await d1.batch(stmts)

  await logAudit(drizzle(d1), actor, {
    action: "recipe.update",
    targetType: "menu_item",
    targetId: itemId,
    targetName: item.name,
    details: { lines: scopes.reduce((sum, s) => sum + s.lines.length, 0) },
  })
  return c.json({ ok: true })
})