import { createMiddleware } from "hono/factory"
import { verify } from "hono/jwt"
import { drizzle } from "drizzle-orm/d1"
import { eq } from "drizzle-orm"
import { staff, type Role } from "../db/schema"

export type Actor = {
  id: string
  name: string
  role: Role
  branchId: string | null
}

export type AuthEnv = {
  Bindings: { DB: D1Database; PIN_PEPPER: string; JWT_SECRET: string }
  Variables: { actor: Actor }
}

// Checks the token, then loads the person from the database so a demotion or
// deactivation applies at once. Pass the roles allowed in, or nothing for any staff.
export function requireRole(allowed?: Role[]) {
  return createMiddleware<AuthEnv>(async (c, next) => {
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
    if (allowed && !allowed.includes(actor.role)) {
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
}