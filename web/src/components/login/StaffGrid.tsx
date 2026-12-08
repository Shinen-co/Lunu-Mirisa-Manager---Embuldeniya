import { motion } from "framer-motion"
import { useTranslation } from "react-i18next"
import type { Staff } from "@/data/mockStaff"

type Props = {
  staff: Staff[]
  onSelect: (s: Staff) => void
}

export default function StaffGrid({ staff, onSelect }: Props) {
  const { t } = useTranslation()

  return (
    <div className="w-full max-w-md space-y-4">
      <h2 className="text-xl font-semibold">{t("login.whoIs")}</h2>
      <div className="grid grid-cols-2 gap-3">
        {staff.map((s, i) => (
          <motion.button
            key={s.id}
            type="button"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.05 }}
            whileTap={{ scale: 0.97 }}
            onClick={() => onSelect(s)}
            className="flex flex-col items-center gap-2 rounded-xl border bg-card p-4 text-center shadow-sm transition hover:border-red-500 hover:shadow-md"
          >
            <span className="flex size-14 items-center justify-center rounded-full bg-red-600 text-xl font-semibold text-white">
              {s.name.charAt(0)}
            </span>
            <span className="font-medium">{s.name}</span>
            <span className="text-xs text-muted-foreground">
              {t(`roles.${s.role}`)}
            </span>
          </motion.button>
        ))}
      </div>
    </div>
  )
}