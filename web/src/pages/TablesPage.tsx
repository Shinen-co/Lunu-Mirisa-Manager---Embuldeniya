import { useEffect, useMemo, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Maximize2, Pencil, RotateCw, X } from "lucide-react"
import { useTranslation } from "react-i18next"
import { FloorMap } from "@/components/tables/FloorMap"
import { floorPictures, stateDot } from "@/components/tables/table-style"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui-kit/dialog"
import { ChipRow, EmptyState, PageHeader } from "@/components/ui-kit/page"
import { ApiError, getFloorPlan, type DiningTable } from "@/lib/api"
import { useAuth } from "@/lib/auth-context"
import { useIsPhone } from "@/lib/use-phone"
import { cn } from "@/lib/utils"

type OrientationApi = { lock?: (o: string) => Promise<void>; unlock?: () => void }
const orientation = () => screen.orientation as unknown as OrientationApi | undefined

export default function TablesPage() {
  const { t } = useTranslation()
  const { session, logout } = useAuth()
  const token = session.token
  const isBoss = session.user.role === "owner" || session.user.role === "manager"
  const phone = useIsPhone()
  const [floorId, setFloorId] = useState<string | null>(null)
  const [viewPick, setViewPick] = useState<"map" | "list" | null>(null)
  const [maximized, setMaximized] = useState(false)
  const [portrait, setPortrait] = useState(false)
  const [picked, setPicked] = useState<DiningTable | null>(null)
  const touch = window.matchMedia("(pointer: coarse)").matches

   const query = useQuery({
    queryKey: ["floor"],
    queryFn: () => getFloorPlan(token),
    refetchInterval: 2000, // real time: every device sees a table turn red within 2 seconds
  })

  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 401) logout()
  }, [query.error, logout])

  const floors = useMemo(() => (query.data?.floors ?? []).filter((f) => f.active), [query.data])
  const current = floors.find((f) => f.id === floorId) ?? floors[0]
  const tables = useMemo(
    () => (query.data?.tables ?? []).filter((x) => x.active && x.floorId === current?.id),
    [query.data, current]
  )
  const countOn = (id: string) =>
    (query.data?.tables ?? []).filter((x) => x.active && x.floorId === id).length
  const view = viewPick ?? (phone ? "list" : "map")

  // Esc closes the full-screen map
  useEffect(() => {
    if (!maximized) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && leave()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maximized])

  // Know if the device is held upright while the map is full screen (for the rotate hint)
  useEffect(() => {
    if (!maximized) return
    const mq = window.matchMedia("(orientation: portrait)")
    const on = () => setPortrait(mq.matches)
    on()
    mq.addEventListener("change", on)
    return () => mq.removeEventListener("change", on)
  }, [maximized])

  async function enter() {
    setMaximized(true)
    try {
      await document.documentElement.requestFullscreen?.()
      // Phones and tablets: turn sideways (works on Android Chrome; iPhone just shows the hint)
      if (touch) await orientation()?.lock?.("landscape")
    } catch {
      /* some browsers refuse; the overlay and the hint still work */
    }
  }
  function leave() {
    setMaximized(false)
    try {
      orientation()?.unlock?.()
    } catch {
      /* ignore */
    }
    if (document.fullscreenElement) document.exitFullscreen()?.catch(() => undefined)
  }

  // Both tabs white; the selected one is red with a white border
  const floorChips = (
    <ChipRow>
      {floors.map((f) => {
        const on = f.id === current?.id
        return (
          <button
            key={f.id}
            type="button"
            onClick={() => setFloorId(f.id)}
            className={cn(
              "m-[3px] flex shrink-0 touch-manipulation items-center gap-2 rounded-full border-2 px-4 py-1.5 text-sm font-semibold transition-colors",
              on
                ? "border-white bg-red-600 text-white shadow-md ring-2 ring-red-600"
                : "border-black/10 bg-white text-neutral-900 shadow-sm"
            )}
          >
            {f.name}
            <span className="opacity-60">{countOn(f.id)}</span>
          </button>
        )
      })}
    </ChipRow>
  )

  const map = current && (
    <FloorMap
      key={current.id}
      floor={current}
      tables={tables}
      mode="view"
      onTap={setPicked}
      reservedHeight={maximized ? "0px" : "17rem"}
    />
  )

  return (
    <div className="w-full space-y-4">
      <PageHeader
        title={t("nav.tables")}
        subtitle={query.isSuccess ? t("tables.count", { n: tables.length }) : undefined}
        actions={
          isBoss && (
            <Button asChild variant="outline" className="h-10 rounded-full px-3.5 sm:px-4">
              <Link to="/settings/floor-plan">
                <Pencil className="size-4" />
                <span className="hidden sm:inline">{t("tables.editPlan")}</span>
              </Link>
            </Button>
          )
        }
      />

      {query.isPending && <p className="text-neutral-500">…</p>}
      {query.isError && (
        <div className="space-y-3">
          <p className="text-sm text-red-600">
            {t("floorPlan.errors.generic")} ({query.error.message})
          </p>
          <Button variant="outline" onClick={() => query.refetch()}>
            {t("login.retry")}
          </Button>
        </div>
      )}

      {query.isSuccess && floors.length === 0 && (
        <EmptyState>{isBoss ? t("tables.emptyBoss") : t("tables.empty")}</EmptyState>
      )}

      {query.isSuccess && current && !maximized && (
        <>
          {floors.length > 1 && floorChips}

          <div className="flex items-center justify-between gap-3">
            <div className="flex rounded-full bg-neutral-100 p-1">
              {(["map", "list"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setViewPick(v)}
                  className={cn(
                    "touch-manipulation rounded-full px-4 py-1.5 text-sm font-medium",
                    view === v ? "bg-white shadow-sm" : "text-neutral-500"
                  )}
                >
                  {t(`tables.${v}`)}
                </button>
              ))}
            </div>
            <Button variant="outline" className="h-10 rounded-full px-4" onClick={enter}>
              <Maximize2 className="size-4" />
              {t("tables.full")}
            </Button>
          </div>

          {tables.length === 0 && <EmptyState>{t("tables.empty")}</EmptyState>}

          {view === "map" && tables.length > 0 && map}

          {view === "list" && tables.length > 0 && (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
              {tables.map((tb) => (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => setPicked(tb)}
                  className="flex touch-manipulation flex-col items-center gap-1 rounded-2xl border border-black/[0.06] bg-white py-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                >
                  <span className="text-2xl font-semibold">{tb.name}</span>
                  
                  <span className={cn("size-2 rounded-full", stateDot[tb.state])} />
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {maximized && current && (
        <div className="fixed inset-0 z-[45] overflow-hidden bg-neutral-950">
          {/* blurred copy of the picture fills the side areas, so no empty black */}
          <div
            aria-hidden
            className="absolute inset-0 scale-125 bg-cover bg-center opacity-50 blur-2xl"
            style={{
              backgroundImage: `url(${import.meta.env.BASE_URL}${floorPictures(current).tiny})`,
            }}
          />
          {/* the map uses the full screen height */}
          <div className="absolute inset-0 flex items-center justify-center">{map}</div>

          {/* floor tabs + Close float on top of the map */}
          <div className="absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-3 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-[max(0.5rem,env(safe-area-inset-top))]">
            <div className="min-w-0 flex-1">{floors.length > 1 && floorChips}</div>
            <Button
              variant="secondary"
              className="h-10 shrink-0 rounded-full px-4 shadow-md"
              onClick={leave}
            >
              <X className="size-4" />
              {t("tables.closeFull")}
            </Button>
          </div>

          {touch && portrait && (
            <div className="absolute inset-x-0 bottom-4 z-10 flex justify-center px-4">
              <div className="flex items-center gap-2 rounded-full bg-black/70 px-4 py-2 text-sm text-white">
                <RotateCw className="size-4" />
                {t("tables.rotate", {
                  defaultValue: "Turn your device sideways for a bigger map",
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {picked && (
        <Dialog open onOpenChange={(open) => !open && setPicked(null)}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>{t("tables.tableTitle", { name: picked.name })}</DialogTitle>
              <p className="text-sm text-neutral-500">
                                {floors.find((f) => f.id === picked.floorId)?.name}
              </p>
            </DialogHeader>
            <div className="space-y-3 pb-6">
              <div className="flex items-center gap-2 rounded-2xl bg-neutral-50 px-4 py-3 text-sm font-medium">
                <span className={cn("size-2.5 rounded-full", stateDot[picked.state])} />
                {t(`tables.state.${picked.state}`)}
              </div>
              <p className="text-sm text-neutral-500">{t("tables.orderSoon")}</p>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}