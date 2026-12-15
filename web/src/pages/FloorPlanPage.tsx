import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useNavigate } from "@tanstack/react-router"
import { ArrowLeft, Check, ListOrdered, Pencil, Plus, RotateCw } from "lucide-react"
import { useTranslation } from "react-i18next"
import { FloorMap } from "@/components/tables/FloorMap"
import { FloorDialog } from "@/components/tables/FloorDialogs"
import { floorPictures } from "@/components/tables/table-style"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui-kit/dialog"
import { ChipRow, EmptyState, PageHeader } from "@/components/ui-kit/page"
import {
  ApiError,
  createTable,
  deleteTable,
  getFloorPlan,
  renumberTables,
  updateTable,
  type Floor,
  type FloorPlan,
} from "@/lib/api"
import { useAuth } from "@/lib/auth-context"
import { floorErrorText } from "@/lib/error-text"
import { cn } from "@/lib/utils"

type DialogState = { kind: "floor"; floor: Floor | null } | null
type OrientationApi = { lock?: (o: string) => Promise<void>; unlock?: () => void }
const orientation = () => screen.orientation as unknown as OrientationApi | undefined

export default function FloorPlanPage() {
  const { t } = useTranslation()
  const { session, logout } = useAuth()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const token = session.token
  // Phones and tablets get the full-screen landscape editor; computers keep the normal page
  const touch = window.matchMedia("(pointer: coarse)").matches
  const [portrait, setPortrait] = useState(false)
  const [floorId, setFloorId] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [dialog, setDialog] = useState<DialogState>(null)
  const [renumberOpen, setRenumberOpen] = useState(false)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [error, setError] = useState("")

  const query = useQuery({ queryKey: ["floor"], queryFn: () => getFloorPlan(token) })

  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 401) logout()
  }, [query.error, logout])

  // Touch devices: go full screen and turn sideways; undo it when leaving
  useEffect(() => {
    if (!touch) return
    const mq = window.matchMedia("(orientation: portrait)")
    const on = () => setPortrait(mq.matches)
    on()
    mq.addEventListener("change", on)
    void (async () => {
      try {
        await document.documentElement.requestFullscreen?.()
        await orientation()?.lock?.("landscape")
      } catch {
        /* some browsers refuse; the editor and the rotate hint still work */
      }
    })()
    return () => {
      mq.removeEventListener("change", on)
      try {
        orientation()?.unlock?.()
      } catch {
        /* ignore */
      }
      if (document.fullscreenElement) document.exitFullscreen()?.catch(() => undefined)
    }
  }, [touch])

  const floors = query.data?.floors ?? []
  const activeFloors = floors.filter((f) => f.active)
  const current = floors.find((f) => f.id === floorId) ?? activeFloors[0] ?? floors[0]
  const shown = (query.data?.tables ?? []).filter((x) => x.floorId === current?.id && x.active)
  const toDelete = (query.data?.tables ?? []).find((x) => x.id === deleteId)

  // A drop moves the table on screen at once and saves in the background
  const move = useMutation({
    mutationFn: (m: { id: string; x: number; y: number }) =>
      updateTable(token, m.id, { x: m.x, y: m.y }),
    onError: async (err) => {
      setError(floorErrorText(t, err))
      await qc.invalidateQueries({ queryKey: ["floor"] })
    },
  })

  function onMove(id: string, x: number, y: number) {
    setError("")
    qc.setQueryData<FloorPlan>(["floor"], (old) =>
      old && { ...old, tables: old.tables.map((tb) => (tb.id === id ? { ...tb, x, y } : tb)) }
    )
    move.mutate({ id, x, y })
  }

  const add = useMutation({
    mutationFn: () => createTable(token, { floorId: current!.id }),
    onSuccess: async (r) => {
      setError("")
      await qc.invalidateQueries({ queryKey: ["floor"] })
      setSelectedId(r.id)
    },
    onError: (err) => setError(floorErrorText(t, err)),
  })

  const remove = useMutation({
    mutationFn: (id: string) => deleteTable(token, id),
    onSuccess: async () => {
      setError("")
      setDeleteId(null)
      setSelectedId(null)
      await qc.invalidateQueries({ queryKey: ["floor"] })
    },
    onError: async (err) => {
      setDeleteId(null)
      setError(floorErrorText(t, err))
      await qc.invalidateQueries({ queryKey: ["floor"] })
    },
  })

  const renumber = useMutation({
    mutationFn: () => renumberTables(token),
    onSuccess: async () => {
      setError("")
      await qc.invalidateQueries({ queryKey: ["floor"] })
      setRenumberOpen(false)
    },
    onError: (err) => {
      setError(floorErrorText(t, err))
      setRenumberOpen(false)
    },
  })

  const map = current && (
    <FloorMap
      key={current.id}
      floor={current}
      tables={shown}
      mode="edit"
      selectedId={selectedId}
      reservedHeight={touch ? "0px" : "19rem"}
      onMove={onMove}
      onTap={(tb) => setSelectedId(tb.id)}
      onBackgroundTap={() => setSelectedId(null)}
      onDelete={(tb) => setDeleteId(tb.id)}
    />
  )

  // Both tabs white; the selected one is red with a white border (same as the Tables page)
  const floorChips = (
    <ChipRow>
      {floors.map((f) => {
        const on = f.id === current?.id
        return (
          <button
            key={f.id}
            type="button"
            onClick={() => {
              setFloorId(f.id)
              setSelectedId(null)
            }}
            className={cn(
              "m-[3px] flex shrink-0 touch-manipulation items-center gap-2 rounded-full border-2 px-4 py-1.5 text-sm font-semibold transition-colors",
              on
                ? "border-white bg-red-600 text-white shadow-md ring-2 ring-red-600"
                : "border-black/10 bg-white text-neutral-900 shadow-sm",
              !f.active && "opacity-60"
            )}
          >
            {f.name}
          </button>
        )
      })}
      <button
        type="button"
        aria-label={t("floorPlan.addFloor")}
        onClick={() => setDialog({ kind: "floor", floor: null })}
        className="m-[3px] grid size-9 shrink-0 touch-manipulation place-items-center rounded-full bg-white/90 text-neutral-700 shadow-sm"
      >
        <Plus className="size-4" />
      </button>
      {current && (
        <button
          type="button"
          aria-label={t("floorPlan.editFloor")}
          onClick={() => setDialog({ kind: "floor", floor: current })}
          className="m-[3px] grid size-9 shrink-0 touch-manipulation place-items-center rounded-full bg-white/90 text-neutral-700 shadow-sm"
        >
          <Pencil className="size-4" />
        </button>
      )}
    </ChipRow>
  )

  const dialogs = (
    <>
      {dialog?.kind === "floor" && (
        <FloorDialog token={token} floor={dialog.floor} onClose={() => setDialog(null)} />
      )}

      {/* ✕ on a table: confirm, or explain why it can't be deleted */}
      {toDelete && (
        <Dialog open onOpenChange={(open) => !open && setDeleteId(null)}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>
                {t("floorPlan.deleteTitle", {
                  defaultValue: "Delete table {{name}}?",
                  name: toDelete.name,
                })}
              </DialogTitle>
            </DialogHeader>
            {toDelete.state === "occupied" || toDelete.state === "bill" ? (
              <>
                <p className="text-sm text-neutral-600">
                  {t("floorPlan.inUseText", {
                    defaultValue: "This table is in use right now. Free it first, then delete it.",
                  })}
                </p>
                <DialogFooter>
                  <Button onClick={() => setDeleteId(null)}>
                    {t("floorPlan.ok", { defaultValue: "OK" })}
                  </Button>
                </DialogFooter>
              </>
            ) : toDelete.state === "reserved" ? (
              <>
                <p className="text-sm text-neutral-600">
                  {t("floorPlan.reservedText", {
                    defaultValue:
                      "This table has a reservation. Move the reservation to another table first, then delete it.",
                  })}
                </p>
                <DialogFooter>
                  <Button onClick={() => setDeleteId(null)}>
                    {t("floorPlan.ok", { defaultValue: "OK" })}
                  </Button>
                </DialogFooter>
              </>
            ) : (
              <>
                <p className="text-sm text-neutral-600">
                  {t("floorPlan.deleteText", {
                    defaultValue:
                      "Delete this table? It disappears from the plan and its number is free again. Past orders stay in your history.",
                  })}
                </p>
                <DialogFooter>
                  <Button
                    className="bg-red-600 text-white hover:bg-red-700"
                    disabled={remove.isPending}
                    onClick={() => remove.mutate(toDelete.id)}
                  >
                    {t("floorPlan.deleteGo", { defaultValue: "Yes, delete" })}
                  </Button>
                  <Button variant="outline" onClick={() => setDeleteId(null)}>
                    {t("floorPlan.cancel", { defaultValue: "Cancel" })}
                  </Button>
                </DialogFooter>
              </>
            )}
          </DialogContent>
        </Dialog>
      )}

      {renumberOpen && (
        <Dialog open onOpenChange={(open) => !open && setRenumberOpen(false)}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>
                {t("floorPlan.renumberTitle", { defaultValue: "Auto-number tables?" })}
              </DialogTitle>
            </DialogHeader>
            <p className="text-sm text-neutral-600">
              {t("floorPlan.renumberText", {
                defaultValue:
                  "Tables are numbered 1, 2, 3… floor by floor, left to right, top to bottom. Hidden tables keep their names.",
              })}
            </p>
            <DialogFooter>
              <Button disabled={renumber.isPending} onClick={() => renumber.mutate()}>
                {t("floorPlan.renumberGo", { defaultValue: "Yes, number them" })}
              </Button>
              <Button variant="outline" onClick={() => setRenumberOpen(false)}>
                {t("floorPlan.cancel", { defaultValue: "Cancel" })}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  )

  // ---------- Phone / tablet: full-screen landscape editor ----------
  if (touch) {
    return (
      <div className="fixed inset-0 z-[45] overflow-hidden bg-neutral-950">
        {current && (
          <div
            aria-hidden
            className="absolute inset-0 scale-125 bg-cover bg-center opacity-50 blur-2xl"
            style={{
              backgroundImage: `url(${import.meta.env.BASE_URL}${floorPictures(current).tiny})`,
            }}
          />
        )}
        <div className="absolute inset-0 flex items-center justify-center">
          {query.isSuccess && map}
          {query.isSuccess && !current && (
            <EmptyState>{t("tables.emptyBoss")}</EmptyState>
          )}
        </div>

        <div className="absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-2 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-[max(0.5rem,env(safe-area-inset-top))]">
          <div className="min-w-0 flex-1">{query.isSuccess && floorChips}</div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              variant="secondary"
              size="icon"
              className="size-10 rounded-full shadow-md"
              aria-label={t("floorPlan.renumber", { defaultValue: "Auto-number" })}
              disabled={!current || shown.length === 0}
              onClick={() => setRenumberOpen(true)}
            >
              <ListOrdered className="size-4" />
            </Button>
            <Button
              size="icon"
              className="size-10 rounded-full bg-red-600 text-white shadow-md hover:bg-red-700"
              aria-label={t("floorPlan.addTable")}
              disabled={!current || !current.active || add.isPending}
              onClick={() => add.mutate()}
            >
              <Plus className="size-5" />
            </Button>
            <Button
              className="h-10 rounded-full bg-white px-4 font-semibold text-neutral-900 shadow-md hover:bg-neutral-100"
              onClick={() => navigate({ to: "/tables" })}
            >
              <Check className="size-4" />
              {t("floorPlan.saveBack", { defaultValue: "Save" })}
            </Button>
          </div>
        </div>

        {error && (
          <p className="absolute inset-x-0 bottom-3 z-10 mx-auto w-fit max-w-[90%] rounded-full bg-black/70 px-4 py-2 text-sm text-red-300">
            {error}
          </p>
        )}
        {query.isError && (
          <div className="absolute inset-0 z-10 grid place-items-center">
            <Button variant="secondary" onClick={() => query.refetch()}>
              {t("login.retry")}
            </Button>
          </div>
        )}
        {portrait && (
          <div className="absolute inset-x-0 bottom-14 z-10 flex justify-center px-4">
            <div className="flex items-center gap-2 rounded-full bg-black/70 px-4 py-2 text-sm text-white">
              <RotateCw className="size-4" />
              {t("tables.rotate", { defaultValue: "Turn your device sideways for a bigger map" })}
            </div>
          </div>
        )}
        {dialogs}
      </div>
    )
  }

  // ---------- Computer: normal page ----------
  return (
    <div className="w-full space-y-4">
      <div>
        <Link
          to="/settings"
          className="mb-1 flex w-fit items-center gap-1 text-sm font-medium text-red-600"
        >
          <ArrowLeft className="size-4" />
          {t("nav.settings")}
        </Link>
        <PageHeader
          title={t("nav.floorPlan")}
          subtitle={t("floorPlan.hint")}
          actions={
            <div className="flex gap-2">
              <Button
                variant="outline"
                className="h-10 rounded-full px-3.5 sm:px-4"
                aria-label={t("floorPlan.renumber", { defaultValue: "Auto-number" })}
                disabled={!current || shown.length === 0}
                onClick={() => setRenumberOpen(true)}
              >
                <ListOrdered className="size-4" />
                <span className="hidden sm:inline">
                  {t("floorPlan.renumber", { defaultValue: "Auto-number" })}
                </span>
              </Button>
              <Button
                className="h-10 rounded-full bg-red-600 px-3.5 text-white hover:bg-red-700 sm:px-5"
                aria-label={t("floorPlan.addTable")}
                disabled={!current || !current.active || add.isPending}
                onClick={() => add.mutate()}
              >
                <Plus className="size-4" />
                <span className="hidden sm:inline">{t("floorPlan.addTable")}</span>
              </Button>
              <Button
                asChild
                className="h-10 rounded-full bg-neutral-900 px-4 text-white hover:bg-neutral-800 sm:px-5"
              >
                <Link to="/tables">
                  <Check className="size-4" />
                  {t("floorPlan.saveBack", { defaultValue: "Save" })}
                </Link>
              </Button>
            </div>
          }
        />
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}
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

      {query.isSuccess && (
        <>
          {floorChips}
          {!current && <EmptyState>{t("tables.emptyBoss")}</EmptyState>}
          {map}
        </>
      )}

      {dialogs}
    </div>
  )
}