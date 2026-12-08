import { MapPin } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { BRANCHES } from "@/lib/branch"

type Props = { onSelect: (id: string) => void }

export default function BranchPicker({ onSelect }: Props) {
  const { t } = useTranslation()

  return (
    <div className="w-full max-w-sm space-y-4">
      <h2 className="text-xl font-semibold">{t("branch.title")}</h2>
      <div className="space-y-2">
        {BRANCHES.map((b) => (
          <Button
            key={b.id}
            variant="outline"
            className="h-14 w-full justify-start gap-3 text-base"
            onClick={() => onSelect(b.id)}
          >
            <MapPin className="size-5" />
            {t(b.labelKey)}
          </Button>
        ))}
      </div>
    </div>
  )
}