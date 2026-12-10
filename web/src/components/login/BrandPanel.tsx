import { motion } from "framer-motion"
import { MapPin } from "lucide-react"
import { useTranslation } from "react-i18next"
import { useClock } from "@/hooks/useClock"

// The restaurant name stays the same in every language
const BRAND_NAME = "Lunu Mirisa™"

const LOCALES: Record<string, string> = {
  en: "en-GB",
  si: "si-LK",
  ta: "ta-LK",
}

type Props = { compact?: boolean }

export default function BrandPanel({ compact = false }: Props) {
  const { t, i18n } = useTranslation()
  const now = useClock()
  const locale = LOCALES[i18n.language] ?? "en-GB"

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
      className="flex flex-col items-center text-center"
    >
      <img
        src={`${import.meta.env.BASE_URL}lunu-logo.jpg`}
        alt="Lunu Mirisa"
        className={
          "rounded-full shadow-xl ring-4 ring-white/70 transition-all duration-300 " +
          (compact ? "w-16 sm:w-24" : "w-28 sm:w-36 md:w-40")
        }
      />
      <h1
        className={
          "font-semibold tracking-wide text-neutral-900 " +
          (compact ? "mt-2 text-xl" : "mt-3 text-3xl md:text-4xl")
        }
      >
        {BRAND_NAME}
      </h1>
      <p className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-neutral-600">
        <MapPin className="size-4" />
        {t("brand.branch")}
      </p>
      <p
        className={
          "text-neutral-700 " +
          (compact ? "hidden text-sm sm:block" : "mt-1 text-base")
        }
      >
        {t("brand.tagline")}
      </p>
      <div className="mt-2 text-sm tabular-nums text-neutral-500">
        {now.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}
        <span className="hidden sm:inline">
          {" · "}
          {now.toLocaleDateString(locale, {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
          })}
        </span>
      </div>
    </motion.div>
  )
}