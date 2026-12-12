import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ChevronLeft, ChevronRight, Plus, Truck } from "lucide-react"
import { useTranslation } from "react-i18next"
import { DeliveryDialog } from "@/components/stock/DeliveryDialog"
import { SupplierDialog } from "@/components/stock/SupplierDialog"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import {
  ApiError,
  cancelPurchase,
  getStock,
  listPurchases,
  listSuppliers,
  type Purchase,
  type Supplier,
} from "@/lib/api"
import { useAuth } from "@/lib/auth-context"
import { restockErrorText } from "@/lib/error-text"
import { formatRs } from "@/lib/money"
import { LOCALE, colomboMonth, monthLabel, shiftMonth } from "@/lib/months"
import { formatQty } from "@/lib/units"
import { cn } from "@/lib/utils"

type DialogState =
  | { kind: "delivery" }
  | { kind: "supplier"; supplier: Supplier | null }
  | { kind: "cancel"; purchase: Purchase }
  | null

function CancelDialog({
  token,
  purchase,
  onClose,
}: {
  token: string
  purchase: Purchase
  onClose: () => void
}) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [reason, setReason] = useState("")
  const [error, setError] = useState("")

  const cancel = useMutation({
    mutationFn: () => cancelPurchase(token, purchase.id, reason.trim() || undefined),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["stock"] })
      await qc.invalidateQueries({ queryKey: ["restock"] })
      onClose()
    },
    onError: (err) => setError(restockErrorText(t, err)),
  })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("restock.cancelTitle")}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-neutral-600">{t("restock.cancelText")}</p>
        <Input
          value={reason}
          maxLength={200}
          placeholder={t("restock.reason")}
          autoComplete="off"
          onChange={(e) => setReason(e.target.value)}
        />
        {error && <p className="text-sm text-red-600">{error}</p>}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {t("restock.keep")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={cancel.isPending}
            onClick={() => {
              setError("")
              cancel.mutate()
            }}
          >
            {t("restock.cancelDelivery")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default function RestockPage() {
  const { t, i18n } = useTranslation()
  const { session, logout } = useAuth()
  const token = session.token
  const locale = LOCALE[i18n.language] ?? "en-GB"
  const [month, setMonth] = useState(colomboMonth)
  const [dialog, setDialog] = useState<DialogState>(null)
  const [notice, setNotice] = useState("")

  const purchaseQuery = useQuery({
    queryKey: ["restock", "purchases", month],
    queryFn: () => listPurchases(token, month),
  })
  const supplierQuery = useQuery({
    queryKey: ["restock", "suppliers"],
    queryFn: () => listSuppliers(token),
  })
  const stockQuery = useQuery({ queryKey: ["stock"], queryFn: () => getStock(token) })

  useEffect(() => {
    const err = purchaseQuery.error ?? supplierQuery.error
    if (err instanceof ApiError && err.status === 401) logout()
  }, [purchaseQuery.error, supplierQuery.error, logout])

  const suppliers = supplierQuery.data ?? []
  const activeSuppliers = suppliers.filter((s) => s.active)
  const activeItems = (stockQuery.data?.items ?? []).filter((i) => i.active)
  const unitOf = new Map(activeItems.map((i) => [i.id, i.unit]))
  const data = purchaseQuery.data
  const close = () => setDialog(null)

  const days = useMemo(() => {
    const map = new Map<string, Purchase[]>()
    for (const p of data?.purchases ?? []) {
      map.set(p.purchasedOn, [...(map.get(p.purchasedOn) ?? []), p])
    }
    return [...map.entries()]
  }, [data])

  const dayLabel = (d: string) =>
    new Date(`${d}T00:00:00Z`).toLocaleDateString(locale, {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    })

  const stat = (label: string, value: string, tone?: string) => (
    <div>
      <div className={cn("text-2xl font-semibold tracking-tight", tone)}>{value}</div>
      <div className="text-xs text-neutral-500">{label}</div>
    </div>
  )

  const summary = data && (
    <div className="grid grid-cols-2 gap-4 rounded-3xl border border-white/80 bg-white/90 p-5 shadow-[0_2px_20px_rgba(0,0,0,0.05)]">
      <div className="col-span-2">{stat(t("restock.spent"), formatRs(data.summary.spentCents))}</div>
      {stat(t("restock.deliveries"), String(data.summary.count))}
      {data.summary.unpaidCents > 0 &&
        stat(t("restock.notPaid"), formatRs(data.summary.unpaidCents), "text-amber-600")}
    </div>
  )

  return (
    <div className="w-full space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">{t("nav.restock")}</h1>
        <Button
          className="h-11 rounded-full bg-red-600 px-5 text-white shadow-md shadow-red-600/25 hover:bg-red-700"
          onClick={() => setDialog({ kind: "delivery" })}
        >
          <Plus className="size-4" />
          {t("restock.logDelivery")}
        </Button>
      </div>

      {notice && (
        <div className="flex items-start justify-between gap-3 rounded-2xl bg-sky-50 p-4 text-sm text-sky-900">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")} className="shrink-0 font-semibold">
            ×
          </button>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-5">
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              className="size-10 rounded-full"
              aria-label="‹"
              onClick={() => setMonth(shiftMonth(month, -1))}
            >
              <ChevronLeft className="size-5" />
            </Button>
            <span className="min-w-40 text-center text-lg font-semibold">
              {monthLabel(month, locale)}
            </span>
            <Button
              variant="outline"
              size="icon"
              className="size-10 rounded-full"
              aria-label="›"
              disabled={month >= colomboMonth()}
              onClick={() => setMonth(shiftMonth(month, 1))}
            >
              <ChevronRight className="size-5" />
            </Button>
          </div>

          <div className="xl:hidden">{summary}</div>

          {purchaseQuery.isPending && <p className="text-neutral-500">…</p>}
          {purchaseQuery.isError && (
            <div className="space-y-3">
              <p className="text-sm text-red-600">
                {t("stock.errors.generic")} ({purchaseQuery.error.message})
              </p>
              <Button variant="outline" onClick={() => purchaseQuery.refetch()}>
                {t("login.retry")}
              </Button>
            </div>
          )}

          {data && data.purchases.length === 0 && (
            <div className="flex flex-col items-center gap-2 rounded-3xl border border-dashed border-neutral-300 py-14 text-neutral-500">
              <Truck className="size-8 opacity-50" />
              {t("restock.noDeliveries")}
            </div>
          )}

          {days.map(([day, list]) => {
            const dayTotal = list
              .filter((p) => p.status === "active")
              .reduce((sum, p) => sum + p.totalCents, 0)
            return (
              <section key={day} className="space-y-3">
                <div className="flex items-baseline justify-between gap-3 px-1">
                  <h2 className="font-semibold">{dayLabel(day)}</h2>
                  <span className="text-sm text-neutral-500">{formatRs(dayTotal)}</span>
                </div>
                <ul className="grid grid-cols-1 items-start gap-4 min-[1100px]:grid-cols-2">
                  {list.map((p) => (
                    <li
                      key={p.id}
                      className={cn(
                        "rounded-3xl border border-white/80 bg-white p-5 shadow-[0_2px_20px_rgba(0,0,0,0.05)]",
                        p.status === "void" && "opacity-60"
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="truncate font-semibold">
                            {p.supplierName ?? t("restock.noSupplier")}
                          </div>
                          {p.invoiceNo && (
                            <div className="text-xs text-neutral-400">#{p.invoiceNo}</div>
                          )}
                        </div>
                        <span
                          className={cn(
                            "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                            p.status === "void"
                              ? "bg-neutral-200 text-neutral-700"
                              : p.paid
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-amber-100 text-amber-800"
                          )}
                        >
                          {p.status === "void"
                            ? t("restock.cancelled")
                            : p.paid
                              ? t("restock.paid")
                              : t("restock.unpaid")}
                        </span>
                      </div>

                      <ul className="mt-3 space-y-1.5 border-t border-dashed border-neutral-300 pt-3 text-sm tabular-nums">
                        {p.lines.map((l) => (
                          <li key={l.itemId} className="flex justify-between gap-3">
                            <span className="min-w-0 truncate">
                              {l.name} · {formatQty(l.qty, unitOf.get(l.itemId) ?? l.unit)}
                            </span>
                            <span className="shrink-0 text-neutral-500">{formatRs(l.costCents)}</span>
                          </li>
                        ))}
                      </ul>

                      <div className="mt-3 flex items-baseline justify-between gap-3 border-t border-dashed border-neutral-300 pt-3">
                        <span className="text-xs text-neutral-400">
                          {t("restock.by", { name: p.createdByName })}
                        </span>
                        <span
                          className={cn(
                            "text-lg font-semibold tabular-nums",
                            p.status === "void" && "line-through"
                          )}
                        >
                          {formatRs(p.totalCents)}
                        </span>
                      </div>

                      {p.status === "void" && p.voidReason && (
                        <p className="mt-2 text-xs italic text-neutral-500">{p.voidReason}</p>
                      )}
                      {p.status === "active" && (
                        <button
                          type="button"
                          onClick={() => setDialog({ kind: "cancel", purchase: p })}
                          className="mt-2 text-sm font-medium text-red-600"
                        >
                          {t("restock.cancelDelivery")}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
        </div>

        <aside className="space-y-5">
          <div className="hidden xl:block">{summary}</div>

          <div className="rounded-3xl border border-white/80 bg-white/90 p-5 shadow-[0_2px_20px_rgba(0,0,0,0.05)]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-semibold">{t("restock.suppliersTitle")}</h2>
                <p className="text-xs text-neutral-500">{t("restock.suppliersHint")}</p>
              </div>
              <Button
                variant="outline"
                size="icon"
                className="size-9 shrink-0 rounded-full"
                aria-label={t("restock.addSupplier")}
                onClick={() => setDialog({ kind: "supplier", supplier: null })}
              >
                <Plus className="size-4" />
              </Button>
            </div>

            {supplierQuery.isSuccess && suppliers.length === 0 && (
              <p className="mt-3 text-sm text-neutral-500">{t("restock.noSuppliers")}</p>
            )}

            <ul className="mt-3 divide-y divide-black/5">
              {suppliers.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => setDialog({ kind: "supplier", supplier: s })}
                    className={cn(
                      "flex w-full items-center justify-between gap-3 py-2.5 text-left",
                      !s.active && "opacity-50"
                    )}
                  >
                    <span className="min-w-0 truncate font-medium">{s.name}</span>
                    <span className="shrink-0 text-xs text-neutral-400">
                      {s.phone ? `+${s.phone}` : "-"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>

      {dialog?.kind === "delivery" && (
        <DeliveryDialog
          token={token}
          suppliers={activeSuppliers}
          items={activeItems}
          onClose={close}
          onSaved={(limits) =>
            setNotice(
              limits
                .map((l) =>
                  t("restock.limitSet", {
                    name: l.name,
                    qty: formatQty(l.reorderLevel, unitOf.get(l.itemId) ?? "pcs"),
                  })
                )
                .join(" ")
            )
          }
        />
      )}
      {dialog?.kind === "supplier" && (
        <SupplierDialog
          key={dialog.supplier?.id ?? "new"}
          token={token}
          supplier={dialog.supplier}
          onClose={close}
        />
      )}
      {dialog?.kind === "cancel" && (
        <CancelDialog token={token} purchase={dialog.purchase} onClose={close} />
      )}
    </div>
  )
}