import type { Role } from "@/lib/roles"

export type Staff = {
  id: string
  name: string
  role: Role
  pin: string
}

export const mockStaff: Staff[] = [
  { id: "1", name: "Owner", role: "owner", pin: "1111" },
  { id: "2", name: "Manager", role: "manager", pin: "2222" },
  { id: "3", name: "Cashier", role: "cashier", pin: "3333" },
  { id: "4", name: "Delivery Desk", role: "delivery", pin: "4444" },
]

export const MAX_TRIES = 5