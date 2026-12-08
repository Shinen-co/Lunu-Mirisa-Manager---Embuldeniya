import { motion } from "framer-motion"
import { Bike, Briefcase, Crown, Receipt, type LucideIcon } from "lucide-react"
import { useTranslation } from "react-i18next"
import type { Staff } from "@/data/mockStaff"
import type { Role } from "@/lib/roles"

const icons: Record<Role, LucideIcon> = {
  owner: Crown,
  manager: Briefcase,
  cashier: Receipt,
  delivery: Bike,
}

type Props = {
  staff: Staff[]
  onSelect: (s: Staff) => void
}

export default function RoleGrid({ staff, onSelect }: Props) {
  const { t } = useTranslation()

  return (
    <div className="w-full space-y-5">
      <h2 className="text-center text-xl font-semibold sm:text-2xl">
        {t("login.whoIs")}
      </h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {staff.map((s, i) => {
          const Icon = icons[s.role]
          return (
            <motion.button
              key={s.id}
              type="button"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.06 }}
              whileHover={{ y: -4 }}
              whileTap={{ scale: 0.97 }}
              onClick={() => onSelect(s)}
              className="group flex min-h-36 touch-manipulation flex-col items-center justify-center gap-3 rounded-2xl border border-black/5 bg-white/80 p-4 text-center shadow-sm transition-shadow hover:shadow-lg"
            >
              <span className="flex size-14 items-center justify-center rounded-2xl bg-red-50 text-red-600 transition-colors group-hover:bg-red-600 group-hover:text-white">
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