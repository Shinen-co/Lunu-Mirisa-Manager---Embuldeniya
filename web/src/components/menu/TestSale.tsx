import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { Chip } from "@/components/ui-kit/page"
import {
  ApiError,
  testSale,
  undoTestSale,
  type MenuItem,
  type MenuPortion,
  type TestSaleResult,
} from "@/lib/api"
import { formatRs } from "@/lib/money"
import { formatQty } from "@/lib/units"

export function TestSale({
  token,
  item,
  portions,
}: {
  token: string
  item: MenuItem
  portions: MenuPortion[]
}) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [portionId, setPortionId] = useState<string | null>(portions[0]?.id ?? null)
  const [qty, setQty] = useState(1)
  const [done, setDone] = useState<{ key: string; result: TestSaleResult } | null>(null)
  const [error, setError] = useState("")

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ["stock"] })
    await qc.invalidateQueries({ queryKey: ["recipes"] })
  }

  const sell = useMutation({
    mutationFn: async () => {
      const key = crypto.randomUUID()
      const result = await testSale(token, { key, itemId: item.id, portionId, qty })
      return { key, result }
    },
    onSuccess: async (r) => {
      setDone(r)
      setError("")
      await refresh()
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === "short") {
        const names = ((err.data as { missing?: string[] } | undefined)?.missing ?? []).join(", ")
        setError(t("recipe.shortFor", { names }))
      } else if (err instanceof ApiError && err.code === "no_recipe") {
        setError(t("recipe.noRecipe"))
      } else {
        setError(t("recipe.errors.generic"))
      }
    },
  })

  const undo = useMutation({
    mutationFn: async () => {
      await undoTestSale(token, done!.key)
    },
    onSuccess: async () => {
      setDone(null)
      await refresh()
    },
    onError: () => setError(t("recipe.errors.generic")),
  })

  return (
    <div className="space-y-3 rounded-2xl bg-neutral-50 p-4">
      <div>
        <div className="text-sm font-semibold">{t("recipe.testTitle")}</div>
        <p className="text-xs text-neutral-500">{t("recipe.testHint")}</p>
      </div>

      {portions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {portions.map((p) => (
            <Chip key={p.id} active={p.id === portionId} onClick={() => setPortionId(p.id)}>
              {p.name}
            </Chip>
          ))}
        </div>
      )}

      <div className="flex items-center gap-2">
        {[1, 2, 5].map((n) => (
          <Chip key={n} active={n === qty} onClick={() => setQty(n)}>
            ×{n}
          </Chip>
        ))}
        <Button
          className="ml-auto h-10 rounded-full bg-red-600 px-5 text-white hover:bg-red-700"
          disabled={sell.isPending || done !== null}
          onClick={() => {
            setError("")
            sell.mutate()
          }}
        >
          {t("recipe.sell")}
        </Button>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      {done && (
        <div className="space-y-2 rounded-xl bg-white p-3 text-sm">
          <ul className="space-y-1">
            {done.result.deductions.map((d) => (
              <li key={d.stockItemId} className="flex justify-between gap-3 tabular-nums">
                <span className="min-w-0 truncate">
                  {d.name} · {formatQty(d.qty, d.unit)}
                </span>
                <span className="shrink-0 text-neutral-500">{formatRs(d.valueCents)}</span>
              </li>
            ))}
          </ul>
          <div className="flex justify-between border-t border-dashed pt-2 font-semibold tabular-nums">
            <span>{t("recipe.ingredientCost")}</span>
            <span>{formatRs(done.result.costCents)}</span>
          </div>
          <Button
            variant="outline"
            className="h-10 w-full rounded-full"
            disabled={undo.isPending}
            onClick={() => undo.mutate()}
          >
            {t("recipe.undo")}
          </Button>
        </div>
      )}
    </div>
  )
}