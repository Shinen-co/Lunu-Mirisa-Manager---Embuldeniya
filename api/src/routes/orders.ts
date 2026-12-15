import { Hono } from "hono"
import { drizzle } from "drizzle-orm/d1"
import { and, asc, eq, inArray, sql } from "drizzle-orm"
import type { BatchItem } from "drizzle-orm/batch"
import {
  diningTables,
  menuCategories,
  menuItems,
  menuPortions,
  orderCounters,
  orderItems,
  orders,
  staff,
  type Role,
} from "../db/schema"
import { logAudit } from "../lib/audit"
import { requireRole, type Actor, type AuthEnv } from "../lib/auth"

export const orderRoutes = new Hono<AuthEnv>()

const SELL: Role[] = ["owner", "manager", "cashier", "waiter"] // take and change orders
const CASH: Role[] = ["owner", "manager", "cashier"] // take money, print bills
const KITCHEN: Role[] = ["owner", "manager", "kitchen"]
const SCREEN: Role[] = ["owner", "manager", "cashier", "waiter", "kitchen"]
const LIVE = ["open", "bill_requested", "paid"] as const

type Db = ReturnType<typeof drizzle>
type Batch = [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]
type OrderRow = typeof orders.$inferSelect
type ItemRow = typeof orderItems.$inferSelect
type ItemStatus = ItemRow["status"]
type Fail = { error: string; status: 400 | 403 | 404 | 409 }

// Today in Sri Lanka (UTC+5:30), so order numbers restart each morning
const slDay = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)

const isLive = (o: OrderRow) => (LIVE as readonly string[]).includes(o.status)
const canTouch = (actor: Actor, o: OrderRow) => actor.role !== "waiter" || o.waiterId === actor.id

// ---------- Stock (wired to the deduction engine in the next step) ----------

// Takes stock for lines that are being sent to the kitchen. Not connected yet.
async function takeStock(_db: Db, _actor: Actor, _rows: ItemRow[]): Promise<Fail | null> {
  return null
}
// Gives stock back for a line cancelled before cooking started. Not connected yet.
async function returnStock(_db: Db, _actor: Actor, _rows: ItemRow[]): Promise<void> {}

// ---------- Checking what the screen sends ----------

type LineIn = { id: string; itemId: string; portionId: string | null; qty: number; note: string | null }

function parseLines(value: unknown): LineIn[] | null {
  if (!Array.isArray(value) || value.length > 40) return null
  const out: LineIn[] = []
  const seen = new Set<string>()
  for (const v of value) {
    const r = v as Record<string, unknown> | null
    if (!r || typeof r.id !== "string" || !/^[\w-]{8,64}$/.test(r.id) || seen.has(r.id)) return null
    if (typeof r.itemId !== "string") return null
    if (r.portionId !== undefined && r.portionId !== null && typeof r.portionId !== "string") return null
    if (typeof r.qty !== "number" || !Number.isInteger(r.qty) || r.qty < 1 || r.qty > 50) return null
    if (r.note !== undefined && r.note !== null && (typeof r.note !== "string" || r.note.length > 120)) return null
    seen.add(r.id)
    out.push({
      id: r.id,
      itemId: r.itemId,
      portionId: typeof r.portionId === "string" ? r.portionId : null,
      qty: r.qty,
      note: typeof r.note === "string" && r.note.trim() ? r.note.trim() : null,
    })
  }
  return out
}

// Names and prices always come from the menu, never from the screen
async function buildLines(
  db: Db,
  orderId: string,
  round: number,
  lines: LineIn[],
  now: number
): Promise<{ rows: ItemRow[] } | Fail> {
  if (lines.length === 0) return { rows: [] }
  const ids = [...new Set(lines.map((l) => l.itemId))]
  const dishes = await db
    .select({ item: menuItems, catActive: menuCategories.active })
    .from(menuItems)
    .innerJoin(menuCategories, eq(menuItems.categoryId, menuCategories.id))
    .where(inArray(menuItems.id, ids))
  const sizes = await db
    .select()
    .from(menuPortions)
    .where(and(inArray(menuPortions.itemId, ids), eq(menuPortions.active, true)))

  const rows: ItemRow[] = []
  for (const l of lines) {
    const d = dishes.find((x) => x.item.id === l.itemId)
    if (!d) return { error: "bad_dish", status: 400 }
    if (!d.item.active || !d.catActive || d.item.soldOut) return { error: "dish_unavailable", status: 409 }
    const mine = sizes.filter((s) => s.itemId === l.itemId)
    let name = d.item.name
    let price = d.item.priceCents
    if (mine.length > 0) {
      const s = mine.find((x) => x.id === l.portionId)
      if (!s) return { error: "bad_portion", status: 400 }
      name = `${d.item.name} · ${s.name}`
      price = s.priceCents
    } else if (l.portionId) {
      return { error: "bad_portion", status: 400 }
    }
    rows.push({
      id: l.id,
      orderId,
      itemId: l.itemId,
      portionId: l.portionId,
      name,
      unitPriceCents: price,
      qty: l.qty,
      note: l.note,
      status: "new",
      round,
      createdAt: now,
      seenAt: null,
      preparingAt: null,
      readyAt: null,
      readyAckAt: null,
      servedAt: null,
      cancelledAt: null,
      cancelledByName: null,
    })
  }
  return { rows }
}

const failed = <T extends object>(r: T | Fail): r is Fail => "error" in r

async function getOrder(db: Db, id: string) {
  const [o] = await db.select().from(orders).where(eq(orders.id, id)).limit(1)
  return o
}

async function totalOf(db: Db, orderId: string) {
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId))
  return items
    .filter((i) => i.status !== "cancelled")
    .reduce((sum, i) => sum + i.unitPriceCents * i.qty, 0)
}

// ---------- Everything the screens need, in one call (they ask every 2 seconds) ----------

orderRoutes.get("/live", requireRole(SCREEN), async (c) => {
  const actor = c.get("actor")
  const db = drizzle(c.env.DB)
  const today = slDay()
  const [all, waiters, tables] = await Promise.all([
    db.select().from(orders),
    db.select({ id: staff.id, name: staff.name, branchId: staff.branchId }).from(staff)
      .where(and(eq(staff.role, "waiter"), eq(staff.active, true)))
      .orderBy(asc(staff.name)),
    db.select({ id: diningTables.id, name: diningTables.name }).from(diningTables),
  ])
  // Still running, plus today's takeaway and phone orders that are not finished
  const live = all.filter((o) => isLive(o) || (o.status === "open" && o.day === today))
  const ids = live.map((o) => o.id)
  const items = ids.length
    ? await db.select().from(orderItems).where(inArray(orderItems.orderId, ids)).orderBy(asc(orderItems.createdAt))
    : []
  const tableName = new Map(tables.map((t) => [t.id, t.name]))

  const busy = new Map<string, string[]>()
  for (const o of live) {
    if (o.type === "dine_in" && o.waiterId && o.tableId) {
      busy.set(o.waiterId, [...(busy.get(o.waiterId) ?? []), tableName.get(o.tableId) ?? "?"])
    }
  }

  return c.json({
    now: Date.now(),
    orders: live.map((o) => ({
      id: o.id,
      type: o.type,
      number: o.number,
      tableId: o.tableId,
      tableName: o.tableId ? (tableName.get(o.tableId) ?? null) : null,
      waiterId: o.waiterId,
      waiterName: o.waiterName,
      phoneLast3: o.phoneLast3,
      status: o.status,
      note: o.note,
      totalCents: o.totalCents,
      paymentMethod: o.paymentMethod,
      createdAt: o.createdAt,
      billRequestedAt: o.billRequestedAt,
      billPrintedAt: o.billPrintedAt,
      paidAt: o.paidAt,
    })),
    items: items.map((i) => ({
      id: i.id,
      orderId: i.orderId,
      itemId: i.itemId,
      portionId: i.portionId,
      name: i.name,
      unitPriceCents: i.unitPriceCents,
      qty: i.qty,
      note: i.note,
      status: i.status,
      round: i.round,
      createdAt: i.createdAt,
      seenAt: i.seenAt,
      preparingAt: i.preparingAt,
      readyAt: i.readyAt,
      readyAckAt: i.readyAckAt,
      servedAt: i.servedAt,
    })),
    // Every active waiter, with the tables they are on right now (empty = free)
    waiters: waiters
      .filter((w) => actor.branchId === null || w.branchId === null || w.branchId === actor.branchId)
      .map((w) => ({ id: w.id, name: w.name, tables: busy.get(w.id) ?? [] })),
  })
})

// ---------- Start an order ----------

orderRoutes.post("/", requireRole(SELL), async (c) => {
  const actor = c.get("actor")
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
  const id = body?.id
  if (typeof id !== "string" || !/^[\w-]{8,64}$/.test(id)) return c.json({ error: "bad_request" }, 400)
  const type = body?.type
  if (type !== "dine_in" && type !== "takeaway" && type !== "phone") return c.json({ error: "bad_type" }, 400)
  if (actor.role === "waiter" && type !== "dine_in") return c.json({ error: "forbidden" }, 403)
  const lines = parseLines(body?.lines ?? [])
  if (!lines) return c.json({ error: "bad_lines" }, 400)

  const db = drizzle(c.env.DB)
  const again = await getOrder(db, id)
  if (again) return c.json({ id, number: again.number, duplicate: true })

  const now = Date.now()
  const day = slDay()
  let tableId: string | null = null
  let waiterId: string | null = null
  let waiterName: string | null = null
  let phoneLast3: string | null = null
  let tableLabel = ""

  if (type === "dine_in") {
    if (typeof body?.tableId !== "string") return c.json({ error: "bad_table" }, 400)
    const [table] = await db
      .select()
      .from(diningTables)
      .where(and(eq(diningTables.id, body.tableId), eq(diningTables.active, true)))
      .limit(1)
    if (!table) return c.json({ error: "bad_table" }, 400)
    const busy = await db
      .select({ id: orders.id })
      .from(orders)
      .where(and(eq(orders.tableId, table.id), inArray(orders.status, [...LIVE])))
      .limit(1)
    if (busy.length > 0) return c.json({ error: "table_busy" }, 409)
    tableId = table.id
    tableLabel = table.name

    // A waiter takes the table for himself; the cashier or manager picks a waiter
    const wanted = actor.role === "waiter" ? actor.id : body?.waiterId
    if (typeof wanted !== "string") return c.json({ error: "bad_waiter" }, 400)
    const [w] = await db
      .select()
      .from(staff)
      .where(and(eq(staff.id, wanted), eq(staff.role, "waiter"), eq(staff.active, true)))
      .limit(1)
    if (!w) return c.json({ error: "bad_waiter" }, 400)
    waiterId = w.id
    waiterName = w.name
  } else {
    if (lines.length === 0) return c.json({ error: "no_lines" }, 400)
    if (type === "phone") {
      if (typeof body?.phoneLast3 !== "string" || !/^\d{3}$/.test(body.phoneLast3)) {
        return c.json({ error: "bad_phone" }, 400)
      }
      phoneLast3 = body.phoneLast3
    }
  }

  const built = await buildLines(db, id, 1, lines, now)
  if (failed(built)) return c.json({ error: built.error }, built.status)
  const total = built.rows.reduce((s, r) => s + r.unitPriceCents * r.qty, 0)

  const note = typeof body?.note === "string" && body.note.trim() ? body.note.trim().slice(0, 200) : null
  const numbered = type !== "dine_in"
  const stmts: BatchItem<"sqlite">[] = []
  if (numbered) {
    stmts.push(
      db
        .insert(orderCounters)
        .values({ day, type, n: 1 })
        .onConflictDoUpdate({
          target: [orderCounters.day, orderCounters.type],
          set: { n: sql`${orderCounters.n} + 1` },
        })
    )
  }
  stmts.push(
    db.insert(orders).values({
      id,
      branchId: actor.branchId,
      type,
      day,
      number: numbered
        ? sql<number>`(SELECT n FROM order_counters WHERE day = ${day} AND type = ${type})`
        : null,
      tableId,
      waiterId,
      waiterName,
      phoneLast3,
      status: "open",
      note,
      totalCents: total,
      createdAt: now,
      createdById: actor.id,
      createdByName: actor.name,
    })
  )
  // One statement per dish: the database allows only 100 values in one statement
  for (const r of built.rows) stmts.push(db.insert(orderItems).values(r))

  const noStock = await takeStock(db, actor, built.rows)
  if (noStock) return c.json({ error: noStock.error }, noStock.status)

  try {
    await db.batch(stmts as Batch)
  } catch (e) {
    if (String(e).includes("UNIQUE")) return c.json({ error: "table_busy" }, 409)
    throw e
  }

  const saved = await getOrder(db, id)
  await logAudit(db, actor, {
    action: "order.create",
    targetType: "order",
    targetId: id,
    targetName: saved?.number ? `#${saved.number}` : `Table ${tableLabel}`,
    details: { type, lines: built.rows.length },
  })
  return c.json({ id, number: saved?.number ?? null }, 201)
})

// ---------- Add more dishes to a running order ----------

orderRoutes.post("/:id/items", requireRole(SELL), async (c) => {
  const actor = c.get("actor")
  const db = drizzle(c.env.DB)
  const order = await getOrder(db, c.req.param("id"))
  if (!order) return c.json({ error: "not_found" }, 404)
  if (!canTouch(actor, order)) return c.json({ error: "forbidden" }, 403)
  if (order.status !== "open") return c.json({ error: "order_not_open" }, 409)

  const body = (await c.req.json().catch(() => null)) as { lines?: unknown } | null
  const lines = parseLines(body?.lines)
  if (!lines || lines.length === 0) return c.json({ error: "bad_lines" }, 400)

  const existing = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id))
  if (lines.some((l) => existing.some((e) => e.id === l.id))) return c.json({ ok: true, duplicate: true })
  const round = existing.reduce((m, i) => Math.max(m, i.round), 0) + 1

  const built = await buildLines(db, order.id, round, lines, Date.now())
  if (failed(built)) return c.json({ error: built.error }, built.status)
  const noStock = await takeStock(db, actor, built.rows)
  if (noStock) return c.json({ error: noStock.error }, noStock.status)

  const add = built.rows.reduce((s, r) => s + r.unitPriceCents * r.qty, 0)
  const stmts: BatchItem<"sqlite">[] = built.rows.map((r) => db.insert(orderItems).values(r))
  stmts.push(db.update(orders).set({ totalCents: order.totalCents + add }).where(eq(orders.id, order.id)))
  await db.batch(stmts as Batch)
  return c.json({ ok: true, round })
})

// ---------- Kitchen: move dishes along New -> Preparing -> Ready -> Served ----------

const MOVES: Record<ItemStatus, ItemStatus[]> = {
  new: ["preparing"],
  preparing: ["ready", "new"],
  ready: ["served", "preparing"],
  served: [],
  cancelled: [],
}

orderRoutes.post("/items/status", requireRole(SCREEN), async (c) => {
  const actor = c.get("actor")
  const body = (await c.req.json().catch(() => null)) as { ids?: unknown; status?: unknown } | null
  const to = body?.status
  if (to !== "new" && to !== "preparing" && to !== "ready" && to !== "served") {
    return c.json({ error: "bad_status" }, 400)
  }
  // The kitchen cooks; waiters and the cashier hand the food over
  const allowed: Role[] = to === "served" ? SCREEN : KITCHEN
  if (!allowed.includes(actor.role)) return c.json({ error: "forbidden" }, 403)
  const ids = Array.isArray(body?.ids) ? body.ids.filter((x): x is string => typeof x === "string") : []
  if (ids.length === 0 || ids.length > 60) return c.json({ error: "bad_request" }, 400)

  const db = drizzle(c.env.DB)
  const rows = await db.select().from(orderItems).where(inArray(orderItems.id, ids))
  if (rows.length !== ids.length) return c.json({ error: "not_found" }, 404)
  const parents = await db
    .select()
    .from(orders)
    .where(inArray(orders.id, [...new Set(rows.map((r) => r.orderId))]))
  if (parents.some((o) => !isLive(o) && !(o.type !== "dine_in" && o.status === "open"))) {
    return c.json({ error: "order_closed" }, 409)
  }
  if (rows.some((r) => !MOVES[r.status].includes(to))) return c.json({ error: "bad_transition" }, 409)

  const now = Date.now()
  const patch: Partial<typeof orderItems.$inferInsert> =
    to === "new"
      ? { status: "new", preparingAt: null, readyAt: null, readyAckAt: null }
      : to === "preparing"
        ? { status: "preparing", preparingAt: now, readyAt: null, readyAckAt: null, seenAt: now }
        : to === "ready"
          ? { status: "ready", readyAt: now, readyAckAt: null }
          : { status: "served", servedAt: now }
  const stmts: BatchItem<"sqlite">[] = []
  // Only rows still in the status we read are changed, so two taps at once cannot clash
  for (const from of new Set(rows.map((r) => r.status))) {
    const group = rows.filter((r) => r.status === from).map((r) => r.id)
    stmts.push(
      db.update(orderItems).set(patch).where(and(inArray(orderItems.id, group), eq(orderItems.status, from)))
    )
  }
  await db.batch(stmts as Batch)
  return c.json({ ok: true })
})

// Kitchen saw the new dishes (the bell stops) / waiter saw the ready dishes (the ding stops)
orderRoutes.post("/items/ack", requireRole(SCREEN), async (c) => {
  const actor = c.get("actor")
  const body = (await c.req.json().catch(() => null)) as { ids?: unknown; kind?: unknown } | null
  const ids = Array.isArray(body?.ids) ? body.ids.filter((x): x is string => typeof x === "string") : []
  if (ids.length === 0 || ids.length > 100) return c.json({ error: "bad_request" }, 400)
  const db = drizzle(c.env.DB)
  const now = Date.now()
  if (body?.kind === "seen") {
    if (!KITCHEN.includes(actor.role)) return c.json({ error: "forbidden" }, 403)
    await db.update(orderItems).set({ seenAt: now }).where(and(inArray(orderItems.id, ids), sql`${orderItems.seenAt} IS NULL`))
  } else if (body?.kind === "ready") {
    await db.update(orderItems).set({ readyAckAt: now }).where(and(inArray(orderItems.id, ids), sql`${orderItems.readyAckAt} IS NULL`))
  } else {
    return c.json({ error: "bad_request" }, 400)
  }
  return c.json({ ok: true })
})

// ---------- Cancel one dish (only before the kitchen starts it) ----------

orderRoutes.post("/items/:itemId/cancel", requireRole(SELL), async (c) => {
  const actor = c.get("actor")
  const db = drizzle(c.env.DB)
  const [item] = await db.select().from(orderItems).where(eq(orderItems.id, c.req.param("itemId"))).limit(1)
  if (!item) return c.json({ error: "not_found" }, 404)
  const order = await getOrder(db, item.orderId)
  if (!order || order.status !== "open") return c.json({ error: "order_not_open" }, 409)
  if (!canTouch(actor, order)) return c.json({ error: "forbidden" }, 403)
  if (item.status !== "new") return c.json({ error: "already_started" }, 409)

  await returnStock(db, actor, [item])
  const now = Date.now()
  await db.batch([
    db
      .update(orderItems)
      .set({ status: "cancelled", cancelledAt: now, cancelledByName: actor.name })
      .where(and(eq(orderItems.id, item.id), eq(orderItems.status, "new"))),
    db
      .update(orders)
      .set({ totalCents: Math.max(0, order.totalCents - item.unitPriceCents * item.qty) })
      .where(eq(orders.id, order.id)),
  ])
  await logAudit(db, actor, {
    action: "order.item_cancel",
    targetType: "order",
    targetId: order.id,
    targetName: item.name,
  })
  return c.json({ ok: true })
})

// ---------- Cancel a whole order (nothing may be cooking yet) ----------

orderRoutes.post("/:id/cancel", requireRole(SELL), async (c) => {
  const actor = c.get("actor")
  const db = drizzle(c.env.DB)
  const order = await getOrder(db, c.req.param("id"))
  if (!order) return c.json({ error: "not_found" }, 404)
  if (!canTouch(actor, order)) return c.json({ error: "forbidden" }, 403)
  if (order.status !== "open") return c.json({ error: "order_not_open" }, 409)
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id))
  if (items.some((i) => i.status !== "new" && i.status !== "cancelled")) {
    return c.json({ error: "already_started" }, 409)
  }
  const now = Date.now()
  const toGiveBack = items.filter((i) => i.status === "new")
  await returnStock(db, actor, toGiveBack)
  const stmts: BatchItem<"sqlite">[] = [
    db
      .update(orderItems)
      .set({ status: "cancelled", cancelledAt: now, cancelledByName: actor.name })
      .where(and(eq(orderItems.orderId, order.id), eq(orderItems.status, "new"))),
    db.update(orders).set({ status: "cancelled", totalCents: 0, closedAt: now }).where(eq(orders.id, order.id)),
  ]
  await db.batch(stmts as Batch)
  await logAudit(db, actor, {
    action: "order.cancel",
    targetType: "order",
    targetId: order.id,
    targetName: order.number ? `#${order.number}` : (order.waiterName ?? order.type),
  })
  return c.json({ ok: true })
})

// ---------- Bill and payment ----------

// Waiter: "Proceed to payment". The cashier's alert stays until the bill is printed.
orderRoutes.post("/:id/request-bill", requireRole(SELL), async (c) => {
  const actor = c.get("actor")
  const db = drizzle(c.env.DB)
  const order = await getOrder(db, c.req.param("id"))
  if (!order) return c.json({ error: "not_found" }, 404)
  if (order.type !== "dine_in") return c.json({ error: "bad_type" }, 400)
  if (!canTouch(actor, order)) return c.json({ error: "forbidden" }, 403)
  if (order.status === "bill_requested") return c.json({ ok: true, duplicate: true })
  if (order.status !== "open") return c.json({ error: "order_not_open" }, 409)
  const total = await totalOf(db, order.id)
  if (total <= 0) return c.json({ error: "no_items" }, 409)
  await db
    .update(orders)
    .set({ status: "bill_requested", billRequestedAt: Date.now(), billPrintedAt: null, totalCents: total })
    .where(and(eq(orders.id, order.id), eq(orders.status, "open")))
  return c.json({ ok: true, totalCents: total })
})

// Cashier: the bill came out of the printer, so the alert stops
orderRoutes.post("/:id/bill-printed", requireRole(CASH), async (c) => {
  const db = drizzle(c.env.DB)
  const order = await getOrder(db, c.req.param("id"))
  if (!order) return c.json({ error: "not_found" }, 404)
  await db
    .update(orders)
    .set({ billPrintedAt: Date.now() })
    .where(and(eq(orders.id, order.id), sql`${orders.billPrintedAt} IS NULL`))
  return c.json({ ok: true })
})

// Cashier: the money is in. Takeaway and phone orders finish here; a dine-in table
// stays taken until the waiter presses Done.
orderRoutes.post("/:id/pay", requireRole(CASH), async (c) => {
  const actor = c.get("actor")
  const body = (await c.req.json().catch(() => null)) as { method?: unknown } | null
  const method = body?.method
  if (method !== "cash" && method !== "card" && method !== "other") return c.json({ error: "bad_method" }, 400)
  const db = drizzle(c.env.DB)
  const order = await getOrder(db, c.req.param("id"))
  if (!order) return c.json({ error: "not_found" }, 404)
  const payable = order.type === "dine_in" ? ["open", "bill_requested"] : ["open"]
  if (!payable.includes(order.status)) return c.json({ error: "already_paid" }, 409)
  const total = await totalOf(db, order.id)
  if (total <= 0) return c.json({ error: "no_items" }, 409)
  const now = Date.now()
  const dine = order.type === "dine_in"
  await db
    .update(orders)
    .set({
      status: dine ? "paid" : "closed",
      totalCents: total,
      paymentMethod: method,
      paidAt: now,
      paidByName: actor.name,
      closedAt: dine ? null : now,
    })
    .where(and(eq(orders.id, order.id), inArray(orders.status, ["open", "bill_requested"])))
  await logAudit(db, actor, {
    action: "order.pay",
    targetType: "order",
    targetId: order.id,
    targetName: order.number ? `#${order.number}` : (order.waiterName ?? order.type),
    details: { method, totalCents: total },
  })
  return c.json({ ok: true, totalCents: total })
})

// Waiter (or cashier): the guests left, the table is free again
orderRoutes.post("/:id/done", requireRole(SELL), async (c) => {
  const actor = c.get("actor")
  const db = drizzle(c.env.DB)
  const order = await getOrder(db, c.req.param("id"))
  if (!order) return c.json({ error: "not_found" }, 404)
  if (order.type !== "dine_in") return c.json({ error: "bad_type" }, 400)
  if (!canTouch(actor, order)) return c.json({ error: "forbidden" }, 403)
  if (order.status === "closed") return c.json({ ok: true, duplicate: true })
  if (order.status !== "paid") return c.json({ error: "not_paid" }, 409)
  await db
    .update(orders)
    .set({ status: "closed", closedAt: Date.now() })
    .where(and(eq(orders.id, order.id), eq(orders.status, "paid")))
  await logAudit(db, actor, {
    action: "order.done",
    targetType: "order",
    targetId: order.id,
    targetName: order.waiterName ?? "table",
  })
  return c.json({ ok: true })
})
