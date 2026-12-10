export type Role =
  | "owner"
  | "manager"
  | "cashier"
  | "waiter"
  | "kitchen"
  | "delivery"

export const ROLES: Role[] = [
  "owner",
  "manager",
  "cashier",
  "waiter",
  "kitchen",
  "delivery",
]

// Where each role lands after login (more pages come as we build them)
export const roleHome: Record<Role, string> = {
  owner: "/dashboard",
  manager: "/dashboard",
  cashier: "/tables",
  waiter: "/tables",
  kitchen: "/kitchen",
  delivery: "/delivery",
}

// Same rule as the server. The server is what really enforces it;
// this only decides which buttons to show.
export function canManageRole(actorRole: Role, targetRole: Role): boolean {
  if (actorRole === "owner") return true
  if (actorRole === "manager") {
    return ["cashier", "waiter", "kitchen", "delivery"].includes(targetRole)
  }
  return false
}

// Owner and Manager use 6-digit PINs, everyone else 4
export function pinLengthFor(role: Role): number {
  return role === "owner" || role === "manager" ? 6 : 4
}