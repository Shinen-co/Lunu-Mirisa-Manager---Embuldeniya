import { useState } from "react"
import { Link, useRouterState } from "@tanstack/react-router"
import { ChevronDown, LogOut } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { useAuth } from "@/lib/auth-context"
import { useStockAlerts } from "@/lib/alerts"
import { groupsFor, isActivePath, isDim } from "@/lib/nav"
import { cn } from "@/lib/utils"

export default function Sidebar() {
  const { t } = useTranslation()
  const { session, logout } = useAuth()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const role = session.user.role
  // The owner is not a floor person, so their Floor group starts collapsed
  const [openFloor, setOpenFloor] = useState(role !== "owner")
    const groups = groupsFor(role)
  const stockAlerts = useStockAlerts()

  const groupTitle =
    "px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-neutral-400"

  return (
    <aside className="sticky top-0 hidden h-svh w-64 shrink-0 flex-col border-r border-red-100 bg-[#fffaf2] md:flex">
      <div className="flex items-center gap-3 px-4 py-5">
        <img
          src={`${import.meta.env.BASE_URL}lunu-logo.jpg`}
          alt=""
          className="size-11 rounded-full object-cover"
        />
        <div className="leading-tight">
          <div className="font-semibold">Lunu Mirisa™</div>
          <div className="text-xs text-neutral-500">{t("brand.branch")}</div>
        </div>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 pb-4">
        {groups.map(({ group, items }) => {
          const collapsible = role === "owner" && group === "floor"
          const open =
            !collapsible || openFloor || items.some((i) => i.path === pathname)
          return (
            <div key={group}>
              {collapsible ? (
                <button
                  type="button"
                  onClick={() => setOpenFloor((v) => !v)}
                  className={cn(
                    groupTitle,
                    "flex w-full items-center justify-between hover:text-neutral-600"
                  )}
                >
                  {t(`nav.groups.${group}`)}
                  <ChevronDown
                    className={cn("size-4 transition-transform", !open && "-rotate-90")}
                  />
                </button>
              ) : (
                <div className={groupTitle}>{t(`nav.groups.${group}`)}</div>
              )}
              {open && (
                <ul className="space-y-0.5">
                  {items.map((item) => {
                    const Icon = item.icon
                    const active = isActivePath(pathname, item.path)
                    const dim = isDim(item, role)
                    return (
                      <li key={item.key}>
                        <Link
                          to={item.path}
                          className={cn(
                            "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
                            active
                              ? "bg-red-600 text-white shadow-sm"
                              : dim
                                ? "text-neutral-400 hover:bg-red-50 hover:text-neutral-700"
                                : "text-neutral-700 hover:bg-red-50"
                          )}
                        >
                          <Icon className="size-5 shrink-0" />
                          <span className="truncate">{t(`nav.${item.key}`)}</span>
                          {item.key === "stock" && stockAlerts > 0 && (
                            <span className="ml-auto rounded-full bg-amber-500 px-2 py-0.5 text-[11px] font-bold text-white">
                              {stockAlerts}
                            </span>
                          )}
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          )
        })}
      </nav>

      <div className="border-t border-red-100 p-3">
        <div className="mb-2 px-2">
          <div className="truncate text-sm font-semibold">{session.user.name}</div>
          <div className="text-xs text-neutral-500">{t(`roles.${role}`)}</div>
        </div>
        <Button variant="outline" className="w-full justify-start gap-2" onClick={logout}>
          <LogOut className="size-4" />
          {t("app.logout")}
        </Button>
      </div>
    </aside>
  )
}