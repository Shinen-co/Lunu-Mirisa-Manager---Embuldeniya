import { Hono } from "hono"
import { drizzle } from "drizzle-orm/d1"
import { and, asc, eq } from "drizzle-orm"
import { diningTables, floors, type Role } from "../db/schema"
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

// ---------- Read ----------

// Floors and tables. Owner and manager also see hidden ones.
floorRoutes.get("/", requireRole(FLOOR_STAFF), async (c) => {
  const actor = c.get("actor")
  const boss = actor.role === "owner" || actor.role === "manager"
  const db = drizzle(c.env.DB)
  const [fl, tb] = await Promise.all([
    db.select().from(floors).orderBy(asc(floors.sortOrder), asc(floors.name)),
    db.select().from(diningTables),
  ])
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
        // Free, occupied, bill requested or reserved: switched on with the order screen
        state: "free" as const,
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
  const x = body.x === undefined ? 500 : coord(body.x)
  const y = body.y === undefined ? 500 : coord(body.y)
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
    // Once orders exist, a table with an open order cannot be hidden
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