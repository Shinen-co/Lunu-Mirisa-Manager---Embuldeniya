import { useState, type FormEvent } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Plus, X } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui-kit/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { QtyInput } from "@/components/stock/QtyInput"
import { createPurchase, type StockItem, type Supplier } from "@/lib/api"
import { restockErrorText } from "@/lib/error-text"
import { formatRs, parseMoney } from "@/lib/money"
import { avgCostText } from "@/lib/units"
import { cn } from "@/lib/utils"

type Line = {
  key: string
  itemId: string
  qty: { base: number | null; valid: boolean }
  costText: string
}

let lineCounter = 0
const newLine = (itemId = ""): Line => ({
  key: `line-${++lineCounter}`,
  itemId,
  qty: { base: null, valid: true },
  costText: "",
})

// Today's date in Sri Lanka, as YYYY-MM-DD
const colomboToday = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Colombo" })

export function DeliveryDialog({
  token,
  suppliers,
  items,
  presetItemId,
  onClose,
  onSaved,
}: {
  token: string
  suppliers: Supplier[] // active suppliers
  items: StockItem[] // active ingredients
  presetItemId?: string
  onClose: () => void
  onSaved: (limitsSet: { itemId: string; name: string; reorderLevel: number }[]) => void
}) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const byId = new Map(items.map((i) => [i.id, i]))
  const preset = presetItemId ? byId.get(presetItemId) : undefined

  // Made once per dialog, so a double tap or a retry can never save the delivery twice
  const [purchaseId] = useState(() => crypto.randomUUID())
  const today = colomboToday()
  const [date, setDate] = useState(today)
  const [supplierId, setSupplierId] = useState(preset?.supplierId ?? "")
  const [invoiceNo, setInvoiceNo] = useState("")
  const [paid, setPaid] = useState(true)
  const [showMore, setShowMore] = useState(false)
  const [lines, setLines] = useState<Line[]>([newLine(preset?.id ?? "")])
  const [error, setError] = useState("")

  const patchLine = (key: string, patch: Partial<Line>) =>
    setLines(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  const costs = lines.map((l) => parseMoney(l.costText))
  const linesOk = lines.every(
    (l, i) => l.itemId && l.qty.valid && (l.qty.base ?? 0) > 0 && costs[i] !== null
  )
  const total = costs.reduce<number>((sum, c) => sum + (c ?? 0), 0)

  const save = useMutation({
    mutationFn: () =>
      createPurchase(token, {
        id: purchaseId,
        purchasedOn: date,
        supplierId: supplierId || undefined,
        invoiceNo: invoiceNo.trim() || undefined,
        paid,
        lines: lines.map((l, i) => ({
          itemId: l.itemId,
          qty: l.qty.base as number,
          costCents: costs[i] as number,
        })),
      }),
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: ["stock"] })
      await qc.invalidateQueries({ queryKey: ["restock"] })
      onSaved(res.warningLimitsSet ?? [])
      onClose()
    },
    onError: (err) => setError(restockErrorText(t, err)),
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    setError("")
    save.mutate()
  }

  const chip = (active: boolean) =>
    cn(
      "touch-manipulation select-none rounded-full px-4 py-2 text-sm font-medium",
      active ? "bg-red-600 text-white" : "bg-white text-neutral-700 ring-1 ring-black/10"
    )

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[92svh] overflow-y-auto sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>{t("restock.newDelivery")}</DialogTitle>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-5">
          <div className="space-y-3">
            {lines.map((l, i) => {
              const item = byId.get(l.itemId)
              const takenElsewhere = new Set(
                lines.filter((x) => x.key !== l.key).map((x) => x.itemId)
              )
              return (
                <div key={l.key} className="space-y-3 rounded-2xl bg-neutral-50 p-3">
                  <div className="flex items-center gap-2">
                    <select
                      aria-label={t("restock.ingredient")}
                      value={l.itemId}
                      onChange={(e) =>
                        patchLine(l.key, {
                          itemId: e.target.value,
                          qty: { base: null, valid: true },
                        })
                      }
                      className="h-10 min-w-0 flex-1 rounded-md border border-input bg-white px-3 text-sm"
                    >
                      <option value="">{t("restock.chooseItem")}</option>
                      {items.map((it) => (
                        <option key={it.id} value={it.id} disabled={takenElsewhere.has(it.id)}>
                          {it.name}
                        </option>
                      ))}
                    </select>
                    {lines.length > 1 && (
                      <button
                        type="button"
                        aria-label={t("menu.removeSize")}
                        onClick={() => setLines(lines.filter((x) => x.key !== l.key))}
                        className="shrink-0 rounded-full p-2 text-neutral-400 hover:bg-white hover:text-neutral-700"
                      >
                        <X className="size-4" />
                      </button>
                    )}
                  </div>

                  {item && (
                    <>
                      <div className="space-y-1">
                        <Label>{t("restock.qty")}</Label>
                        <QtyInput
                          key={item.id}
                          id={`qty-${l.key}`}
                          unit={item.unit}
                          initialBase={l.qty.base}
                          onChange={(base, valid) => patchLine(l.key, { qty: { base, valid } })}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`cost-${l.key}`}>{t("restock.lineCost")}</Label>
                        <Input
                          id={`cost-${l.key}`}
                          inputMode="decimal"
                          autoComplete="off"
                          value={l.costText}
                          onChange={(e) =>
                            patchLine(l.key, {
                              costText: e.target.value.replace(/[^\d.]/g, ""),
                            })
                          }
                        />
                        {costs[i] !== null && (l.qty.base ?? 0) > 0 && (
                          <p className="text-xs text-neutral-500">
                            {avgCostText(costs[i] as number, l.qty.base as number, item.unit)}
                          </p>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )
            })}

            {lines.length < items.length && lines.length < 30 && (
              <button
                type="button"
                onClick={() => setLines([...lines, newLine()])}
                className="flex touch-manipulation select-none items-center gap-1.5 text-sm font-medium text-red-600"
              >
                <Plus className="size-4" />
                {t("stock.oneMore")}
              </button>
            )}
          </div>

          <div className="space-y-2">
            <Label>{t("restock.supplier")}</Label>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setSupplierId("")} className={chip(supplierId === "")}>
                {t("restock.noSupplier")}
              </button>
              {suppliers.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSupplierId(s.id)}
                  className={chip(supplierId === s.id)}
                >
                  {s.name}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowMore(!showMore)}
            className="text-sm font-medium text-neutral-500 underline-offset-4 hover:underline"
          >
            {showMore ? t("stock.lessDetails") : t("stock.moreDetails")}
          </button>

          {showMore && (
            <div className="space-y-4 rounded-2xl bg-neutral-50 p-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="del-date">{t("restock.date")}</Label>
                  <Input
                    id="del-date"
                    type="date"
                    value={date}
                    max={today}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="del-invoice">{t("restock.invoice")}</Label>
                  <Input
                    id="del-invoice"
                    value={invoiceNo}
                    maxLength={40}
                    autoComplete="off"
                    onChange={(e) => setInvoiceNo(e.target.value)}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label>{t("restock.payment")}</Label>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setPaid(true)} className={chip(paid)}>
                    {t("restock.payNow")}
                  </button>
                  <button type="button" onClick={() => setPaid(false)} className={chip(!paid)}>
                    {t("restock.payLater")}
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="flex items-baseline justify-between rounded-2xl bg-neutral-100 p-4">
            <span className="text-sm text-neutral-500">{t("restock.total")}</span>
            <span className="text-2xl font-semibold tracking-tight">{formatRs(total)}</span>
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}

          <DialogFooter>
            <Button type="submit" className="w-full" disabled={!linesOk || save.isPending}>
              {t("restock.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}