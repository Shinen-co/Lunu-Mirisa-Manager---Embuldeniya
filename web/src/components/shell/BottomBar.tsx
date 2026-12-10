import { useState } from "react"
import { Link, useRouterState } from "@tanstack/react-router"
import { LogOut, Menu } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { useAuth } from "@/lib/auth-context"
import { BOTTOM_BAR, groupsFor, isDim, navFor, type NavItem } from "@/lib/nav"
import { cn } from "@/lib/utils"

export default function BottomBar() {
  const { t } = useTranslation()
  const { session, logout } = useAuth()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const role = session.user.role
  const [moreOpen, setMoreOpen] = useState(false)

  const allowed = navFor(role)
  const shortcuts = BOTTOM_BAR[role]
    .map((key) => allowed.find((i) => i.key === key))
    .filter((i): i is NavItem => Boolean(i))

  // Everything that is not already a shortcut goes under "More"
  const moreGroups = groupsFor(role)
    .map((g) => ({ ...g, items: g.items.filter((i) => !shortcuts.includes(i)) }))
    .filter((g) => g.items.length > 0)

  return (
    <>
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-red-100 bg-[#fffaf2]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        <ul className="flex">
          {shortcuts.map((item) => {
            const Icon = item.icon
            const active = pathname === item.path
            return (
              <li key={item.key} className="min-w-0 flex-1">
                <Link
                  to={item.path}
                  className={cn(
                    "flex flex-col items-center gap-1 px-1 py-2.5 text-[11px] font-medium",
                    active ? "text-red-600" : "text-neutral-500"
                  )}
                >
                  <Icon className="size-6" />
                  <span className="w-full truncate text-center">
                    {t(`nav.${item.key}`)}
                  </span>
                </Link>
              </li>
            )
          })}
          <li className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              className="flex w-full flex-col items-center gap-1 px-1 py-2.5 text-[11px] font-medium text-neutral-500"
            >
              <Menu className="size-6" />
              <span>{t("app.more")}</span>
            </button>
          </li>
        </ul>
      </nav>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent
          side="bottom"
          aria-describedby={undefined}
          className="max-h-[85svh] overflow-y-auto rounded-t-3xl bg-[#fffaf2]"
        >
          <SheetHeader>
            <SheetTitle>
              {session.user.name}
              <span className="ml-2 text-sm font-normal text-neutral-500">
                {t(`roles.${role}`)}
              </span>
            </SheetTitle>
          </SheetHeader>

          <div className="space-y-5 px-4 pb-6">
            {moreGroups.map(({ group, items }) => (
              <div key={group}>
                <div className="pb-2 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                  {t(`nav.groups.${group}`)}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {items.map((item) => {
                    const Icon = item.icon
                    const dim = isDim(item, role)
                    return (
                      <Link
                        key={item.key}
                        to={item.path}
                        onClick={() => setMoreOpen(false)}
                        className={cn(
                          "flex flex-col items-center gap-2 rounded-2xl border border-black/5 bg-white/80 p-3 text-center text-xs font-medium",
                          dim ? "text-neutral-400" : "text-neutral-700"
                        )}
                      >
                        <Icon className="size-6" />
                        {t(`nav.${item.key}`)}
                      </Link>
                    )
                  })}
                </div>
              </div>
            ))}

            <Button
              variant="outline"
              className="w-full justify-center gap-2"
              onClick={logout}
            >
              <LogOut className="size-4" />
              {t("app.logout")}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}