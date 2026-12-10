import { drizzle } from "drizzle-orm/d1"
import { auditLog, type Role } from "../db/schema"

type Db = ReturnType<typeof drizzle>

export type AuditActor = {
  id: string
  name: string
  role: Role
  branchId: string | null
}

export async function logAudit(
  db: Db,
  actor: AuditActor,
  entry: {
    action: string
    targetType?: string
    targetId?: string
    targetName?: string
    details?: Record<string, unknown>
  }
) {
  await db.insert(auditLog).values({
    createdAt: Date.now(),
    branchId: actor.branchId,
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: entry.action,
    targetType: entry.targetType ?? null,
    targetId: entry.targetId ?? null,
    targetName: entry.targetName ?? null,
    details: entry.details ? JSON.stringify(entry.details) : null,
  })
}