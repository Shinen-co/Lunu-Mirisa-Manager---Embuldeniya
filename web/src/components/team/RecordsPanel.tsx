import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Download, Printer } from "lucide-react"
import { useTranslation } from "react-i18next"
import { jobLabel, jobOf, jobStyle } from "@/components/team/jobs"
import { printPayslips, type Payslip } from "@/components/team/payslip"
import { dateLabel, displayPhone, monthLabel, rs } from "@/components/team/team-utils"
import { Button } from "@/components/ui/button"
import { Chip, ChipRow, EmptyState, Surface } from "@/components/ui-kit/page"
import { getRecords, type RecordMonth, type RecordPayment } from "@/lib/api"
import { teamErrorText } from "@/lib/error-text"
import { cn } from "@/lib/utils"

// Same columns for the header and every row (wide screens)
const COLS = "md:grid md:grid-cols-[minmax(0,2.2fr)_minmax(0,1.2fr)_minmax(0,1fr)_7rem] md:gap-x-4"

function shortMonth(month: string, locale: string): string {
  const [y, m] = month.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(locale, {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  })
}

export function RecordsPanel({ token, query }: { token: string; query: string }) {
  const { t, i18n } = useTranslation()
  const tEn = i18n.getFixedT("en")
  const [months, setMonths] = useState(6)
  const [selected, setSelected] = useState<string | null>(null)
  const [blocked, setBlocked] = useState(false)

  const records = useQuery({
    queryKey: ["team", "records", months],
    queryFn: () => getRecords(token, months),
  })
  const q = query.trim().toLowerCase()
  const data = records.data?.months ?? []
  const current =
    data.find((m) => m.month === selected) ??
    data.find((m) => m.payments.length > 0) ??
    data[0]
  const list = current
    ? current.payments.filter((r) => !q || r.name.toLowerCase().includes(q))
    : []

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
    const body = rowsOf.flatMap((m) =>
      m.payments.map((r) => [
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
      ])
    )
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
          {[3, 6, 12].map((n) => (
            <Chip key={n} active={months === n} onClick={() => setMonths(n)}>
              {t("tm.lastMonths", { n })}
            </Chip>
          ))}
        </ChipRow>
        <Button
          variant="outline"
          className="h-10 shrink-0 rounded-full px-3 sm:px-4"
          aria-label={t("tm.exportCsv")}
          disabled={data.every((m) => m.payments.length === 0)}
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
      {records.isSuccess && data.every((m) => m.payments.length === 0) && (
        <EmptyState>{t("tm.noRecords")}</EmptyState>
      )}

      {/* One tile per month: pick the month you want to look at */}
      {data.length > 0 && data.some((m) => m.payments.length > 0) && (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:px-0 [&::-webkit-scrollbar]:hidden">
          {data.map((m) => {
            const on = current?.month === m.month
            return (
              <button
                key={m.month}
                type="button"
                onClick={() => setSelected(m.month)}
                className={cn(
                  "min-w-[8.5rem] shrink-0 touch-manipulation rounded-2xl border p-3 text-left transition-colors",
                  on
                    ? "border-neutral-900 bg-neutral-900 text-white"
                    : "border-black/10 bg-white hover:border-black/30",
                  m.totals.count === 0 && !on && "opacity-60"
                )}
              >
                <span className="block text-xs font-medium opacity-70">
                  {shortMonth(m.month, i18n.language)}
                </span>
                <span className="mt-1 block text-base font-semibold">{rs(m.totals.paidCents)}</span>
                <span className="block text-[11px] opacity-70">
                  {t("tm.recCount", { n: m.totals.count })}
                </span>
              </button>
            )
          })}
        </div>
      )}

      {current && data.some((m) => m.payments.length > 0) && (
        <Surface className="overflow-hidden">
          <div className="flex flex-wrap items-start justify-between gap-3 p-4 sm:p-5">
            <div>
              <h2 className="text-lg font-semibold">{monthLabel(current.month, i18n.language)}</h2>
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
                disabled={current.payments.length === 0}
                onClick={() => exportCsv([current])}
              >
                <Download className="size-4" />
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-y border-black/5 bg-neutral-50 px-4 py-4 sm:grid-cols-4 sm:px-5">
            {[
              { label: t("team.sumPaid"), value: rs(current.totals.paidCents), tone: "text-emerald-700" },
              { label: t("team.sumEarned"), value: rs(current.totals.earnedCents), tone: "" },
              { label: t("team.sumAdvances"), value: rs(current.totals.advancesCents), tone: "" },
              { label: t("tm.statPeople"), value: String(current.totals.count), tone: "" },
            ].map((s) => (
              <div key={s.label}>
                <div className="text-xs text-neutral-500">{s.label}</div>
                <div className={cn("text-base font-semibold", s.tone)}>{s.value}</div>
              </div>
            ))}
          </div>

          {list.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-neutral-500">{t("tm.noRecords")}</p>
          ) : (
            <>
              <div
                className={cn(
                  "hidden px-5 py-2.5 text-xs font-medium text-neutral-500",
                  COLS
                )}
              >
                <span>{t("team.name")}</span>
                <span>{t("team.paid")}</span>
                <span className="text-right">{t("tm.netCol")}</span>
                <span />
              </div>
              <ul className="divide-y divide-black/5 border-t border-black/5">
                {list.map((r) => (
                  <li
                    key={r.id}
                    className={cn("flex items-center gap-3 px-4 py-3.5 sm:px-5 md:items-center", COLS)}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3 md:flex-none">
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-red-50 font-semibold text-red-600">
                        {r.name.trim().charAt(0).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate font-semibold">{r.name}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span
                            className={cn(
                              "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                              jobStyle(jobOf(r))
                            )}
                          >
                            {jobLabel(t, jobOf(r))}
                          </span>
                          <span className="text-xs text-neutral-500 md:hidden">
                            {dateLabel(r.paidOn, i18n.language)} · {t(`team.methods.${r.method}`)}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="hidden text-sm md:block">
                      <div>{dateLabel(r.paidOn, i18n.language)}</div>
                      <div className="text-xs text-neutral-500">{t(`team.methods.${r.method}`)}</div>
                    </div>
                    <div className="text-right font-semibold">{rs(r.netCents)}</div>
                    <Button
                      variant="outline"
                      aria-label={t("tm.printPayslip")}
                      className="h-9 shrink-0 rounded-full px-3 md:w-full"
                      onClick={() => print([slipOf(r, current)])}
                    >
                      <Printer className="size-4" />
                      <span className="hidden sm:inline">{t("tm.payslip")}</span>
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Surface>
      )}

      <p className="text-xs text-neutral-500">{t("tm.payslipHint")}</p>
    </div>
  )
}