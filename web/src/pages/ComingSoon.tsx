import { Hammer } from "lucide-react"
import { useTranslation } from "react-i18next"

export default function ComingSoon({ itemKey }: { itemKey: string }) {
  const { t } = useTranslation()
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-center">
      <span className="flex size-16 items-center justify-center rounded-2xl bg-red-50 text-red-600">
        <Hammer className="size-8" />
      </span>
      <h1 className="text-2xl font-semibold">{t(`nav.${itemKey}`)}</h1>
      <p className="text-neutral-500">{t("app.soon")}</p>
    </div>
  )
}