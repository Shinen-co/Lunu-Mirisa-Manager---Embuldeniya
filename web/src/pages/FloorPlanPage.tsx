import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { ArrowLeft, ListOrdered, Pencil, Plus } from "lucide-react"
import { useTranslation } from "react-i18next"
import { FloorMap } from "@/components/tables/FloorMap"
import { FloorDialog, TableDialog } from "@/components/tables/FloorDialogs"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui-kit/dialog"
import { Chip, ChipRow, EmptyState, PageHeader, Surface } from "@/components/ui-kit/page"
import {
  ApiError,
  createTable,
  getFloorPlan,
  renumberTables,
  updateTable,
  type Floor,
  type FloorPlan,
} from "@/lib/api"
import { useAuth } from "@/lib/auth-context"
import { floorErrorText } from "@/lib/error-text"
import { cn } from "@/lib/utils"

type DialogState =
  | { kind: "table"; id: string }
  | { kind: "floor"; floor: Floor | null }
  | null

export default function FloorPlanPage() {
  const { t } = useTranslation()
  const { session, logout } = useAuth()
  const qc = useQueryClient()
  const token = session.token
  const [floorId, setFloorId] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [dialog, setDialog] = useState<DialogState>(null)
  const [renumberOpen, setRenumberOpen] = useState(false)
  const [error, setError] = useState("")

  const query = useQuery({ queryKey: ["floor"], queryFn: () => getFloorPlan(token) })

  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 401) logout()
  }, [query.error, logout])

  const floors = query.data?.floors ?? []
  const activeFloors = floors.filter((f) => f.active)
  const current = floors.find((f) => f.id === floorId) ?? activeFloors[0] ?? floors[0]
  const onFloor = (query.data?.tables ?? []).filter((x) => x.floorId === current?.id)
  const shown = onFloor.filter((x) => x.active)
  const hidden = onFloor.filter((x) => !x.active)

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

  const dialogTable =
    dialog?.kind === "table" ? query.data?.tables.find((x) => x.id === dialog.id) : undefined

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
          <ChipRow>
            {floors.map((f) => (
              <Chip
                key={f.id}
                active={f.id === current?.id}
                onClick={() => {
                  setFloorId(f.id)
                  setSelectedId(null)
                }}
              >
                <span className={cn(!f.active && "opacity-50")}>{f.name}</span>
              </Chip>
            ))}
            <button
              type="button"
              onClick={() => setDialog({ kind: "floor", floor: null })}
              className="flex shrink-0 items-center gap-1 rounded-full border border-dashed border-neutral-300 px-3.5 py-2 text-sm font-medium text-neutral-500"
            >
              <Plus className="size-4" />
              {t("floorPlan.addFloor")}
            </button>
            {current && (
              <button
                type="button"
                aria-label={t("floorPlan.editFloor")}
                onClick={() => setDialog({ kind: "floor", floor: current })}
                className="shrink-0 rounded-full p-2 text-neutral-400 hover:bg-white hover:text-neutral-700"
              >
                <Pencil className="size-4" />
              </button>
            )}
          </ChipRow>

          {!current && <EmptyState>{t("tables.emptyBoss")}</EmptyState>}

          {current && (
            <FloorMap
              key={current.id}
              floor={current}
              tables={shown}
              mode="edit"
              selectedId={selectedId}
              reservedHeight="19rem"
              onMove={onMove}
              onTap={(tb) => {
                setSelectedId(tb.id)
                setDialog({ kind: "table", id: tb.id })
              }}
            />
          )}

          {current && (
            <section className="space-y-2">
              <h2 className="px-1 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                {t("floorPlan.tablesOn")} ({shown.length})
              </h2>
              {shown.length === 0 && <EmptyState>{t("floorPlan.none")}</EmptyState>}
              {shown.length > 0 && (
                <Surface className="overflow-hidden">
                  <ul className="divide-y divide-black/5">
                    {shown.map((tb) => (
                      <li key={tb.id}>
                        <button
                          type="button"
                          onClick={() => setDialog({ kind: "table", id: tb.id })}
                          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left sm:px-5"
                        >
                          <span className="font-semibold">{tb.name}</span>
                          <Pencil className="size-4 text-neutral-300" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </Surface>
              )}

              {hidden.length > 0 && (
                <>
                  <h3 className="px-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                    {t("floorPlan.hiddenTables")} ({hidden.length})
                  </h3>
                  <Surface className="overflow-hidden opacity-70">
                    <ul className="divide-y divide-black/5">
                      {hidden.map((tb) => (
                        <li key={tb.id}>
                          <button
                            type="button"
                            onClick={() => setDialog({ kind: "table", id: tb.id })}
                            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left sm:px-5"
                          >
                            <span className="font-semibold">{tb.name}</span>
                            <span className="text-sm text-neutral-500">
                              {t("floorPlan.hiddenTag", { defaultValue: "Hidden" })}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </Surface>
                </>
              )}
            </section>
          )}
        </>
      )}

      {dialogTable && (
        <TableDialog
          key={dialogTable.id}
          token={token}
          table={dialogTable}
          floors={activeFloors}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "floor" && (
        <FloorDialog token={token} floor={dialog.floor} onClose={() => setDialog(null)} />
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
    </div>
  )
}