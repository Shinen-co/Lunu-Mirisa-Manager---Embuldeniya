import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { StatusChip } from "@/components/stock/StockBits"
import { Button } from "@/components/ui/button"
import { Surface } from "@/components/ui-kit/page"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui-kit/dialog"
import { getStockMovements, type StockItem } from "@/lib/api"
import { formatRs, formatRsSigned } from "@/lib/money"
import { avgCostText, formatDelta, formatQty } from "@/lib/units"
import { cn } from "@/lib/utils"

const LOCALE: Record<string, string> = { en: "en-GB", si: "si-LK", ta: "ta-LK" }

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-neutral-50 px-3 py-2.5">
      <div className="text-[11px] text-neutral-500">{label}</div>
      <div className="mt-0.5 text-[15px] font-semibold leading-tight tabular-nums">{value}</div>
    </div>
  )
}

// What you get when you tap an ingredient: the numbers, the three actions and the history
export function StockDetailDialog({
  token,
  item,
  supplierName,
  onClose,
  onDelivery,
  onFix,
  onEdit,
}: {
  token: string
  item: StockItem
  supplierName?: string
  onClose: () => void
  onDelivery: () => void
  onFix: () => void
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
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            {item.name}
            {item.active && <StatusChip status={item.status} />}
          </DialogTitle>
          <p className="text-sm text-neutral-500">{supplierName ?? t("stock.noSupplier")}</p>
        </DialogHeader>

        <div className="space-y-4 pb-6">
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

          {item.active && (
            <Button
              className="h-12 w-full rounded-full bg-red-600 text-base text-white hover:bg-red-700"
              onClick={onDelivery}
            >
              {t("stock.delivery")}
            </Button>
          )}
          <div className="grid grid-cols-2 gap-2">
            {item.active && (
              <Button variant="outline" className="h-11 rounded-full" onClick={onFix}>
                {t("stock.fixAmount")}
              </Button>
            )}
            <Button
              variant="outline"
              className={cn("h-11 rounded-full", !item.active && "col-span-2")}
              onClick={onEdit}
            >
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
              <Surface key={m.id} className="px-3.5 py-2.5 text-sm">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-semibold">
                    {t(`stock.types.${m.type}`, { defaultValue: m.type })}
                  </span>
                  <span
                    className={cn(
                      "font-semibold tabular-nums",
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
                  <span className="tabular-nums">{formatRsSigned(m.valueDelta)}</span>
                </div>
                <div className="mt-0.5 text-xs text-neutral-500">
                  {t("stock.after")}: {formatQty(m.qtyAfter, item.unit)}
                </div>
                {m.note && <div className="mt-1 text-xs italic text-neutral-600">{m.note}</div>}
              </Surface>
            ))}
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  )
}