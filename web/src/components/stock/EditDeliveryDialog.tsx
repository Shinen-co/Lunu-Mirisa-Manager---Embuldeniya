import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Plus, X } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Pills } from "@/components/team/TeamDialogs"
import { centsToText, parseRs, rs, todayColombo } from "@/components/team/team-utils"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui-kit/dialog"
import { MoneyInput } from "@/components/ui-kit/money-input"
import {
  ApiError,
  editPurchase,
  type Purchase,
  type StockItem,
  type StockUnit,
  type Supplier,
} from "@/lib/api"
import { restockErrorText } from "@/lib/error-text"

// Stock is kept in grams, millilitres and pieces. People type kg and litres.
const UNIT_CHOICES: Record<StockUnit, { label: string; factor: number }[]> = {
  g: [
    { label: "kg", factor: 1000 },
    { label: "g", factor: 1 },
  ],
  ml: [
    { label: "L", factor: 1000 },
    { label: "ml", factor: 1 },
  ],
  pcs: [{ label: "pcs", factor: 1 }],
}

type Line = { key: string; itemId: string; qty: string; unitLabel: string; cost: string }

function startLine(itemId: string, unit: StockUnit, qty: number, costCents: number): Line {
  const choices = UNIT_CHOICES[unit]
  const big = choices.length > 1 && qty >= choices[0].factor
  const choice = big ? choices[0] : choices[choices.length - 1]
  return {
    key: crypto.randomUUID(),
    itemId,
    qty: String(qty / choice.factor),
    unitLabel: choice.label,
    cost: centsToText(costCents),
  }
}

function toBase(text: string, factor: number): number | null {
  const v = Number(text.replace(/,/g, ""))
  if (!Number.isFinite(v) || v <= 0) return null
  const base = Math.round(v * factor)
  return base >= 1 ? base : null
}

export function EditDeliveryDialog({
  token,
  purchase,
  suppliers,
  items,
  onClose,
}: {
  token: string
  purchase: Purchase
  suppliers: Supplier[]
  items: StockItem[]
  onClose: () => void
}) {
  const { t } = useTranslation()
  const qc = useQueryClient()

  const unitOf = (itemId: string): StockUnit =>
    items.find((i) => i.id === itemId)?.unit ??
    purchase.lines.find((l) => l.itemId === itemId)?.unit ??
    "pcs"

  // Every active item, plus any item already on this delivery that was switched off since
  const options = items.map((i) => ({ id: i.id, name: i.name }))
  for (const l of purchase.lines) {
    if (!options.some((o) => o.id === l.itemId)) options.push({ id: l.itemId, name: l.name })
  }
  options.sort((a, b) => a.name.localeCompare(b.name))

  const [date, setDate] = useState(purchase.purchasedOn)
  const [supplierId, setSupplierId] = useState(purchase.supplierId ?? "")
  const [invoice, setInvoice] = useState(purchase.invoiceNo ?? "")
  const [paid, setPaid] = useState<"yes" | "no">(purchase.paid ? "yes" : "no")
  const [note, setNote] = useState(purchase.note ?? "")
  const [lines, setLines] = useState<Line[]>(
    purchase.lines.map((l) => startLine(l.itemId, unitOf(l.itemId), l.qty, l.costCents))
  )
  const [error, setError] = useState("")

  const parsed = lines.map((l) => {
    const factor = UNIT_CHOICES[unitOf(l.itemId)].find((c) => c.label === l.unitLabel)?.factor ?? 1
    const qty = l.itemId ? toBase(l.qty, factor) : null
    const costCents = l.cost.trim() === "" ? null : parseRs(l.cost)
    return { itemId: l.itemId, qty, costCents }
  })
  const allValid = parsed.every((p) => p.itemId !== "" && p.qty !== null && p.costCents !== null)
  const duplicate = new Set(lines.map((l) => l.itemId)).size !== lines.length
  const total = parsed.reduce((sum, p) => sum + (p.costCents ?? 0), 0)

  const setLine = (key: string, patch: Partial<Line>) =>
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  const save = useMutation({
    mutationFn: () =>
      editPurchase(token, purchase.id, {
        purchasedOn: date,
        supplierId: supplierId || null,
        invoiceNo: invoice.trim() || null,
        paid: paid === "yes",
        note: note.trim() || null,
        lines: parsed.map((p) => ({
          itemId: p.itemId,
          qty: p.qty ?? 0,
          costCents: p.costCents ?? 0,
        })),
      }),
    onSuccess: async () => {
      await Promise.all(
        ["restock", "stock", "expenses", "money"].map((k) => qc.invalidateQueries({ queryKey: [k] }))
      )
      onClose()
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === "already_used") {
        setError(
          t("restock.editUsed", {
            defaultValue:
              "Some of this stock was already sold, wasted or counted, so the items and amounts can no longer change. You can still change the date, supplier, invoice number, note and paid status.",
          })
        )
      } else {
        setError(restockErrorText(t, err))
      }
    },
  })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("restock.editDelivery", { defaultValue: "Edit delivery" })}</DialogTitle>
        </DialogHeader>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            setError("")
            if (allValid && !duplicate) save.mutate()
          }}
          className="space-y-4"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="ed-date">{t("ex.date", { defaultValue: "Date" })}</Label>
              <Input
                id="ed-date"
                type="date"
                max={todayColombo()}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ed-supplier">{t("restock.colSupplier")}</Label>
              <select
                id="ed-supplier"
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">{t("ex.noSupplier", { defaultValue: "No supplier" })}</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <Label>{t("restock.colItems")}</Label>
            <div className="space-y-2.5">
              {lines.map((l) => {
                const unit = unitOf(l.itemId)
                const choices = UNIT_CHOICES[unit]
                return (
                  <div
                    key={l.key}
                    className="space-y-2.5 rounded-2xl border border-black/10 bg-neutral-50/60 p-3"
                  >
                    <div className="flex items-center gap-2">
                      <select
                        value={l.itemId}
                        onChange={(e) => {
                          const next = e.target.value
                          setLine(l.key, {
                            itemId: next,
                            unitLabel: UNIT_CHOICES[unitOf(next)][0].label,
                          })
                        }}
                        className="h-10 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm"
                      >
                        <option value="">
                          {t("ex.chooseItem", { defaultValue: "Choose an item" })}
                        </option>
                        {options.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name}
                          </option>
                        ))}
                      </select>
                      {lines.length > 1 && (
                        <button
                          type="button"
                          aria-label={t("ex.removeLine", { defaultValue: "Remove this item" })}
                          onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}
                          className="grid size-9 shrink-0 place-items-center rounded-full bg-white text-neutral-500 ring-1 ring-black/10 hover:text-red-600"
                        >
                          <X className="size-4" />
                        </button>
                      )}
                    </div>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label className="text-xs text-neutral-500">
                          {t("ex.howMuch", { defaultValue: "How much arrived" })}
                        </Label>
                        <div className="flex items-center gap-2">
                          <Input
                            inputMode="decimal"
                            value={l.qty}
                            className="min-w-0 flex-1"
                            onChange={(e) => setLine(l.key, { qty: e.target.value })}
                          />
                          {choices.length > 1 ? (
                            <Pills<string>
                              value={l.unitLabel}
                              onChange={(v) => setLine(l.key, { unitLabel: v })}
                              options={choices.map((c) => ({ value: c.label, label: c.label }))}
                            />
                          ) : (
                            <span className="text-sm text-neutral-500">{choices[0].label}</span>
                          )}
                        </div>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-neutral-500">
                          {t("ex.totalCost", { defaultValue: "Total cost (Rs)" })}
                        </Label>
                        <MoneyInput
                          value={l.cost}
                          onValueChange={(v) => setLine(l.key, { cost: v })}
                        />
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
            <Button
              type="button"
              variant="outline"
              className="h-10 rounded-full"
              onClick={() =>
                setLines((all) => [
                  ...all,
                  { key: crypto.randomUUID(), itemId: "", qty: "", unitLabel: "", cost: "" },
                ])
              }
            >
              <Plus className="size-4" />
              {t("ex.addItem", { defaultValue: "Add another item" })}
            </Button>
            {duplicate && (
              <p className="text-sm text-red-600">
                {t("ex.dupItem", { defaultValue: "The same item is on the list twice." })}
              </p>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="ed-invoice">{t("ex.invoice", { defaultValue: "Invoice number" })}</Label>
              <Input
                id="ed-invoice"
                value={invoice}
                maxLength={40}
                autoComplete="off"
                onChange={(e) => setInvoice(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>{t("ex.paidQ", { defaultValue: "Have you paid it?" })}</Label>
              <Pills<"yes" | "no">
                value={paid}
                onChange={setPaid}
                options={[
                  { value: "yes", label: t("ex.paidNow", { defaultValue: "Paid already" }) },
                  { value: "no", label: t("ex.notPaidYet", { defaultValue: "Not paid yet" }) },
                ]}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="ed-note">{t("team.note")}</Label>
            <Input
              id="ed-note"
              value={note}
              maxLength={200}
              autoComplete="off"
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          <div className="flex items-center justify-between rounded-xl bg-neutral-50 px-4 py-3">
            <span className="text-sm text-neutral-600">
              {t("ex.deliveryTotal", { defaultValue: "Delivery total" })}
            </span>
            <span className="text-lg font-semibold tabular-nums">{rs(total)}</span>
          </div>
          <p className="text-xs text-neutral-500">
            {t("restock.editHint", {
              defaultValue:
                "Items and amounts can change only while none of this stock has been sold or used. The date, supplier and notes can always change.",
            })}
          </p>

          {error && <p className="text-sm text-red-600">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("team.cancel")}
            </Button>
            <Button
              type="submit"
              disabled={!allValid || duplicate || save.isPending}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {t("ex.saveChanges", { defaultValue: "Save changes" })}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}