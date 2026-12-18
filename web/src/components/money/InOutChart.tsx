import { useState } from "react"
import { useTranslation } from "react-i18next"
import { rs } from "@/components/team/team-utils"
import { Surface } from "@/components/ui-kit/page"
import { monthLabel } from "@/lib/months"
import { cn } from "@/lib/utils"

export type InOutPoint = { month: string; incomeCents: number; outgoingCents: number }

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

function niceScale(maxCents: number) {
  const raw = maxCents > 0 ? ((maxCents / 100) * 1.1) / 4 : 25_000
  const mag = 10 ** Math.floor(Math.log10(raw))
  const n = raw / mag
  const step = ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((s) => s >= n) ?? 10) * mag
  const ticks = [0, 1, 2, 3, 4].map((i) => Math.round(step * i * 100))
  return { top: ticks[4], ticks }
}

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

export function InOutChart({
  points,
  selected,
  onSelect,
  locale,
}: {
  points: InOutPoint[] // oldest first
  selected: string
  onSelect: (month: string) => void
  locale: string
}) {
  const { t } = useTranslation()
  const [hover, setHover] = useState<string | null>(null)
  const n = points.length
  if (n === 0) return null

  const { top, ticks } = niceScale(
    Math.max(0, ...points.flatMap((p) => [p.incomeCents, p.outgoingCents]))
  )
  const found = points.findIndex((p) => p.month === (hover ?? selected))
  const idx = found >= 0 ? found : n - 1
  const cur = points[idx]
  const profit = cur.incomeCents - cur.outgoingCents

  const xOf = (i: number) => ((i + 0.5) / n) * 100
  const yOf = (c: number) => 100 - (c / top) * 100
  const inPts = points.map((p, i) => ({ x: xOf(i), y: yOf(p.incomeCents) }))
  const outPts = points.map((p, i) => ({ x: xOf(i), y: yOf(p.outgoingCents) }))
  const inLine = curve(inPts)
  const outLine = curve(outPts)
  const inArea = `${inLine} L ${inPts[n - 1].x} 100 L ${inPts[0].x} 100 Z`

  return (
    <Surface className="p-4 sm:p-5">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <div className="text-xs font-medium text-neutral-500">
            {t("mo.chartTitle", { defaultValue: "Money in and money out" })} ·{" "}
            {monthLabel(cur.month, locale)}
          </div>
          <div className="mt-1 text-sm text-neutral-500">
            {t("mo.chartHint", { defaultValue: "Hover or tap a month to look at it." })}
          </div>
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <div>
            <div className="flex items-center gap-1.5 text-xs text-neutral-500">
              <span className="size-2 rounded-full bg-emerald-600" />
              {t("mo.in", { defaultValue: "Money in" })}
            </div>
            <div className="font-semibold tabular-nums text-emerald-700">{rs(cur.incomeCents)}</div>
          </div>
          <div>
            <div className="flex items-center gap-1.5 text-xs text-neutral-500">
              <span className="size-2 rounded-full bg-red-600" />
              {t("mo.out", { defaultValue: "Money out" })}
            </div>
            <div className="font-semibold tabular-nums text-red-600">{rs(cur.outgoingCents)}</div>
          </div>
          <div>
            <div className="text-xs text-neutral-500">{t("mo.profit", { defaultValue: "Profit" })}</div>
            <div
              className={cn(
                "font-semibold tabular-nums",
                profit >= 0 ? "text-emerald-700" : "text-red-600"
              )}
            >
              {profit < 0 ? "- " : ""}
              {rs(Math.abs(profit))}
            </div>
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
          className="pointer-events-none absolute inset-y-0 rounded-lg bg-neutral-100/80 transition-all duration-200"
          style={{ left: `${(idx / n) * 100}%`, width: `${100 / n}%` }}
        />

        <svg
          className="pointer-events-none absolute inset-0 size-full overflow-visible"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden
        >
          <defs>
            <linearGradient id="mo-in-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#059669" stopOpacity="0.25" />
              <stop offset="100%" stopColor="#059669" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={inArea} fill="url(#mo-in-fill)" />
          <path
            d={inLine}
            fill="none"
            stroke="#059669"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={outLine}
            fill="none"
            stroke="#dc2626"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        <div
          className="pointer-events-none absolute inset-y-0 w-px bg-neutral-300 transition-all duration-200"
          style={{ left: `${xOf(idx)}%` }}
        />

        {[
          { v: cur.incomeCents, color: "bg-emerald-600" },
          { v: cur.outgoingCents, color: "bg-red-600" },
        ].map((d, k) => (
          <span
            key={k}
            className={cn(
              "pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white shadow-[0_2px_6px_rgba(0,0,0,0.25)] transition-all duration-200",
              d.color
            )}
            style={{ left: `${xOf(idx)}%`, top: `${yOf(d.v)}%` }}
          />
        ))}

        <div className="absolute inset-0 flex">
          {points.map((p) => (
            <button
              key={p.month}
              type="button"
              aria-label={`${monthLabel(p.month, locale)} ${rs(p.incomeCents)} / ${rs(p.outgoingCents)}`}
              className="h-full min-w-0 flex-1 touch-manipulation focus:outline-none"
              onMouseEnter={() => setHover(p.month)}
              onFocus={() => setHover(p.month)}
              onBlur={() => setHover(null)}
              onClick={() => onSelect(p.month)}
            />
          ))}
        </div>
      </div>

      <div className="ml-10 mt-2 flex">
        {points.map((p) => (
          <span
            key={p.month}
            className={cn(
              "min-w-0 flex-1 text-center text-[11px] font-medium",
              p.month === cur.month ? "text-neutral-900" : "text-neutral-400"
            )}
          >
            {axisMonth(p.month, locale)}
          </span>
        ))}
      </div>
    </Surface>
  )
}