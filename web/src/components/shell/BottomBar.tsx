import { useState, type ElementType } from "react"
import { Link, useRouterState } from "@tanstack/react-router"
import { motion } from "framer-motion"
import { Grip, LogOut } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { useStockAlerts } from "@/lib/alerts"
import { useAuth } from "@/lib/auth-context"
import {
  BOTTOM_BAR,
  groupsFor,
  isActivePath,
  isDim,
  navFor,
  type NavItem,
} from "@/lib/nav"
import { cn } from "@/lib/utils"

// Small red numbers on menu items (e.g. waiting reservations). Filled in later.
const BADGES: Record<string, number> = {}

function Badge({ itemKey }: { itemKey?: string }) {
    const stockAlerts = useStockAlerts()
  const count =
    itemKey === "stock" ? stockAlerts : itemKey ? (BADGES[itemKey] ?? 0) : 0
  if (count <= 0) return null
  return (
    <span className="absolute -right-2 -top-2 flex min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold leading-4 text-white ring-2 ring-white">
      {count}
    </span>
  )
}

// One pill item: sliding red highlight, icon, and the name under it
function PillContent({
  active,
  Icon,
  label,
  itemKey,
}: {
  active: boolean
  Icon: ElementType
  label: string
  itemKey?: string
}) {
  return (
    <>
      {active && (
        <motion.span
          layoutId="bottom-pill"
          style={{ borderRadius: 24 }}
          transition={{ type: "spring", stiffness: 420, damping: 34 }}
          className="absolute inset-0 bg-red-600 shadow-md shadow-red-600/30"
        />
      )}
      <span
        className={cn(
          "relative flex w-full flex-col items-center gap-0.5",
          active ? "text-white" : "text-neutral-500"
        )}
      >
        <span className="relative">
          <Icon className="size-5" />
          <Badge itemKey={itemKey} />
        </span>
        <span className="w-full truncate text-center text-[10px] font-semibold leading-tight">
          {label}
        </span>
      </span>
    </>
  )
}

const pillItemClass =
  "relative flex h-14 w-full touch-manipulation select-none items-center justify-center rounded-3xl px-0.5"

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

  // "More" lights up when the current page is not one of the shortcuts
  const onShortcut = shortcuts.some((i) => isActivePath(pathname, i.path))
  const groups = groupsFor(role)

  // Short names on the bar, full names everywhere else
  const barLabel = (key: string) =>
    t(`nav.short.${key}`, { defaultValue: t(`nav.${key}`) })

  return (
    <>
      <nav
        className="fixed inset-x-3 z-40 md:hidden"
        style={{ bottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
      >
        <ul className="flex items-center gap-1 rounded-full border border-white/70 bg-white/70 p-1.5 shadow-[0_8px_30px_rgba(0,0,0,0.12)] backdrop-blur-2xl">
          {shortcuts.map((item) => (
            <li key={item.key} className="min-w-0 flex-1">
              <Link
                to={item.path}
                aria-label={t(`nav.${item.key}`)}
                className={pillItemClass}
              >
                <PillContent
                  active={isActivePath(pathname, item.path)}
                  Icon={item.icon}
                  label={barLabel(item.key)}
                  itemKey={item.key}
                />
              </Link>
            </li>
          ))}
          <li className="min-w-0 flex-1">
            <button
              type="button"
              aria-label={t("app.more")}
              onClick={() => setMoreOpen(true)}
              className={pillItemClass}
            >
              <PillContent
                active={!onShortcut}
                Icon={Grip}
                label={t("app.more")}
              />
            </button>
          </li>
        </ul>
      </nav>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent
          side="bottom"
          aria-describedby={undefined}
          className="max-h-[88svh] gap-0 overflow-y-auto rounded-t-3xl bg-[#fffaf2] p-0"
        >
          <div className="mx-auto mt-3 h-1.5 w-10 rounded-full bg-neutral-300" />

          <SheetHeader className="flex-row items-center gap-3 px-4 pb-4 pt-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-red-50 text-lg font-semibold text-red-600">
              {session.user.name.trim().charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0 text-left">
              <SheetTitle className="truncate">{session.user.name}</SheetTitle>
              <div className="text-xs text-neutral-500">{t(`roles.${role}`)}</div>
            </div>
          </SheetHeader>

          <div className="space-y-6 px-4 pb-6">
            {groups.map(({ group, items }) => (
              <section key={group}>
                <h3 className="pb-3 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                  {t(`nav.groups.${group}`)}
                </h3>
                <div className="grid grid-cols-4 items-start gap-x-2 gap-y-4">
                  {items.map((item) => {
                    const Icon = item.icon
                    const active = isActivePath(pathname, item.path)
                    const dim = isDim(item, role)
                    return (
                      <Link
                        key={item.key}
                        to={item.path}
                        onClick={() => setMoreOpen(false)}
                        className="flex touch-manipulation select-none flex-col items-center gap-1.5 text-center"
                      >
                        <span
                          className={cn(
                            "relative flex size-14 items-center justify-center rounded-2xl",
                            active
                              ? "bg-red-600 text-white shadow-md shadow-red-600/30"
                              : dim
                                ? "bg-white text-neutral-400 ring-1 ring-black/5"
                                : "bg-red-50 text-red-600"
                          )}
                        >
                          <Icon className="size-6" />
                          <Badge itemKey={item.key} />
                        </span>
                        <span
                          className={cn(
                            "w-full break-words text-[11px] font-medium leading-tight",
                            dim ? "text-neutral-400" : "text-neutral-700"
                          )}
                        >
                          {t(`nav.${item.key}`)}
                        </span>
                      </Link>
                    )
                  })}
                </div>
              </section>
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