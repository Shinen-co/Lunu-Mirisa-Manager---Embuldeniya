import { motion } from "framer-motion"
import { Wifi, WifiOff } from "lucide-react"
import { useTranslation } from "react-i18next"
import { useClock } from "@/hooks/useClock"
import { useOnline } from "@/hooks/useOnline"

const LOCALES: Record<string, string> = {
  en: "en-GB",
  si: "si-LK",
  ta: "ta-LK",
}

export default function BrandPanel() {
  const { t, i18n } = useTranslation()
  const now = useClock()
  const online = useOnline()
  const locale = LOCALES[i18n.language] ?? "en-GB"

  return (
    <div className="relative flex h-full min-h-[320px] flex-col justify-between overflow-hidden bg-black p-6 text-white md:p-10">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(220,38,38,0.28),transparent_55%),radial-gradient(circle_at_80%_90%,rgba(34,197,94,0.18),transparent_50%)]" />

      <div className="relative flex justify-end">
        <div
          className={
            "flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium " +
            (online
              ? "bg-green-500/15 text-green-400"
              : "bg-red-500/15 text-red-400")
          }
        >
          {online ? <Wifi className="size-4" /> : <WifiOff className="size-4" />}
          {online ? t("status.online") : t("status.offline")}
        </div>
      </div>

      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6 }}
        className="relative flex flex-col items-center text-center"
      >
        <img
          src="/lunu-logo.jpg"
          alt="Lunu Mirisa"
          className="w-44 rounded-full md:w-60"
        />
        <h1 className="mt-4 text-2xl font-semibold tracking-wide md:text-3xl">
          {t("brand.branch")}
        </h1>
        <p className="mt-2 text-base text-white/80">{t("brand.tagline")}</p>
      </motion.div>

      <div className="relative text-center">
        <div className="text-4xl font-light tabular-nums md:text-5xl">
          {now.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}
        </div>
        <div className="mt-1 text-sm text-white/60">
          {now.toLocaleDateString(locale, {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
          })}
        </div>
      </div>
    </div>
  )
}