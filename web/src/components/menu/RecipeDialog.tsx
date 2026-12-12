import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Trash2 } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui-kit/dialog"
import { QtyInput } from "@/components/stock/QtyInput"
import {
  saveRecipe,
  type MenuItem,
  type MenuPortion,
  type RecipeIngredient,
  type RecipeLine,
} from "@/lib/api"
import { recipeErrorText } from "@/lib/error-text"
import { formatRs } from "@/lib/money"
import { linesFor, marginPct, portionCost, portionsPossible } from "@/lib/recipes"
import { cn } from "@/lib/utils"

type Row = {
  key: string
  stockItemId: string
  qty: { base: number | null; valid: boolean }
}
type Scope = { id: string | null; label: string; priceCents: number; rows: Row[] }

let rowCounter = 0
const newKey = () => `rc-${++rowCounter}`

export function RecipeDialog({
  token,
  item,
  portions,
  lines,
  ingredients,
  onClose,
}: {
  token: string
  item: MenuItem
  portions: MenuPortion[] // this dish's active sizes
  lines: RecipeLine[] // every recipe line
  ingredients: RecipeIngredient[]
  onClose: () => void
}) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const byId = new Map(ingredients.map((i) => [i.id, i]))
  const [tab, setTab] = useState(0)
  const [error, setError] = useState("")

  const [scopes, setScopes] = useState<Scope[]>(() => {
    const make = (id: string | null, label: string, priceCents: number): Scope => ({
      id,
      label,
      priceCents,
      rows: linesFor(lines, item.id, id)
        .filter((l) => byId.has(l.stockItemId))
        .map((l) => ({
          key: newKey(),
          stockItemId: l.stockItemId,
          qty: { base: l.qty, valid: true },
        })),
    })
    return portions.length > 0
      ? portions.map((p) => make(p.id, p.name, p.priceCents))
      : [make(null, item.name, item.priceCents)]
  })

  const scope = scopes[tab]
  const setRows = (fn: (rows: Row[]) => Row[]) =>
    setScopes(scopes.map((s, i) => (i === tab ? { ...s, rows: fn(s.rows) } : s)))
  const patchRow = (key: string, patch: Partial<Row>) =>
    setRows((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  const used = new Set(scope.rows.map((r) => r.stockItemId))
  const validLines = scope.rows
    .filter((r) => r.qty.valid && (r.qty.base ?? 0) > 0)
    .map((r) => ({ stockItemId: r.stockItemId, qty: r.qty.base as number }))
  const cost = portionCost(validLines, byId)
  const possible = portionsPossible(validLines, byId)
  const allValid = scopes.every((s) =>
    s.rows.every((r) => r.qty.valid && (r.qty.base ?? 0) > 0)
  )

  const copySources = scopes
    .map((s, i) => ({ s, i }))
    .filter(({ s, i }) => i !== tab && s.rows.length > 0)

  const save = useMutation({
    mutationFn: async () => {
      await saveRecipe(
        token,
        item.id,
        scopes.map((s) => ({
          portionId: s.id,
          lines: s.rows.map((r) => ({
            stockItemId: r.stockItemId,
            qty: r.qty.base as number,
          })),
        }))
      )
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["recipes"] })
      onClose()
    },
    onError: (err) => setError(recipeErrorText(t, err)),
  })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[92svh] overflow-y-auto sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle>{t("recipe.title", { name: item.name })}</DialogTitle>
          <p className="text-sm text-neutral-500">{t("recipe.hint")}</p>
        </DialogHeader>

        {scopes.length > 1 && (
          <div className="flex flex-wrap gap-2">
            {scopes.map((s, i) => (
              <button
                key={s.id ?? "one"}
                type="button"
                onClick={() => setTab(i)}
                className={cn(
                  "touch-manipulation select-none rounded-full px-4 py-2 text-sm font-semibold",
                  i === tab
                    ? "bg-red-600 text-white"
                    : "bg-white text-neutral-700 ring-1 ring-black/10"
                )}
              >
                {s.label}
                {s.rows.length > 0 && <span className="ml-1.5 opacity-70">{s.rows.length}</span>}
              </button>
            ))}
          </div>
        )}

        <div className="space-y-3">
          {scope.rows.length === 0 && (
            <p className="py-2 text-sm text-neutral-500">{t("recipe.noRows")}</p>
          )}
          {scope.rows.map((r) => {
            const ing = byId.get(r.stockItemId)
            if (!ing) return null
            return (
              <div key={r.key} className="space-y-2 rounded-2xl bg-neutral-50 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{ing.name}</span>
                  <button
                    type="button"
                    aria-label={t("recipe.remove")}
                    onClick={() => setRows((rows) => rows.filter((x) => x.key !== r.key))}
                    className="shrink-0 rounded-full p-2 text-neutral-400 hover:bg-white hover:text-red-600"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
                <QtyInput
                  key={r.key}
                  id={r.key}
                  unit={ing.unit}
                  initialBase={r.qty.base}
                  onChange={(base, valid) => patchRow(r.key, { qty: { base, valid } })}
                />
              </div>
            )
          })}

          <select
            aria-label={t("recipe.add")}
            value=""
            onChange={(e) => {
              const id = e.target.value
              if (!id) return
              setRows((rows) => [
                ...rows,
                { key: newKey(), stockItemId: id, qty: { base: null, valid: true } },
              ])
            }}
            className="h-11 w-full rounded-md border border-input bg-white px-3 text-sm"
          >
            <option value="">{t("recipe.add")}</option>
            {ingredients
              .filter((i) => !used.has(i.id))
              .map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
          </select>

          {copySources.length > 0 && scope.rows.length === 0 && (
            <div className="flex flex-wrap gap-2">
              {copySources.map(({ s, i }) => (
                <button
                  key={i}
                  type="button"
                  onClick={() =>
                    setRows(() =>
                      s.rows.map((r) => ({ ...r, key: newKey(), qty: { ...r.qty } }))
                    )
                  }
                  className="rounded-full border border-dashed border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-600"
                >
                  {t("recipe.copyFrom", { name: s.label })}
                </button>
              ))}
            </div>
          )}
        </div>

        {validLines.length > 0 && (
          <div className="space-y-1 rounded-2xl bg-neutral-100 p-4 text-sm">
            <div className="flex justify-between">
              <span className="text-neutral-500">{t("recipe.cost")}</span>
              <span className="font-semibold">{formatRs(cost.cents)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-neutral-500">{t("recipe.price")}</span>
              <span className="font-semibold">{formatRs(scope.priceCents)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-neutral-500">{t("recipe.profit")}</span>
              <span className="font-semibold">
                {formatRs(scope.priceCents - cost.cents)} ({marginPct(scope.priceCents, cost.cents)}%)
              </span>
            </div>
            {cost.unknown > 0 && (
              <p className="pt-1 text-xs text-amber-700">{t("recipe.unknownPrice")}</p>
            )}
            {possible && possible.count === 0 && (
              <p className="pt-1 text-xs text-red-600">
                {t("recipe.outOf", { names: possible.short.join(", ") })}
              </p>
            )}
          </div>
        )}

        {error && <p className="text-sm text-red-600">{error}</p>}

        <DialogFooter>
          <Button
            className="w-full"
            disabled={!allValid || save.isPending}
            onClick={() => {
              setError("")
              save.mutate()
            }}
          >
            {t("recipe.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}