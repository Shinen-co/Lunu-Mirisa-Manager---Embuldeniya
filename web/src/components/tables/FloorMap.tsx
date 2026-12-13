import { useRef, useState, type PointerEvent } from "react"
import { Users } from "lucide-react"
import { useTranslation } from "react-i18next"
import { tableLook } from "@/components/tables/table-style"
import type { DiningTable, Floor } from "@/lib/api"
import { cn } from "@/lib/utils"

const clamp = (n: number) => Math.max(0, Math.min(1000, Math.round(n)))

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
  const file = floor.backgroundFile ?? "floor-plan.png"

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
      <img
        key={file}
        src={`${import.meta.env.BASE_URL}${file}`}
        alt=""
        draggable={false}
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
        const wide = tb.shape === "wide"
        return (
          <button
            key={tb.id}
            type="button"
            aria-label={tb.name}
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
              tb.shape === "round" ? "rounded-full" : "rounded-2xl",
              mode === "edit" ? "touch-none cursor-grab active:cursor-grabbing" : "touch-manipulation",
              !tb.active && "opacity-40",
              tableLook(tb.state, selectedId === tb.id)
            )}
            style={{
              left: `${pos.x / 10}%`,
              top: `${pos.y / 10}%`,
              width: wide ? "10%" : "6.5%",
              aspectRatio: wide ? "1.7" : "1",
              minWidth: wide ? "4.5rem" : "2.9rem",
            }}
          >
            <span className="text-[clamp(0.8rem,1.7vw,1.25rem)] font-bold leading-none">
              {tb.name}
            </span>
            <span className="mt-0.5 flex items-center gap-0.5 text-[10px] leading-none opacity-70">
              <Users className="size-2.5" />
              {tb.seats}
            </span>
          </button>
        )
      })}
    </div>
  )
}