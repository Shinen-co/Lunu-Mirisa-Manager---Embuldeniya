import {
  createHashHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  redirect,
} from "@tanstack/react-router"
import AppShell from "@/components/shell/AppShell"
import { NAV_ITEMS, SETTINGS_PAGES, canOpen } from "@/lib/nav"
import { roleHome, type Role } from "@/lib/roles"
import type { ReactElement } from "react"
import ComingSoon from "@/pages/ComingSoon"
import AuditPage from "@/pages/AuditPage"
import FloorPlanPage from "@/pages/FloorPlanPage"
import MenuPage from "@/pages/MenuPage"
import NewOrderPage from "@/pages/NewOrderPage"
import RestockPage from "@/pages/RestockPage"
import StockPage from "@/pages/StockPage"
import TablesPage from "@/pages/TablesPage"
import WastagePage from "@/pages/WastagePage"
import SettingsHubPage from "@/pages/SettingsHubPage"
import StaffPage from "@/pages/StaffPage"
import TeamPage from "@/pages/TeamPage"
import ExpensesPage from "@/pages/ExpensesPage"
import MoneyPage from "@/pages/MoneyPage"

// Pages that are built; every other menu item still shows "Coming soon"
const PAGES: Record<string, () => ReactElement> = {
  settings: SettingsHubPage,
  audit: AuditPage,
      menu: MenuPage,
    tables: TablesPage,
  newOrder: NewOrderPage,
   stock: StockPage,
    restock: RestockPage,
  wastage: WastagePage,
    staff: TeamPage,
        expenses: ExpensesPage,
    money: MoneyPage,
}

// Built pages that live inside Settings
const SETTINGS_COMPONENTS: Record<string, () => ReactElement> = {
    accounts: StaffPage,
  floorPlan: FloorPlanPage,
}

type RouterContext = { role: Role }

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
})

// Everything inside the app shell (sidebar, later the bottom bar)
const shellRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "shell",
  component: AppShell,
})

// "/" sends each role to its own home page
const indexRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: "/",
  beforeLoad: ({ context }) => {
    throw redirect({ to: roleHome[context.role] })
  },
})

// One placeholder page per menu item, guarded by the same nav config
const pageRoutes = NAV_ITEMS.map((item) =>
  createRoute({
    getParentRoute: () => shellRoute,
    path: item.path,
    beforeLoad: ({ context }) => {
      if (!canOpen(context.role, item.path)) {
        throw redirect({ to: roleHome[context.role] })
      }
    },
        component: PAGES[item.key] ?? (() => <ComingSoon itemKey={item.key} />),
  })
)

const settingsRoutes = SETTINGS_PAGES.map((page) =>
  createRoute({
    getParentRoute: () => shellRoute,
    path: page.path,
    beforeLoad: ({ context }) => {
      if (!canOpen(context.role, page.path)) {
        throw redirect({ to: roleHome[context.role] })
      }
    },
    component:
      SETTINGS_COMPONENTS[page.key] ?? (() => <ComingSoon itemKey={page.key} />),
  })
)

const routeTree = rootRoute.addChildren([
  shellRoute.addChildren([indexRoute, ...pageRoutes, ...settingsRoutes]),
])

// Hash URLs work on any host, including GitHub Pages, without server setup
export const router = createRouter({
  routeTree,
  history: createHashHistory(),
  context: {} as RouterContext,
})