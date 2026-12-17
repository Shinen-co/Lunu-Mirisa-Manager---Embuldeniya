import { Hono } from "hono"
import { drizzle } from "drizzle-orm/d1"
import { and, asc, eq, inArray } from "drizzle-orm"
import { diningTables, floors, orders, type Role } from "../db/schema"
import { logAudit } from "../lib/audit"
import { requireRole, type AuthEnv } from "../lib/auth"

export const floorRoutes = new Hono<AuthEnv>()

const BOSS: Role[] = ["owner", "manager"]
const FLOOR_STAFF: Role[] = ["owner", "manager", "cashier", "waiter"]
const SHAPES = ["round", "square", "wide"] as const
type Shape = (typeof SHAPES)[number]
const FILE = /^[A-Za-z0-9._-]{1,80}$/

type Db = ReturnType<typeof drizzle>

function cleanName(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null
  const name = value.trim()
  return name.length >= 1 && name.length <= max ? name : null
}

// 0 to 1000 across the picture (left to right, or top to bottom)
function coord(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 1000
    ? value
    : null
}

function seatsOf(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 40
    ? value
    : null
}

function isShape(value: unknown): value is Shape {
  return typeof value === "string" && (SHAPES as readonly string[]).includes(value)
}

// Blank means "use the default picture"; otherwise a plain file name
function pictureOf(value: unknown): string | null | "bad" {
  if (value === undefined || value === null || value === "") return null
  return typeof value === "string" && FILE.test(value.trim()) ? value.trim() : "bad"
}

async function floorNameTaken(db: Db, name: string, exceptId?: string) {
  const rows = await db.select().from(floors).where(eq(floors.active, true))
  const wanted = name.toLowerCase()
  return rows.some((r) => r.id !== exceptId && r.name.toLowerCase() === wanted)
}

async function tableNameTaken(db: Db, name: string, exceptId?: string) {
  const rows = await db.select().from(diningTables).where(eq(diningTables.active, true))
  const wanted = name.toLowerCase()
  return rows.some((r) => r.id !== exceptId && r.name.toLowerCase() === wanted)
}

// First empty spot on a floor, filling rows left to right (a table is about 130 wide x 230 tall in 0-1000 units)
async function freeSpot(db: Db, floorId: string) {
  const here = await db
    .select({ x: diningTables.x, y: diningTables.y })
    .from(diningTables)
    .where(and(eq(diningTables.floorId, floorId), eq(diningTables.active, true)))
  for (let k = 0; k < 18; k++) {
    const x = 120 + (k % 6) * 150
    const y = 200 + Math.floor(k / 6) * 250
    if (!here.some((t) => Math.abs(t.x - x) < 140 && Math.abs(t.y - y) < 200)) return { x, y }
  }
  return { x: 500, y: 500 }
}

// Which tables have a running dine-in order. If this lookup fails, log the real error and
// show every table as free, so the map still loads (the error shows in `npx wrangler tail`).
async function runningTables(db: Db) {
  try {
    return await db
      .select({ tableId: orders.tableId, status: orders.status })
      .from(orders)
      .where(and(eq(orders.type, "dine_in"), inArray(orders.status, ["open", "bill_requested", "paid"])))
  } catch (err) {
    console.error("floor: orders lookup failed", err)
    return []
  }
}

// Is anyone using this table right now? (reservations are not built yet)
async function tableUsage(db: Db, tableId: string): Promise<"free" | "occupied" | "reserved"> {
  try {
    const rows = await db
      .select({ id: orders.id })
      .from(orders)
      .where(and(eq(orders.tableId, tableId), inArray(orders.status, ["open", "bill_requested", "paid"])))
      .limit(1)
    return rows.length > 0 ? "occupied" : "free"
  } catch (err) {
    console.error("floor: table usage lookup failed", err)
    return "free"
  }
}
// ---------- Read ----------

// Floors and tables. Owner and manager also see hidden ones.
floorRoutes.get("/", requireRole(FLOOR_STAFF), async (c) => {
  const actor = c.get("actor")
  const boss = actor.role === "owner" || actor.role === "manager"
  const db = drizzle(c.env.DB)
    const [fl, tb, running] = await Promise.all([
    db.select().from(floors).orderBy(asc(floors.sortOrder), asc(floors.name)),
    db.select().from(diningTables),
        runningTables(db),
  ])
  // A table with a running order is red; once the bill is asked for it turns amber
  const inUse = new Map<string, "occupied" | "bill">()
  for (const o of running) if (o.tableId) inUse.set(o.tableId, o.status === "open" ? "occupied" : "bill")
  const liveFloors = new Set(fl.filter((f) => f.active).map((f) => f.id))
  return c.json({
    floors: fl
      .filter((f) => boss || f.active)
      .map((f) => ({
        id: f.id,
        name: f.name,
        sortOrder: f.sortOrder,
        backgroundFile: f.backgroundFile,
        active: f.active,
      })),
    tables: tb
      .filter((x) => boss || (x.active && liveFloors.has(x.floorId)))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      .map((x) => ({
        id: x.id,
        floorId: x.floorId,
        name: x.name,
        seats: x.seats,
        x: x.x,
        y: x.y,
        shape: x.shape,
        active: x.active,
               state: inUse.get(x.id) ?? ("free" as const),
      })),
  })
})

// ---------- Floors ----------

floorRoutes.post("/floors", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const body = (await c.req.json().catch(() => null)) as {
    name?: unknown
    backgroundFile?: unknown
  } | null
  const name = cleanName(body?.name, 40)
  if (!name) return c.json({ error: "bad_name" }, 400)
  const picture = pictureOf(body?.backgroundFile)
  if (picture === "bad") return c.json({ error: "bad_picture" }, 400)

  const db = drizzle(c.env.DB)
  if (await floorNameTaken(db, name)) return c.json({ error: "name_taken" }, 409)
  const all = await db.select({ n: floors.sortOrder }).from(floors)
  const sortOrder = all.reduce((m, r) => Math.max(m, r.n), -1) + 1
  const [row] = await db
    .insert(floors)
    .values({ name, backgroundFile: picture, sortOrder })
    .returning({ id: floors.id })
  await logAudit(db, actor, {
    action: "floor.create",
    targetType: "floor",
    targetId: row.id,
    targetName: name,
  })
  return c.json({ id: row.id }, 201)
})

floorRoutes.post("/floors/:id/update", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const db = drizzle(c.env.DB)
  const [floor] = await db
    .select()
    .from(floors)
    .where(eq(floors.id, c.req.param("id")))
    .limit(1)
  if (!floor) return c.json({ error: "not_found" }, 404)

  const body = (await c.req.json().catch(() => null)) as {
    name?: unknown
    backgroundFile?: unknown
    active?: unknown
  } | null
  const patch: { name?: string; backgroundFile?: string | null; active?: boolean } = {}

  if (body?.name !== undefined) {
    const name = cleanName(body.name, 40)
    if (!name) return c.json({ error: "bad_name" }, 400)
    patch.name = name
  }
  if (body?.backgroundFile !== undefined) {
    const picture = pictureOf(body.backgroundFile)
    if (picture === "bad") return c.json({ error: "bad_picture" }, 400)
    patch.backgroundFile = picture
  }
  if (body?.active !== undefined) {
    if (typeof body.active !== "boolean") return c.json({ error: "bad_request" }, 400)
    if (!body.active) {
      const live = await db
        .select({ id: diningTables.id })
        .from(diningTables)
        .where(and(eq(diningTables.floorId, floor.id), eq(diningTables.active, true)))
      if (live.length > 0) return c.json({ error: "floor_has_tables" }, 409)
    }
    patch.active = body.active
  }
  if (Object.keys(patch).length === 0) return c.json({ error: "nothing_to_change" }, 400)

  if (
    (patch.name || patch.active) &&
    (patch.active ?? floor.active) &&
    (await floorNameTaken(db, patch.name ?? floor.name, floor.id))
  ) {
    return c.json({ error: "name_taken" }, 409)
  }

  await db.update(floors).set(patch).where(eq(floors.id, floor.id))
  await logAudit(db, actor, {
    action: "floor.update",
    targetType: "floor",
    targetId: floor.id,
    targetName: patch.name ?? floor.name,
  })
  return c.json({ ok: true })
})

// ---------- Tables ----------

floorRoutes.post("/tables", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const body = (await c.req.json().catch(() => null)) as {
    floorId?: unknown
    name?: unknown
    seats?: unknown
    x?: unknown
    y?: unknown
    shape?: unknown
  } | null
  if (typeof body?.floorId !== "string") return c.json({ error: "bad_floor" }, 400)

  const db = drizzle(c.env.DB)
  const [floor] = await db
    .select()
    .from(floors)
    .where(and(eq(floors.id, body.floorId), eq(floors.active, true)))
    .limit(1)
  if (!floor) return c.json({ error: "bad_floor" }, 400)

  let name: string | null
  if (body.name === undefined) {
    // The next free number: the highest numeric name plus one
    const rows = await db
      .select({ name: diningTables.name })
      .from(diningTables)
      .where(eq(diningTables.active, true))
    const max = rows.reduce((m, r) => (/^\d+$/.test(r.name) ? Math.max(m, Number(r.name)) : m), 0)
    name = String(max + 1)
  } else {
    name = cleanName(body.name, 12)
  }
  if (!name) return c.json({ error: "bad_name" }, 400)

  const seats = body.seats === undefined ? 4 : seatsOf(body.seats)
  // No position given: use the first free spot, so new tables never pile up in the middle
  const spot =
    body.x === undefined && body.y === undefined ? await freeSpot(db, floor.id) : null
  const x = spot ? spot.x : body.x === undefined ? 500 : coord(body.x)
  const y = spot ? spot.y : body.y === undefined ? 500 : coord(body.y)
  if (seats === null) return c.json({ error: "bad_seats" }, 400)
  if (x === null || y === null) return c.json({ error: "bad_position" }, 400)
  const shape = body.shape === undefined ? "round" : body.shape
  if (!isShape(shape)) return c.json({ error: "bad_shape" }, 400)
  if (await tableNameTaken(db, name)) return c.json({ error: "name_taken" }, 409)

  const [row] = await db
    .insert(diningTables)
    .values({ floorId: floor.id, name, seats, x, y, shape })
    .returning({ id: diningTables.id })
  await logAudit(db, actor, {
    action: "table.create",
    targetType: "table",
    targetId: row.id,
    targetName: name,
    details: { floor: floor.name, seats },
  })
  return c.json({ id: row.id, name }, 201)
})

floorRoutes.post("/tables/:id/update", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const db = drizzle(c.env.DB)
  const [table] = await db
    .select()
    .from(diningTables)
    .where(eq(diningTables.id, c.req.param("id")))
    .limit(1)
  if (!table) return c.json({ error: "not_found" }, 404)

  const body = (await c.req.json().catch(() => null)) as {
    name?: unknown
    seats?: unknown
    floorId?: unknown
    x?: unknown
    y?: unknown
    shape?: unknown
    active?: unknown
  } | null
  const patch: {
    name?: string
    seats?: number
    floorId?: string
    x?: number
    y?: number
    shape?: Shape
    active?: boolean
  } = {}

  if (body?.name !== undefined) {
    const name = cleanName(body.name, 12)
    if (!name) return c.json({ error: "bad_name" }, 400)
    patch.name = name
  }
  if (body?.seats !== undefined) {
    const seats = seatsOf(body.seats)
    if (seats === null) return c.json({ error: "bad_seats" }, 400)
    patch.seats = seats
  }
  if (body?.x !== undefined) {
    const x = coord(body.x)
    if (x === null) return c.json({ error: "bad_position" }, 400)
    patch.x = x
  }
  if (body?.y !== undefined) {
    const y = coord(body.y)
    if (y === null) return c.json({ error: "bad_position" }, 400)
    patch.y = y
  }
  if (body?.shape !== undefined) {
    if (!isShape(body.shape)) return c.json({ error: "bad_shape" }, 400)
    patch.shape = body.shape
  }
  if (body?.floorId !== undefined) {
    if (typeof body.floorId !== "string") return c.json({ error: "bad_floor" }, 400)
    const [floor] = await db
      .select()
      .from(floors)
      .where(and(eq(floors.id, body.floorId), eq(floors.active, true)))
      .limit(1)
    if (!floor) return c.json({ error: "bad_floor" }, 400)
    patch.floorId = floor.id
  }
  if (body?.active !== undefined) {
    if (typeof body.active !== "boolean") return c.json({ error: "bad_request" }, 400)
        if (!body.active) {
      const usage = await tableUsage(db, table.id)
      if (usage === "occupied") return c.json({ error: "table_in_use" }, 409)
      if (usage === "reserved") return c.json({ error: "table_reserved" }, 409)
    }
    patch.active = body.active
  }
  if (Object.keys(patch).length === 0) return c.json({ error: "nothing_to_change" }, 400)

  if (
    (patch.name || patch.active) &&
    (patch.active ?? table.active) &&
    (await tableNameTaken(db, patch.name ?? table.name, table.id))
  ) {
    return c.json({ error: "name_taken" }, 409)
  }

  await db.update(diningTables).set(patch).where(eq(diningTables.id, table.id))
  // Dragging a table around is not worth a line in the audit log
  const onlyMoved = Object.keys(patch).every((k) => k === "x" || k === "y")
  if (!onlyMoved) {
    await logAudit(db, actor, {
      action: "table.update",
      targetType: "table",
      targetId: table.id,
      targetName: patch.name ?? table.name,
    })
  }
  return c.json({ ok: true })
})

// ---------- Delete a table ----------

floorRoutes.post("/tables/:id/delete", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const db = drizzle(c.env.DB)
  const [table] = await db
    .select()
    .from(diningTables)
    .where(eq(diningTables.id, c.req.param("id")))
    .limit(1)
    if (!table) return c.json({ error: "not_found" }, 404)

  // Nobody can delete a table that is in use. A reserved table must have its
  // reservation moved to another table first.
  const usage = await tableUsage(db, table.id)
  if (usage === "occupied") return c.json({ error: "table_in_use" }, 409)
  if (usage === "reserved") return c.json({ error: "table_reserved" }, 409)

  // Once orders exist and point at this table, the database refuses the delete.
  // Then we keep the row (old bills stay correct) and just take it off the plan.
  let hidden = false
  try {
    await db.delete(diningTables).where(eq(diningTables.id, table.id))
  } catch {
    await db.update(diningTables).set({ active: false }).where(eq(diningTables.id, table.id))
    hidden = true
  }
  await logAudit(db, actor, {
    action: "table.delete",
    targetType: "table",
    targetId: table.id,
    targetName: table.name,
    details: { hidden },
  })
  return c.json({ ok: true, hidden })
})

// ---------- Auto-number ----------

floorRoutes.post("/renumber", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const db = drizzle(c.env.DB)
  const [fl, tb] = await Promise.all([
    db
      .select()
      .from(floors)
      .where(eq(floors.active, true))
      .orderBy(asc(floors.sortOrder), asc(floors.name)),
    db.select().from(diningTables).where(eq(diningTables.active, true)),
  ])

  // Floor by floor; on each floor row by row (top to bottom), each row left to right
  const ordered: typeof tb = []
  for (const f of fl) {
    const rows: { y0: number; items: typeof tb }[] = []
    for (const t of tb.filter((x) => x.floorId === f.id).sort((a, b) => a.y - b.y || a.x - b.x)) {
      const row = rows[rows.length - 1]
      if (row && t.y - row.y0 <= 90) row.items.push(t)
      else rows.push({ y0: t.y, items: [t] })
    }
    for (const row of rows) ordered.push(...row.items.sort((a, b) => a.x - b.x))
  }

  const changes = ordered
    .map((t, i) => ({ t, next: String(i + 1) }))
    .filter((ch) => ch.t.name !== ch.next)
  if (changes.length === 0) return c.json({ ok: true, changed: 0 })

  // One all-or-nothing save. Step 1 parks the names, step 2 sets the final numbers,
  // so two tables can never clash in the middle (even when swapping 3 and 4).
  const park = changes.map(({ t }) =>
    db.update(diningTables).set({ name: `~${t.id.slice(0, 8)}` }).where(eq(diningTables.id, t.id))
  )
  const final = changes.map(({ t, next }) =>
    db.update(diningTables).set({ name: next }).where(eq(diningTables.id, t.id))
  )
  const all = [...park, ...final]
  await db.batch(all as [(typeof all)[number], ...(typeof all)[number][]])

  await logAudit(db, actor, {
    action: "table.renumber",
    targetType: "table",
    targetId: "all",
    targetName: "tables",
    details: { changed: changes.length },
  })
  return c.json({ ok: true, changed: changes.length })
})