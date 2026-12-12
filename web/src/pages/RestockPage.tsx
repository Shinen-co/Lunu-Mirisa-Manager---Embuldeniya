import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ChevronLeft, ChevronRight, Plus, Truck } from "lucide-react"
import { useTranslation } from "react-i18next"
import { DeliveryDialog } from "@/components/stock/DeliveryDialog"
import { SupplierDialog } from "@/components/stock/SupplierDialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui-kit/dialog"
import { EmptyState, PageHeader, Surface } from "@/components/ui-kit/page"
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
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("restock.cancelTitle")}</DialogTitle>
          <p className="text-sm text-neutral-600">{t("restock.cancelText")}</p>
        </DialogHeader>
        <Input
          value={reason}
          maxLength={200}
          placeholder={t("restock.reason")}
          autoComplete="off"
          onChange={(e) => setReason(e.target.value)}
        />
        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
        <DialogFooter>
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
          <Button type="button" variant="outline" onClick={onClose}>
            {t("restock.keep")}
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
  const [openId, setOpenId] = useState<string | null>(null)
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
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    })

  return (
    <div className="w-full space-y-4">
      <PageHeader
        title={t("nav.restock")}
        actions={
          <Button
            className="h-10 rounded-full bg-red-600 px-3.5 text-white hover:bg-red-700 sm:px-5"
            aria-label={t("restock.logDelivery")}
            onClick={() => setDialog({ kind: "delivery" })}
          >
            <Plus className="size-4" />
            <span className="hidden sm:inline">{t("restock.logDelivery")}</span>
          </Button>
        }
      />

      {notice && (
        <div className="flex items-start justify-between gap-3 rounded-2xl bg-sky-50 p-4 text-sm text-sky-900">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")} className="shrink-0 font-semibold">
            ×
          </button>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="min-w-0 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="icon"
                className="size-9 rounded-full"
                aria-label="‹"
                onClick={() => setMonth(shiftMonth(month, -1))}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <span className="min-w-36 text-center font-semibold">{monthLabel(month, locale)}</span>
              <Button
                variant="outline"
                size="icon"
                className="size-9 rounded-full"
                aria-label="›"
                disabled={month >= colomboMonth()}
                onClick={() => setMonth(shiftMonth(month, 1))}
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>

          {data && (
            <Surface className="grid grid-cols-3 divide-x divide-black/5 py-3">
              <div className="px-4">
                <div className="text-lg font-semibold tabular-nums sm:text-xl">
                  {formatRs(data.summary.spentCents)}
                </div>
                <div className="text-xs text-neutral-500">{t("restock.spent")}</div>
              </div>
              <div className="px-4">
                <div className="text-lg font-semibold tabular-nums sm:text-xl">{data.summary.count}</div>
                <div className="text-xs text-neutral-500">{t("restock.deliveries")}</div>
              </div>
              <div className="px-4">
                <div
                  className={cn(
                    "text-lg font-semibold tabular-nums sm:text-xl",
                    data.summary.unpaidCents > 0 && "text-amber-600"
                  )}
                >
                  {formatRs(data.summary.unpaidCents)}
                </div>
                <div className="text-xs text-neutral-500">{t("restock.notPaid")}</div>
              </div>
            </Surface>
          )}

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
            <EmptyState icon={<Truck className="size-7 opacity-50" />}>
              {t("restock.noDeliveries")}
            </EmptyState>
          )}

          {days.map(([day, list]) => {
            const dayTotal = list
              .filter((p) => p.status === "active")
              .reduce((sum, p) => sum + p.totalCents, 0)
            return (
              <section key={day} className="space-y-2">
                <div className="flex items-baseline justify-between gap-3 px-1">
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                    {dayLabel(day)}
                  </h2>
                  <span className="text-xs text-neutral-400 tabular-nums">{formatRs(dayTotal)}</span>
                </div>
                <ul className="grid grid-cols-1 gap-2 min-[1100px]:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
                  {list.map((p) => {
                    const open = openId === p.id
                    const names = p.lines
                      .slice(0, 2)
                      .map((l) => `${l.name} ${formatQty(l.qty, unitOf.get(l.itemId) ?? l.unit)}`)
                      .join(" · ")
                    return (
                      <li key={p.id}>
                        <Surface className={cn(p.status === "void" && "opacity-60")}>
                          <button
                            type="button"
                            onClick={() => setOpenId(open ? null : p.id)}
                            className="flex w-full touch-manipulation items-center gap-3 px-4 py-3 text-left"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-semibold">
                                {p.supplierName ?? t("restock.noSupplier")}
                              </div>
                              <div className="truncate text-xs text-neutral-500">
                                {names}
                                {p.lines.length > 2 ? ` · ${t("restock.more", { n: p.lines.length - 2 })}` : ""}
                              </div>
                            </div>
                            <div className="text-right">
                              <div
                                className={cn(
                                  "font-semibold tabular-nums",
                                  p.status === "void" && "line-through"
                                )}
                              >
                                {formatRs(p.totalCents)}
                              </div>
                              <span
                                className={cn(
                                  "inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold",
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
                          </button>

                          {open && (
                            <div className="space-y-2 border-t border-dashed border-neutral-300 px-4 py-3 text-sm">
                              <ul className="space-y-1.5 tabular-nums">
                                {p.lines.map((l) => (
                                  <li key={l.itemId} className="flex justify-between gap-3">
                                    <span className="min-w-0 truncate">
                                      {l.name} · {formatQty(l.qty, unitOf.get(l.itemId) ?? l.unit)}
                                    </span>
                                    <span className="shrink-0 text-neutral-500">{formatRs(l.costCents)}</span>
                                  </li>
                                ))}
                              </ul>
                              <div className="flex items-center justify-between gap-3 pt-1 text-xs text-neutral-400">
                                <span>
                                  {p.invoiceNo ? `#${p.invoiceNo} · ` : ""}
                                  {t("restock.by", { name: p.createdByName })}
                                </span>
                                {p.status === "active" && (
                                  <button
                                    type="button"
                                    onClick={() => setDialog({ kind: "cancel", purchase: p })}
                                    className="text-sm font-medium text-red-600"
                                  >
                                    {t("restock.cancelDelivery")}
                                  </button>
                                )}
                              </div>
                              {p.status === "void" && p.voidReason && (
                                <p className="text-xs italic text-neutral-500">{p.voidReason}</p>
                              )}
                            </div>
                          )}
                        </Surface>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )
          })}
        </div>

        <aside>
          <Surface className="p-4">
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

            <ul className="mt-2 divide-y divide-black/5">
              {suppliers.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => setDialog({ kind: "supplier", supplier: s })}
                    className={cn(
                      "flex w-full items-center justify-between gap-3 py-3 text-left",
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
          </Surface>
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