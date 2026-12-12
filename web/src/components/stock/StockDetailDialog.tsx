import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { StatusChip } from "@/components/stock/StockBits"
import { getStockMovements, type StockItem } from "@/lib/api"
import { formatRs, formatRsSigned } from "@/lib/money"
import { avgCostText, formatDelta, formatQty } from "@/lib/units"
import { cn } from "@/lib/utils"

const LOCALE: Record<string, string> = { en: "en-GB", si: "si-LK", ta: "ta-LK" }

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-neutral-100 p-3">
      <div className="text-xs text-neutral-500">{label}</div>
      <div className="mt-0.5 text-base font-semibold leading-tight">{value}</div>
    </div>
  )
}

export function StockDetailDialog({
  token,
  item,
  onClose,
  onCount,
  onEdit,
}: {
  token: string
  item: StockItem
  onClose: () => void
  onCount: () => void
  onEdit: () => void
}) {
  const { t, i18n } = useTranslation()
  const query = useQuery({
    queryKey: ["stock", "movements", item.id],
    queryFn: () => getStockMovements(token, item.id),
  })

  const when = (ms: number) =>
    new Date(ms).toLocaleString(LOCALE[i18n.language] ?? "en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
    })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[92svh] overflow-y-auto sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-6">
            <span className="truncate">{item.name}</span>
            <StatusChip status={item.status} />
          </DialogTitle>
        </DialogHeader>

        <div className="grid grid-cols-3 gap-2">
          <Stat label={t("stock.onHand")} value={formatQty(item.qty, item.unit)} />
          <Stat label={t("stock.worth")} value={formatRs(item.valueCents)} />
          <Stat
            label={t("stock.avgCost")}
            value={avgCostText(item.valueCents, item.qty, item.unit)}
          />
        </div>

        <p className="text-sm text-neutral-500">
          {item.reorderLevel > 0
            ? t("stock.limit", { qty: formatQty(item.reorderLevel, item.unit) })
            : t("stock.noLimit")}
        </p>

        <div className="flex gap-2">
          <Button
            className="h-11 flex-1 rounded-full bg-red-600 text-white shadow-md shadow-red-600/25 hover:bg-red-700"
            onClick={onCount}
          >
            {t("stock.fixAmount")}
          </Button>
          <Button variant="outline" className="h-11 rounded-full" onClick={onEdit}>
            {t("stock.settings")}
          </Button>
        </div>

        <h3 className="pt-2 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
          {t("stock.history")}
        </h3>

        {query.isPending && <p className="text-neutral-500">…</p>}
        {query.data?.movements.length === 0 && (
          <p className="text-sm text-neutral-500">{t("stock.noHistory")}</p>
        )}

        <ul className="space-y-2">
          {query.data?.movements.map((m) => (
            <li
              key={m.id}
              className="rounded-2xl border border-black/5 bg-white p-3 text-sm"
            >
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-semibold">
                  {t(`stock.types.${m.type}`, { defaultValue: m.type })}
                </span>
                <span
                  className={cn(
                    "font-semibold",
                    m.qtyDelta < 0 ? "text-red-600" : "text-emerald-700"
                  )}
                >
                  {formatDelta(m.qtyDelta, item.unit)}
                </span>
              </div>
              <div className="mt-0.5 flex items-baseline justify-between gap-3 text-xs text-neutral-500">
                <span>
                  {when(m.createdAt)} · {m.actorName}
                </span>
                <span>{formatRsSigned(m.valueDelta)}</span>
              </div>
              <div className="mt-0.5 text-xs text-neutral-500">
                {t("stock.after")}: {formatQty(m.qtyAfter, item.unit)}
              </div>
              {m.note && <div className="mt-1 text-xs italic text-neutral-600">{m.note}</div>}
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}