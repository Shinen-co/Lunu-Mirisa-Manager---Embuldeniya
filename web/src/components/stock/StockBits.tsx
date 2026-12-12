import { useTranslation } from "react-i18next"
import type { StockItem, StockStatus } from "@/lib/api"
import { cn } from "@/lib/utils"

const CHIP: Record<StockStatus, string> = {
  ok: "bg-emerald-100 text-emerald-800",
  soon: "bg-sky-100 text-sky-800",
  low: "bg-amber-100 text-amber-800",
  finished: "bg-red-100 text-red-700",
}

const BAR: Record<StockStatus, string> = {
  ok: "bg-emerald-500",
  soon: "bg-sky-500",
  low: "bg-amber-500",
  finished: "bg-red-500",
}

export function StatusChip({ status }: { status: StockStatus }) {
  const { t } = useTranslation()
  return (
    <span
      className={cn(
        "inline-block shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold",
        CHIP[status]
      )}
    >
      {status === "soon" ? t("stock.soon") : t(`stock.status.${status}`)}
    </span>
  )
}

// The bar fills toward "bring up to" (or 3x the limit); the tick marks the warning limit
export function LevelBar({ item }: { item: StockItem }) {
  const max = Math.max(item.orderUpTo ?? 0, item.reorderLevel * 3, item.qty, 1)
  const pct = Math.min(100, (item.qty / max) * 100)
  const limitPct = (item.reorderLevel / max) * 100
  return (
    <div className="relative h-2 rounded-full bg-neutral-100">
      <div
        className={cn("h-full rounded-full", BAR[item.status])}
        style={{ width: `${pct}%` }}
      />
      {item.reorderLevel > 0 && (
        <span
          className="absolute -top-0.5 h-3 w-0.5 rounded bg-neutral-400"
          style={{ left: `${limitPct}%` }}
        />
      )}
    </div>
  )
}