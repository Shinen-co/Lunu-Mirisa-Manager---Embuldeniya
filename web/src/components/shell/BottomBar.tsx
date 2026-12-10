import { useState, type ElementType } from "react"
import { Link, useRouterState } from "@tanstack/react-router"
import { motion } from "framer-motion"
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
import {
  BOTTOM_BAR,
  groupsFor,
  isDim,
  navFor,
  type NavGroup,
  type NavItem,
} from "@/lib/nav"
import { cn } from "@/lib/utils"

// Small red numbers on menu items (e.g. waiting reservations). Filled in later.
const BADGES: Record<string, number> = {}

function Badge({ itemKey }: { itemKey?: string }) {
  const count = itemKey ? (BADGES[itemKey] ?? 0) : 0
  if (count <= 0) return null
  return (
    <span className="absolute -right-2 -top-2 flex min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold leading-4 text-white ring-2 ring-white">
      {count}
    </span>
  )
}

// What goes inside one pill item: the sliding highlight, icon and (when active) label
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
          style={{ borderRadius: 9999 }}
          transition={{ type: "spring", stiffness: 420, damping: 34 }}
          className="absolute inset-0 bg-red-600 shadow-md shadow-red-600/30"
        />
      )}
      <span
        className={cn(
          "relative flex items-center gap-2",
          active ? "text-white" : "text-neutral-500"
        )}
      >
        <span className="relative">
          <Icon className="size-6" />
          <Badge itemKey={itemKey} />
        </span>
        {active && (
          <motion.span
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="truncate text-sm font-semibold"
          >
            {label}
          </motion.span>
        )}
      </span>
    </>
  )
}

const pillItemClass =
  "relative flex h-12 w-full touch-manipulation select-none items-center justify-center rounded-full px-2"

export default function BottomBar() {
  const { t } = useTranslation()
  const { session, logout } = useAuth()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const role = session.user.role
  const [moreOpen, setMoreOpen] = useState(false)
  const [picked, setPicked] = useState<NavGroup | null>(null)

  const allowed = navFor(role)
  const shortcuts = BOTTOM_BAR[role]
    .map((key) => allowed.find((i) => i.key === key))
    .filter((i): i is NavItem => Boolean(i))

  // "More" lights up when the current page is not one of the shortcuts
  const onShortcut = shortcuts.some((i) => i.path === pathname)

  const groups = groupsFor(role)
  const currentGroup = groups.find((g) =>
    g.items.some((i) => i.path === pathname)
  )?.group
  const shownGroup = picked ?? currentGroup ?? groups[0]?.group
  const shownItems = groups.find((g) => g.group === shownGroup)?.items ?? []

  function handleOpenChange(open: boolean) {
    setMoreOpen(open)
    if (!open) setPicked(null)
  }

  return (
    <>
      <nav
        className="fixed inset-x-3 z-40 md:hidden"
        style={{ bottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
      >
        <ul className="flex items-center gap-1 rounded-full border border-white/70 bg-white/70 p-1.5 shadow-[0_8px_30px_rgba(0,0,0,0.12)] backdrop-blur-2xl">
          {shortcuts.map((item) => {
            const active = pathname === item.path
            return (
              <motion.li
                layout
                key={item.key}
                className={cn("min-w-0", active ? "flex-[2.4]" : "flex-1")}
              >
                <Link
                  to={item.path}
                  aria-label={t(`nav.${item.key}`)}
                  className={pillItemClass}
                >
                  <PillContent
                    active={active}
                    Icon={item.icon}
                    label={t(`nav.${item.key}`)}
                    itemKey={item.key}
                  />
                </Link>
              </motion.li>
            )
          })}
          <motion.li
            layout
            className={cn("min-w-0", !onShortcut ? "flex-[2.4]" : "flex-1")}
          >
            <button
              type="button"
              aria-label={t("app.more")}
              onClick={() => setMoreOpen(true)}
              className={pillItemClass}
            >
              <PillContent
                active={!onShortcut}
                Icon={Menu}
                label={t("app.more")}
              />
            </button>
          </motion.li>
        </ul>
      </nav>

      <Sheet open={moreOpen} onOpenChange={handleOpenChange}>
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

          <div className="space-y-4 px-4 pb-6">
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
              {groups.map(({ group }) => (
                <button
                  key={group}
                  type="button"
                  onClick={() => setPicked(group)}
                  className={cn(
                    "shrink-0 touch-manipulation select-none rounded-full px-4 py-2 text-sm font-medium",
                    group === shownGroup
                      ? "bg-neutral-900 text-white"
                      : "bg-white text-neutral-600 ring-1 ring-black/10"
                  )}
                >
                  {t(`nav.groups.${group}`)}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2">
              {shownItems.map((item) => {
                const Icon = item.icon
                const active = pathname === item.path
                const dim = isDim(item, role)
                return (
                  <Link
                    key={item.key}
                    to={item.path}
                    onClick={() => handleOpenChange(false)}
                    className={cn(
                      "flex h-24 touch-manipulation select-none flex-col items-center justify-center gap-2 rounded-2xl border px-1 text-center text-xs font-medium",
                      active
                        ? "border-red-300 bg-red-50 text-red-700"
                        : "border-black/5 bg-white/80",
                      !active && (dim ? "text-neutral-400" : "text-neutral-700")
                    )}
                  >
                    <span className="relative">
                      <Icon className="size-7" />
                      <Badge itemKey={item.key} />
                    </span>
                    {t(`nav.${item.key}`)}
                  </Link>
                )
              })}
            </div>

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