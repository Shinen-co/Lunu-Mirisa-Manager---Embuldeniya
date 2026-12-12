import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery } from "@tanstack/react-query"
import {
  Ban,
  Boxes,
  ClipboardList,
  Clock,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  TrendingDown,
  type LucideIcon,
} from "lucide-react"
import { useTranslation } from "react-i18next"
import { DeliveryDialog } from "@/components/stock/DeliveryDialog"
import { OrderListDialog } from "@/components/stock/OrderListDialog"
import { LevelBar, StatusChip } from "@/components/stock/StockBits"
import { StockDetailDialog } from "@/components/stock/StockDetailDialog"
import { FixAmountDialog, StockItemDialog } from "@/components/stock/StockDialogs"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  ApiError,
  getOrderList,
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
  | { kind: "fix" | "edit"; id: string }
  | { kind: "delivery"; itemId?: string }
  | { kind: "order" }
  | null

const RANK = { finished: 0, low: 1, soon: 2, ok: 3 } as const
const STRIP: Record<StockStatus, string> = {
  ok: "bg-emerald-400",
  soon: "bg-sky-400",
  low: "bg-amber-400",
  finished: "bg-red-500",
}
const COLUMNS = "xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1.3fr)_8rem_9rem_auto]"

export default function StockPage() {
  const { t } = useTranslation()
  const { session, logout } = useAuth()
  const token = session.token
  const [filter, setFilter] = useState<Filter>("all")
  const [search, setSearch] = useState("")
  const [detailId, setDetailId] = useState<string | null>(null)
  const [sub, setSub] = useState<Sub>(null)
  const [notice, setNotice] = useState("")

  const query = useQuery({ queryKey: ["stock"], queryFn: () => getStock(token) })
  const orderQuery = useQuery({
    queryKey: ["stock", "order-list"],
    queryFn: () => getOrderList(token),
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

  const statusOf = (i: StockItem): StockStatus => orderById.get(i.id)?.status ?? i.status
  const count = (s: StockStatus) => activeItems.filter((i) => statusOf(i) === s).length

  const q = search.trim().toLowerCase()
  const matches = (i: StockItem) => !q || i.name.toLowerCase().includes(q)
  const visible = activeItems
    .filter((i) => matches(i) && (filter === "all" || statusOf(i) === filter))
    .sort((a, b) => RANK[statusOf(a)] - RANK[statusOf(b)] || a.name.localeCompare(b.name))
  const inactive = filter === "all" ? items.filter((i) => !i.active && matches(i)) : []

  const tile = (
    key: Filter,
    label: string,
    Icon: LucideIcon,
    value: number,
    tone: string
  ) => (
    <button
      key={key}
      type="button"
      onClick={() => setFilter(filter === key && key !== "all" ? "all" : key)}
      className={cn(
        "flex touch-manipulation select-none items-center gap-3 rounded-3xl p-4 text-left transition",
        tone,
        value === 0 && key !== "all" && "opacity-60",
        filter === key && "ring-2 ring-red-500 ring-offset-2 ring-offset-[#fdf8f1]"
      )}
    >
      <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-white/70">
        <Icon className="size-5" />
      </span>
      <span>
        <span className="block text-3xl font-semibold leading-none tracking-tight">{value}</span>
        <span className="mt-1 block text-xs font-medium opacity-80">{label}</span>
      </span>
    </button>
  )

  const renderRow = (i: StockItem) => {
    const status = statusOf(i)
    const order = orderById.get(i.id)
    const sup = i.supplierId ? supplierById.get(i.supplierId) : undefined
    const hasOrder = !!order && order.suggestedQty > 0
    return (
      <li
        key={i.id}
        className={cn(
          "relative grid gap-3 px-5 py-4 xl:items-center xl:gap-6 xl:px-6",
          COLUMNS,
          !i.active && "opacity-60"
        )}
      >
        <span className={cn("absolute inset-y-3 left-0 w-1 rounded-r-full", STRIP[status])} />

        <div className="flex items-start justify-between gap-3">
          <button
            type="button"
            onClick={() => setDetailId(i.id)}
            className="min-w-0 text-left"
          >
            <span className="block truncate text-base font-semibold">{i.name}</span>
            <span className="block truncate text-xs text-neutral-400">
              {sup?.name ?? t("stock.noSupplier")} · {avgCostText(i.valueCents, i.qty, i.unit)}
            </span>
          </button>
          {i.active && (
            <span className="xl:hidden">
              <StatusChip status={status} />
            </span>
          )}
        </div>

        <div>
          <div className="text-2xl font-semibold tracking-tight">{formatQty(i.qty, i.unit)}</div>
          <div className="mt-2 max-w-sm">
            <LevelBar item={i} />
          </div>
        </div>

        <div className="hidden xl:block">{i.active && <StatusChip status={status} />}</div>

        <div
          className={cn(
            "text-sm font-semibold text-red-600 xl:text-neutral-700",
            !hasOrder && "hidden xl:block"
          )}
        >
          {hasOrder ? (
            t("stock.orderQty", { qty: formatQty(order.suggestedQty, i.unit) })
          ) : (
            <span className="font-normal text-neutral-300">-</span>
          )}
        </div>

        <div className="flex gap-2 xl:justify-end">
          {i.active && (
            <>
              <Button
                className="h-10 flex-1 rounded-full bg-red-600 px-4 text-white hover:bg-red-700 xl:flex-none"
                onClick={() => setSub({ kind: "delivery", itemId: i.id })}
              >
                {t("stock.delivery")}
              </Button>
              <Button
                variant="outline"
                className="h-10 flex-1 rounded-full px-4 xl:flex-none"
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
            className="size-10 shrink-0 rounded-full"
            onClick={() => setSub({ kind: "edit", id: i.id })}
          >
            <Settings className="size-5" />
          </Button>
        </div>
      </li>
    )
  }

  const detailItem = detailId ? byId.get(detailId) : undefined
  const subItem = sub && "id" in sub ? byId.get(sub.id) : undefined

  return (
    <div className="w-full space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{t("nav.stock")}</h1>
          {query.data && (
            <p className="text-sm text-neutral-500">
              {t("stock.value")}: {formatRs(query.data.totals.valueCents)}
            </p>
          )}
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 md:w-auto">
          <div className="relative min-w-0 flex-1 md:w-64 md:flex-none">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("stock.search")}
              className="h-11 rounded-full bg-white/80 pl-9"
            />
          </div>
          <Button
            variant="outline"
            className="h-11 shrink-0 rounded-full px-4"
            onClick={() => setSub({ kind: "order" })}
          >
            <ClipboardList className="size-4" />
            {t("stock.whatToOrder")}
            {toOrder > 0 && (
              <span className="ml-1 rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-bold text-white">
                {toOrder}
              </span>
            )}
          </Button>
          <Button
            className="h-11 shrink-0 rounded-full bg-red-600 px-5 text-white shadow-md shadow-red-600/25 hover:bg-red-700"
            onClick={() => setSub({ kind: "new" })}
          >
            <Plus className="size-4" />
            {t("stock.add")}
          </Button>
        </div>
      </div>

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
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {tile("all", t("stock.cardAll"), Boxes, activeItems.length, "bg-white/85 text-neutral-700 shadow-sm")}
            {tile("finished", t("stock.cardFinished"), Ban, count("finished"), "bg-red-50 text-red-700")}
            {tile("low", t("stock.cardLow"), TrendingDown, count("low"), "bg-amber-50 text-amber-700")}
            {tile("soon", t("stock.cardSoon"), Clock, count("soon"), "bg-sky-50 text-sky-700")}
          </div>

          {items.length === 0 && <p className="text-neutral-500">{t("stock.empty")}</p>}
          {items.length > 0 && visible.length === 0 && inactive.length === 0 && (
            <p className="text-neutral-500">{t("stock.nothingFound")}</p>
          )}

          {(visible.length > 0 || inactive.length > 0) && (
            <div className="overflow-hidden rounded-3xl border border-white/80 bg-white/90 shadow-[0_2px_20px_rgba(0,0,0,0.05)]">
              <div
                className={cn(
                  "hidden border-b border-black/5 bg-neutral-50/80 px-6 py-3 text-[11px] font-semibold uppercase tracking-wider text-neutral-400 xl:grid xl:gap-6",
                  COLUMNS
                )}
              >
                <span>{t("stock.colItem")}</span>
                <span>{t("stock.colStock")}</span>
                <span>{t("stock.colStatus")}</span>
                <span>{t("stock.colOrder")}</span>
                <span className="w-60" />
              </div>
              <ul className="divide-y divide-black/5">{visible.map(renderRow)}</ul>
              {inactive.length > 0 && (
                <>
                  <div className="border-t border-black/5 bg-neutral-50/80 px-6 py-2 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                    {t("stock.inactive")} ({inactive.length})
                  </div>
                  <ul className="divide-y divide-black/5">{inactive.map(renderRow)}</ul>
                </>
              )}
            </div>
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

      {detailItem && (
        <StockDetailDialog
          token={token}
          item={detailItem}
          onClose={() => setDetailId(null)}
          onCount={() => {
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
      {sub?.kind === "delivery" && (
        <DeliveryDialog
          token={token}
          suppliers={activeSuppliers}
          items={activeItems}
          presetItemId={sub.itemId}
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