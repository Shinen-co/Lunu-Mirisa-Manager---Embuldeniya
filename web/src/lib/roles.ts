export type Role = "owner" | "manager" | "cashier" | "delivery"

export const ROLES: Role[] = ["owner", "manager", "cashier", "delivery"]

export const roleHome: Record<Role, string> = {
  owner: "/dashboard",
  manager: "/dashboard",
  cashier: "/cashier",
  delivery: "/delivery",
}