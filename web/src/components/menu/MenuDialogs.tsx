import { useState, type FormEvent } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  createCategory,
  createItem,
  updateCategory,
  updateItem,
  type MenuCategory,
  type MenuItem,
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

// ---------- Add or edit an item ----------

export function ItemDialog({
  token,
  categories,
  item,
  defaultCategoryId,
  onClose,
}: {
  token: string
  categories: MenuCategory[]
  item: MenuItem | null // null = adding a new item
  defaultCategoryId: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const done = useDone(onClose)
  const [name, setName] = useState(item?.name ?? "")
  const [priceText, setPriceText] = useState(
    item ? String(item.priceCents / 100) : ""
  )
  const [categoryId, setCategoryId] = useState(item?.categoryId ?? defaultCategoryId)
  const [error, setError] = useState("")

  const priceCents = rupeesToCents(priceText)

  const save = useMutation({
    mutationFn: async () => {
      if (priceCents === null) throw new Error("bad_price")
      if (!item) {
        return createItem(token, { categoryId, name: name.trim(), priceCents })
      }
      const patch: {
        name?: string
        priceCents?: number
        categoryId?: string
      } = {}
      if (name.trim() !== item.name) patch.name = name.trim()
      if (priceCents !== item.priceCents) patch.priceCents = priceCents
      if (categoryId !== item.categoryId) patch.categoryId = categoryId
      if (Object.keys(patch).length === 0) return { ok: true }
      return updateItem(token, item.id, patch)
    },
    onSuccess: done,
    onError: (err) =>
      setError(
        err instanceof Error && err.message === "bad_price"
          ? t("menu.errors.bad_price")
          : menuErrorText(t, err)
      ),
  })

  const toggleHidden = useMutation({
    mutationFn: () => updateItem(token, item!.id, { active: !item!.active }),
    onSuccess: done,
    onError: (err) => setError(menuErrorText(t, err)),
  })

  const canSave = name.trim().length > 0 && priceCents !== null && !save.isPending

  function submit(e: FormEvent) {
    e.preventDefault()
    setError("")
    save.mutate()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{item ? t("menu.editItem") : t("menu.newItem")}</DialogTitle>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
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
            <Label htmlFor="item-price">{t("menu.price")}</Label>
            <Input
              id="item-price"
              inputMode="decimal"
              autoComplete="off"
              value={priceText}
              onChange={(e) => setPriceText(e.target.value.replace(/[^\d.]/g, ""))}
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
    mutationFn: () =>
      category
        ? updateCategory(token, category.id, { name: name.trim() })
        : createCategory(token, name.trim()),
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