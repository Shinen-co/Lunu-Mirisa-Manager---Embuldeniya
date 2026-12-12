import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ChevronLeft, ChevronRight, Plus } from "lucide-react"
import { useTranslation } from "react-i18next"
import { WasteDialog } from "@/components/stock/WasteDialog"
import { Button } from "@/components/ui/button"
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
  cancelWaste,
  getStock,
  listWastage,
  type WasteEntry,
  type WasteReason,
} from "@/lib/api"
import { useAuth } from "@/lib/auth-context"
import { wastageErrorText } from "@/lib/error-text"
import { formatRs } from "@/lib/money"
import { LOCALE, colomboMonth, monthLabel, shiftMonth } from "@/lib/months"
import { formatQty } from "@/lib/units"
import { cn } from "@/lib/utils"

const CHIP: Record<WasteReason, string> = {
  dropped: "bg-amber-100 text-amber-800",
  spoiled: "bg-red-100 text-red-700",
  kitchen_error: "bg-violet-100 text-violet-800",
  returned: "bg-sky-100 text-sky-800",
  other: "bg-neutral-200 text-neutral-700",
}
const BAR: Record<WasteReason, string> = {
  dropped: "bg-amber-400",
  spoiled: "bg-red-500",
  kitchen_error: "bg-violet-400",
  returned: "bg-sky-400",
  other: "bg-neutral-400",
}
const COLS = "lg:grid-cols-[6rem_minmax(0,1.6fr)_8rem_11rem_8rem]"

function DeleteDialog({
  token,
  entry,
  onClose,
}: {
  token: string
  entry: WasteEntry
  onClose: () => void
}) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [error, setError] = useState("")

  const remove = useMutation({
    mutationFn: () => cancelWaste(token, entry.id),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["stock"] })
      await qc.invalidateQueries({ queryKey: ["wastage"] })
      onClose()
    },
    onError: (err) => setError(wastageErrorText(t, err)),
  })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("wastage.deleteTitle")}</DialogTitle>
          <p className="text-sm text-neutral-600">{t("wastage.deleteText")}</p>
        </DialogHeader>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <DialogFooter>
          <Button
            type="button"
            variant="destructive"
            disabled={remove.isPending}
            onClick={() => {
              setError("")
              remove.mutate()
            }}
          >
            {t("wastage.delete")}
          </Button>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("restock.keep")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default function WastagePage() {
  const { t, i18n } = useTranslation()
  const { session, logout } = useAuth()
  const token = session.token
  const locale = LOCALE[i18n.language] ?? "en-GB"
  const [month, setMonth] = useState(colomboMonth)
  const [logging, setLogging] = useState(false)
  const [deleting, setDeleting] = useState<WasteEntry | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)

  const query = useQuery({
    queryKey: ["wastage", month],
    queryFn: () => listWastage(token, month),
  })
  const stockQuery = useQuery({ queryKey: ["stock"], queryFn: () => getStock(token) })

  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 401) logout()
  }, [query.error, logout])

  const activeItems = (stockQuery.data?.items ?? []).filter((i) => i.active)
  const data = query.data
  const total = data?.summary.costCents ?? 0

  // The ingredients that lost the most money this month
  const top = useMemo(() => {
    const map = new Map<string, number>()
    for (const e of data?.entries ?? []) {
      if (e.status === "active") map.set(e.itemName, (map.get(e.itemName) ?? 0) + e.costCents)
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)
  }, [data])

  const dayLabel = (d: string) =>
    new Date(`${d}T00:00:00Z`).toLocaleDateString(locale, {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    })

  return (
    <div className="w-full space-y-4">
      <PageHeader
        title={t("nav.wastage")}
        subtitle={<span className="hidden max-w-xl sm:inline">{t("wastage.hint")}</span>}
        actions={
          <Button
            className="h-10 rounded-full bg-red-600 px-3.5 text-white hover:bg-red-700 sm:px-5"
            aria-label={t("wastage.log")}
            onClick={() => setLogging(true)}
          >
            <Plus className="size-4" />
            <span className="hidden sm:inline">{t("wastage.log")}</span>
          </Button>
        }
      />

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

      <div className="grid gap-4 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
        <div className="rounded-2xl bg-gradient-to-br from-red-600 to-red-800 p-5 text-white shadow-lg shadow-red-700/15">
          <div className="flex items-center justify-between">
            <Button
              variant="ghost"
              size="icon"
              className="size-9 rounded-full text-white hover:bg-white/15 hover:text-white"
              aria-label="‹"
              onClick={() => setMonth(shiftMonth(month, -1))}
            >
              <ChevronLeft className="size-5" />
            </Button>
            <span className="text-sm font-semibold">{monthLabel(month, locale)}</span>
            <Button
              variant="ghost"
              size="icon"
              className="size-9 rounded-full text-white hover:bg-white/15 hover:text-white disabled:opacity-40"
              aria-label="›"
              disabled={month >= colomboMonth()}
              onClick={() => setMonth(shiftMonth(month, 1))}
            >
              <ChevronRight className="size-5" />
            </Button>
          </div>
          <div className="mt-3 text-xs text-white/75">{t("wastage.lost")}</div>
          <div className="text-4xl font-semibold tabular-nums tracking-tight">{formatRs(total)}</div>
          <div className="mt-1 text-xs text-white/75">
            {t("wastage.entries")}: {data?.summary.count ?? 0}
          </div>
          {top.length > 0 && (
            <ul className="mt-4 space-y-1 border-t border-white/20 pt-3 text-sm">
              {top.map(([name, cost]) => (
                <li key={name} className="flex justify-between gap-3">
                  <span className="truncate">{name}</span>
                  <span className="shrink-0 font-semibold tabular-nums">{formatRs(cost)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <Surface className="p-5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
            {t("wastage.byReason")}
          </div>
          {data && data.summary.byReason.length === 0 && (
            <p className="mt-3 text-sm text-neutral-500">{t("wastage.empty")}</p>
          )}
          {data && data.summary.byReason.length > 0 && total > 0 && (
            <>
              <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-neutral-100">
                {data.summary.byReason.map((r) => (
                  <div
                    key={r.reason}
                    className={BAR[r.reason]}
                    style={{ width: `${(r.costCents / total) * 100}%` }}
                  />
                ))}
              </div>
              <ul className="mt-4 space-y-2.5">
                {data.summary.byReason.map((r) => (
                  <li key={r.reason} className="flex items-center justify-between gap-3 text-sm">
                    <span className="flex items-center gap-2">
                      <span className={cn("size-2.5 rounded-full", BAR[r.reason])} />
                      {t(`wastage.reasons.${r.reason}`)}
                      <span className="text-neutral-400">{r.count}</span>
                    </span>
                    <span className="font-semibold tabular-nums">{formatRs(r.costCents)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Surface>
      </div>

      {data && data.entries.length > 0 && (
        <Surface className="overflow-hidden">
          <div
            className={cn(
              "hidden gap-4 border-b border-black/5 bg-neutral-50 px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-neutral-400 lg:grid",
              COLS
            )}
          >
            <span>{t("wastage.colDate")}</span>
            <span>{t("wastage.colItem")}</span>
            <span>{t("wastage.colAmount")}</span>
            <span>{t("wastage.colReason")}</span>
            <span className="text-right">{t("wastage.colCost")}</span>
          </div>
          <ul className="divide-y divide-black/5">
            {data.entries.map((e) => {
              const open = openId === e.id
              const voided = e.status === "void"
              const reasonChip = (
                <span
                  className={cn(
                    "inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold",
                    voided ? "bg-neutral-200 text-neutral-700" : CHIP[e.reason]
                  )}
                >
                  {voided ? t("wastage.deleted") : t(`wastage.reasons.${e.reason}`)}
                </span>
              )
              return (
                <li key={e.id} className={cn(voided && "opacity-60")}>
                  <button
                    type="button"
                    onClick={() => setOpenId(open ? null : e.id)}
                    className={cn(
                      "grid w-full touch-manipulation grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-4 py-3 text-left sm:px-5 lg:gap-4",
                      COLS
                    )}
                  >
                    <span className="hidden text-sm text-neutral-500 lg:block">
                      {dayLabel(e.wastedOn)}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{e.itemName}</span>
                      <span className="block truncate text-xs text-neutral-500 lg:hidden">
                        {dayLabel(e.wastedOn)} · {formatQty(e.qty, e.unit)}
                      </span>
                    </span>
                    <span className="hidden text-sm lg:block">{formatQty(e.qty, e.unit)}</span>
                    <span className="hidden lg:block">{reasonChip}</span>
                    <span className="text-right">
                      <span
                        className={cn(
                          "block font-semibold tabular-nums",
                          voided && "line-through"
                        )}
                      >
                        {formatRs(e.costCents)}
                      </span>
                      <span className="mt-0.5 block lg:hidden">{reasonChip}</span>
                    </span>
                  </button>
                  {open && (
                    <div className="flex items-center justify-between gap-3 border-t border-dashed border-neutral-300 bg-neutral-50/60 px-4 py-2.5 text-xs text-neutral-500 sm:px-5">
                      <span className="min-w-0 truncate italic">
                        {e.note ?? e.createdByName}
                      </span>
                      {e.status === "active" && (
                        <button
                          type="button"
                          onClick={() => setDeleting(e)}
                          className="shrink-0 text-sm font-medium text-red-600"
                        >
                          {t("wastage.delete")}
                        </button>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </Surface>
      )}
      {data && data.entries.length === 0 && <EmptyState>{t("wastage.empty")}</EmptyState>}

      {logging && (
        <WasteDialog token={token} items={activeItems} onClose={() => setLogging(false)} />
      )}
      {deleting && (
        <DeleteDialog token={token} entry={deleting} onClose={() => setDeleting(null)} />
      )}
    </div>
  )
}