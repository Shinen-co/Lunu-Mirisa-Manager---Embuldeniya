import { Hono } from "hono"
import { verify } from "hono/jwt"
import { drizzle } from "drizzle-orm/d1"
import { and, asc, eq, isNull, or } from "drizzle-orm"
import { branches, roles, staff, type Role } from "../db/schema"
import { logAudit } from "../lib/audit"
import { hashPin, randomSaltHex } from "../lib/pin"
import { DEFAULT_PIN, PIN_LENGTH, STATION_ROLES, canManage } from "../lib/roles"

type Bindings = { DB: D1Database; PIN_PEPPER: string; JWT_SECRET: string }
type Actor = { id: string; name: string; role: Role; branchId: string | null }
type Db = ReturnType<typeof drizzle>
type Target = typeof staff.$inferSelect

export const staffRoutes = new Hono<{
  Bindings: Bindings
  Variables: { actor: Actor }
}>()

function isRole(value: string): value is Role {
  return (roles as readonly string[]).includes(value)
}

// Returns an error code, or null when the PIN has the right shape for this role.
// Any PIN is allowed (1234, 1111, 0000...). Only the digits and the length are checked.
function checkPin(role: Role, pin: unknown): string | null {
  if (
    typeof pin !== "string" ||
    !/^\d+$/.test(pin) ||
    pin.length !== PIN_LENGTH[role]
  ) {
    return "bad_pin"
  }
  return null
}

async function newPinFields(pin: string, pepper: string) {
  const pinSalt = randomSaltHex()
  return { pinSalt, pinHash: await hashPin(pin, pinSalt, pepper) }
}

// Two active people with the same name would look identical on the login screen
async function nameTaken(
  db: Db,
  name: string,
  branchId: string | null,
  exceptId?: string
): Promise<boolean> {
  const rows = await db
    .select({ id: staff.id, name: staff.name })
    .from(staff)
    .where(
      and(
        eq(staff.active, true),
        branchId ? eq(staff.branchId, branchId) : isNull(staff.branchId)
      )
    )
  const wanted = name.toLowerCase()
  return rows.some((r) => r.id !== exceptId && r.name.toLowerCase() === wanted)
}

// Finds the account being changed and checks the caller is allowed to touch it
async function loadTarget(
  db: Db,
  actor: Actor,
  id: string
): Promise<{ target: Target } | { error: string; status: 403 | 404 }> {
  const [target] = await db.select().from(staff).where(eq(staff.id, id)).limit(1)
  if (!target) return { error: "not_found", status: 404 }
  if (actor.branchId && target.branchId && target.branchId !== actor.branchId) {
    return { error: "not_found", status: 404 }
  }
  if (!canManage(actor.role, target.role)) {
    return { error: "forbidden", status: 403 }
  }
  return { target }
}

// Only an active owner or manager gets in. The role is read from the database,
// not from the token, so a demotion or deactivation applies immediately.
staffRoutes.use("*", async (c, next) => {
  const auth = c.req.header("Authorization") ?? ""
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : ""
  let sub = ""
  try {
    const payload = await verify(token, c.env.JWT_SECRET, "HS256")
    sub = String(payload.sub ?? "")
  } catch {
    return c.json({ error: "unauthorized" }, 401)
  }
  const db = drizzle(c.env.DB)
  const [actor] = await db.select().from(staff).where(eq(staff.id, sub)).limit(1)
  if (!actor || !actor.active) return c.json({ error: "unauthorized" }, 401)
  if (actor.role !== "owner" && actor.role !== "manager") {
    return c.json({ error: "forbidden" }, 403)
  }
  c.set("actor", {
    id: actor.id,
    name: actor.name,
    role: actor.role,
    branchId: actor.branchId,
  })
  await next()
})

// List (the manager sees the owner too, but cannot edit them)
staffRoutes.get("/", async (c) => {
  const actor = c.get("actor")
  const db = drizzle(c.env.DB)
  const rows = await db
    .select()
    .from(staff)
    .where(
      actor.branchId
        ? or(eq(staff.branchId, actor.branchId), isNull(staff.branchId))
        : undefined
    )
    .orderBy(asc(staff.name))
  const now = Date.now()
  return c.json(
    rows.map((r) => {
      const locked = r.lockedUntil !== null && r.lockedUntil.getTime() > now
      return {
        id: r.id,
        name: r.name,
        role: r.role,
        active: r.active,
        locked,
        lockedUntil: locked && r.lockedUntil ? r.lockedUntil.getTime() : null,
        canManage: canManage(actor.role, r.role),
        isSelf: r.id === actor.id,
      }
    })
  )
})

// Create
staffRoutes.post("/", async (c) => {
  const actor = c.get("actor")
  const body = (await c.req.json().catch(() => null)) as {
    name?: unknown
    role?: unknown
    pin?: unknown
  } | null
  const name = typeof body?.name === "string" ? body.name.trim() : ""
  const role = body?.role
  if (name.length < 1 || name.length > 40) return c.json({ error: "bad_name" }, 400)
  if (typeof role !== "string" || !isRole(role)) {
    return c.json({ error: "bad_role" }, 400)
  }
  if (!canManage(actor.role, role)) return c.json({ error: "forbidden" }, 403)
  const pinError = checkPin(role, body?.pin)
  if (pinError) return c.json({ error: pinError }, 400)

  const db = drizzle(c.env.DB)
  let branchId = actor.branchId
  if (!branchId) {
    // The owner works across branches; with one branch, new staff go there
    const [b] = await db.select({ id: branches.id }).from(branches).limit(1)
    branchId = b?.id ?? null
  }
  if (await nameTaken(db, name, branchId)) {
    return c.json({ error: "name_taken" }, 409)
  }

  const fields = await newPinFields(body?.pin as string, c.env.PIN_PEPPER)
  const [row] = await db
    .insert(staff)
        .values({
      name,
      role,
      branchId,
      ...fields,
      pinIsDefault: role === "waiter" && body?.pin === DEFAULT_PIN,
      pinChangedAt: Date.now(),
    })
    .returning({ id: staff.id })
  await logAudit(db, actor, {
    action: "staff.create",
    targetType: "staff",
    targetId: row.id,
    targetName: name,
    details: { role },
  })
  return c.json({ id: row.id }, 201)
})

// Rename, or change role (only between roles with the same PIN length)
staffRoutes.post("/:id/update", async (c) => {
  const actor = c.get("actor")
  const db = drizzle(c.env.DB)
  const found = await loadTarget(db, actor, c.req.param("id"))
  if ("error" in found) return c.json({ error: found.error }, found.status)
  const { target } = found

  const body = (await c.req.json().catch(() => null)) as {
    name?: unknown
    role?: unknown
  } | null
  const patch: { name?: string; role?: Role } = {}

  if (body?.name !== undefined) {
    const name = typeof body.name === "string" ? body.name.trim() : ""
    if (name.length < 1 || name.length > 40) {
      return c.json({ error: "bad_name" }, 400)
    }
    if (await nameTaken(db, name, target.branchId, target.id)) {
      return c.json({ error: "name_taken" }, 409)
    }
    patch.name = name
  }

  if (body?.role !== undefined) {
    if (typeof body.role !== "string" || !isRole(body.role)) {
      return c.json({ error: "bad_role" }, 400)
    }
    if (!canManage(actor.role, body.role)) {
      return c.json({ error: "forbidden" }, 403)
    }
    if (target.id === actor.id && body.role !== target.role) {
      return c.json({ error: "cannot_change_own_role" }, 400)
    }
    if (PIN_LENGTH[body.role] !== PIN_LENGTH[target.role]) {
      // A different PIN length needs a new PIN, so it is not a simple edit
      return c.json({ error: "pin_length_differs" }, 400)
    }
    patch.role = body.role
  }

  if (Object.keys(patch).length === 0) {
    return c.json({ error: "nothing_to_change" }, 400)
  }
  await db.update(staff).set(patch).where(eq(staff.id, target.id))
  await logAudit(db, actor, {
    action: "staff.update",
    targetType: "staff",
    targetId: target.id,
    targetName: patch.name ?? target.name,
    details: {
      ...(patch.name ? { name: { from: target.name, to: patch.name } } : {}),
      ...(patch.role ? { role: { from: target.role, to: patch.role } } : {}),
    },
  })
  return c.json({ ok: true })
})

// Deactivate or reactivate (never delete: old orders keep pointing at a name)
staffRoutes.post("/:id/active", async (c) => {
  const actor = c.get("actor")
  const db = drizzle(c.env.DB)
  const found = await loadTarget(db, actor, c.req.param("id"))
  if ("error" in found) return c.json({ error: found.error }, found.status)
  const { target } = found

  const body = (await c.req.json().catch(() => null)) as { active?: unknown } | null
  if (typeof body?.active !== "boolean") return c.json({ error: "bad_request" }, 400)
  if (target.id === actor.id && !body.active) {
    return c.json({ error: "cannot_deactivate_self" }, 400)
  }

    if (!body.active && STATION_ROLES.includes(target.role)) {
    return c.json({ error: "station_login" }, 400)
  }
  if (body.active && (await nameTaken(db, target.name, target.branchId, target.id))) {
    return c.json({ error: "name_taken" }, 409)
  }
  await db.update(staff).set({ active: body.active }).where(eq(staff.id, target.id))
  await logAudit(db, actor, {
    action: body.active ? "staff.reactivate" : "staff.deactivate",
    targetType: "staff",
    targetId: target.id,
    targetName: target.name,
  })
  return c.json({ ok: true })
})

// Set a new PIN (also clears any lock). The PIN itself is never logged.
staffRoutes.post("/:id/reset-pin", async (c) => {
  const actor = c.get("actor")
  const db = drizzle(c.env.DB)
  const found = await loadTarget(db, actor, c.req.param("id"))
  if ("error" in found) return c.json({ error: found.error }, found.status)
  const { target } = found

  const body = (await c.req.json().catch(() => null)) as { pin?: unknown } | null
  const pinError = checkPin(target.role, body?.pin)
  if (pinError) return c.json({ error: pinError }, 400)

  const fields = await newPinFields(body?.pin as string, c.env.PIN_PEPPER)
  await db
    .update(staff)
        .set({
      ...fields,
      failedAttempts: 0,
      lockedUntil: null,
      pinIsDefault: target.role === "waiter" && body?.pin === DEFAULT_PIN,
      pinChangedAt: Date.now(),
    })
    .where(eq(staff.id, target.id))
  await logAudit(db, actor, {
    action: "staff.reset_pin",
    targetType: "staff",
    targetId: target.id,
    targetName: target.name,
  })
  return c.json({ ok: true })
})

// Unlock without changing the PIN
staffRoutes.post("/:id/unlock", async (c) => {
  const actor = c.get("actor")
  const db = drizzle(c.env.DB)
  const found = await loadTarget(db, actor, c.req.param("id"))
  if ("error" in found) return c.json({ error: found.error }, found.status)
  const { target } = found
  await db
    .update(staff)
    .set({ failedAttempts: 0, lockedUntil: null })
    .where(eq(staff.id, target.id))
  await logAudit(db, actor, {
    action: "staff.unlock",
    targetType: "staff",
    targetId: target.id,
    targetName: target.name,
  })
  return c.json({ ok: true })
})