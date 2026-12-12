import { useState, type FormEvent } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Plus, X } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui-kit/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  createCategory,
  createItem,
  updateCategory,
  updateItem,
  type MenuCategory,
  type MenuItem,
  type MenuPortion,
} from "@/lib/api"
import { menuErrorText } from "@/lib/error-text"
import { rupeesToCents } from "@/lib/money"
import { cn } from "@/lib/utils"

// After a successful change: refresh the menu, then close the dialog
function useDone(onClose: () => void) {
  const qc = useQueryClient()
  return async () => {
    await qc.invalidateQueries({ queryKey: ["menu"] })
    onClose()
  }
}

type Row = { key: string; id?: string; name: string; priceText: string }

let rowCounter = 0
const newKey = () => `row-${++rowCounter}`

const PRESETS = ["small", "medium", "large", "half", "full", "regular"] as const

// ---------- Add or edit an item ----------

export function ItemDialog({
  token,
  categories,
  item,
  portions,
  defaultCategoryId,
  onClose,
}: {
  token: string
  categories: MenuCategory[]
  item: MenuItem | null // null = adding a new item
  portions: MenuPortion[] // this item's active sizes
  defaultCategoryId: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const done = useDone(onClose)
  const [name, setName] = useState(item?.name ?? "")
  const [categoryId, setCategoryId] = useState(item?.categoryId ?? defaultCategoryId)
  const [mode, setMode] = useState<"one" | "sizes">(portions.length > 0 ? "sizes" : "one")
  const [priceText, setPriceText] = useState(item ? String(item.priceCents / 100) : "")
  const [rows, setRows] = useState<Row[]>(() =>
    portions.map((p) => ({
      key: newKey(),
      id: p.id,
      name: p.name,
      priceText: String(p.priceCents / 100),
    }))
  )
  const [error, setError] = useState("")

  const singleCents = rupeesToCents(priceText)
  const rowCents = rows.map((r) => rupeesToCents(r.priceText))
  const sizesValid =
    rows.length > 0 && rows.every((r, i) => r.name.trim() !== "" && rowCents[i] !== null)
  const priceOk = mode === "sizes" ? sizesValid : singleCents !== null

  function chooseMode(next: "one" | "sizes") {
    setMode(next)
    if (next === "sizes" && rows.length === 0) {
      setRows([{ key: newKey(), name: "", priceText: priceText }])
    }
  }

  function addRow(rowName = "") {
    if (rows.length >= 8) return
    if (rowName && rows.some((r) => r.name.trim().toLowerCase() === rowName.toLowerCase())) return
    setRows([...rows, { key: newKey(), name: rowName, priceText: "" }])
  }

  function patchRow(key: string, patch: Partial<Row>) {
    setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  }

  const save = useMutation({
    mutationFn: async () => {
      const sizes = rows.map((r, i) => ({
        id: r.id,
        name: r.name.trim(),
        priceCents: rowCents[i] as number,
      }))
      if (!item) {
        await createItem(
          token,
          mode === "sizes"
            ? { categoryId, name: name.trim(), portions: sizes }
            : { categoryId, name: name.trim(), priceCents: singleCents as number }
        )
        return
      }
      const patch: Parameters<typeof updateItem>[2] = {}
      if (name.trim() !== item.name) patch.name = name.trim()
      if (categoryId !== item.categoryId) patch.categoryId = categoryId
      if (mode === "sizes") {
        patch.portions = sizes
      } else {
        if (portions.length > 0) patch.portions = [] // switching back to one price
        if (portions.length > 0 || singleCents !== item.priceCents) {
          patch.priceCents = singleCents as number
        }
      }
      if (Object.keys(patch).length === 0) return
      await updateItem(token, item.id, patch)
    },
    onSuccess: done,
    onError: (err) => setError(menuErrorText(t, err)),
  })

  const toggleHidden = useMutation({
    mutationFn: async () => {
      await updateItem(token, item!.id, { active: !item!.active })
    },
    onSuccess: done,
    onError: (err) => setError(menuErrorText(t, err)),
  })

  const canSave = name.trim().length > 0 && priceOk && !save.isPending

  function submit(e: FormEvent) {
    e.preventDefault()
    setError("")
    save.mutate()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[92svh] overflow-y-auto sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle>{item ? t("menu.editItem") : t("menu.newItem")}</DialogTitle>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="item-name">{t("menu.name")}</Label>
            <Input
              id="item-name"
              value={name}
              maxLength={60}
              autoComplete="off"
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label>{t("menu.category")}</Label>
            <div className="flex flex-wrap gap-2">
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategoryId(c.id)}
                  className={cn(
                    "touch-manipulation select-none rounded-full px-4 py-2 text-sm font-medium",
                    c.id === categoryId
                      ? "bg-red-600 text-white"
                      : "bg-white text-neutral-700 ring-1 ring-black/10"
                  )}
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-1 rounded-full bg-neutral-100 p-1">
              {(["one", "sizes"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => chooseMode(m)}
                  className={cn(
                    "touch-manipulation select-none rounded-full py-2 text-sm font-semibold transition-colors",
                    mode === m ? "bg-white shadow-sm" : "text-neutral-500"
                  )}
                >
                  {m === "one" ? t("menu.onePrice") : t("menu.sizes")}
                </button>
              ))}
            </div>

            {mode === "one" ? (
              <div className="space-y-2">
                <Label htmlFor="item-price">{t("menu.price")}</Label>
                <Input
                  id="item-price"
                  inputMode="decimal"
                  autoComplete="off"
                  value={priceText}
                  onChange={(e) => setPriceText(e.target.value.replace(/[^\d.]/g, ""))}
                />
              </div>
            ) : (
              <div className="space-y-2">
                {rows.map((r) => (
                  <div key={r.key} className="flex items-center gap-2">
                    <Input
                      aria-label={t("menu.sizeName")}
                      placeholder={t("menu.sizeName")}
                      value={r.name}
                      maxLength={30}
                      autoComplete="off"
                      className="min-w-0 flex-1"
                      onChange={(e) => patchRow(r.key, { name: e.target.value })}
                    />
                    <Input
                      aria-label={t("menu.price")}
                      placeholder="Rs"
                      inputMode="decimal"
                      autoComplete="off"
                      value={r.priceText}
                      className="w-28"
                      onChange={(e) =>
                        patchRow(r.key, {
                          priceText: e.target.value.replace(/[^\d.]/g, ""),
                        })
                      }
                    />
                    <button
                      type="button"
                      aria-label={t("menu.removeSize")}
                      onClick={() => setRows(rows.filter((x) => x.key !== r.key))}
                      className="shrink-0 rounded-full p-2 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
                    >
                      <X className="size-4" />
                    </button>
                  </div>
                ))}

                <div className="flex flex-wrap gap-2 pt-1">
                  {PRESETS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => addRow(t(`menu.presets.${p}`))}
                      className="touch-manipulation select-none rounded-full bg-neutral-100 px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-200"
                    >
                      + {t(`menu.presets.${p}`)}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => addRow()}
                    className="flex touch-manipulation select-none items-center gap-1 rounded-full border border-dashed border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-500"
                  >
                    <Plus className="size-3.5" />
                    {t("menu.addSize")}
                  </button>
                </div>
              </div>
            )}
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}

          <DialogFooter className="gap-2">
            {item && (
              <Button
                type="button"
                variant="outline"
                disabled={toggleHidden.isPending}
                onClick={() => {
                  setError("")
                  toggleHidden.mutate()
                }}
              >
                {item.active ? t("menu.hide") : t("menu.show")}
              </Button>
            )}
            <Button type="submit" disabled={!canSave}>
              {t("staff.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ---------- Add or rename a category ----------

export function CategoryDialog({
  token,
  category,
  onClose,
}: {
  token: string
  category: MenuCategory | null // null = adding a new category
  onClose: () => void
}) {
  const { t } = useTranslation()
  const done = useDone(onClose)
  const [name, setName] = useState(category?.name ?? "")
  const [error, setError] = useState("")

  const save = useMutation({
    mutationFn: async () => {
      if (category) await updateCategory(token, category.id, { name: name.trim() })
      else await createCategory(token, name.trim())
    },
    onSuccess: done,
    onError: (err) => setError(menuErrorText(t, err)),
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    setError("")
    save.mutate()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {category ? t("menu.editCategory") : t("menu.newCategory")}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="cat-name">{t("menu.name")}</Label>
            <Input
              id="cat-name"
              value={name}
              maxLength={60}
              autoComplete="off"
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("staff.cancel")}
            </Button>
            <Button type="submit" disabled={name.trim().length === 0 || save.isPending}>
              {t("staff.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}