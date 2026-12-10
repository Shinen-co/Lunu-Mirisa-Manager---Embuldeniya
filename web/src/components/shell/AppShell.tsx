import { Link, Outlet, useRouterState } from "@tanstack/react-router"
import { ArrowLeft, LogOut } from "lucide-react"
import { useTranslation } from "react-i18next"
import BottomBar from "@/components/shell/BottomBar"
import Sidebar from "@/components/shell/Sidebar"
import { Button } from "@/components/ui/button"
import { useAuth } from "@/lib/auth-context"
import { roleHome } from "@/lib/roles"

// Pages that run full-screen on a fixed device (no sidebar)
const FULL_SCREEN = ["/kitchen"]

export default function AppShell() {
  const { t } = useTranslation()
  const { session, logout } = useAuth()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const role = session.user.role

  if (FULL_SCREEN.includes(pathname)) {
    return (
      <div className="flex min-h-svh flex-col bg-neutral-50">
        <div className="flex items-center justify-between border-b bg-white px-4 py-2">
          {role !== "kitchen" ? (
            <Link
              to={roleHome[role]}
              className="flex items-center gap-1 text-sm font-medium text-red-600"
            >
              <ArrowLeft className="size-4" />
              {t("login.back")}
            </Link>
          ) : (
            <span />
          )}
          <Button variant="outline" size="sm" onClick={logout}>
            <LogOut className="size-4" />
            {t("app.logout")}
          </Button>
        </div>
        <main className="flex-1 p-4">
          <Outlet />
        </main>
      </div>
    )
  }

  return (
    <div className="flex min-h-svh bg-[#fdf8f1]">
      <Sidebar />
            <main className="min-w-0 flex-1 p-4 pb-24 md:p-8">
        <Outlet />
      </main>
      <BottomBar />
    </div>
  )
}