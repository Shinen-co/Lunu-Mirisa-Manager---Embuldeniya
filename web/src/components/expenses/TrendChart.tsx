import { useState } from "react"
import { useTranslation } from "react-i18next"
import { rs } from "@/components/team/team-utils"
import { Surface } from "@/components/ui-kit/page"
import { monthLabel } from "@/lib/months"
import { cn } from "@/lib/utils"

export type TrendPoint = { month: string; valueCents: number }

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
  const raw = maxCents > 0 ? ((maxCents / 100) * 1.1) / 4 : 25_000
  const mag = 10 ** Math.floor(Math.log10(raw))
  const n = raw / mag
  const step = ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((s) => s >= n) ?? 10) * mag
  const ticks = [0, 1, 2, 3, 4].map((i) => Math.round(step * i * 100))
  return { top: ticks[4], ticks }
}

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

export function TrendChart({
  points,
  selected,
  onSelect,
  locale,
  title,
}: {
  points: TrendPoint[] // oldest first
  selected: string
  onSelect: (month: string) => void
  locale: string
  title: string
}) {
  const { t } = useTranslation()
  const [hover, setHover] = useState<string | null>(null)
  const n = points.length
  if (n === 0) return null

  const { top, ticks } = niceScale(Math.max(0, ...points.map((p) => p.valueCents)))
  const found = points.findIndex((p) => p.month === (hover ?? selected))
  const idx = found >= 0 ? found : n - 1
  const cur = points[idx]
  const prev = idx > 0 ? points[idx - 1] : null
  const change =
    prev && prev.valueCents > 0
      ? Math.round(((cur.valueCents - prev.valueCents) / prev.valueCents) * 100)
      : null

  const xOf = (i: number) => ((i + 0.5) / n) * 100
  const yOf = (c: number) => 100 - (c / top) * 100
  const pts = points.map((p, i) => ({ x: xOf(i), y: yOf(p.valueCents) }))
  const line = curve(pts)
  const area = `${line} L ${pts[n - 1].x} 100 L ${pts[0].x} 100 Z`

  return (
    <Surface className="p-4 sm:p-5">
      <div className="mb-5">
        <div className="text-xs font-medium text-neutral-500">
          {title} · {monthLabel(cur.month, locale)}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-2.5">
          <span className="text-3xl font-semibold tracking-tight tabular-nums">
            {rs(cur.valueCents)}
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
              {t("ex.vsPrev", {
                defaultValue: "vs {{month}}",
                month: axisMonth(prev.month, locale),
              })}
            </span>
          )}
        </div>
      </div>

      <div className="relative ml-10 h-40 sm:h-48" onMouseLeave={() => setHover(null)}>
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
            <linearGradient id="money-out-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#dc2626" stopOpacity="0.3" />
              <stop offset="100%" stopColor="#dc2626" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={area} fill="url(#money-out-fill)" />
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

        {points.map((p, i) => {
          const active = i === idx
          if (p.valueCents === 0 && !active) return null
          return (
            <span
              key={p.month}
              className={cn(
                "pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full transition-all duration-200",
                active
                  ? "size-4 border-[3px] border-white bg-red-600 shadow-[0_0_0_4px_rgba(220,38,38,0.2),0_2px_6px_rgba(0,0,0,0.25)]"
                  : "size-2.5 border-2 border-red-500 bg-white"
              )}
              style={{ left: `${xOf(i)}%`, top: `${yOf(p.valueCents)}%` }}
            />
          )
        })}

        <div className="absolute inset-0 flex">
          {points.map((p) => (
            <button
              key={p.month}
              type="button"
              aria-label={`${monthLabel(p.month, locale)} ${rs(p.valueCents)}`}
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