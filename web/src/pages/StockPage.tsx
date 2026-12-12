import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery } from "@tanstack/react-query"
import { ClipboardList, Plus, Settings, ShieldCheck } from "lucide-react"
import { useTranslation } from "react-i18next"
import { DeliveryDialog } from "@/components/stock/DeliveryDialog"
import { OrderListDialog } from "@/components/stock/OrderListDialog"
import { StockDetailDialog } from "@/components/stock/StockDetailDialog"
import { FixAmountDialog, StockItemDialog } from "@/components/stock/StockDialogs"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui-kit/dialog"
import { EmptyState, PageHeader, SearchField, Surface } from "@/components/ui-kit/page"
import {
  ApiError,
  getOrderList,
  getPausedDishes,
  getStock,
  getStockCheck,
  listSuppliers,
  type StockItem,
  type StockStatus,
} from "@/lib/api"
import { useAuth } from "@/lib/auth-context"
import { formatRs } from "@/lib/money"
import { avgCostText, formatQty } from "@/lib/units"
import { cn } from "@/lib/utils"

type Filter = "all" | "finished" | "low" | "soon"
type Sub =
  | { kind: "new" }
  | { kind: "fix" | "edit" | "delivery"; id: string }
  | { kind: "order" }
  | null

const RANK = { finished: 0, low: 1, soon: 2, ok: 3 } as const
const TEXT: Record<StockStatus, string> = {
  ok: "text-emerald-600",
  soon: "text-sky-600",
  low: "text-amber-600",
  finished: "text-red-600",
}
// Wide screens show a table; phones and tablets show two-line rows
const COLS = "lg:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_6.5rem_8rem_16rem]"

export default function StockPage() {
  const { t } = useTranslation()
  const { session, logout } = useAuth()
  const token = session.token
  const [filter, setFilter] = useState<Filter>("all")
  const [search, setSearch] = useState("")
  const [detailId, setDetailId] = useState<string | null>(null)
  const [sub, setSub] = useState<Sub>(null)
  const [pausedOpen, setPausedOpen] = useState(false)
  const [notice, setNotice] = useState("")

  const query = useQuery({ queryKey: ["stock"], queryFn: () => getStock(token) })
  const orderQuery = useQuery({
    queryKey: ["stock", "order-list"],
    queryFn: () => getOrderList(token),
  })
  const pausedQuery = useQuery({
    queryKey: ["stock", "paused"],
    queryFn: () => getPausedDishes(token),
  })
  const supplierQuery = useQuery({
    queryKey: ["restock", "suppliers"],
    queryFn: () => listSuppliers(token),
  })
  const check = useMutation({ mutationFn: () => getStockCheck(token) })

  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 401) logout()
  }, [query.error, logout])

  const items = useMemo(() => query.data?.items ?? [], [query.data])
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items])
  const orderById = useMemo(
    () => new Map((orderQuery.data?.items ?? []).map((o) => [o.id, o])),
    [orderQuery.data]
  )
  const suppliers = useMemo(() => supplierQuery.data ?? [], [supplierQuery.data])
  const supplierById = useMemo(() => new Map(suppliers.map((s) => [s.id, s])), [suppliers])
  const activeSuppliers = suppliers.filter((s) => s.active)
  const activeItems = items.filter((i) => i.active)
  const toOrder = (orderQuery.data?.items ?? []).filter((o) => o.suggestedQty > 0).length
  const paused = pausedQuery.data ?? []

  const statusOf = (i: StockItem): StockStatus => orderById.get(i.id)?.status ?? i.status
  const count = (s: StockStatus) => activeItems.filter((i) => statusOf(i) === s).length

  const q = search.trim().toLowerCase()
  const matches = (i: StockItem) => !q || i.name.toLowerCase().includes(q)
  const visible = activeItems
    .filter((i) => matches(i) && (filter === "all" || statusOf(i) === filter))
    .sort((a, b) => RANK[statusOf(a)] - RANK[statusOf(b)] || a.name.localeCompare(b.name))
  const inactive = filter === "all" ? items.filter((i) => !i.active && matches(i)) : []

  const filterLabel: Record<Exclude<Filter, "all">, string> = {
    finished: t("stock.cardFinished"),
    low: t("stock.cardLow"),
    soon: t("stock.cardSoon"),
  }

  const card = (
    key: Exclude<Filter, "all"> | "paused",
    label: string,
    value: number,
    accent: string
  ) => {
    const selected = key !== "paused" && filter === key
    return (
      <button
        key={key}
        type="button"
        onClick={() => {
          if (key === "paused") setPausedOpen(true)
          else setFilter(filter === key ? "all" : key)
        }}
        className={cn(
          "relative touch-manipulation select-none overflow-hidden rounded-2xl border border-black/[0.06] bg-white px-4 pb-3.5 pt-4 text-left shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition",
          selected && "ring-2 ring-neutral-900"
        )}
      >
        <span className={cn("absolute inset-x-0 top-0 h-1", accent)} />
        <span className="block text-xs font-medium text-neutral-500">{label}</span>
        <span
          className={cn(
            "mt-1 block text-3xl font-semibold tabular-nums tracking-tight",
            value === 0 && "text-neutral-300"
          )}
        >
          {value}
        </span>
      </button>
    )
  }

  const renderRow = (i: StockItem) => {
    const status = statusOf(i)
    const order = orderById.get(i.id)
    const sup = i.supplierId ? supplierById.get(i.supplierId) : undefined
    const orderQty = order && order.suggestedQty > 0 ? formatQty(order.suggestedQty, i.unit) : null
    return (
      <li
        key={i.id}
        className={cn(
          "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-4 py-3 sm:px-5 lg:gap-4",
          COLS,
          !i.active && "opacity-60"
        )}
      >
        <button
          type="button"
          onClick={() => setDetailId(i.id)}
          className="min-w-0 touch-manipulation select-none text-left"
        >
          <span className="block truncate font-semibold">{i.name}</span>
          <span className="block truncate text-xs text-neutral-400">
            {i.active && (
              <span className={cn("font-bold uppercase tracking-wide lg:hidden", TEXT[status])}>
                {t(`stock.s.${status}`)} ·{" "}
              </span>
            )}
            {sup?.name ?? t("stock.noSupplier")} · {avgCostText(i.valueCents, i.qty, i.unit)}
          </span>
        </button>

        <div className="text-right lg:text-left">
          <div className="font-semibold tabular-nums">{formatQty(i.qty, i.unit)}</div>
          {orderQty && (
            <div className="text-xs font-medium text-red-600 lg:hidden">
              {t("stock.orderQty", { qty: orderQty })}
            </div>
          )}
        </div>

        <div className={cn("hidden text-xs font-bold uppercase tracking-wide lg:block", TEXT[status])}>
          {i.active ? t(`stock.s.${status}`) : ""}
        </div>
        <div className="hidden text-sm font-semibold lg:block">
          {orderQty ? (
            <span className="text-red-600">{orderQty}</span>
          ) : (
            <span className="font-normal text-neutral-300">-</span>
          )}
        </div>

        <div className="hidden items-center justify-end gap-2 lg:flex">
          {i.active && (
            <>
              <Button
                className="h-9 rounded-full bg-red-600 px-4 text-sm text-white hover:bg-red-700"
                onClick={() => setSub({ kind: "delivery", id: i.id })}
              >
                {t("stock.delivery")}
              </Button>
              <Button
                variant="outline"
                className="h-9 rounded-full px-4 text-sm"
                onClick={() => setSub({ kind: "fix", id: i.id })}
              >
                {t("stock.fixAmount")}
              </Button>
            </>
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("stock.settings")}
            className="size-9 rounded-full"
            onClick={() => setSub({ kind: "edit", id: i.id })}
          >
            <Settings className="size-4" />
          </Button>
        </div>
      </li>
    )
  }

  const detailItem = detailId ? byId.get(detailId) : undefined
  const subItem = sub && "id" in sub ? byId.get(sub.id) : undefined

  return (
    <div className="w-full space-y-4">
      <PageHeader
        title={t("nav.stock")}
        subtitle={
          query.data ? `${t("stock.value")}: ${formatRs(query.data.totals.valueCents)}` : undefined
        }
        actions={
          <>
            <Button
              variant="outline"
              className="relative h-10 rounded-full px-3.5 sm:px-4"
              onClick={() => setSub({ kind: "order" })}
            >
              <ClipboardList className="size-4" />
              <span className="sm:hidden">{t("stock.orderListShort")}</span>
              <span className="hidden sm:inline">{t("stock.whatToOrder")}</span>
              {toOrder > 0 && (
                <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-red-600 px-1.5 text-[11px] font-bold leading-5 text-white">
                  {toOrder}
                </span>
              )}
            </Button>
            <Button
              className="h-10 rounded-full bg-red-600 px-3.5 text-white hover:bg-red-700 sm:px-5"
              aria-label={t("stock.add")}
              onClick={() => setSub({ kind: "new" })}
            >
              <Plus className="size-4" />
              <span className="hidden sm:inline">{t("stock.add")}</span>
            </Button>
          </>
        }
      />

      <p className="text-sm text-neutral-500">{t("stock.hint2")}</p>

      {notice && (
        <div className="flex items-start justify-between gap-3 rounded-2xl bg-sky-50 p-4 text-sm text-sky-900">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")} className="shrink-0 font-semibold">
            ×
          </button>
        </div>
      )}

      {query.isPending && <p className="text-neutral-500">…</p>}
      {query.isError && (
        <div className="space-y-3">
          <p className="text-sm text-red-600">
            {t("stock.errors.generic")} ({query.error.message})
          </p>
          <Button variant="outline" onClick={() => query.refetch()}>
            {t("login.retry")}
          </Button>
        </div>
      )}

      {query.isSuccess && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {card("finished", t("stock.cardFinished"), count("finished"), "bg-red-500")}
            {card("low", t("stock.cardLow"), count("low"), "bg-amber-400")}
            {card("soon", t("stock.cardSoon"), count("soon"), "bg-sky-500")}
            {card("paused", t("stock.cardPaused"), paused.length, "bg-indigo-500")}
          </div>

          <SearchField value={search} onChange={setSearch} placeholder={t("stock.search")} />

          {filter !== "all" && (
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-neutral-500">
                {t("stock.showing", { name: filterLabel[filter] })}
              </span>
              <button
                type="button"
                onClick={() => setFilter("all")}
                className="font-semibold text-red-600"
              >
                {t("stock.clearFilter")}
              </button>
            </div>
          )}

          {items.length === 0 && <EmptyState>{t("stock.empty")}</EmptyState>}
          {items.length > 0 && visible.length === 0 && inactive.length === 0 && (
            <EmptyState>{t("stock.nothingFound")}</EmptyState>
          )}

          {(visible.length > 0 || inactive.length > 0) && (
            <Surface className="overflow-hidden">
              <div
                className={cn(
                  "hidden gap-4 border-b border-black/5 bg-neutral-50 px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-neutral-400 lg:grid",
                  COLS
                )}
              >
                <span>{t("stock.colItem")}</span>
                <span>{t("stock.colStock")}</span>
                <span>{t("stock.colStatus")}</span>
                <span>{t("stock.colOrder")}</span>
                <span />
              </div>
              <ul className="divide-y divide-black/5">{visible.map(renderRow)}</ul>
              {inactive.length > 0 && (
                <>
                  <div className="border-t border-black/5 bg-neutral-50 px-5 py-2 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                    {t("stock.inactive")} ({inactive.length})
                  </div>
                  <ul className="divide-y divide-black/5">{inactive.map(renderRow)}</ul>
                </>
              )}
            </Surface>
          )}

          <div className="space-y-3 pt-1">
            <button
              type="button"
              onClick={() => check.mutate()}
              disabled={check.isPending}
              className="flex touch-manipulation select-none items-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-medium text-neutral-500 ring-1 ring-black/10"
            >
              <ShieldCheck className="size-4" />
              {t("stock.checkBooks")}
            </button>
            {check.data && (
              <div
                className={cn(
                  "rounded-2xl p-4 text-sm",
                  check.data.ok ? "bg-emerald-50 text-emerald-900" : "bg-red-50 text-red-800"
                )}
              >
                {check.data.ok ? (
                  t("stock.checkOk", {
                    items: check.data.items,
                    entries: check.data.movements,
                    value: formatRs(check.data.totalValueCents),
                  })
                ) : (
                  <>
                    <div className="font-semibold">{t("stock.checkBad")}</div>
                    <ul className="mt-1 list-disc pl-5">
                      {check.data.problems.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}
            {check.isError && <p className="text-sm text-red-600">{t("stock.errors.generic")}</p>}
          </div>
        </>
      )}

      {pausedOpen && (
        <Dialog open onOpenChange={(open) => !open && setPausedOpen(false)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{t("stock.pausedTitle")}</DialogTitle>
            </DialogHeader>
            <div className="pb-6">
              {paused.length === 0 ? (
                <p className="py-4 text-center text-sm text-neutral-500">{t("stock.pausedNone")}</p>
              ) : (
                <ul className="divide-y divide-black/5">
                  {paused.map((p) => (
                    <li key={p.name} className="py-3">
                      <div className="font-semibold">{p.name}</div>
                      <div className="text-sm text-red-600">
                        {t("stock.pausedOutOf", { missing: p.missing.join(", ") })}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}

      {detailItem && (
        <StockDetailDialog
          token={token}
          item={detailItem}
          supplierName={detailItem.supplierId ? supplierById.get(detailItem.supplierId)?.name : undefined}
          onClose={() => setDetailId(null)}
          onDelivery={() => {
            setDetailId(null)
            setSub({ kind: "delivery", id: detailItem.id })
          }}
          onFix={() => {
            setDetailId(null)
            setSub({ kind: "fix", id: detailItem.id })
          }}
          onEdit={() => {
            setDetailId(null)
            setSub({ kind: "edit", id: detailItem.id })
          }}
        />
      )}
      {sub?.kind === "new" && (
        <StockItemDialog token={token} item={null} suppliers={activeSuppliers} onClose={() => setSub(null)} />
      )}
      {sub?.kind === "edit" && subItem && (
        <StockItemDialog
          key={subItem.id}
          token={token}
          item={subItem}
          suppliers={activeSuppliers}
          onClose={() => setSub(null)}
        />
      )}
      {sub?.kind === "fix" && subItem && (
        <FixAmountDialog key={subItem.id} token={token} item={subItem} onClose={() => setSub(null)} />
      )}
      {sub?.kind === "order" && <OrderListDialog token={token} onClose={() => setSub(null)} />}
      {sub?.kind === "delivery" && subItem && (
        <DeliveryDialog
          token={token}
          suppliers={activeSuppliers}
          items={activeItems}
          presetItemId={subItem.id}
          onClose={() => setSub(null)}
          onSaved={(limits) =>
            setNotice(
              limits
                .map((l) =>
                  t("restock.limitSet", {
                    name: l.name,
                    qty: formatQty(l.reorderLevel, byId.get(l.itemId)?.unit ?? "pcs"),
                  })
                )
                .join(" ")
            )
          }
        />
      )}
    </div>
  )
}