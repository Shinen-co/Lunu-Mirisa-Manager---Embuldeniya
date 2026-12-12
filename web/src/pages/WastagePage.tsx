import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react"
import { useTranslation } from "react-i18next"
import { WasteDialog } from "@/components/stock/WasteDialog"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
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
const ROW = "md:grid-cols-[8rem_minmax(0,1.6fr)_9rem_11rem_8rem_auto]"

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
      <DialogContent aria-describedby={undefined} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("wastage.deleteTitle")}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-neutral-600">{t("wastage.deleteText")}</p>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {t("restock.keep")}
          </Button>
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
  const maxCost = Math.max(1, ...(data?.summary.byReason.map((r) => r.costCents) ?? [1]))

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
    <div className="w-full space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{t("nav.wastage")}</h1>
          <p className="max-w-xl text-sm text-neutral-500">{t("wastage.hint")}</p>
        </div>
        <Button
          className="h-11 rounded-full bg-red-600 px-5 text-white shadow-md shadow-red-600/25 hover:bg-red-700"
          onClick={() => setLogging(true)}
        >
          <Plus className="size-4" />
          {t("wastage.log")}
        </Button>
      </div>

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

      <div className="grid gap-4 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <div className="rounded-3xl bg-gradient-to-br from-red-600 to-red-800 p-6 text-white shadow-lg shadow-red-700/20">
          <div className="flex items-center justify-between gap-2">
            <Button
              variant="ghost"
              size="icon"
              className="size-9 rounded-full text-white hover:bg-white/15 hover:text-white"
              aria-label="‹"
              onClick={() => setMonth(shiftMonth(month, -1))}
            >
              <ChevronLeft className="size-5" />
            </Button>
            <span className="font-semibold">{monthLabel(month, locale)}</span>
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
          <div className="mt-5 text-sm text-white/80">{t("wastage.lost")}</div>
          <div className="text-5xl font-semibold tracking-tight">
            {formatRs(data?.summary.costCents ?? 0)}
          </div>
          <div className="mt-1 text-sm text-white/80">
            {t("wastage.entries")}: {data?.summary.count ?? 0}
          </div>
          {top.length > 0 && (
            <div className="mt-5 border-t border-white/20 pt-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-white/70">
                {t("wastage.mostWasted")}
              </div>
              <ul className="mt-2 space-y-1 text-sm">
                {top.map(([name, cost]) => (
                  <li key={name} className="flex justify-between gap-3">
                    <span className="truncate">{name}</span>
                    <span className="shrink-0 font-semibold">{formatRs(cost)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="rounded-3xl border border-white/80 bg-white/90 p-6 shadow-[0_2px_20px_rgba(0,0,0,0.05)]">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
            {t("wastage.byReason")}
          </div>
          {data && data.summary.byReason.length === 0 && (
            <p className="mt-4 text-sm text-neutral-500">{t("wastage.empty")}</p>
          )}
          <div className="mt-4 space-y-4">
            {data?.summary.byReason.map((r) => (
              <div key={r.reason}>
                <div className="flex justify-between gap-3 text-sm">
                  <span className="font-medium">
                    {t(`wastage.reasons.${r.reason}`)}
                    <span className="ml-1.5 text-neutral-400">{r.count}</span>
                  </span>
                  <span className="font-semibold">{formatRs(r.costCents)}</span>
                </div>
                <div className="mt-1.5 h-2.5 rounded-full bg-neutral-100">
                  <div
                    className={cn("h-full rounded-full", BAR[r.reason])}
                    style={{ width: `${(r.costCents / maxCost) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {data && data.entries.length > 0 && (
        <div className="overflow-hidden rounded-3xl border border-white/80 bg-white/90 shadow-[0_2px_20px_rgba(0,0,0,0.05)]">
          <div
            className={cn(
              "hidden gap-4 border-b border-black/5 bg-neutral-50/80 px-6 py-3 text-[11px] font-semibold uppercase tracking-wider text-neutral-400 md:grid",
              ROW
            )}
          >
            <span>{t("wastage.colDate")}</span>
            <span>{t("wastage.colItem")}</span>
            <span>{t("wastage.colAmount")}</span>
            <span>{t("wastage.colReason")}</span>
            <span className="text-right">{t("wastage.colCost")}</span>
            <span className="w-24" />
          </div>
          <ul className="divide-y divide-black/5">
            {data.entries.map((e) => (
              <li
                key={e.id}
                className={cn(
                  "grid gap-x-4 gap-y-1 px-5 py-3.5 md:items-center md:px-6",
                  ROW,
                  e.status === "void" && "opacity-50"
                )}
              >
                <span className="text-sm text-neutral-500">{dayLabel(e.wastedOn)}</span>
                <span className="truncate font-semibold">{e.itemName}</span>
                <span className="text-sm">{formatQty(e.qty, e.unit)}</span>
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", CHIP[e.reason])}>
                    {t(`wastage.reasons.${e.reason}`)}
                  </span>
                  {e.status === "void" && (
                    <span className="rounded-full bg-neutral-200 px-2.5 py-0.5 text-xs font-semibold text-neutral-700">
                      {t("wastage.deleted")}
                    </span>
                  )}
                </span>
                <span
                  className={cn(
                    "font-semibold tabular-nums md:text-right",
                    e.status === "void" && "line-through"
                  )}
                >
                  {formatRs(e.costCents)}
                </span>
                <span className="md:w-24 md:text-right">
                  {e.status === "active" && (
                    <button
                      type="button"
                      onClick={() => setDeleting(e)}
                      className="inline-flex items-center gap-1 text-sm font-medium text-red-600"
                    >
                      <Trash2 className="size-3.5" />
                      {t("wastage.delete")}
                    </button>
                  )}
                </span>
                {e.note && (
                  <span className="text-xs italic text-neutral-500 md:col-span-6">{e.note}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {logging && (
        <WasteDialog token={token} items={activeItems} onClose={() => setLogging(false)} />
      )}
      {deleting && (
        <DeleteDialog token={token} entry={deleting} onClose={() => setDeleting(null)} />
      )}
    </div>
  )
}