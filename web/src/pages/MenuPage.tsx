import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { CookingPot, Pencil, Plus, Search } from "lucide-react"
import { useTranslation } from "react-i18next"
import { CategoryDialog, ItemDialog } from "@/components/menu/MenuDialogs"
import { RecipeDialog } from "@/components/menu/RecipeDialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  ApiError,
  getMenu,
  getRecipes,
  setSoldOut,
  type MenuCategory,
  type MenuItem,
  type MenuPortion,
} from "@/lib/api"
import { useAuth } from "@/lib/auth-context"
import { menuErrorText } from "@/lib/error-text"
import { formatRs } from "@/lib/money"
import { linesFor, marginPct, portionCost, portionsPossible } from "@/lib/recipes"
import { cn } from "@/lib/utils"

type DialogState =
  | { kind: "item"; item: MenuItem | null }
  | { kind: "category"; category: MenuCategory | null }
  | { kind: "recipe"; item: MenuItem }
  | null

type RecipeInfo = { tone: "none" | "ok" | "out"; text: string }

const TONE: Record<RecipeInfo["tone"], string> = {
  none: "bg-amber-50 text-amber-800",
  ok: "bg-neutral-100 text-neutral-700",
  out: "bg-red-50 text-red-700",
}

function ItemCard({
  item,
  portions,
  categoryName,
  recipe,
  isBoss,
  busy,
  onEdit,
  onToggle,
  onRecipe,
}: {
  item: MenuItem
  portions: MenuPortion[]
  categoryName?: string
  recipe: RecipeInfo | null
  isBoss: boolean
  busy: boolean
  onEdit: () => void
  onToggle: () => void
  onRecipe: () => void
}) {
  const { t } = useTranslation()
  return (
    <li
      onClick={isBoss ? onEdit : undefined}
      className={cn(
        "flex flex-col gap-3 rounded-3xl border border-white/80 bg-white/85 p-4 shadow-[0_2px_20px_rgba(0,0,0,0.05)] backdrop-blur transition-shadow md:p-5",
        isBoss && "cursor-pointer hover:shadow-[0_8px_30px_rgba(0,0,0,0.10)]",
        item.soldOut && "bg-neutral-50",
        !item.active && "opacity-60"
      )}
    >
      <div className="flex items-start gap-3">
        <button
          type="button"
          disabled={!isBoss}
          className="min-w-0 flex-1 touch-manipulation select-none text-left"
        >
          <span
            className={cn(
              "block text-base font-semibold leading-snug",
              item.soldOut && "text-neutral-400 line-through"
            )}
          >
            {item.name}
          </span>
          {categoryName && (
            <span className="block text-xs text-neutral-400">{categoryName}</span>
          )}
          {!item.active && (
            <span className="mt-1 inline-block rounded-full bg-neutral-200 px-2 py-0.5 text-[11px] font-semibold text-neutral-700">
              {t("menu.hidden")}
            </span>
          )}
        </button>

        <button
          type="button"
          aria-pressed={item.soldOut}
          aria-label={item.soldOut ? t("menu.markAvailable") : t("menu.markSoldOut")}
          disabled={busy}
          onClick={(e) => {
            e.stopPropagation()
            onToggle()
          }}
          className={cn(
            "shrink-0 touch-manipulation select-none rounded-full px-4 py-2 text-xs font-semibold transition-colors",
            item.soldOut
              ? "bg-red-600 text-white"
              : "bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
          )}
        >
          {item.soldOut ? t("menu.soldOut") : t("menu.inStock")}
        </button>
      </div>

      {portions.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {portions.map((p) => (
            <span key={p.id} className="rounded-xl bg-neutral-100 px-3 py-1.5 text-sm">
              <span className="text-neutral-500">{p.name}</span>{" "}
              <span className="font-semibold">{formatRs(p.priceCents)}</span>
            </span>
          ))}
        </div>
      ) : (
        <div className="text-xl font-semibold tracking-tight">
          {formatRs(item.priceCents)}
        </div>
      )}

      {recipe && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onRecipe()
          }}
          className={cn(
            "flex touch-manipulation select-none items-center justify-between gap-3 rounded-2xl px-3 py-2.5 text-left text-sm",
            TONE[recipe.tone]
          )}
        >
          <span className="flex min-w-0 items-center gap-2">
            <CookingPot className="size-4 shrink-0 opacity-70" />
            <span className="truncate">{recipe.text}</span>
          </span>
          <span className="shrink-0 text-xs font-semibold text-red-600">
            {t("recipe.edit")}
          </span>
        </button>
      )}
    </li>
  )
}

export default function MenuPage() {
  const { t } = useTranslation()
  const { session, logout } = useAuth()
  const qc = useQueryClient()
  const token = session.token
  const isBoss = session.user.role === "owner" || session.user.role === "manager"
  const [selected, setSelected] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [dialog, setDialog] = useState<DialogState>(null)
  const [actionError, setActionError] = useState("")

  const query = useQuery({ queryKey: ["menu"], queryFn: () => getMenu(token) })
  const recipeQuery = useQuery({
    queryKey: ["recipes"],
    queryFn: () => getRecipes(token),
    enabled: isBoss,
  })

  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 401) logout()
  }, [query.error, logout])

  const toggle = useMutation({
    mutationFn: (item: MenuItem) => setSoldOut(token, item.id, !item.soldOut),
    onSuccess: () => {
      setActionError("")
      return qc.invalidateQueries({ queryKey: ["menu"] })
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 401) logout()
      setActionError(menuErrorText(t, err))
    },
  })

  const categories = useMemo(
    () => (query.data?.categories ?? []).filter((c) => c.active),
    [query.data]
  )
  const categoryName = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories]
  )
  const portionsByItem = useMemo(() => {
    const map = new Map<string, MenuPortion[]>()
    for (const p of query.data?.portions ?? []) {
      if (!p.active) continue
      map.set(p.itemId, [...(map.get(p.itemId) ?? []), p])
    }
    return map
  }, [query.data])

  const ingredients = recipeQuery.data?.ingredients ?? []
  const ingMap = useMemo(() => new Map(ingredients.map((i) => [i.id, i])), [ingredients])
  const recipeLines = useMemo(() => recipeQuery.data?.lines ?? [], [recipeQuery.data])

  function recipeInfo(item: MenuItem): RecipeInfo | null {
    if (!isBoss || !recipeQuery.data) return null
    const ps = portionsByItem.get(item.id) ?? []
    const scopes: { id: string | null }[] =
      ps.length > 0 ? ps.map((p) => ({ id: p.id })) : [{ id: null }]
    const filled = scopes.filter((s) => linesFor(recipeLines, item.id, s.id).length > 0)
    if (filled.length === 0) return { tone: "none", text: t("recipe.none") }

    const short = new Set<string>()
    for (const s of filled) {
      const pos = portionsPossible(linesFor(recipeLines, item.id, s.id), ingMap)
      if (pos && pos.count === 0) pos.short.forEach((n) => short.add(n))
    }
    if (short.size > 0) {
      return { tone: "out", text: t("recipe.outOf", { names: [...short].join(", ") }) }
    }
    if (ps.length === 0) {
      const cost = portionCost(linesFor(recipeLines, item.id, null), ingMap).cents
      return {
        tone: "ok",
        text: t("recipe.summary", {
          cost: formatRs(cost),
          pct: marginPct(item.priceCents, cost),
        }),
      }
    }
    return {
      tone: filled.length < scopes.length ? "none" : "ok",
      text: t("recipe.sizesDone", { done: filled.length, total: scopes.length }),
    }
  }

  const current = categories.find((c) => c.id === selected) ?? categories[0]
  const allItems = (query.data?.items ?? []).filter((i) => categoryName.has(i.categoryId))
  const q = search.trim().toLowerCase()
  const pool = q
    ? allItems.filter((i) => i.name.toLowerCase().includes(q))
    : allItems.filter((i) => i.categoryId === current?.id)
  const shown = pool.filter((i) => i.active)
  const hidden = isBoss ? pool.filter((i) => !i.active) : []
  const countIn = (categoryId: string) =>
    allItems.filter((i) => i.categoryId === categoryId && i.active).length
  const totalActive = allItems.filter((i) => i.active).length

  const close = () => setDialog(null)

  const renderCard = (i: MenuItem) => (
    <ItemCard
      key={i.id}
      item={i}
      portions={portionsByItem.get(i.id) ?? []}
      categoryName={q ? categoryName.get(i.categoryId) : undefined}
      recipe={recipeInfo(i)}
      isBoss={isBoss}
      busy={toggle.isPending}
      onEdit={() => setDialog({ kind: "item", item: i })}
      onToggle={() => toggle.mutate(i)}
      onRecipe={() => setDialog({ kind: "recipe", item: i })}
    />
  )

  const gridClass =
    "grid grid-cols-1 items-start gap-3 min-[960px]:grid-cols-2 2xl:grid-cols-3 min-[1900px]:grid-cols-4"

  const categoryButtons = (variant: "chip" | "rail") =>
    categories.map((c) => (
      <button
        key={c.id}
        type="button"
        onClick={() => {
          setSelected(c.id)
          setSearch("")
        }}
        className={cn(
          "touch-manipulation select-none text-sm font-semibold transition-colors",
          variant === "chip"
            ? "shrink-0 rounded-full px-4 py-2.5"
            : "flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left",
          c.id === current?.id && !q
            ? "bg-red-600 text-white shadow-md shadow-red-600/25"
            : variant === "chip"
              ? "bg-white/80 text-neutral-700 ring-1 ring-black/10"
              : "text-neutral-700 hover:bg-white"
        )}
      >
        {c.name}
        <span className={cn("opacity-70", variant === "chip" && "ml-1.5")}>{countIn(c.id)}</span>
      </button>
    ))

  const addCategoryButton = (variant: "chip" | "rail") =>
    isBoss && (
      <button
        type="button"
        onClick={() => setDialog({ kind: "category", category: null })}
        className={cn(
          "flex touch-manipulation select-none items-center gap-1.5 border border-dashed border-neutral-300 text-sm font-medium text-neutral-500",
          variant === "chip" ? "shrink-0 rounded-full px-4 py-2.5" : "w-full rounded-2xl px-4 py-3"
        )}
      >
        <Plus className="size-4" />
        {t("menu.addCategory")}
      </button>
    )

  return (
    <div className="w-full space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{t("nav.menu")}</h1>
          {query.isSuccess && (
            <p className="text-sm text-neutral-500">{t("menu.countLabel", { n: totalActive })}</p>
          )}
        </div>
        <div className="flex w-full items-center gap-2 md:w-auto">
          <div className="relative min-w-0 flex-1 md:w-72 md:flex-none">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("menu.search")}
              className="h-11 rounded-full bg-white/80 pl-9"
            />
          </div>
          {isBoss && (
            <Button
              className="h-11 shrink-0 rounded-full bg-red-600 px-5 text-white shadow-md shadow-red-600/25 hover:bg-red-700"
              disabled={!current}
              onClick={() => setDialog({ kind: "item", item: null })}
            >
              <Plus className="size-4" />
              {t("menu.addItem")}
            </Button>
          )}
        </div>
      </div>

      {actionError && <p className="text-sm text-red-600">{actionError}</p>}
      {query.isPending && <p className="text-neutral-500">…</p>}
      {query.isError && (
        <div className="space-y-3">
          <p className="text-sm text-red-600">
            {t("menu.errors.generic")} ({query.error.message})
          </p>
          <Button variant="outline" onClick={() => query.refetch()}>
            {t("login.retry")}
          </Button>
        </div>
      )}

      {query.isSuccess && (
        <div className="xl:grid xl:grid-cols-[14rem_minmax(0,1fr)] xl:gap-8">
          <aside className="hidden xl:block">
            <div className="sticky top-8 space-y-1">
              {categoryButtons("rail")}
              {addCategoryButton("rail")}
            </div>
          </aside>

          <div className="min-w-0 space-y-4">
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 xl:hidden">
              {categoryButtons("chip")}
              {addCategoryButton("chip")}
            </div>

            {categories.length === 0 && (
              <p className="text-neutral-500">{t("menu.noCategories")}</p>
            )}

            {(current || q) && (
              <section className="space-y-3">
                <div className="flex items-center gap-2 px-1">
                  <h2 className="text-lg font-semibold">{q ? t("menu.search") : current?.name}</h2>
                  {isBoss && current && !q && (
                    <button
                      type="button"
                      aria-label={t("menu.editCategory")}
                      onClick={() => setDialog({ kind: "category", category: current })}
                      className="rounded-full p-1.5 text-neutral-400 hover:bg-white hover:text-neutral-700"
                    >
                      <Pencil className="size-4" />
                    </button>
                  )}
                </div>

                {shown.length === 0 && hidden.length === 0 && (
                  <p className="px-1 text-neutral-500">{t("menu.empty")}</p>
                )}

                <ul className={gridClass}>{shown.map(renderCard)}</ul>

                {hidden.length > 0 && (
                  <>
                    <h3 className="px-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                      {t("menu.hidden")} ({hidden.length})
                    </h3>
                    <ul className={gridClass}>{hidden.map(renderCard)}</ul>
                  </>
                )}
              </section>
            )}
          </div>
        </div>
      )}

      {dialog?.kind === "item" && current && (
        <ItemDialog
          key={dialog.item?.id ?? "new"}
          token={token}
          categories={categories}
          item={dialog.item}
          portions={dialog.item ? (portionsByItem.get(dialog.item.id) ?? []) : []}
          defaultCategoryId={current.id}
          onClose={close}
        />
      )}
      {dialog?.kind === "category" && (
        <CategoryDialog token={token} category={dialog.category} onClose={close} />
      )}
      {dialog?.kind === "recipe" && recipeQuery.data && (
        <RecipeDialog
          key={dialog.item.id}
          token={token}
          item={dialog.item}
          portions={portionsByItem.get(dialog.item.id) ?? []}
          lines={recipeQuery.data.lines}
          ingredients={recipeQuery.data.ingredients}
          onClose={close}
        />
      )}
    </div>
  )
}