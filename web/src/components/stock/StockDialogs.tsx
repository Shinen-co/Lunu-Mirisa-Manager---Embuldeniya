import { useState, type FormEvent } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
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
import {
  ApiError,
  countStockItem,
  createStockItem,
  updateStockItem,
  type StockItem,
  type StockUnit,
  type Supplier,
} from "@/lib/api"
import { restockErrorText } from "@/lib/error-text"
import { costFromUnitPrice, countValueDelta } from "@/lib/ledger-math"
import { formatRs, parseMoney } from "@/lib/money"
import { formatQty } from "@/lib/units"
import { cn } from "@/lib/utils"

type Qty = { base: number | null; valid: boolean }

// After a change: refresh everything about stock, then close the dialog
function useDone(onClose: () => void) {
  const qc = useQueryClient()
  return async () => {
    await qc.invalidateQueries({ queryKey: ["stock"] })
    onClose()
  }
}

const UNIT_CHOICES: { unit: StockUnit; key: string }[] = [
  { unit: "g", key: "unitWeight" },
  { unit: "ml", key: "unitLiquid" },
  { unit: "pcs", key: "unitPieces" },
]

// ---------- New ingredient, or its settings ----------

export function StockItemDialog({
  token,
  item,
  suppliers,
  onClose,
}: {
  token: string
  item: StockItem | null // null = adding a new ingredient
  suppliers: Supplier[] // active suppliers
  onClose: () => void
}) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const done = useDone(onClose)
  const [name, setName] = useState(item?.name ?? "")
  const [unit, setUnit] = useState<StockUnit>(item?.unit ?? "g")
  const [have, setHave] = useState<Qty>({ base: null, valid: true })
  const [priceText, setPriceText] = useState("")
  const [limit, setLimit] = useState<Qty>({ base: item?.reorderLevel ?? 0, valid: true })
  const [supplierId, setSupplierId] = useState(item?.supplierId ?? "")
  const [error, setError] = useState("")

  const limitBase = limit.base ?? 0
  const hasStock = !item && have.valid && (have.base ?? 0) > 0
  const priceCents = parseMoney(priceText)
  const startOk = !item ? have.valid && (!hasStock || priceCents !== null) : true
  const per =
    unit === "g" ? t("stock.perKg") : unit === "ml" ? t("stock.perLitre") : t("stock.perPiece")

  const save = useMutation({
    mutationFn: async () => {
      if (!item) {
        const created = await createStockItem(token, {
          name: name.trim(),
          unit,
          reorderLevel: limitBase,
          supplierId: supplierId || null,
        })
        if (hasStock) {
          await countStockItem(token, created.id, {
            countedQty: have.base as number,
            expectedQty: 0,
            valueCents: costFromUnitPrice(priceCents as number, have.base as number, unit),
          })
        }
        return
      }
      const patch: Parameters<typeof updateStockItem>[2] = {}
      if (name.trim() !== item.name) patch.name = name.trim()
      if (limitBase !== item.reorderLevel) patch.reorderLevel = limitBase
      if ((supplierId || null) !== item.supplierId) patch.supplierId = supplierId || null
      if (Object.keys(patch).length === 0) return
      await updateStockItem(token, item.id, patch)
    },
    onSuccess: done,
    onError: async (err) => {
      setError(restockErrorText(t, err))
      await qc.invalidateQueries({ queryKey: ["stock"] })
    },
  })

  const toggleActive = useMutation({
    mutationFn: async () => {
      await updateStockItem(token, item!.id, { active: !item!.active })
    },
    onSuccess: done,
    onError: (err) => setError(restockErrorText(t, err)),
  })

  const canSave = name.trim().length > 0 && limit.valid && startOk && !save.isPending

  function chooseUnit(next: StockUnit) {
    setUnit(next)
    setHave({ base: null, valid: true })
    setLimit({ base: 0, valid: true })
  }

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
          <DialogTitle>{item ? item.name : t("stock.newTitle")}</DialogTitle>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="stock-name">{t("stock.name")}</Label>
            <Input
              id="stock-name"
              value={name}
              maxLength={60}
              autoComplete="off"
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          {!item && (
            <>
              <div className="space-y-2">
                <Label>{t("stock.measuredIn")}</Label>
                <div className="grid grid-cols-3 gap-2">
                  {UNIT_CHOICES.map((u) => (
                    <button
                      key={u.unit}
                      type="button"
                      onClick={() => chooseUnit(u.unit)}
                      className={cn(
                        "touch-manipulation select-none rounded-2xl px-2 py-3 text-sm font-semibold",
                        u.unit === unit
                          ? "bg-red-600 text-white"
                          : "bg-white text-neutral-700 ring-1 ring-black/10"
                      )}
                    >
                      {t(`stock.${u.key}`)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="stock-have">{t("stock.haveNow")}</Label>
                <QtyInput
                  key={`have-${unit}`}
                  id="stock-have"
                  unit={unit}
                  initialBase={null}
                  onChange={(base, valid) => setHave({ base, valid })}
                />
              </div>

              {hasStock && (
                <div className="space-y-2">
                  <Label htmlFor="stock-price">{t("stock.priceLabel", { per })}</Label>
                  <Input
                    id="stock-price"
                    inputMode="decimal"
                    autoComplete="off"
                    value={priceText}
                    onChange={(e) => setPriceText(e.target.value.replace(/[^\d.]/g, ""))}
                  />
                  <p className="text-xs text-neutral-500">{t("stock.priceHint")}</p>
                </div>
              )}
            </>
          )}

          <div className="space-y-2">
            <Label htmlFor="stock-limit">{t("stock.limitLabel")}</Label>
            <QtyInput
              key={`limit-${unit}`}
              id="stock-limit"
              unit={unit}
              initialBase={limit.base}
              onChange={(base, valid) => setLimit({ base, valid })}
            />
          </div>

          <div className="space-y-2">
            <Label>{t("stock.supplier")}</Label>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setSupplierId("")} className={chip(supplierId === "")}>
                {t("stock.none")}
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
            {suppliers.length === 0 && (
              <p className="text-xs text-neutral-500">{t("stock.noSuppliersHint")}</p>
            )}
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}

          <DialogFooter className="gap-2">
            {item && item.qty === 0 && (
              <Button
                type="button"
                variant="outline"
                disabled={toggleActive.isPending}
                onClick={() => {
                  setError("")
                  toggleActive.mutate()
                }}
              >
                {item.active ? t("stock.switchOff") : t("stock.switchOn")}
              </Button>
            )}
            <Button type="submit" disabled={!canSave}>
              {t("stock.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ---------- Fix amount: what is really on the shelf? ----------

export function FixAmountDialog({
  token,
  item,
  onClose,
}: {
  token: string
  item: StockItem // live: it refreshes if the stock changes meanwhile
  onClose: () => void
}) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const done = useDone(onClose)
  const [counted, setCounted] = useState<Qty>({ base: null, valid: true })
  const [priceText, setPriceText] = useState("")
  const [note, setNote] = useState("")
  const [error, setError] = useState("")

  const hasCount = counted.base !== null && counted.valid
  const countedBase = counted.base ?? 0
  const needsCost = hasCount && item.qty === 0 && countedBase > 0
  const priceCents = parseMoney(priceText)
  const costCents =
    needsCost && priceCents !== null
      ? costFromUnitPrice(priceCents, countedBase, item.unit)
      : 0
  const diff = hasCount ? countedBase - item.qty : 0
  const valueDelta = hasCount
    ? countValueDelta(item.qty, item.valueCents, countedBase, costCents)
    : 0
  const per =
    item.unit === "g"
      ? t("stock.perKg")
      : item.unit === "ml"
        ? t("stock.perLitre")
        : t("stock.perPiece")
  const canSave = hasCount && diff !== 0 && (!needsCost || priceCents !== null)

  const save = useMutation({
    mutationFn: async () => {
      await countStockItem(token, item.id, {
        countedQty: countedBase,
        expectedQty: item.qty,
        valueCents: needsCost ? costCents : undefined,
        note: note.trim() || undefined,
      })
    },
    onSuccess: done,
    onError: async (err) => {
      setError(restockErrorText(t, err))
      // The stock moved meanwhile: show the new number so they can try again
      if (err instanceof ApiError && err.code === "changed_meanwhile") {
        await qc.invalidateQueries({ queryKey: ["stock"] })
      }
    },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    setError("")
    save.mutate()
  }

  const sentence = !hasCount
    ? ""
    : diff === 0
      ? t("stock.sameAsSystem")
      : diff > 0
        ? t("stock.moreThan", {
            qty: formatQty(diff, item.unit),
            after: formatQty(countedBase, item.unit),
            value: formatRs(valueDelta),
          })
        : t("stock.lessThan", {
            qty: formatQty(-diff, item.unit),
            after: formatQty(countedBase, item.unit),
            value: formatRs(-valueDelta),
          })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[92svh] overflow-y-auto sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>
            {t("stock.fixAmount")}: {item.name}
          </DialogTitle>
          <p className="text-sm text-neutral-500">{t("stock.fixHint")}</p>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-5">
          <div className="rounded-2xl bg-neutral-100 p-4">
            <div className="text-sm text-neutral-500">{t("stock.systemSays")}</div>
            <div className="text-3xl font-semibold tracking-tight">
              {formatQty(item.qty, item.unit)}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="counted">{t("stock.askShelf")}</Label>
            <QtyInput
              id="counted"
              unit={item.unit}
              initialBase={null}
              onChange={(base, valid) => setCounted({ base, valid })}
            />
          </div>

          {needsCost && (
            <div className="space-y-2">
              <Label htmlFor="fix-price">{t("stock.priceLabel", { per })}</Label>
              <Input
                id="fix-price"
                inputMode="decimal"
                autoComplete="off"
                value={priceText}
                onChange={(e) => setPriceText(e.target.value.replace(/[^\d.]/g, ""))}
              />
            </div>
          )}

          {sentence && (!needsCost || priceCents !== null) && (
            <p
              className={cn(
                "rounded-2xl p-4 text-sm font-medium",
                diff === 0
                  ? "bg-neutral-100 text-neutral-700"
                  : diff < 0
                    ? "bg-red-50 text-red-800"
                    : "bg-emerald-50 text-emerald-900"
              )}
            >
              {sentence}
            </p>
          )}

          <div className="space-y-2">
            <Label htmlFor="fix-note">{t("stock.note")}</Label>
            <Input
              id="fix-note"
              value={note}
              maxLength={200}
              autoComplete="off"
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}

          <DialogFooter>
            <Button type="submit" className="w-full" disabled={!canSave || save.isPending}>
              {hasCount
                ? t("stock.updateTo", { qty: formatQty(countedBase, item.unit) })
                : t("stock.fixAmount")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}