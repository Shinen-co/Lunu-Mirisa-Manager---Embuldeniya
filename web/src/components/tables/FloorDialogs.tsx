import { useState, type FormEvent } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Minus, Plus } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui-kit/dialog"
import { Chip } from "@/components/ui-kit/page"
import {
  createFloor,
  updateFloor,
  updateTable,
  type DiningTable,
  type Floor,
  type TableShape,
} from "@/lib/api"
import { floorErrorText } from "@/lib/error-text"

const SHAPES: TableShape[] = ["round", "square", "wide"]

// ---------- Change a table ----------

export function TableDialog({
  token,
  table,
  floors,
  onClose,
}: {
  token: string
  table: DiningTable
  floors: Floor[] // active floors
  onClose: () => void
}) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [name, setName] = useState(table.name)
  const [seats, setSeats] = useState(table.seats)
  const [shape, setShape] = useState<TableShape>(table.shape)
  const [floorId, setFloorId] = useState(table.floorId)
  const [error, setError] = useState("")

  const done = async () => {
    await qc.invalidateQueries({ queryKey: ["floor"] })
    onClose()
  }

  const save = useMutation({
    mutationFn: async () => {
      const patch: Parameters<typeof updateTable>[2] = {}
      if (name.trim() !== table.name) patch.name = name.trim()
      if (seats !== table.seats) patch.seats = seats
      if (shape !== table.shape) patch.shape = shape
      if (floorId !== table.floorId) patch.floorId = floorId
      if (Object.keys(patch).length > 0) await updateTable(token, table.id, patch)
    },
    onSuccess: done,
    onError: (err) => setError(floorErrorText(t, err)),
  })

  const toggle = useMutation({
    mutationFn: async () => {
      await updateTable(token, table.id, { active: !table.active })
    },
    onSuccess: done,
    onError: (err) => setError(floorErrorText(t, err)),
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    setError("")
    save.mutate()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("tables.tableTitle", { name: table.name })}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="table-name">{t("floorPlan.tableName")}</Label>
            <Input
              id="table-name"
              value={name}
              maxLength={12}
              autoComplete="off"
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label>{t("floorPlan.seats")}</Label>
            <div className="flex items-center gap-3">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-11 rounded-full"
                disabled={seats <= 1}
                onClick={() => setSeats(seats - 1)}
              >
                <Minus className="size-4" />
              </Button>
              <span className="w-10 text-center text-2xl font-semibold tabular-nums">{seats}</span>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-11 rounded-full"
                disabled={seats >= 40}
                onClick={() => setSeats(seats + 1)}
              >
                <Plus className="size-4" />
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <Label>{t("floorPlan.shape")}</Label>
            <div className="flex flex-wrap gap-2">
              {SHAPES.map((s) => (
                <Chip key={s} active={shape === s} onClick={() => setShape(s)}>
                  {t(`floorPlan.shapes.${s}`)}
                </Chip>
              ))}
            </div>
          </div>

          {floors.length > 1 && (
            <div className="space-y-2">
              <Label>{t("floorPlan.floor")}</Label>
              <div className="flex flex-wrap gap-2">
                {floors.map((f) => (
                  <Chip key={f.id} active={floorId === f.id} onClick={() => setFloorId(f.id)}>
                    {f.name}
                  </Chip>
                ))}
              </div>
            </div>
          )}

          {error && <p className="text-sm text-red-600">{error}</p>}

          <DialogFooter>
            <Button type="submit" disabled={name.trim().length === 0 || save.isPending}>
              {t("staff.save")}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={toggle.isPending}
              onClick={() => {
                setError("")
                toggle.mutate()
              }}
            >
              {table.active ? t("floorPlan.hideTable") : t("floorPlan.showTable")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ---------- Add or change a floor ----------

export function FloorDialog({
  token,
  floor,
  onClose,
}: {
  token: string
  floor: Floor | null // null = adding a new floor
  onClose: () => void
}) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [name, setName] = useState(floor?.name ?? "")
  const [picture, setPicture] = useState(floor?.backgroundFile ?? "")
  const [error, setError] = useState("")

  const done = async () => {
    await qc.invalidateQueries({ queryKey: ["floor"] })
    onClose()
  }

  const save = useMutation({
    mutationFn: async () => {
      const file = picture.trim() || null
      if (floor) await updateFloor(token, floor.id, { name: name.trim(), backgroundFile: file })
      else await createFloor(token, { name: name.trim(), backgroundFile: file })
    },
    onSuccess: done,
    onError: (err) => setError(floorErrorText(t, err)),
  })

  const toggle = useMutation({
    mutationFn: async () => {
      await updateFloor(token, floor!.id, { active: !floor!.active })
    },
    onSuccess: done,
    onError: (err) => setError(floorErrorText(t, err)),
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    setError("")
    save.mutate()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{floor ? t("floorPlan.editFloor") : t("floorPlan.newFloor")}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="floor-name">{t("floorPlan.floorName")}</Label>
            <Input
              id="floor-name"
              value={name}
              maxLength={40}
              autoComplete="off"
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="floor-picture">{t("floorPlan.picture")}</Label>
            <Input
              id="floor-picture"
              value={picture}
              maxLength={80}
              placeholder="floor-plan.png"
              autoComplete="off"
              onChange={(e) => setPicture(e.target.value)}
            />
            <p className="text-xs text-neutral-500">{t("floorPlan.pictureHint")}</p>
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}

          <DialogFooter>
            <Button type="submit" disabled={name.trim().length === 0 || save.isPending}>
              {t("staff.save")}
            </Button>
            {floor && (
              <Button
                type="button"
                variant="outline"
                disabled={toggle.isPending}
                onClick={() => {
                  setError("")
                  toggle.mutate()
                }}
              >
                {floor.active ? t("floorPlan.hideFloor") : t("floorPlan.showFloor")}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}