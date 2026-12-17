import { useState } from "react"
import { motion } from "framer-motion"
import {
  ArrowLeft,
  Bike,
  Briefcase,
  ConciergeBell,
  CookingPot,
  Crown,
  Lock,
  Receipt,
  type LucideIcon,
} from "lucide-react"
import { useTranslation } from "react-i18next"
import type { ApiStaff } from "@/lib/api"
import { ROLES, type Role } from "@/lib/roles"

const icons: Record<Role, LucideIcon> = {
  owner: Crown,
  manager: Briefcase,
  cashier: Receipt,
  waiter: ConciergeBell,
  kitchen: CookingPot,
  delivery: Bike,
}
// Shared desk logins: one PIN for everyone on it, so no person's name is ever shown
const SHARED_ROLES: Role[] = ["cashier", "kitchen", "delivery"]
type Props = {

  staff: ApiStaff[]
  onSelect: (s: ApiStaff) => void
}

// Step 1: pick a role. A role with one person logs straight in to the PIN screen; a role
// with several people (for example the waiters) first shows a list of names to choose from.
export default function RoleGrid({ staff, onSelect }: Props) {
  const { t } = useTranslation()
  const [role, setRole] = useState<Role | null>(null)

  const byRole = ROLES.map((r) => ({ role: r, people: staff.filter((s) => s.role === r) })).filter(
    (g) => g.people.length > 0
  )

  // ---------- Step 2: choose your name ----------
  if (role) {
    const people = staff.filter((s) => s.role === role)
    const Icon = icons[role]
    return (
      <div className="w-full space-y-5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label={t("login.back")}
            onClick={() => setRole(null)}
            className="grid size-10 touch-manipulation place-items-center rounded-full bg-white/80 shadow-sm"
          >
            <ArrowLeft className="size-5" />
          </button>
          <span className="flex size-10 items-center justify-center rounded-xl bg-red-50 text-red-600">
            <Icon className="size-5" />
          </span>
          <div>
            <h2 className="text-lg font-semibold leading-tight">{t(`roles.${role}`)}</h2>
            <p className="text-sm text-neutral-500">
              {t("login.pickName", { defaultValue: "Choose your name" })}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          {people.map((s, i) => (
            <motion.button
              key={s.id}
              type="button"
              disabled={s.locked}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05 }}
              whileHover={s.locked ? undefined : { y: -4 }}
              whileTap={s.locked ? undefined : { scale: 0.97 }}
              onClick={() => onSelect(s)}
              className="group relative flex min-h-28 touch-manipulation flex-col items-center justify-center gap-2 rounded-2xl border border-black/5 bg-white/80 p-4 text-center shadow-sm transition-shadow hover:shadow-lg disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:shadow-sm"
            >
              {s.locked && <Lock className="absolute right-3 top-3 size-4 text-red-600" />}
              <span className="flex size-12 items-center justify-center rounded-full bg-red-50 text-lg font-bold uppercase text-red-600 transition-colors group-hover:bg-red-600 group-hover:text-white group-disabled:group-hover:bg-red-50 group-disabled:group-hover:text-red-600">
                {s.name.trim().charAt(0) || "?"}
              </span>
              <span className="break-words text-base font-semibold leading-tight">{s.name}</span>
            </motion.button>
          ))}
        </div>
      </div>
    )
  }

  // ---------- Step 1: choose a role ----------
  return (
    <div className="w-full space-y-5">
      <h2 className="text-center text-xl font-semibold sm:text-2xl">{t("login.whoIs")}</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {byRole.map(({ role: r, people }, i) => {
          const Icon = icons[r]
          const allLocked = people.every((p) => p.locked)
          const several = people.length > 1
          return (
            <motion.button
              key={r}
              type="button"
              disabled={allLocked}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.06 }}
              whileHover={allLocked ? undefined : { y: -4 }}
              whileTap={allLocked ? undefined : { scale: 0.97 }}
              onClick={() => (several ? setRole(r) : onSelect(people[0]))}
              className="group relative flex min-h-36 touch-manipulation flex-col items-center justify-center gap-3 rounded-2xl border border-black/5 bg-white/80 p-4 text-center shadow-sm transition-shadow hover:shadow-lg disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:shadow-sm"
            >
              {allLocked && <Lock className="absolute right-3 top-3 size-4 text-red-600" />}
              <span className="flex size-14 items-center justify-center rounded-2xl bg-red-50 text-red-600 transition-colors group-hover:bg-red-600 group-hover:text-white group-disabled:group-hover:bg-red-50 group-disabled:group-hover:text-red-600">
                <Icon className="size-7" />
              </span>
              <span className="font-semibold">{t(`roles.${r}`)}</span>
              {several ? (
                <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-600">
                  {t("login.people", { defaultValue: "{{n}} people", n: people.length })}
                </span>
              ) : (
                !SHARED_ROLES.includes(r) && people[0].name.toLowerCase() !== r && (
                  <span className="text-xs text-neutral-500">{people[0].name}</span>
                )
              )}
            </motion.button>
          )
        })}
      </div>
    </div>
  )
}
