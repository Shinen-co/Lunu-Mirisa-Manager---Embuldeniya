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
import { logWaste, type StockItem, type WasteReason } from "@/lib/api"
import { wastageErrorText } from "@/lib/error-text"
import { countValueDelta } from "@/lib/ledger-math"
import { formatRs } from "@/lib/money"
import { formatQty } from "@/lib/units"
import { cn } from "@/lib/utils"

export const REASONS: WasteReason[] = [
  "dropped",
  "spoiled",
  "kitchen_error",
  "returned",
  "other",
]

export function WasteDialog({
  token,
  items,
  onClose,
}: {
  token: string
  items: StockItem[] // active ingredients
  onClose: () => void
}) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  // Made once per dialog, so a double tap can never log the same waste twice
  const [entryId] = useState(() => crypto.randomUUID())
  const [itemId, setItemId] = useState("")
  const [qty, setQty] = useState<{ base: number | null; valid: boolean }>({
    base: null,
    valid: true,
  })
  const [reason, setReason] = useState<WasteReason>("dropped")
  const [note, setNote] = useState("")
  const [error, setError] = useState("")

  const item = items.find((i) => i.id === itemId)
  const base = qty.base ?? 0
  const enough = item ? base <= item.qty : true
  const costCents =
    item && base > 0 && enough
      ? -countValueDelta(item.qty, item.valueCents, item.qty - base, 0)
      : 0
  const canSave = !!item && qty.valid && base > 0 && enough

  const save = useMutation({
    mutationFn: () =>
      logWaste(token, {
        id: entryId,
        itemId,
        qty: base,
        reason,
        note: note.trim() || undefined,
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["stock"] })
      await qc.invalidateQueries({ queryKey: ["wastage"] })
      onClose()
    },
    onError: async (err) => {
      setError(wastageErrorText(t, err))
      await qc.invalidateQueries({ queryKey: ["stock"] })
    },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    setError("")
    save.mutate()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[92svh] overflow-y-auto sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>{t("wastage.log")}</DialogTitle>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-5">
          <div className="space-y-2">
            <select
              aria-label={t("restock.ingredient")}
              value={itemId}
              onChange={(e) => {
                setItemId(e.target.value)
                setQty({ base: null, valid: true })
              }}
              className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm"
            >
              <option value="">{t("restock.chooseItem")}</option>
              {items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} ({formatQty(i.qty, i.unit)})
                </option>
              ))}
            </select>
          </div>

          {item && (
            <div className="space-y-2">
              <Label htmlFor="waste-qty">{t("wastage.howMuch")}</Label>
              <QtyInput
                key={item.id}
                id="waste-qty"
                unit={item.unit}
                initialBase={null}
                onChange={(b, valid) => setQty({ base: b, valid })}
              />
              {!enough && (
                <p className="text-sm text-red-600">
                  {t("wastage.errors.not_enough_stock")} ({formatQty(item.qty, item.unit)})
                </p>
              )}
            </div>
          )}

          <div className="space-y-2">
            <Label>{t("wastage.reason")}</Label>
            <div className="flex flex-wrap gap-2">
              {REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setReason(r)}
                  className={cn(
                    "touch-manipulation select-none rounded-full px-4 py-2 text-sm font-medium",
                    r === reason
                      ? "bg-red-600 text-white"
                      : "bg-white text-neutral-700 ring-1 ring-black/10"
                  )}
                >
                  {t(`wastage.reasons.${r}`)}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="waste-note">{t("stock.note")}</Label>
            <Input
              id="waste-note"
              value={note}
              maxLength={200}
              autoComplete="off"
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          {canSave && (
            <p className="rounded-2xl bg-amber-50 p-4 text-sm font-medium text-amber-900">
              {t("wastage.costPreview", { value: formatRs(costCents) })}
            </p>
          )}

          {error && <p className="text-sm text-red-600">{error}</p>}

          <DialogFooter>
            <Button type="submit" className="w-full" disabled={!canSave || save.isPending}>
              {t("wastage.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}