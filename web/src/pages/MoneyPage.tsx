import { useEffect, useState, type ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"
import {
  Boxes,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Coins,
  History,
  ShieldCheck,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
  type LucideIcon,
} from "lucide-react"
import { useTranslation } from "react-i18next"
import { InOutChart } from "@/components/money/InOutChart"
import { rs } from "@/components/team/team-utils"
import { Button } from "@/components/ui/button"
import { PageHeader, Surface } from "@/components/ui-kit/page"
import { ApiError, getMoney, type MoneyMonth } from "@/lib/api"
import { useAuth } from "@/lib/auth-context"
import { LOCALE, colomboMonth, monthLabel, shiftMonth } from "@/lib/months"
import { cn } from "@/lib/utils"

const signed = (cents: number) => `${cents < 0 ? "- " : ""}${rs(Math.abs(cents))}`

const METHODS: Record<string, { label: string; color: string }> = {
  cash: { label: "Cash", color: "bg-emerald-500" },
  card: { label: "Card", color: "bg-sky-500" },
  other: { label: "Other", color: "bg-violet-500" },
  unknown: { label: "Not recorded", color: "bg-neutral-400" },
}

const TYPES: Record<string, { label: string; color: string }> = {
  dine_in: { label: "Dine-in", color: "bg-red-500" },
  takeaway: { label: "Takeaway", color: "bg-amber-500" },
  phone: { label: "Phone orders", color: "bg-sky-500" },
  delivery: { label: "Delivery", color: "bg-violet-500" },
}

const SOURCES: Record<
  string,
  { label: string; hint: string; color: string; href: string; link: string }
> = {
  salary: {
    label: "Staff pay",
    hint: "Salaries paid at month end",
    color: "bg-sky-500",
    href: "#/staff",
    link: "Open Staff",
  },
  advance: {
    label: "Staff advances",
    hint: "Money given before pay day",
    color: "bg-amber-500",
    href: "#/staff",
    link: "Open Staff",
  },
  purchase: {
    label: "Restock",
    hint: "Ingredients bought",
    color: "bg-emerald-500",
    href: "#/restock",
    link: "Open Restock",
  },
  manual: {
    label: "Bills",
    hint: "Rent, electricity, gas and the rest",
    color: "bg-violet-500",
    href: "#/expenses",
    link: "Open Expenses",
  },
}

const CHECKS: Record<string, string> = {
  salary: "Salaries paid in Staff match Salaries in Expenses",
  advance: "Advances given in Staff match Advances in Expenses",
  purchase: "Deliveries in Restock match Restock in Expenses",
  method: "Every paid order has a payment method",
}

function Bubble({ icon: Icon, className }: { icon: LucideIcon; className: string }) {
  return (
    <span
      className={cn("flex size-10 shrink-0 items-center justify-center rounded-2xl", className)}
    >
      <Icon className="size-5" />
    </span>
  )
}

function Section({
  icon,
  tint,
  title,
  hint,
  children,
}: {
  icon: LucideIcon
  tint: string
  title: string
  hint?: string
  children: ReactNode
}) {
  return (
    <Surface className="space-y-4 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <Bubble icon={icon} className={tint} />
        <div className="min-w-0">
          <h2 className="text-base font-semibold leading-tight">{title}</h2>
          {hint && <p className="mt-0.5 text-sm text-neutral-500">{hint}</p>}
        </div>
      </div>
      {children}
    </Surface>
  )
}

function BarRow({
  color,
  label,
  note,
  cents,
  pct,
  href,
  linkLabel,
}: {
  color: string
  label: string
  note?: string
  cents: number
  pct: number
  href?: string
  linkLabel?: string
}) {
  return (
    <li className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2">
          <span className={cn("size-2.5 shrink-0 rounded-full", color)} />
          <span className="truncate text-sm font-medium">{label}</span>
          {note && <span className="hidden truncate text-xs text-neutral-400 sm:inline">{note}</span>}
        </span>
        <span className="shrink-0 text-sm font-semibold tabular-nums">
          {rs(cents)} <span className="text-xs font-normal text-neutral-500">· {pct}%</span>
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-neutral-100">
        <div className={cn("h-full rounded-full", color)} style={{ width: `${pct}%` }} />
      </div>
      {href && linkLabel && (
        <a href={href} className="inline-block text-xs font-semibold text-red-600">
          {linkLabel} →
        </a>
      )}
    </li>
  )
}

// One bar that shows where the money you took in went, ending with what is left over
function Flow({ d }: { d: MoneyMonth }) {
  const { t } = useTranslation()
  const denom = Math.max(d.income.totalCents, d.outgoing.totalCents)
  if (denom === 0) return null
  const leftover = Math.max(0, d.profitCents)
  const parts = [
    ...d.outgoing.bySource
      .filter((s) => s.totalCents > 0)
      .map((s) => ({
        key: s.source,
        label: t(`mo.src.${s.source}`, { defaultValue: SOURCES[s.source].label }),
        color: SOURCES[s.source].color,
        cents: s.totalCents,
      })),
    ...(leftover > 0
      ? [
          {
            key: "left",
            label: t("mo.leftOver", { defaultValue: "Left over (profit)" }),
            color: "bg-lime-400",
            cents: leftover,
          },
        ]
      : []),
  ]
  const over = d.outgoing.totalCents - d.income.totalCents

  return (
    <Section
      icon={Coins}
      tint="bg-amber-100 text-amber-700"
      title={t("mo.flowTitle", { defaultValue: "Where your sales went" })}
      hint={t("mo.flowSub", {
        defaultValue: "Everything you took in, split by where it was spent. Green is what you keep.",
      })}
    >
      <div className="flex h-5 gap-0.5 overflow-hidden rounded-full bg-neutral-100">
        {parts.map((p) => (
          <div
            key={p.key}
            className={cn("h-full first:rounded-l-full last:rounded-r-full", p.color)}
            style={{ width: `${(p.cents / denom) * 100}%` }}
            title={`${p.label} ${rs(p.cents)}`}
          />
        ))}
      </div>
      <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center justify-between gap-3 text-sm">
            <span className="flex min-w-0 items-center gap-2">
              <span className={cn("size-3 shrink-0 rounded-sm", p.color)} />
              <span className="truncate">{p.label}</span>
            </span>
            <span className="shrink-0 font-semibold tabular-nums">
              {rs(p.cents)}{" "}
              <span className="text-xs font-normal text-neutral-500">
                · {Math.round((p.cents / denom) * 100)}%
              </span>
            </span>
          </li>
        ))}
      </ul>
      {over > 0 && (
        <p className="rounded-xl bg-red-50 px-4 py-2.5 text-sm font-medium text-red-700">
          {t("mo.overspent", {
            defaultValue: "You spent {{amount}} more than you took in this month.",
            amount: rs(over),
          })}
        </p>
      )}
    </Section>
  )
}

export default function MoneyPage() {
  const { t, i18n } = useTranslation()
  const { session, logout } = useAuth()
  const token = session.token
  const locale = LOCALE[i18n.language] ?? "en-GB"
  const [month, setMonth] = useState(colomboMonth)
  const [showDays, setShowDays] = useState(false)

  const query = useQuery({
    queryKey: ["money", month],
    queryFn: () => getMoney(token, month),
  })

  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 401) logout()
  }, [query.error, logout])

  const d = query.data
  const pctOf = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0)
  const shortMonth = (m: string) =>
    new Date(`${m}-01T00:00:00Z`).toLocaleDateString(locale, {
      month: "short",
      year: "2-digit",
      timeZone: "UTC",
    })
  const dayLabel = (day: string) =>
    new Date(`${day}T00:00:00Z`).toLocaleDateString(locale, {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    })
  const maxProfit = d
    ? Math.max(1, ...d.trend.map((p) => Math.abs(p.incomeCents - p.outgoingCents)))
    : 1

  return (
    <div className="w-full space-y-4">
      <PageHeader
        title={t("nav.money")}
        subtitle={t("mo.subtitle", {
          defaultValue: "All the money in the restaurant, in one place.",
        })}
      />

      <div className="inline-flex items-center gap-1 rounded-full bg-white p-1 shadow-sm ring-1 ring-black/5">
        <Button
          variant="ghost"
          size="icon"
          className="size-9 rounded-full"
          aria-label="‹"
          onClick={() => setMonth(shiftMonth(month, -1))}
        >
          <ChevronLeft className="size-4" />
        </Button>
        <span className="min-w-36 text-center text-sm font-semibold">
          {monthLabel(month, locale)}
        </span>
        <Button
          variant="ghost"
          size="icon"
          className="size-9 rounded-full"
          aria-label="›"
          disabled={month >= colomboMonth()}
          onClick={() => setMonth(shiftMonth(month, 1))}
        >
          <ChevronRight className="size-4" />
        </Button>
      </div>

      {query.isPending && <p className="text-neutral-500">…</p>}
      {query.isError && (
        <div className="space-y-3">
          <p className="text-sm text-red-600">
            {t("stock.errors.generic", { defaultValue: "Something went wrong. Please try again." })}
          </p>
          <Button variant="outline" onClick={() => query.refetch()}>
            {t("login.retry")}
          </Button>
        </div>
      )}

      {d && (
        <>
          {/* ---------- 1. The answer: profit ---------- */}
          <div className="overflow-hidden rounded-3xl bg-gradient-to-br from-neutral-900 via-neutral-900 to-neutral-800 text-white shadow-lg">
            <div className="relative p-5 sm:p-7">
              <div className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-red-600/25 blur-3xl" />
              <div className="relative">
                <div className="text-sm font-medium text-white/60">
                  {t("mo.profitTitle", {
                    defaultValue: "Profit in {{month}}",
                    month: monthLabel(month, locale),
                  })}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-3">
                  <span
                    className={cn(
                      "text-4xl font-semibold tracking-tight tabular-nums sm:text-5xl",
                      d.profitCents >= 0 ? "text-emerald-300" : "text-red-300"
                    )}
                  >
                    {signed(d.profitCents)}
                  </span>
                  {d.prev.incomeCents + d.prev.outgoingCents > 0 && (
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-1 text-xs font-semibold",
                        d.profitCents >= d.prev.profitCents
                          ? "bg-emerald-400/15 text-emerald-300"
                          : "bg-red-400/15 text-red-300"
                      )}
                    >
                      {d.profitCents >= d.prev.profitCents ? "▲" : "▼"}{" "}
                      {rs(Math.abs(d.profitCents - d.prev.profitCents))}{" "}
                      {d.profitCents >= d.prev.profitCents
                        ? t("mo.better", { defaultValue: "better than" })
                        : t("mo.worse", { defaultValue: "worse than" })}{" "}
                      {shortMonth(d.prev.month)}
                    </span>
                  )}
                </div>
                <p className="mt-3 max-w-xl text-sm text-white/70">
                  {t("mo.summary", {
                    defaultValue: "In {{month}} you took in {{income}} and spent {{spent}}.",
                    month: monthLabel(month, locale),
                    income: rs(d.income.totalCents),
                    spent: rs(d.outgoing.totalCents),
                  })}
                </p>
                {month === colomboMonth() && (
                  <div className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-sm">
                    <span className="size-2 animate-pulse rounded-full bg-emerald-400" />
                    <span className="text-white/70">
                      {t("mo.today", { defaultValue: "Today so far" })}
                    </span>
                    <span className="font-semibold tabular-nums">{rs(d.today.salesCents)}</span>
                    <span className="text-white/50">
                      · {t("mo.todayOrders", { defaultValue: "{{n}} paid orders", n: d.today.orders })}
                    </span>
                  </div>
                )}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-px border-t border-white/10 bg-white/10">
              <div className="bg-neutral-900/90 p-4 sm:p-5">
                <div className="flex items-center gap-1.5 text-xs font-medium text-white/60">
                  <TrendingUp className="size-3.5 text-emerald-300" />
                  {t("mo.in", { defaultValue: "Money in" })}
                </div>
                <div className="mt-1 text-[15px] font-semibold tabular-nums text-emerald-300 sm:text-xl">
                  {rs(d.income.totalCents)}
                </div>
                <div className="mt-0.5 text-xs text-white/50">
                  {t("mo.inHint", { defaultValue: "{{n}} paid orders", n: d.income.orders })}
                </div>
              </div>
              <div className="bg-neutral-900/90 p-4 sm:p-5">
                <div className="flex items-center gap-1.5 text-xs font-medium text-white/60">
                  <TrendingDown className="size-3.5 text-red-300" />
                  {t("mo.out", { defaultValue: "Money out" })}
                </div>
                <div className="mt-1 text-[15px] font-semibold tabular-nums text-red-300 sm:text-xl">
                  {rs(d.outgoing.totalCents)}
                </div>
                <div className="mt-0.5 text-xs text-white/50">
                  {t("mo.outHint", {
                    defaultValue: "{{paid}} paid already",
                    paid: rs(d.outgoing.paidCents),
                  })}
                </div>
              </div>
              <div className="bg-neutral-900/90 p-4 sm:p-5">
                <div className="text-xs font-medium text-white/60">
                  {t("mo.stillToPay", { defaultValue: "Still to pay" })}
                </div>
                <div
                  className={cn(
                    "mt-1 text-[15px] font-semibold tabular-nums sm:text-xl",
                    d.outgoing.unpaidCents > 0 ? "text-amber-300" : "text-white/40"
                  )}
                >
                  {rs(d.outgoing.unpaidCents)}
                </div>
                <div className="mt-0.5 text-xs text-white/50">
                  {t("mo.stillHint", { defaultValue: "Bills not paid yet" })}
                </div>
              </div>
            </div>
          </div>

          {d.partial && (
            <p className="rounded-xl bg-sky-50 px-4 py-3 text-sm text-sky-900">
              {t("mo.partial", {
                defaultValue:
                  "The pay of manager accounts is not shown to managers, so these totals can be slightly lower than the owner's.",
              })}
            </p>
          )}

          {/* ---------- 2. Over time, and where it went ---------- */}
          <InOutChart
            points={d.trend.slice(-6)}
            selected={month}
            onSelect={setMonth}
            locale={locale}
          />
          <Flow d={d} />

          {/* ---------- 3. In and out ---------- */}
          <div className="grid gap-4 lg:grid-cols-2">
            <Section
              icon={TrendingUp}
              tint="bg-emerald-100 text-emerald-700"
              title={t("mo.inTitle", { defaultValue: "Money in" })}
              hint={t("mo.inSub", {
                defaultValue: "Everything customers paid for. It comes from the Orders.",
              })}
            >
              {d.income.totalCents === 0 ? (
                <p className="text-sm text-neutral-500">
                  {t("mo.noSales", { defaultValue: "No paid orders in this month yet." })}
                </p>
              ) : (
                <div className="space-y-5">
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-2xl bg-neutral-50 p-3">
                      <div className="text-lg font-semibold tabular-nums">{d.income.orders}</div>
                      <div className="text-xs text-neutral-500">
                        {t("mo.orders", { defaultValue: "Orders" })}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-neutral-50 p-3">
                      <div className="text-lg font-semibold tabular-nums">
                        {rs(d.income.avgCents)}
                      </div>
                      <div className="text-xs text-neutral-500">
                        {t("mo.avg", { defaultValue: "Average order" })}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-emerald-50 p-3">
                      <div className="text-lg font-semibold tabular-nums text-emerald-700">
                        {rs(d.income.totalCents)}
                      </div>
                      <div className="text-xs text-neutral-500">
                        {t("mo.total", { defaultValue: "Total" })}
                      </div>
                    </div>
                  </div>
                  <div className="space-y-3">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                      {t("mo.howPaid", { defaultValue: "How they paid" })}
                    </h3>
                    <ul className="space-y-3">
                      {d.income.byMethod.map((m) => (
                        <BarRow
                          key={m.key}
                          color={METHODS[m.key]?.color ?? "bg-neutral-400"}
                          label={t(`mo.method.${m.key}`, {
                            defaultValue: METHODS[m.key]?.label ?? m.key,
                          })}
                          note={`${m.count}`}
                          cents={m.totalCents}
                          pct={pctOf(m.totalCents, d.income.totalCents)}
                        />
                      ))}
                    </ul>
                  </div>
                  <div className="space-y-3">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                      {t("mo.whatOrdered", { defaultValue: "What kind of orders" })}
                    </h3>
                    <ul className="space-y-3">
                      {d.income.byType.map((m) => (
                        <BarRow
                          key={m.key}
                          color={TYPES[m.key]?.color ?? "bg-neutral-400"}
                          label={t(`mo.type.${m.key}`, {
                            defaultValue: TYPES[m.key]?.label ?? m.key,
                          })}
                          note={`${m.count}`}
                          cents={m.totalCents}
                          pct={pctOf(m.totalCents, d.income.totalCents)}
                        />
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </Section>

            <Section
              icon={TrendingDown}
              tint="bg-red-100 text-red-700"
              title={t("mo.outTitle", { defaultValue: "Money out" })}
              hint={t("mo.outSub", {
                defaultValue: "Everything you paid or owe. Each line comes from another page.",
              })}
            >
              {d.outgoing.totalCents === 0 ? (
                <p className="text-sm text-neutral-500">
                  {t("mo.noSpend", { defaultValue: "Nothing spent in this month yet." })}
                </p>
              ) : (
                <ul className="space-y-4">
                  {d.outgoing.bySource.map((s) => {
                    const meta = SOURCES[s.source]
                    return (
                      <BarRow
                        key={s.source}
                        color={meta.color}
                        label={t(`mo.src.${s.source}`, { defaultValue: meta.label })}
                        note={t(`mo.srcHint.${s.source}`, { defaultValue: meta.hint })}
                        cents={s.totalCents}
                        pct={pctOf(s.totalCents, d.outgoing.totalCents)}
                        href={meta.href}
                        linkLabel={t(`mo.link.${s.source}`, { defaultValue: meta.link })}
                      />
                    )
                  })}
                </ul>
              )}
              {d.outgoing.unpaidCents > 0 && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                  <div className="text-sm font-semibold text-amber-900">
                    {t("mo.unpaidBanner", {
                      defaultValue: "{{amount}} still to pay",
                      amount: rs(d.outgoing.unpaidCents),
                    })}
                  </div>
                  <p className="mt-0.5 text-sm text-amber-800">
                    {t("mo.unpaidHelp", {
                      defaultValue:
                        "These bills are already counted above. Open Expenses and press Pay when you pay them.",
                    })}
                  </p>
                  <a
                    href="#/expenses"
                    className="mt-1.5 inline-block text-sm font-semibold text-red-600"
                  >
                    {t("mo.link.manual", { defaultValue: "Open Expenses" })} →
                  </a>
                </div>
              )}
            </Section>
          </div>

          {/* ---------- 4. What you own ---------- */}
          <div className="grid gap-4 sm:grid-cols-2">
            <Surface className="flex items-start gap-3 p-4 sm:p-5">
              <Bubble icon={Boxes} className="bg-sky-100 text-sky-700" />
              <div className="min-w-0">
                <div className="text-xs font-medium text-neutral-500">
                  {t("mo.stockValue", { defaultValue: "Stock on the shelves" })}
                </div>
                <div className="mt-0.5 text-xl font-semibold tabular-nums">
                  {rs(d.stock.valueCents)}
                </div>
                <p className="mt-1 text-sm text-neutral-500">
                  {t("mo.stockHelp", {
                    defaultValue: "Money sitting in ingredients right now, at what you paid.",
                  })}
                </p>
                <a href="#/stock" className="mt-1.5 inline-block text-xs font-semibold text-red-600">
                  {t("mo.link.stock", { defaultValue: "Open Stock" })} →
                </a>
              </div>
            </Surface>
            <Surface className="flex items-start gap-3 p-4 sm:p-5">
              <Bubble icon={Trash2} className="bg-red-100 text-red-700" />
              <div className="min-w-0">
                <div className="text-xs font-medium text-neutral-500">
                  {t("mo.wasted", { defaultValue: "Food thrown away this month" })}
                </div>
                <div
                  className={cn(
                    "mt-0.5 text-xl font-semibold tabular-nums",
                    d.stock.wastedCents > 0 && "text-red-600"
                  )}
                >
                  {rs(d.stock.wastedCents)}
                </div>
                <p className="mt-1 text-sm text-neutral-500">
                  {t("mo.wastedHelp", {
                    defaultValue: "Already inside your restock cost. Shown so you can see the loss.",
                  })}
                </p>
                <a
                  href="#/wastage"
                  className="mt-1.5 inline-block text-xs font-semibold text-red-600"
                >
                  {t("mo.link.wastage", { defaultValue: "Open Wastage" })} →
                </a>
              </div>
            </Surface>
          </div>

          {/* ---------- 5. Day by day ---------- */}
          {d.days.length > 0 && (
            <Surface className="overflow-hidden">
              <button
                type="button"
                onClick={() => setShowDays(!showDays)}
                className="flex w-full touch-manipulation items-center gap-3 p-4 text-left sm:px-5"
              >
                <Bubble icon={CalendarDays} className="bg-violet-100 text-violet-700" />
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-semibold">
                    {t("mo.daily", { defaultValue: "Day by day" })}
                  </span>
                  <span className="block text-sm text-neutral-500">
                    {t("mo.dailySub", {
                      defaultValue: "{{n}} days with money moving in {{month}}",
                      n: d.days.length,
                      month: monthLabel(month, locale),
                    })}
                  </span>
                </span>
                <span className="shrink-0 rounded-full bg-neutral-100 px-3 py-1 text-sm font-semibold text-neutral-700">
                  {showDays
                    ? t("mo.hide", { defaultValue: "Hide" })
                    : t("mo.show", { defaultValue: "Show" })}
                </span>
              </button>
              {showDays && (
                <div className="border-t border-black/5">
                  <div className="grid grid-cols-[1.2fr_1fr_1fr_1fr] gap-2 bg-neutral-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-neutral-500 sm:px-5">
                    <span>{t("mo.colDay", { defaultValue: "Day" })}</span>
                    <span className="text-right">{t("mo.in", { defaultValue: "Money in" })}</span>
                    <span className="text-right">{t("mo.out", { defaultValue: "Money out" })}</span>
                    <span className="text-right">{t("mo.colNet", { defaultValue: "Left" })}</span>
                  </div>
                  <ul className="divide-y divide-black/5">
                    {d.days.map((x) => {
                      const net = x.incomeCents - x.outgoingCents
                      return (
                        <li
                          key={x.day}
                          className="grid grid-cols-[1.2fr_1fr_1fr_1fr] gap-2 px-4 py-2.5 text-sm sm:px-5"
                        >
                          <span className="font-medium">{dayLabel(x.day)}</span>
                          <span className="text-right tabular-nums text-emerald-700">
                            {rs(x.incomeCents)}
                          </span>
                          <span className="text-right tabular-nums text-red-600">
                            {rs(x.outgoingCents)}
                          </span>
                          <span
                            className={cn(
                              "text-right font-semibold tabular-nums",
                              net < 0 && "text-red-600"
                            )}
                          >
                            {signed(net)}
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )}
            </Surface>
          )}

          {/* ---------- 6. Earlier months ---------- */}
          <Surface className="overflow-hidden">
            <div className="flex items-center gap-3 p-4 sm:px-5">
              <Bubble icon={History} className="bg-neutral-100 text-neutral-700" />
              <div>
                <h2 className="text-base font-semibold leading-tight">
                  {t("mo.earlier", { defaultValue: "Earlier months" })}
                </h2>
                <p className="text-sm text-neutral-500">
                  {t("mo.earlierSub", {
                    defaultValue: "The last 12 months. Tap a month to open it above.",
                  })}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-[1.1fr_1fr_1fr_1fr] gap-2 border-t border-black/5 bg-neutral-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-neutral-500 sm:px-5">
              <span>{t("mo.colMonth", { defaultValue: "Month" })}</span>
              <span className="text-right">{t("mo.in", { defaultValue: "Money in" })}</span>
              <span className="text-right">{t("mo.out", { defaultValue: "Money out" })}</span>
              <span className="text-right">{t("mo.profit", { defaultValue: "Profit" })}</span>
            </div>
            <ul className="divide-y divide-black/5">
              {[...d.trend].reverse().map((p) => {
                const profit = p.incomeCents - p.outgoingCents
                const on = p.month === month
                const empty = p.incomeCents === 0 && p.outgoingCents === 0
                return (
                  <li key={p.month}>
                    <button
                      type="button"
                      onClick={() => setMonth(p.month)}
                      className={cn(
                        "grid w-full touch-manipulation grid-cols-[1.1fr_1fr_1fr_1fr] gap-x-2 gap-y-1.5 px-4 py-3 text-left text-sm sm:px-5",
                        on && "bg-red-50/70",
                        empty && "opacity-50"
                      )}
                    >
                      <span className="font-semibold">{shortMonth(p.month)}</span>
                      <span className="text-right tabular-nums">{rs(p.incomeCents)}</span>
                      <span className="text-right tabular-nums">{rs(p.outgoingCents)}</span>
                      <span
                        className={cn(
                          "text-right font-semibold tabular-nums",
                          profit > 0 && "text-emerald-700",
                          profit < 0 && "text-red-600"
                        )}
                      >
                        {empty ? "-" : signed(profit)}
                      </span>
                      {!empty && (
                        <span className="col-span-4 block h-1 overflow-hidden rounded-full bg-neutral-100">
                          <span
                            className={cn(
                              "block h-full rounded-full",
                              profit >= 0 ? "bg-emerald-500" : "bg-red-500"
                            )}
                            style={{ width: `${Math.round((Math.abs(profit) / maxProfit) * 100)}%` }}
                          />
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          </Surface>

          {/* ---------- 7. Books check (owner) ---------- */}
          {d.checks.length > 0 && (
            <Surface className="space-y-3 p-4 sm:p-5">
              {(() => {
                const bad = d.checks.filter((c) => !c.ok).length
                return (
                  <div className="flex items-center gap-3">
                    <Bubble
                      icon={ShieldCheck}
                      className={bad === 0 ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"}
                    />
                    <div>
                      <h2 className="text-base font-semibold leading-tight">
                        {t("mo.checkTitle", { defaultValue: "Books check" })}
                      </h2>
                      <p
                        className={cn(
                          "text-sm font-medium",
                          bad === 0 ? "text-emerald-700" : "text-red-600"
                        )}
                      >
                        {bad === 0
                          ? t("mo.checkGood", {
                              defaultValue:
                                "All {{n}} checks match. Every rupee is accounted for.",
                              n: d.checks.length,
                            })
                          : t("mo.checkBad", {
                              defaultValue: "{{n}} need your attention.",
                              n: bad,
                            })}
                      </p>
                    </div>
                  </div>
                )
              })()}
              <ul className="divide-y divide-black/5">
                {d.checks.map((c) => (
                  <li key={c.key} className="flex items-start gap-3 py-3">
                    <span
                      className={cn(
                        "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-white",
                        c.ok ? "bg-emerald-500" : "bg-red-500"
                      )}
                    >
                      {c.ok ? <Check className="size-4" /> : <X className="size-4" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">
                        {t(`mo.check.${c.key}`, { defaultValue: CHECKS[c.key] })}
                      </span>
                      <span className="block text-xs text-neutral-500">
                        {c.count
                          ? c.ok
                            ? t("mo.checkNone", { defaultValue: "None missing" })
                            : t("mo.checkMissing", {
                                defaultValue: "{{n}} orders are missing it",
                                n: c.aCents,
                              })
                          : c.ok
                            ? rs(c.aCents)
                            : t("mo.checkDiff", {
                                defaultValue: "{{a}} against {{b}}, a difference of {{diff}}",
                                a: rs(c.aCents),
                                b: rs(c.bCents),
                                diff: rs(Math.abs(c.aCents - c.bCents)),
                              })}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </Surface>
          )}
        </>
      )}
    </div>
  )
}