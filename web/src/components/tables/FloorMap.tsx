import { useRef, useState, type PointerEvent } from "react"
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
}: {
  floor: Floor
  tables: DiningTable[]
  mode: "view" | "edit"
  selectedId?: string | null
  reservedHeight?: string // screen height kept free for headers, so the map never scrolls
  onTap?: (table: DiningTable) => void
  onMove?: (id: string, x: number, y: number) => void
}) {
  const { t } = useTranslation()
  const [ratio, setRatio] = useState(16 / 9)
  const [missing, setMissing] = useState(false)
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
      className="relative mx-auto overflow-hidden rounded-2xl bg-neutral-300 shadow-sm"
      style={{
        aspectRatio: String(ratio),
        width: `min(100%, calc((100svh - ${reservedHeight}) * ${ratio}))`,
      }}
    >
      {/* tiny blurry preview: appears at once, the sharp picture fades over it */}
      <div
        aria-hidden
        className="absolute inset-0 scale-110 bg-cover bg-center blur-md"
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
          setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)
        }}
        onError={() => setMissing(true)}
        className="absolute inset-0 size-full select-none object-cover"
      />

      {missing && (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-neutral-600">
          {t("tables.pictureMissing", { file })}
        </div>
      )}

      {tables.map((tb) => {
        const pos = live?.id === tb.id ? live : tb
        const selected = selectedId === tb.id
        // "3" becomes "Table 3"; a name like "Terrace" stays as it is
        const label = /^\d+$/.test(tb.name)
          ? t("tables.tableLabel", { defaultValue: "Table {{name}}", name: tb.name })
          : tb.name
        
        // Text sizes are in "cqw" = % of THIS table's width, so they always fit the tabletop
        const L = label.length
                const nameSize = L <= 7 ? 12.5 : L <= 8 ? 11 : L <= 10 ? 9 : L <= 13 ? 7.5 : 6
        const glow = selected
          ? "drop-shadow(0 0 2px #fff) drop-shadow(0 0 3px #ef4444) drop-shadow(0 0 6px #ef4444)"
          : tb.state === "bill"
            ? "drop-shadow(0 0 4px #f59e0b) drop-shadow(0 3px 3px rgba(0,0,0,0.45))"
            : "drop-shadow(0 3px 3px rgba(0,0,0,0.45))"
        const light = tb.state === "occupied" || tb.state === "bill"
        return (
          <button
            key={tb.id}
            type="button"
            aria-label={label}
            onClick={mode === "view" ? () => onTap?.(tb) : undefined}
            onPointerDown={(e) => down(e, tb)}
            onPointerMove={move}
            onPointerUp={() => up(tb)}
            onPointerCancel={() => {
              drag.current = null
              setLive(null)
            }}
            className={cn(
              "absolute flex -translate-x-1/2 -translate-y-1/2 select-none flex-col items-center justify-center",
              mode === "edit" ? "touch-none cursor-grab active:cursor-grabbing" : "touch-manipulation",
              !tb.active && "opacity-40"
            )}
            style={{
              left: `${pos.x / 10}%`,
              top: `${pos.y / 10}%`,
              width: `${tableSizePct(tb)}%`,
              aspectRatio: String(TABLE_RATIO),
              minWidth: "4.8rem",
              containerType: "inline-size",
              color: tableText[tb.state],
            }}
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
        )
      })}
    </div>
  )
}