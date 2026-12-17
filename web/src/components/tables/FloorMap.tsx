import { useEffect, useRef, useState, type PointerEvent } from "react"
import { X } from "lucide-react"
import { useTranslation } from "react-i18next"
import {
  TABLE_RATIO,
  floorPictures,
  tableIcon,
  tableSizePct,
  tableText,
} from "@/components/tables/table-style"
import type { DiningTable, Floor } from "@/lib/api"
import { cn } from "@/lib/utils"

const clamp = (n: number) => Math.max(0, Math.min(1000, Math.round(n)))
const BASE = import.meta.env.BASE_URL
const MIN_TABLE_PX = 76.8 // 4.8rem
const COMPACT_BELOW_PX = 140 // smaller tables than this show only the number
const seen = new Map<string, number>() // pictures already loaded -> their width/height

// The restaurant picture with the tables on top. Positions are saved as 0-1000 across the
// picture, so they stay put on any screen size. Give it key={floor.id} when the floor changes.
export function FloorMap({
  floor,
  tables,
  mode,
  selectedId,
  reservedHeight = "13rem",
  onTap,
  onMove,
  onDelete,
  onBackgroundTap,
}: {
  floor: Floor
  tables: DiningTable[]
  mode: "view" | "edit"
  selectedId?: string | null
  reservedHeight?: string // screen height kept free for headers, so the map never scrolls
  onTap?: (table: DiningTable) => void
  onMove?: (id: string, x: number, y: number) => void
  onDelete?: (table: DiningTable) => void // edit mode: the red ✕ on the selected table
  onBackgroundTap?: () => void
}) {
  const { t } = useTranslation()
  const [ratio, setRatio] = useState(() => seen.get(floorPictures(floor).file) ?? 16 / 9)
  const [loaded, setLoaded] = useState(() => seen.has(floorPictures(floor).file))
  const [missing, setMissing] = useState(false)
  const [boxW, setBoxW] = useState(0)
  const [live, setLive] = useState<{ id: string; x: number; y: number } | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{
    id: string
    moved: boolean
    sx: number
    sy: number
    pos: { x: number; y: number } | null
  } | null>(null)
  const { file, tiny } = floorPictures(floor)

  // Know how wide the map really is, so small screens get the big-number look
  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth))
    ro.observe(el)
    setBoxW(el.clientWidth)
    return () => ro.disconnect()
  }, [])

  function down(e: PointerEvent<HTMLButtonElement>, tb: DiningTable) {
    if (mode !== "edit") return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { id: tb.id, moved: false, sx: e.clientX, sy: e.clientY, pos: null }
  }

  function move(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current
    const box = boxRef.current
    if (!d || !box) return
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 6) return
    d.moved = true
    const rect = box.getBoundingClientRect()
    const x = clamp(((e.clientX - rect.left) / rect.width) * 1000)
    const y = clamp(((e.clientY - rect.top) / rect.height) * 1000)
    d.pos = { x, y }
    setLive({ id: d.id, x, y })
  }

  function up(tb: DiningTable) {
    if (mode !== "edit") return
    const d = drag.current
    drag.current = null
    setLive(null)
    if (!d) return
    if (d.moved && d.pos) onMove?.(tb.id, d.pos.x, d.pos.y)
    else onTap?.(tb)
  }

  return (
    <div
      ref={boxRef}
      onClick={() => onBackgroundTap?.()}
      className="relative mx-auto overflow-hidden rounded-2xl bg-neutral-300 shadow-sm"
      style={{
        aspectRatio: String(ratio),
        width: `min(100%, calc((100svh - ${reservedHeight}) * ${ratio}))`,
      }}
    >
      {/* tiny blurry preview: appears at once, the sharp picture fades over it */}
      <div
        aria-hidden
        className={cn("absolute inset-0 scale-110 bg-cover bg-center blur-md", loaded && "hidden")}
        style={{ backgroundImage: `url(${BASE}${tiny})` }}
      />
      <img
        key={file}
        src={`${BASE}${file}`}
        alt=""
        draggable={false}
        decoding="async"
        onLoad={(e) => {
                    setMissing(false)
          seen.set(file, e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)
          setLoaded(true)
          setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)
        }}
        onError={() => setMissing(true)}
        className={cn(
          "absolute inset-0 size-full select-none object-cover transition-opacity duration-300",
          loaded ? "opacity-100" : "opacity-0"
        )}
      />

      {missing && (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-neutral-600">
          {t("tables.pictureMissing", { file })}
        </div>
      )}

      {tables.map((tb) => {
        const pos = live?.id === tb.id ? live : tb
        const selected = selectedId === tb.id
        const tablePx = Math.max((boxW * tableSizePct(tb)) / 100, MIN_TABLE_PX)
        const compact = tablePx < COMPACT_BELOW_PX
        const numeric = /^\d+$/.test(tb.name)
        const full = numeric
          ? t("tables.tableLabel", { defaultValue: "Table {{name}}", name: tb.name })
          : tb.name
        // small screens: just the big number; big screens: "Table 3"
        const label = compact ? tb.name : full
        const L = label.length
        // Text sizes are in "cqw" = % of THIS table's width, so they always fit the tabletop
        const nameSize = compact
          ? L <= 2
            ? 26
            : L <= 4
              ? 17
              : L <= 7
                ? 10.5
                : 8
          : L <= 7
            ? 11
            : L <= 8
              ? 10
              : L <= 10
                ? 8.5
                : L <= 13
                  ? 7
                  : 5.8
        const glow = selected
          ? "drop-shadow(0 0 2px #fff) drop-shadow(0 0 3px #ef4444) drop-shadow(0 0 6px #ef4444)"
          : tb.state === "bill"
            ? "drop-shadow(0 0 4px #f59e0b) drop-shadow(0 3px 3px rgba(0,0,0,0.45))"
            : "drop-shadow(0 3px 3px rgba(0,0,0,0.45))"
        const light = tb.state === "occupied" || tb.state === "bill"
        return (
          <div
            key={tb.id}
            onClick={(e) => e.stopPropagation()}
            className={cn("absolute -translate-x-1/2 -translate-y-1/2", !tb.active && "opacity-40")}
            style={{
              left: `${pos.x / 10}%`,
              top: `${pos.y / 10}%`,
              width: `${tableSizePct(tb)}%`,
              aspectRatio: String(TABLE_RATIO),
              minWidth: "4.8rem",
              containerType: "inline-size",
              color: tableText[tb.state],
              zIndex: selected ? 5 : undefined,
            }}
          >
            <button
              type="button"
              aria-label={full}
              onClick={mode === "view" ? () => onTap?.(tb) : undefined}
              onPointerDown={(e) => down(e, tb)}
              onPointerMove={move}
              onPointerUp={() => up(tb)}
              onPointerCancel={() => {
                drag.current = null
                setLive(null)
              }}
              className={cn(
                "absolute inset-0 flex select-none flex-col items-center justify-center",
                mode === "edit" ? "touch-none cursor-grab active:cursor-grabbing" : "touch-manipulation"
              )}
            >
              <img
                src={`${BASE}tables/${tableIcon[tb.state]}`}
                alt=""
                draggable={false}
                decoding="async"
                className="pointer-events-none absolute inset-0 size-full object-contain"
                style={{ filter: glow }}
              />
              <span
                className="relative max-w-[54cqw] truncate font-extrabold leading-none"
                style={{
                  fontSize: `${nameSize}cqw`,
                  textShadow: light
                    ? "0 1px 3px rgba(0,0,0,0.6)"
                    : "0 0 4px rgba(255,255,255,0.9)",
                }}
              >
                {label}
              </span>
            </button>

            {mode === "edit" && selected && onDelete && (
              <button
                type="button"
                aria-label={t("floorPlan.deleteTable", { defaultValue: "Delete table" })}
                onClick={() => onDelete(tb)}
                className="absolute -left-[3%] -top-[3%] z-10 grid size-7 touch-manipulation place-items-center rounded-full bg-red-600 text-white shadow-md ring-2 ring-white"
              >
                <X className="size-4" strokeWidth={3} />
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}