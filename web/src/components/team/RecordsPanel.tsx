import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Download, Printer } from "lucide-react"
import { useTranslation } from "react-i18next"
import { jobLabel, jobOf, jobOrder, jobStyle } from "@/components/team/jobs"
import { printPayslips, type Payslip } from "@/components/team/payslip"
import {
  dateLabel,
  displayPhone,
  monthLabel,
  qtyText,
  rs,
} from "@/components/team/team-utils"
import { Button } from "@/components/ui/button"
import { Chip, ChipRow, EmptyState, Surface } from "@/components/ui-kit/page"
import { getRecords, type RecordMonth, type RecordPayment } from "@/lib/api"
import { teamErrorText } from "@/lib/error-text"
import { cn } from "@/lib/utils"

type Range = "last" | 3 | 6 | 12

// ---------- small helpers ----------

// All money that left for staff in the month: salaries paid plus every advance given
const costOf = (m: RecordMonth) => m.totals.paidCents + m.totals.advancesCents
const hasMoney = (m: RecordMonth) => m.payments.length > 0 || m.pendingAdvances.length > 0
const headcount = (m: RecordMonth) => m.payments.length + m.pendingAdvances.length

function axisMonth(month: string, locale: string): string {
  const [y, m] = month.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(locale, {
    month: "short",
    timeZone: "UTC",
  })
}

// 18500000 cents -> "185k"
function compact(cents: number): string {
  const v = Math.round(cents / 100)
  if (v >= 1_000_000) return `${+(v / 1_000_000).toFixed(1)}M`
  if (v >= 1_000) return `${+(v / 1_000).toFixed(1)}k`
  return String(v)
}

// Four even steps up to a round number just above the biggest month
function niceScale(maxCents: number) {
  const raw = maxCents > 0 ? (maxCents / 100) * 1.1 / 4 : 25_000
  const mag = 10 ** Math.floor(Math.log10(raw))
  const n = raw / mag
  const step = ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((s) => s >= n) ?? 10) * mag
  const ticks = [0, 1, 2, 3, 4].map((i) => Math.round(step * i * 100))
  return { top: ticks[4], ticks }
}

function costByJob(m: RecordMonth) {
  const map = new Map<string, number>()
  for (const r of m.payments) {
    map.set(jobOf(r), (map.get(jobOf(r)) ?? 0) + r.netCents + r.advancesCents)
  }
  for (const p of m.pendingAdvances) {
    map.set(jobOf(p), (map.get(jobOf(p)) ?? 0) + p.totalCents)
  }
  return Array.from(map.entries())
    .sort((a, b) => jobOrder(a[0]) - jobOrder(b[0]) || a[0].localeCompare(b[0]))
    .map(([key, cost]) => ({ key, cost }))
}

function groupJobs(items: RecordPayment[]) {
  const map = new Map<string, RecordPayment[]>()
  for (const r of items) {
    const key = jobOf(r)
    map.set(key, [...(map.get(key) ?? []), r])
  }
  return Array.from(map.entries())
    .sort((a, b) => jobOrder(a[0]) - jobOrder(b[0]) || a[0].localeCompare(b[0]))
    .map(([key, list]) => ({
      key,
      items: list,
      cost: list.reduce((s, r) => s + r.netCents + r.advancesCents, 0),
    }))
}

// ---------- the chart ----------

// A smooth line through the points (x and y are 0-100 across the plot)
function curve(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return ""
  let d = `M ${pts[0].x} ${pts[0].y}`
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    const mx = (a.x + b.x) / 2
    d += ` C ${mx} ${a.y}, ${mx} ${b.y}, ${b.x} ${b.y}`
  }
  return d
}

function CostChart({
  months,
  selected,
  onSelect,
  locale,
}: {
  months: RecordMonth[] // oldest first
  selected: string
  onSelect: (month: string) => void
  locale: string
}) {
  const { t } = useTranslation()
  const [hover, setHover] = useState<string | null>(null)
  const n = months.length
  if (n === 0) return null

  const { top, ticks } = niceScale(Math.max(0, ...months.map(costOf)))
  const idx = Math.max(0, months.findIndex((m) => m.month === (hover ?? selected)))
  const cur = months[idx]
  const prev = idx > 0 ? months[idx - 1] : null
  const cost = costOf(cur)
  const prevCost = prev ? costOf(prev) : 0
  const change = prev && prevCost > 0 ? Math.round(((cost - prevCost) / prevCost) * 100) : null

  const xOf = (i: number) => ((i + 0.5) / n) * 100
  const yOf = (c: number) => 100 - (c / top) * 100
  const pts = months.map((m, i) => ({ x: xOf(i), y: yOf(costOf(m)) }))
  const line = curve(pts)
  const area = `${line} L ${pts[n - 1].x} 100 L ${pts[0].x} 100 Z`

  return (
    <Surface className="p-4 sm:p-5">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <div className="text-xs font-medium text-neutral-500">
            {t("tm.chartTitle", { defaultValue: "Staff cost by month" })} ·{" "}
            {monthLabel(cur.month, locale)}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <span className="text-3xl font-semibold tracking-tight tabular-nums">
              {rs(cost)}
            </span>
            {change !== null && prev && (
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-xs font-semibold",
                  change > 0
                    ? "bg-red-50 text-red-700"
                    : change < 0
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-neutral-100 text-neutral-600"
                )}
              >
                {change > 0 ? "▲" : change < 0 ? "▼" : "•"} {Math.abs(change)}%{" "}
                {t("tm.vsPrev", {
                  defaultValue: "vs {{month}}",
                  month: axisMonth(prev.month, locale),
                })}
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <div>
            <div className="flex items-center gap-1.5 text-[11px] text-neutral-500">
              <span className="size-2 rounded-full bg-red-600" />
              {t("tm.legendNet", { defaultValue: "Paid at month end" })}
            </div>
            <div className="font-semibold tabular-nums">{rs(cur.totals.paidCents)}</div>
          </div>
          <div>
            <div className="flex items-center gap-1.5 text-[11px] text-neutral-500">
              <span className="size-2 rounded-full bg-amber-400" />
              {t("team.sumAdvances")}
            </div>
            <div className="font-semibold tabular-nums">{rs(cur.totals.advancesCents)}</div>
          </div>
          <div>
            <div className="text-[11px] text-neutral-500">{t("tm.statPeople")}</div>
            <div className="font-semibold tabular-nums">{headcount(cur)}</div>
          </div>
        </div>
      </div>

      <div className="relative ml-10 h-44 sm:h-52" onMouseLeave={() => setHover(null)}>
        {ticks.map((tick) => (
          <div
            key={tick}
            className="pointer-events-none absolute inset-x-0"
            style={{ top: `${yOf(tick)}%` }}
          >
            <div
              className={cn(
                "border-t",
                tick === 0 ? "border-black/15" : "border-dashed border-black/10"
              )}
            />
            <span className="absolute right-full top-0 mr-2 -translate-y-1/2 text-[10px] leading-none text-neutral-400">
              {compact(tick)}
            </span>
          </div>
        ))}

        <div
          className="pointer-events-none absolute inset-y-0 rounded-lg bg-red-50/70 transition-all duration-200"
          style={{ left: `${(idx / n) * 100}%`, width: `${100 / n}%` }}
        />

        <svg
          className="pointer-events-none absolute inset-0 size-full overflow-visible"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden
        >
          <defs>
            <linearGradient id="staff-cost-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#dc2626" stopOpacity="0.3" />
              <stop offset="100%" stopColor="#dc2626" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={area} fill="url(#staff-cost-fill)" />
          <path
            d={line}
            fill="none"
            stroke="#dc2626"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        <div
          className="pointer-events-none absolute inset-y-0 w-px bg-red-300/80 transition-all duration-200"
          style={{ left: `${xOf(idx)}%` }}
        />

        {months.map((m, i) => {
          const c = costOf(m)
          const active = i === idx
          if (c === 0 && !active) return null
          return (
            <span
              key={m.month}
              className={cn(
                "pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full transition-all duration-200",
                active
                  ? "size-4 border-[3px] border-white bg-red-600 shadow-[0_0_0_4px_rgba(220,38,38,0.2),0_2px_6px_rgba(0,0,0,0.25)]"
                  : "size-2.5 border-2 border-red-500 bg-white"
              )}
              style={{ left: `${xOf(i)}%`, top: `${yOf(c)}%` }}
            />
          )
        })}

        <div className="absolute inset-0 flex">
          {months.map((m) => (
            <button
              key={m.month}
              type="button"
              aria-label={`${monthLabel(m.month, locale)} ${rs(costOf(m))}`}
              className="h-full min-w-0 flex-1 touch-manipulation focus:outline-none"
              onMouseEnter={() => setHover(m.month)}
              onFocus={() => setHover(m.month)}
              onBlur={() => setHover(null)}
              onClick={() => onSelect(m.month)}
            />
          ))}
        </div>
      </div>

      <div className="ml-10 mt-2 flex">
        {months.map((m) => (
          <span
            key={m.month}
            className={cn(
              "min-w-0 flex-1 text-center text-[11px] font-medium",
              m.month === cur.month ? "text-neutral-900" : "text-neutral-400"
            )}
          >
            {axisMonth(m.month, locale)}
          </span>
        ))}
      </div>
    </Surface>
  )
}

// ---------- the tab ----------

export function RecordsPanel({ token }: { token: string }) {
  const { t, i18n } = useTranslation()
  const tEn = i18n.getFixedT("en")
  const [range, setRange] = useState<Range>(6)
  const [selected, setSelected] = useState<string | null>(null)
  const [jobFilter, setJobFilter] = useState("all")
  const [blocked, setBlocked] = useState(false)
  const months = range === "last" ? 2 : range

  const records = useQuery({
    queryKey: ["team", "records", months],
    queryFn: () => getRecords(token, months),
  })
  const data = records.data?.months ?? [] // newest first
  const hasAny = data.some(hasMoney)
  const current =
    data.find((m) => m.month === selected) ??
    (range === "last" ? (data[1] ?? data[0]) : (data.find(hasMoney) ?? data[0]))

  const jobKeys = current
    ? Array.from(
        new Set([
          ...current.payments.map((r) => jobOf(r)),
          ...current.pendingAdvances.map((p) => jobOf(p)),
        ])
      ).sort((a, b) => jobOrder(a) - jobOrder(b) || a.localeCompare(b))
    : []
  const activeFilter = jobKeys.includes(jobFilter) ? jobFilter : "all"
  const list = current
    ? current.payments.filter((r) => activeFilter === "all" || jobOf(r) === activeFilter)
    : []
  const pending = current
    ? current.pendingAdvances.filter((p) => activeFilter === "all" || jobOf(p) === activeFilter)
    : []
  const pendingTotal = pending.reduce((s, p) => s + p.totalCents, 0)
  const groups = groupJobs(list)
  const monthCost = current ? costOf(current) : 0

  const pickRange = (r: Range) => {
    setRange(r)
    setSelected(null)
  }

  const slipOf = (r: RecordPayment, m: RecordMonth): Payslip => ({
    no: r.id.slice(0, 8).toUpperCase(),
    name: r.name,
    job: jobLabel(tEn, jobOf(r)),
    phone: r.phone,
    joinedOn: r.joinedOn,
    payType: r.payType,
    rateCents: r.rateCents,
    workQtyX100: r.workQtyX100,
    monthLabel: monthLabel(m.month, "en-GB"),
    periodStart: m.period.start,
    periodEnd: m.period.end,
    paidOn: r.paidOn,
    method: r.method,
    earnedCents: r.earnedCents,
    adjustmentCents: r.adjustmentCents,
    advances: r.advances,
    advancesCents: r.advancesCents,
    netCents: r.netCents,
    note: r.note,
    paidBy: r.createdByName,
  })

  const print = (slips: Payslip[]) => setBlocked(!printPayslips(slips))

  function exportCsv(rowsOf: RecordMonth[]) {
    if (rowsOf.length === 0) return
    const head = [
      "Month",
      "Name",
      "Job",
      "Phone",
      "Pay type",
      "Earned",
      "Bonus or deduction",
      "Advances",
      "Net paid",
      "Method",
      "Paid on",
      "Payslip no",
    ]
    const body = rowsOf.flatMap((m) => [
      ...m.payments.map((r) => [
        m.month,
        r.name,
        jobLabel(tEn, jobOf(r)),
        displayPhone(r.phone),
        r.payType,
        r.earnedCents / 100,
        r.adjustmentCents / 100,
        r.advancesCents / 100,
        r.netCents / 100,
        r.method,
        r.paidOn,
        r.id.slice(0, 8).toUpperCase(),
      ]),
      ...m.pendingAdvances.map((p) => [
        m.month,
        p.name,
        jobLabel(tEn, jobOf(p)),
        displayPhone(p.phone),
        "",
        "",
        "",
        p.totalCents / 100,
        "",
        "",
        "",
        "ADVANCE ONLY",
      ]),
    ])
    const csv = [head, ...body]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\r\n")
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download =
      rowsOf.length === 1
        ? `salary-${rowsOf[0].month}.csv`
        : `salary-records-${rowsOf[rowsOf.length - 1].month}-to-${rowsOf[0].month}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <ChipRow>
          <Chip active={range === "last"} onClick={() => pickRange("last")}>
            {t("tm.lastMonth", { defaultValue: "Last month" })}
          </Chip>
          {([3, 6, 12] as const).map((n) => (
            <Chip key={n} active={range === n} onClick={() => pickRange(n)}>
              {t("tm.lastMonths", { n })}
            </Chip>
          ))}
        </ChipRow>
        <Button
          variant="outline"
          className="h-10 shrink-0 rounded-full px-3 sm:px-4"
          aria-label={t("tm.exportCsv")}
          disabled={!hasAny}
          onClick={() => exportCsv(data)}
        >
          <Download className="size-4" />
          <span className="hidden sm:inline">{t("tm.exportCsv")}</span>
        </Button>
      </div>

      {blocked && <p className="text-sm text-amber-700">{t("tm.popupBlocked")}</p>}
      {records.isPending && <p className="text-neutral-500">…</p>}
      {records.isError && (
        <div className="space-y-3">
          <p className="text-sm text-red-600">{teamErrorText(t, records.error)}</p>
          <Button variant="outline" onClick={() => records.refetch()}>
            {t("login.retry")}
          </Button>
        </div>
      )}
      {records.isSuccess && !hasAny && <EmptyState>{t("tm.noRecords")}</EmptyState>}

      {current && hasAny && (
        <>
          <CostChart
            months={[...data].reverse()}
            selected={current.month}
            onSelect={setSelected}
            locale={i18n.language}
          />

          <Surface className="overflow-hidden">
            <div className="flex flex-wrap items-start justify-between gap-3 p-4 sm:p-5">
              <div>
                <h2 className="text-lg font-semibold">
                  {monthLabel(current.month, i18n.language)}
                </h2>
                <p className="text-xs text-neutral-500">
                  {dateLabel(current.period.start, i18n.language)} -{" "}
                  {dateLabel(current.period.end, i18n.language)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  className="h-9 rounded-full"
                  disabled={list.length === 0}
                  onClick={() => print(list.map((r) => slipOf(r, current)))}
                >
                  <Printer className="size-4" />
                  {t("tm.printAll")}
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label={t("tm.exportCsv")}
                  disabled={!hasMoney(current)}
                  onClick={() => exportCsv([current])}
                >
                  <Download className="size-4" />
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-y border-black/5 bg-neutral-50 px-4 py-4 sm:grid-cols-4 sm:px-5">
              {[
                {
                  label: t("tm.totalCost", { defaultValue: "Total staff cost" }),
                  value: rs(monthCost),
                  tone: "",
                },
                {
                  label: t("tm.legendNet", { defaultValue: "Paid at month end" }),
                  value: rs(current.totals.paidCents),
                  tone: "text-emerald-700",
                },
                {
                  label: t("team.sumAdvances"),
                  value: rs(current.totals.advancesCents),
                  tone: "text-amber-700",
                },
                { label: t("tm.statPeople"), value: String(current.totals.count), tone: "" },
              ].map((s) => (
                <div key={s.label}>
                  <div className="text-xs text-neutral-500">{s.label}</div>
                  <div className={cn("text-base font-semibold", s.tone)}>{s.value}</div>
                </div>
              ))}
            </div>

            {monthCost > 0 && (
              <div className="space-y-3 border-b border-black/5 px-4 py-4 sm:px-5">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                  {t("tm.whereItWent", { defaultValue: "Where it went" })}
                </h3>
                <ul className="space-y-3">
                  {costByJob(current).map((g) => {
                    const pct = Math.round((g.cost / monthCost) * 100)
                    return (
                      <li key={g.key} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-3 text-sm">
                          <span
                            className={cn(
                              "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                              jobStyle(g.key)
                            )}
                          >
                            {jobLabel(t, g.key)}
                          </span>
                          <span className="font-semibold">
                            {rs(g.cost)}{" "}
                            <span className="text-xs font-normal text-neutral-500">· {pct}%</span>
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-neutral-100">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-red-600 to-red-400"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}

            {jobKeys.length > 1 && (
              <div className="border-b border-black/5 px-4 py-2 sm:px-5">
                <ChipRow>
                  <Chip active={activeFilter === "all"} onClick={() => setJobFilter("all")}>
                    {t("stock.all")}
                  </Chip>
                  {jobKeys.map((k) => (
                    <Chip key={k} active={activeFilter === k} onClick={() => setJobFilter(k)}>
                      {jobLabel(t, k)}
                    </Chip>
                  ))}
                </ChipRow>
              </div>
            )}

            {list.length === 0 && pending.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-neutral-500">
                {t("tm.noRecords")}
              </p>
            ) : (
              <>
                                               {groups.map((g) => (
                  <div key={g.key}>
                    <div className="flex items-center justify-between bg-neutral-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-neutral-500 sm:px-5">
                      <span>
                        {jobLabel(t, g.key)} · {g.items.length}
                      </span>
                      <span>{rs(g.cost)}</span>
                    </div>
                    <ul className="divide-y divide-black/5">
                      {g.items.map((r) => (
                        <li key={r.id} className="px-4 py-3 sm:px-5">
                          <div className="flex items-center gap-3">
                            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-sm font-semibold text-red-600">
                              {r.name.trim().charAt(0).toUpperCase()}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                <span className="truncate text-base font-semibold">{r.name}</span>
                                <span
                                  className={cn(
                                    "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                                    jobStyle(jobOf(r))
                                  )}
                                >
                                  {jobLabel(t, jobOf(r))}
                                </span>
                                <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-600">
                                  {r.payType === "monthly"
                                    ? t("team.payTypes.monthly")
                                    : `${t(`team.payTypes.${r.payType}`)} · ${t(
                                        r.payType === "daily" ? "team.daysCount" : "team.hoursCount",
                                        { n: qtyText(r.workQtyX100) }
                                      )}`}
                                </span>
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-neutral-500">
                                <span>
                                  {dateLabel(r.paidOn, i18n.language)} ·{" "}
                                  {t(`team.methods.${r.method}`)}
                                  {r.phone ? ` · ${displayPhone(r.phone)}` : ""}
                                </span>
                                {r.advancesCents > 0 && (
                                  <span className="rounded-md bg-amber-100 px-2 py-0.5 text-sm font-semibold text-amber-800">
                                    + {rs(r.advancesCents)}{" "}
                                    {t("tm.advanceShort", { defaultValue: "advance" })}
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="shrink-0 text-lg font-semibold tabular-nums">
                              {rs(r.netCents)}
                            </div>
                            <Button
                              variant="outline"
                              aria-label={t("tm.printPayslip")}
                              className="h-9 shrink-0 rounded-full px-3 sm:px-4"
                              onClick={() => print([slipOf(r, current)])}
                            >
                              <Printer className="size-4" />
                              <span className="hidden sm:inline">{t("tm.payslip")}</span>
                            </Button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}

                {pending.length > 0 && (
                  <div>
                    <div className="flex items-center justify-between bg-amber-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-amber-800 sm:px-5">
                      <span>
                        {t("tm.pendingAdv", {
                          defaultValue: "Advances given · salary not paid yet",
                        })}{" "}
                        · {pending.length}
                      </span>
                      <span>{rs(pendingTotal)}</span>
                    </div>
                    <ul className="divide-y divide-black/5">
                      {pending.map((p) => (
                        <li key={p.employeeId} className="px-4 py-3 sm:px-5">
                          <div className="flex items-center gap-3">
                            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-amber-50 text-sm font-semibold text-amber-700">
                              {p.name.trim().charAt(0).toUpperCase()}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                <span className="truncate text-base font-semibold">{p.name}</span>
                                <span
                                  className={cn(
                                    "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                                    jobStyle(jobOf(p))
                                  )}
                                >
                                  {jobLabel(t, jobOf(p))}
                                </span>
                              </div>
                              <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-1 text-sm text-amber-800">
                                {p.advances.map((a, n) => (
                                  <span key={n}>
                                    {dateLabel(a.givenOn, i18n.language)} · {rs(a.amountCents)}
                                  </span>
                                ))}
                              </div>
                            </div>
                            <div className="shrink-0 text-lg font-semibold tabular-nums text-amber-700">
                              {rs(p.totalCents)}
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </Surface>
        </>
      )}

      <p className="text-xs text-neutral-500">{t("tm.payslipHint")}</p>
    </div>
  )
}