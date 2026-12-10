import { Hono } from "hono"
import { verify } from "hono/jwt"
import { drizzle } from "drizzle-orm/d1"
import { desc, eq } from "drizzle-orm"
import { auditLog, staff } from "../db/schema"

type Bindings = { DB: D1Database; PIN_PEPPER: string; JWT_SECRET: string }

export const auditRoutes = new Hono<{ Bindings: Bindings }>()

// Owner only. The role is read from the database, not from the token.
auditRoutes.use("*", async (c, next) => {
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
  if (actor.role !== "owner") return c.json({ error: "forbidden" }, 403)
  await next()
})

// Latest 200 entries, newest first (paging comes later)
auditRoutes.get("/", async (c) => {
  const db = drizzle(c.env.DB)
  const rows = await db
    .select({
      id: auditLog.id,
      createdAt: auditLog.createdAt,
      actorName: auditLog.actorName,
      actorRole: auditLog.actorRole,
      action: auditLog.action,
      targetName: auditLog.targetName,
    })
    .from(auditLog)
    .orderBy(desc(auditLog.id))
    .limit(200)
  return c.json(rows)
})