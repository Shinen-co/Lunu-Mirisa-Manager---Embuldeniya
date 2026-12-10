import type { Role } from "../db/schema"

// Owner and Manager can see money and payroll, so they use longer PINs
export const PIN_LENGTH: Record<Role, number> = {
  owner: 6,
  manager: 6,
  cashier: 4,
  waiter: 4,
  kitchen: 4,
  delivery: 4,
}

// Roles a manager may create and manage.
// Owner and manager accounts are owner-only.
const MANAGER_CAN_MANAGE: Role[] = ["cashier", "waiter", "kitchen", "delivery"]

export function canManage(actorRole: Role, targetRole: Role): boolean {
  if (actorRole === "owner") return true
  if (actorRole === "manager") return MANAGER_CAN_MANAGE.includes(targetRole)
  return false
}