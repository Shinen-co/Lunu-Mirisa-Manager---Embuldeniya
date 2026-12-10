import { motion } from "framer-motion"
import {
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
import type { Role } from "@/lib/roles"

const icons: Record<Role, LucideIcon> = {
  owner: Crown,
  manager: Briefcase,
    cashier: Receipt,
  waiter: ConciergeBell,
  kitchen: CookingPot,
  delivery: Bike,
}

type Props = {
  staff: ApiStaff[]
  onSelect: (s: ApiStaff) => void
}

export default function RoleGrid({ staff, onSelect }: Props) {
  const { t } = useTranslation()

  return (
    <div className="w-full space-y-5">
      <h2 className="text-center text-xl font-semibold sm:text-2xl">
        {t("login.whoIs")}
      </h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {staff.map((s, i) => {
          const Icon = icons[s.role]
          return (
            <motion.button
              key={s.id}
              type="button"
              disabled={s.locked}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.06 }}
              whileHover={s.locked ? undefined : { y: -4 }}
              whileTap={s.locked ? undefined : { scale: 0.97 }}
              onClick={() => onSelect(s)}
              className="group relative flex min-h-36 touch-manipulation flex-col items-center justify-center gap-3 rounded-2xl border border-black/5 bg-white/80 p-4 text-center shadow-sm transition-shadow hover:shadow-lg disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:shadow-sm"
            >
              {s.locked && (
                <Lock className="absolute right-3 top-3 size-4 text-red-600" />
              )}
              <span className="flex size-14 items-center justify-center rounded-2xl bg-red-50 text-red-600 transition-colors group-hover:bg-red-600 group-hover:text-white group-disabled:group-hover:bg-red-50 group-disabled:group-hover:text-red-600">
                <Icon className="size-7" />
              </span>
              <span className="font-semibold">{t(`roles.${s.role}`)}</span>
              {s.name.toLowerCase() !== s.role && (
                <span className="text-xs text-neutral-500">{s.name}</span>
              )}
            </motion.button>
          )
        })}
      </div>
    </div>
  )
}