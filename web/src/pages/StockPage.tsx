import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery } from "@tanstack/react-query"
import { Ban, ClipboardList, Plus, ShieldCheck } from "lucide-react"
import { useTranslation } from "react-i18next"
import { DeliveryDialog } from "@/components/stock/DeliveryDialog"
import { OrderListDialog } from "@/components/stock/OrderListDialog"
import { StockDetailDialog } from "@/components/stock/StockDetailDialog"
import { FixAmountDialog, StockItemDialog } from "@/components/stock/StockDialogs"
import { Button } from "@/components/ui/button"
import {
  Chip,
  ChipRow,
  EmptyState,
  PageHeader,
  SearchField,
  Surface,
} from "@/components/ui-kit/page"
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

type Filter = "all" | StockStatus
type Sub =
  | { kind: "new" }
  | { kind: "fix" | "edit" | "delivery"; id: string }
  | { kind: "deliveryAny" }
  | { kind: "order" }
  | null

const RANK = { finished: 0, low: 1, soon: 2, ok: 3 } as const
const DOT: Record<StockStatus, string> = {
  ok: "bg-emerald-500",
  soon: "bg-sky-500",
  low: "bg-amber-500",
  finished: "bg-red-500",
}
const TEXT: Record<StockStatus, string> = {
  ok: "text-neutral-400",
  soon: "text-sky-600",
  low: "text-amber-600",
  finished: "text-red-600",
}
const FILL: Record<StockStatus, string> = {
  ok: "bg-emerald-400",
  soon: "bg-sky-400",
  low: "bg-amber-400",
  finished: "bg-red-400",
}

function fillPct(i: StockItem): number {
  const max = Math.max(i.orderUpTo ?? 0, i.reorderLevel * 3, i.qty, 1)
  return Math.min(100, (i.qty / max) * 100)
}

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

  const gridClass = "grid grid-cols-1 gap-2 lg:grid-cols-2 2xl:grid-cols-3"

  const renderRow = (i: StockItem) => {
    const status = statusOf(i)
    const order = orderById.get(i.id)
    const sup = i.supplierId ? supplierById.get(i.supplierId) : undefined
    const hasOrder = !!order && order.suggestedQty > 0
    return (
      <li key={i.id}>
        <Surface className={cn("overflow-hidden", !i.active && "opacity-60")}>
          <div className="flex items-center gap-3 px-4 py-3">
            <span className={cn("size-2.5 shrink-0 rounded-full", DOT[status])} />
            <button
              type="button"
              onClick={() => setDetailId(i.id)}
              className="min-w-0 flex-1 touch-manipulation select-none text-left"
            >
              <div className="truncate font-semibold">{i.name}</div>
              <div className="truncate text-xs text-neutral-400">
                {sup?.name ?? t("stock.noSupplier")}
              </div>
            </button>
            <div className="text-right">
              <div className="font-semibold tabular-nums">{formatQty(i.qty, i.unit)}</div>
              <div className={cn("text-xs tabular-nums", hasOrder ? "font-medium text-red-600" : TEXT[status])}>
                {hasOrder
                  ? t("stock.orderQty", { qty: formatQty(order.suggestedQty, i.unit) })
                  : status === "ok"
                    ? avgCostText(i.valueCents, i.qty, i.unit)
                    : status === "finished"
                      ? t("stock.cardFinished")
                      : status === "low"
                        ? t("stock.cardLow")
                        : t("stock.cardSoon")}
              </div>
            </div>
            {i.active && (
              <Button
                className="hidden h-9 shrink-0 rounded-full bg-red-600 px-4 text-sm text-white hover:bg-red-700 sm:inline-flex"
                onClick={() => setSub({ kind: "delivery", id: i.id })}
              >
                {t("stock.delivery")}
              </Button>
            )}
          </div>
          <div className="h-1 bg-neutral-100">
            <div className={cn("h-full", FILL[status])} style={{ width: `${fillPct(i)}%` }} />
          </div>
        </Surface>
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
              className="hidden h-10 rounded-full px-4 sm:inline-flex"
              onClick={() => setSub({ kind: "order" })}
            >
              <ClipboardList className="size-4" />
              {t("stock.whatToOrder")}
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

      <SearchField value={search} onChange={setSearch} placeholder={t("stock.search")} />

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
          {toOrder > 0 && (
            <button
              type="button"
              onClick={() => setSub({ kind: "order" })}
              className="flex w-full touch-manipulation items-center justify-between gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-left text-amber-900"
            >
              <span className="flex items-center gap-2.5 text-sm font-semibold">
                <ClipboardList className="size-4 shrink-0" />
                {t("stock.needOrder", { n: toOrder })}
              </span>
              <span className="shrink-0 text-sm font-semibold">{t("stock.openList")} →</span>
            </button>
          )}

          {paused.length > 0 && (
            <div className="rounded-2xl bg-red-50 px-4 py-3 text-red-900">
              <div className="flex items-center gap-2.5 text-sm font-semibold">
                <Ban className="size-4 shrink-0" />
                {t("stock.paused", { n: paused.length })}
              </div>
              <ul className="mt-1.5 space-y-0.5 pl-6 text-xs">
                {paused.slice(0, 4).map((p) => (
                  <li key={p.name}>
                    {t("stock.pausedLine", { name: p.name, missing: p.missing.join(", ") })}
                  </li>
                ))}
                {paused.length > 4 && <li>+{paused.length - 4}</li>}
              </ul>
            </div>
          )}

          <ChipRow>
            <Chip active={filter === "all"} onClick={() => setFilter("all")}>
              {t("stock.all")}
              <span className="opacity-60">{activeItems.length}</span>
            </Chip>
            <Chip dot={DOT.finished} active={filter === "finished"} onClick={() => setFilter("finished")}>
              {t("stock.cardFinished")}
              <span className="opacity-60">{count("finished")}</span>
            </Chip>
            <Chip dot={DOT.low} active={filter === "low"} onClick={() => setFilter("low")}>
              {t("stock.cardLow")}
              <span className="opacity-60">{count("low")}</span>
            </Chip>
            <Chip dot={DOT.soon} active={filter === "soon"} onClick={() => setFilter("soon")}>
              {t("stock.cardSoon")}
              <span className="opacity-60">{count("soon")}</span>
            </Chip>
          </ChipRow>

          {items.length === 0 && <EmptyState>{t("stock.empty")}</EmptyState>}
          {items.length > 0 && visible.length === 0 && inactive.length === 0 && (
            <EmptyState>{t("stock.nothingFound")}</EmptyState>
          )}

          <ul className={gridClass}>{visible.map(renderRow)}</ul>

          {inactive.length > 0 && (
            <>
              <h2 className="px-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                {t("stock.inactive")} ({inactive.length})
              </h2>
              <ul className={gridClass}>{inactive.map(renderRow)}</ul>
            </>
          )}

          <div className="space-y-3 pt-2">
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