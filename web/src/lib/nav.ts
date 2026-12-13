import {
  Banknote,
  Bike,
  Boxes,
  CalendarDays,
  ClipboardList,
  CookingPot,
  Coins,
    KeyRound,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  Phone,
  ScrollText,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Trash2,
  Truck,
  TrendingUp,
  Trophy,
  Undo2,
  UtensilsCrossed,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react"
import type { Role } from "@/lib/roles"

export type NavGroup = "overview" | "floor" | "backOffice" | "money" | "control"

export type NavItem = {
  key: string // translation key: nav.<key>
  path: string
  icon: LucideIcon
  group: NavGroup
  show: Role[] // sees it normally
  dim?: Role[] // can open it, but it is shown muted
}

export const NAV_ITEMS: NavItem[] = [
  // Overview
  { key: "dashboard", path: "/dashboard", icon: LayoutDashboard, group: "overview", show: ["owner", "manager"] },

  // Floor
  { key: "newOrder", path: "/new-order", icon: ShoppingCart, group: "floor", show: ["cashier", "waiter"], dim: ["owner", "manager"] },
  { key: "tables", path: "/tables", icon: LayoutGrid, group: "floor", show: ["cashier", "waiter"], dim: ["owner", "manager"] },
  { key: "orders", path: "/orders", icon: ClipboardList, group: "floor", show: ["manager", "cashier", "waiter", "delivery"], dim: ["owner"] },
  { key: "reservations", path: "/reservations", icon: CalendarDays, group: "floor", show: ["manager", "cashier", "waiter"], dim: ["owner"] },
  { key: "phoneOrders", path: "/phone-orders", icon: Phone, group: "floor", show: ["cashier"], dim: ["owner", "manager"] },
  { key: "deliveryDesk", path: "/delivery", icon: Bike, group: "floor", show: ["manager", "delivery"], dim: ["owner"] },
  { key: "kitchen", path: "/kitchen", icon: CookingPot, group: "floor", show: ["kitchen"], dim: ["owner", "manager"] },

  // Back office
  { key: "menu", path: "/menu", icon: UtensilsCrossed, group: "backOffice", show: ["owner", "manager", "cashier"] },
   { key: "stock", path: "/stock", icon: Boxes, group: "backOffice", show: ["owner", "manager"] },
  { key: "restock", path: "/restock", icon: Truck, group: "backOffice", show: ["owner", "manager"] },
  { key: "wastage", path: "/wastage", icon: Trash2, group: "backOffice", show: ["owner", "manager"] },

  // Money and people
  { key: "money", path: "/money", icon: Banknote, group: "money", show: ["owner", "manager"] },
  { key: "expenses", path: "/expenses", icon: Wallet, group: "money", show: ["owner", "manager"] },
  { key: "staff", path: "/staff", icon: Users, group: "money", show: ["owner", "manager"] },
  { key: "staffSales", path: "/staff-sales", icon: Trophy, group: "money", show: ["owner", "manager"] },
  { key: "reports", path: "/reports", icon: TrendingUp, group: "money", show: ["owner", "manager"] },
  { key: "cashDrawer", path: "/cash-drawer", icon: Coins, group: "money", show: ["owner", "manager", "cashier"] },

  // Control
  { key: "voids", path: "/voids", icon: Undo2, group: "control", show: ["owner", "manager", "cashier"] },
  { key: "audit", path: "/audit", icon: ScrollText, group: "control", show: ["owner"] },
  { key: "settings", path: "/settings", icon: Settings, group: "control", show: ["owner"], dim: ["manager"] },
  { key: "permissions", path: "/permissions", icon: ShieldCheck, group: "control", show: ["owner"] },
]

const DEFAULT_ORDER: NavGroup[] = ["overview", "floor", "backOffice", "money", "control"]
// The owner is not a floor person: the Floor group goes last
const OWNER_ORDER: NavGroup[] = ["overview", "money", "backOffice", "control", "floor"]

// Up to 4 shortcuts on the phone bottom bar; everything else goes under "More"
export const BOTTOM_BAR: Record<Role, string[]> = {
  owner: ["dashboard", "money", "reports", "stock"],
  manager: ["dashboard", "orders", "stock", "money"],
  cashier: ["newOrder", "tables", "orders", "reservations"],
  waiter: ["tables", "newOrder", "orders", "reservations"],
  kitchen: [],
  delivery: ["deliveryDesk", "orders"],
}

export function canSee(item: NavItem, role: Role): boolean {
  return item.show.includes(role) || (item.dim?.includes(role) ?? false)
}

export function isDim(item: NavItem, role: Role): boolean {
  return item.dim?.includes(role) ?? false
}

export function navFor(role: Role): NavItem[] {
  return NAV_ITEMS.filter((item) => canSee(item, role))
}
// Pages that live inside Settings (they have no menu item of their own)
export type SettingsPage = {
  key: string // translation keys: nav.<key> and settings.<key>Hint
  path: string
  icon: LucideIcon
  roles: Role[]
}

export const SETTINGS_PAGES: SettingsPage[] = [
    { key: "accounts", path: "/settings/accounts", icon: KeyRound, roles: ["owner", "manager"] },
  { key: "floorPlan", path: "/settings/floor-plan", icon: Layers, roles: ["owner", "manager"] },
]

export function canOpen(role: Role, path: string): boolean {
  return (
    NAV_ITEMS.some((item) => item.path === path && canSee(item, role)) ||
    SETTINGS_PAGES.some((page) => page.path === path && page.roles.includes(role))
  )
}

// A menu item stays lit on its own sub-pages too (Settings on /settings/accounts)
export function isActivePath(pathname: string, path: string): boolean {
  return pathname === path || pathname.startsWith(path + "/")
}

export function groupsFor(role: Role): { group: NavGroup; items: NavItem[] }[] {
  const items = navFor(role)
  const order = role === "owner" ? OWNER_ORDER : DEFAULT_ORDER
  return order
    .map((group) => ({ group, items: items.filter((i) => i.group === group) }))
    .filter((g) => g.items.length > 0)
}