import { Hono } from "hono"
import { drizzle } from "drizzle-orm/d1"
import { and, asc, eq, max } from "drizzle-orm"
import {
  menuCategories,
  menuItems,
  menuPortions,
  type Role,
} from "../db/schema"
import { logAudit } from "../lib/audit"
import { requireRole, type AuthEnv } from "../lib/auth"

export const menuRoutes = new Hono<AuthEnv>()

const BOSS: Role[] = ["owner", "manager"]
// A cashier can mark things sold out, but not change names or prices
const CAN_TOGGLE: Role[] = ["owner", "manager", "cashier"]

type Db = ReturnType<typeof drizzle>
type PortionInput = { id?: string; name: string; priceCents: number }

function cleanName(value: unknown): string | null {
  if (typeof value !== "string") return null
  const name = value.trim()
  return name.length >= 1 && name.length <= 60 ? name : null
}

// Whole cents, from free (0) up to LKR 1,000,000
function cleanPrice(value: unknown): number | null {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 100_000_000
    ? value
    : null
}

// Up to 8 sizes, each with a different name and a valid price
function parsePortions(value: unknown): PortionInput[] | null {
  if (!Array.isArray(value) || value.length > 8) return null
  const out: PortionInput[] = []
  const seen = new Set<string>()
  for (const raw of value) {
    const p = raw as { id?: unknown; name?: unknown; priceCents?: unknown } | null
    const name = typeof p?.name === "string" ? p.name.trim() : ""
    const priceCents = cleanPrice(p?.priceCents)
    if (name.length < 1 || name.length > 30 || priceCents === null) return null
    if (seen.has(name.toLowerCase())) return null
    seen.add(name.toLowerCase())
    out.push({
      id: typeof p?.id === "string" ? p.id : undefined,
      name,
      priceCents,
    })
  }
  return out
}

// Keeps existing sizes (same id), adds new ones, hides the ones that were removed
async function savePortions(db: Db, itemId: string, list: PortionInput[]) {
  const existing = await db
    .select()
    .from(menuPortions)
    .where(eq(menuPortions.itemId, itemId))
  const mine = new Map(existing.map((p) => [p.id, p]))
  const keep = new Set<string>()

  for (const [index, p] of list.entries()) {
    const current = p.id ? mine.get(p.id) : undefined
    if (current) {
      keep.add(current.id)
      await db
        .update(menuPortions)
        .set({ name: p.name, priceCents: p.priceCents, sortOrder: index, active: true })
        .where(eq(menuPortions.id, current.id))
    } else {
      await db
        .insert(menuPortions)
        .values({ itemId, name: p.name, priceCents: p.priceCents, sortOrder: index })
    }
  }
  for (const p of existing) {
    if (!keep.has(p.id) && p.active) {
      await db.update(menuPortions).set({ active: false }).where(eq(menuPortions.id, p.id))
    }
  }
}

async function categoryNameTaken(db: Db, name: string, exceptId?: string) {
  const rows = await db
    .select({ id: menuCategories.id, name: menuCategories.name })
    .from(menuCategories)
    .where(eq(menuCategories.active, true))
  const wanted = name.toLowerCase()
  return rows.some((r) => r.id !== exceptId && r.name.toLowerCase() === wanted)
}

async function itemNameTaken(
  db: Db,
  name: string,
  categoryId: string,
  exceptId?: string
) {
  const rows = await db
    .select({ id: menuItems.id, name: menuItems.name })
    .from(menuItems)
    .where(and(eq(menuItems.categoryId, categoryId), eq(menuItems.active, true)))
  const wanted = name.toLowerCase()
  return rows.some((r) => r.id !== exceptId && r.name.toLowerCase() === wanted)
}

// Everyone on staff can read the menu (the order screen needs it)
menuRoutes.get("/", requireRole(), async (c) => {
  const db = drizzle(c.env.DB)
  const [categories, items, portions] = await Promise.all([
    db
      .select()
      .from(menuCategories)
      .orderBy(asc(menuCategories.sortOrder), asc(menuCategories.name)),
    db.select().from(menuItems).orderBy(asc(menuItems.sortOrder), asc(menuItems.name)),
    db.select().from(menuPortions).orderBy(asc(menuPortions.sortOrder)),
  ])
  return c.json({ categories, items, portions })
})

// ---------- Categories ----------

menuRoutes.post("/categories", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const body = (await c.req.json().catch(() => null)) as { name?: unknown } | null
  const name = cleanName(body?.name)
  if (!name) return c.json({ error: "bad_name" }, 400)

  const db = drizzle(c.env.DB)
  if (await categoryNameTaken(db, name)) return c.json({ error: "name_taken" }, 409)

  const [top] = await db
    .select({ n: max(menuCategories.sortOrder) })
    .from(menuCategories)
  const [row] = await db
    .insert(menuCategories)
    .values({ name, sortOrder: (top?.n ?? -1) + 1 })
    .returning({ id: menuCategories.id })
  await logAudit(db, actor, {
    action: "menu.category_create",
    targetType: "menu_category",
    targetId: row.id,
    targetName: name,
  })
  return c.json({ id: row.id }, 201)
})

menuRoutes.post("/categories/:id/update", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const db = drizzle(c.env.DB)
  const [cat] = await db
    .select()
    .from(menuCategories)
    .where(eq(menuCategories.id, c.req.param("id")))
    .limit(1)
  if (!cat) return c.json({ error: "not_found" }, 404)

  const body = (await c.req.json().catch(() => null)) as {
    name?: unknown
    active?: unknown
  } | null
  const patch: { name?: string; active?: boolean } = {}
  const details: Record<string, unknown> = {}

  if (body?.name !== undefined) {
    const name = cleanName(body.name)
    if (!name) return c.json({ error: "bad_name" }, 400)
    if (await categoryNameTaken(db, name, cat.id)) {
      return c.json({ error: "name_taken" }, 409)
    }
    patch.name = name
    details.name = { from: cat.name, to: name }
  }
  if (body?.active !== undefined) {
    if (typeof body.active !== "boolean") return c.json({ error: "bad_request" }, 400)
    patch.active = body.active
    details.active = body.active
  }
  if (Object.keys(patch).length === 0) {
    return c.json({ error: "nothing_to_change" }, 400)
  }

  await db.update(menuCategories).set(patch).where(eq(menuCategories.id, cat.id))
  await logAudit(db, actor, {
    action: "menu.category_update",
    targetType: "menu_category",
    targetId: cat.id,
    targetName: patch.name ?? cat.name,
    details,
  })
  return c.json({ ok: true })
})

// ---------- Items ----------

menuRoutes.post("/items", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const body = (await c.req.json().catch(() => null)) as {
    categoryId?: unknown
    name?: unknown
    priceCents?: unknown
    portions?: unknown
  } | null
  const name = cleanName(body?.name)
  if (!name) return c.json({ error: "bad_name" }, 400)
  if (typeof body?.categoryId !== "string") {
    return c.json({ error: "bad_category" }, 400)
  }

  let portions: PortionInput[] = []
  if (body.portions !== undefined) {
    const parsed = parsePortions(body.portions)
    if (!parsed) return c.json({ error: "bad_portions" }, 400)
    portions = parsed
  }
  // With sizes, the dish's own price is the lowest size ("from" price)
  const priceCents =
    portions.length > 0
      ? Math.min(...portions.map((p) => p.priceCents))
      : cleanPrice(body.priceCents)
  if (priceCents === null) return c.json({ error: "bad_price" }, 400)

  const db = drizzle(c.env.DB)
  const [cat] = await db
    .select({ id: menuCategories.id })
    .from(menuCategories)
    .where(eq(menuCategories.id, body.categoryId))
    .limit(1)
  if (!cat) return c.json({ error: "bad_category" }, 400)
  if (await itemNameTaken(db, name, cat.id)) {
    return c.json({ error: "name_taken" }, 409)
  }

  const [top] = await db
    .select({ n: max(menuItems.sortOrder) })
    .from(menuItems)
    .where(eq(menuItems.categoryId, cat.id))
  const [row] = await db
    .insert(menuItems)
    .values({
      categoryId: cat.id,
      name,
      priceCents,
      sortOrder: (top?.n ?? -1) + 1,
    })
    .returning({ id: menuItems.id })
  if (portions.length > 0) await savePortions(db, row.id, portions)

  await logAudit(db, actor, {
    action: "menu.item_create",
    targetType: "menu_item",
    targetId: row.id,
    targetName: name,
    details: {
      priceCents,
      ...(portions.length > 0
        ? { portions: portions.map((p) => `${p.name}: ${p.priceCents}`) }
        : {}),
    },
  })
  return c.json({ id: row.id }, 201)
})

menuRoutes.post("/items/:id/update", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const db = drizzle(c.env.DB)
  const [item] = await db
    .select()
    .from(menuItems)
    .where(eq(menuItems.id, c.req.param("id")))
    .limit(1)
  if (!item) return c.json({ error: "not_found" }, 404)

  const body = (await c.req.json().catch(() => null)) as {
    name?: unknown
    priceCents?: unknown
    categoryId?: unknown
    active?: unknown
    portions?: unknown
  } | null
  const patch: {
    name?: string
    priceCents?: number
    categoryId?: string
    active?: boolean
  } = {}
  const details: Record<string, unknown> = {}
  let portions: PortionInput[] | undefined

  if (body?.name !== undefined) {
    const name = cleanName(body.name)
    if (!name) return c.json({ error: "bad_name" }, 400)
    patch.name = name
    details.name = { from: item.name, to: name }
  }
  if (body?.priceCents !== undefined) {
    const price = cleanPrice(body.priceCents)
    if (price === null) return c.json({ error: "bad_price" }, 400)
    patch.priceCents = price
    details.priceCents = { from: item.priceCents, to: price }
  }
  if (body?.portions !== undefined) {
    const parsed = parsePortions(body.portions)
    if (!parsed) return c.json({ error: "bad_portions" }, 400)
    portions = parsed
    // With sizes, the dish's own price follows the lowest size
    if (parsed.length > 0) {
      patch.priceCents = Math.min(...parsed.map((p) => p.priceCents))
    }
    details.portions = parsed.map((p) => `${p.name}: ${p.priceCents}`)
  }
  if (body?.categoryId !== undefined) {
    if (typeof body.categoryId !== "string") {
      return c.json({ error: "bad_category" }, 400)
    }
    const [cat] = await db
      .select({ id: menuCategories.id })
      .from(menuCategories)
      .where(eq(menuCategories.id, body.categoryId))
      .limit(1)
    if (!cat) return c.json({ error: "bad_category" }, 400)
    patch.categoryId = cat.id
    details.moved = true
  }
  if (body?.active !== undefined) {
    if (typeof body.active !== "boolean") return c.json({ error: "bad_request" }, 400)
    patch.active = body.active
    details.active = body.active
  }
  if (Object.keys(patch).length === 0 && portions === undefined) {
    return c.json({ error: "nothing_to_change" }, 400)
  }

  const finalName = patch.name ?? item.name
  const finalCategory = patch.categoryId ?? item.categoryId
  if (
    (patch.name || patch.categoryId || patch.active) &&
    (patch.active ?? item.active) &&
    (await itemNameTaken(db, finalName, finalCategory, item.id))
  ) {
    return c.json({ error: "name_taken" }, 409)
  }

  if (Object.keys(patch).length > 0) {
    await db.update(menuItems).set(patch).where(eq(menuItems.id, item.id))
  }
  if (portions !== undefined) await savePortions(db, item.id, portions)

  await logAudit(db, actor, {
    action: "menu.item_update",
    targetType: "menu_item",
    targetId: item.id,
    targetName: finalName,
    details,
  })
  return c.json({ ok: true })
})

// Sold out / back in stock: one tap, also open to the cashier
menuRoutes.post("/items/:id/sold-out", requireRole(CAN_TOGGLE), async (c) => {
  const actor = c.get("actor")
  const db = drizzle(c.env.DB)
  const [item] = await db
    .select()
    .from(menuItems)
    .where(eq(menuItems.id, c.req.param("id")))
    .limit(1)
  if (!item) return c.json({ error: "not_found" }, 404)

  const body = (await c.req.json().catch(() => null)) as { soldOut?: unknown } | null
  if (typeof body?.soldOut !== "boolean") return c.json({ error: "bad_request" }, 400)

  await db
    .update(menuItems)
    .set({ soldOut: body.soldOut })
    .where(eq(menuItems.id, item.id))
  await logAudit(db, actor, {
    action: body.soldOut ? "menu.sold_out" : "menu.back_in_stock",
    targetType: "menu_item",
    targetId: item.id,
    targetName: item.name,
  })
  return c.json({ ok: true })
})