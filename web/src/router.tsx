import {
  createHashHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  redirect,
} from "@tanstack/react-router"
import AppShell from "@/components/shell/AppShell"
import { NAV_ITEMS, canOpen } from "@/lib/nav"
import { roleHome, type Role } from "@/lib/roles"
import ComingSoon from "@/pages/ComingSoon"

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
    component: () => <ComingSoon itemKey={item.key} />,
  })
)

const routeTree = rootRoute.addChildren([
  shellRoute.addChildren([indexRoute, ...pageRoutes]),
])

// Hash URLs work on any host, including GitHub Pages, without server setup
export const router = createRouter({
  routeTree,
  history: createHashHistory(),
  context: {} as RouterContext,
})