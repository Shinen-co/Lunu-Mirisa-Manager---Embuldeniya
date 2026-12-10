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