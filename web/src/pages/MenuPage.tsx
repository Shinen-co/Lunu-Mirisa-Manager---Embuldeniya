import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { CookingPot, Pencil, Plus } from "lucide-react"
import { useTranslation } from "react-i18next"
import { CategoryDialog, ItemDialog } from "@/components/menu/MenuDialogs"
import { RecipeDialog } from "@/components/menu/RecipeDialog"
import { TestSale } from "@/components/menu/TestSale"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui-kit/dialog"
import {
  Chip,
  ChipRow,
  EmptyState,
  PageHeader,
  SearchField,
  Surface,
  Switch,
} from "@/components/ui-kit/page"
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
  | { kind: "dish"; id: string }
  | { kind: "item"; item: MenuItem | null }
  | { kind: "category"; category: MenuCategory | null }
  | { kind: "recipe"; item: MenuItem }
  | null

type RecipeInfo = { tone: "none" | "ok" | "out"; text: string }

const DOT: Record<RecipeInfo["tone"], string> = {
  none: "bg-amber-400",
  ok: "bg-emerald-500",
  out: "bg-red-500",
}
const TONE: Record<RecipeInfo["tone"], string> = {
  none: "bg-amber-50 text-amber-800",
  ok: "bg-neutral-100 text-neutral-700",
  out: "bg-red-50 text-red-700",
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
        text: t("recipe.summary", { cost: formatRs(cost), pct: marginPct(item.priceCents, cost) }),
      }
    }
    return {
      tone: filled.length < scopes.length ? "none" : "ok",
      text: t("recipe.sizesDone", { done: filled.length, total: scopes.length }),
    }
  }

  const priceText = (item: MenuItem) => {
    const ps = portionsByItem.get(item.id) ?? []
    if (ps.length === 0) return formatRs(item.priceCents)
    const prices = ps.map((p) => p.priceCents)
    const lo = Math.min(...prices)
    const hi = Math.max(...prices)
    const range = lo === hi ? formatRs(lo) : `${formatRs(lo)} – ${formatRs(hi)}`
    return `${range} · ${t("menu.sizesCount", { n: ps.length })}`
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
  const dishItem = dialog?.kind === "dish" ? allItems.find((i) => i.id === dialog.id) : undefined

  const renderRow = (i: MenuItem) => {
    const recipe = recipeInfo(i)
    return (
      <li key={i.id}>
        <Surface className={cn("flex items-center gap-3 px-4 py-3", !i.active && "opacity-60")}>
          <button
            type="button"
            disabled={!isBoss}
            onClick={() => setDialog({ kind: "dish", id: i.id })}
            className="min-w-0 flex-1 touch-manipulation select-none text-left"
          >
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  "truncate font-semibold",
                  i.soldOut && "text-neutral-400 line-through"
                )}
              >
                {i.name}
              </span>
              {!i.active && (
                <span className="shrink-0 rounded-full bg-neutral-200 px-2 py-0.5 text-[10px] font-semibold text-neutral-700">
                  {t("menu.hidden")}
                </span>
              )}
            </div>
            <div className="mt-0.5 truncate text-sm text-neutral-500">
              {q && categoryName.get(i.categoryId) ? `${categoryName.get(i.categoryId)} · ` : ""}
              {priceText(i)}
            </div>
            {recipe && (
              <div className="mt-1 flex items-center gap-1.5 text-xs">
                <span className={cn("size-1.5 shrink-0 rounded-full", DOT[recipe.tone])} />
                <span className="truncate text-neutral-500">{recipe.text}</span>
              </div>
            )}
          </button>
          <Switch
            checked={!i.soldOut}
            disabled={toggle.isPending}
            label={i.soldOut ? t("menu.markAvailable") : t("menu.markSoldOut")}
            onChange={() => toggle.mutate(i)}
          />
        </Surface>
      </li>
    )
  }

  const gridClass = "grid grid-cols-1 gap-2 lg:grid-cols-2 2xl:grid-cols-3"

  const categoryButtons = categories.map((c) => (
    <Chip
      key={c.id}
      active={c.id === current?.id && !q}
      onClick={() => {
        setSelected(c.id)
        setSearch("")
      }}
    >
      {c.name}
      <span className="opacity-60">{countIn(c.id)}</span>
    </Chip>
  ))

  return (
    <div className="w-full space-y-4">
      <PageHeader
        title={t("nav.menu")}
        subtitle={query.isSuccess ? t("menu.countLabel", { n: totalActive }) : undefined}
        actions={
          isBoss && (
            <Button
              className="h-10 rounded-full bg-red-600 px-3.5 text-white hover:bg-red-700 sm:px-5"
              aria-label={t("menu.addItem")}
              disabled={!current}
              onClick={() => setDialog({ kind: "item", item: null })}
            >
              <Plus className="size-4" />
              <span className="hidden sm:inline">{t("menu.addItem")}</span>
            </Button>
          )
        }
      />

      <SearchField value={search} onChange={setSearch} placeholder={t("menu.search")} />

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
        <div className="xl:grid xl:grid-cols-[13rem_minmax(0,1fr)] xl:gap-8">
          <aside className="hidden xl:block">
            <div className="sticky top-8 space-y-1">
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSelected(c.id)
                    setSearch("")
                  }}
                  className={cn(
                    "flex w-full items-center justify-between rounded-xl px-4 py-2.5 text-left text-sm font-medium transition-colors",
                    c.id === current?.id && !q
                      ? "bg-neutral-900 text-white"
                      : "text-neutral-600 hover:bg-white"
                  )}
                >
                  {c.name}
                  <span className="opacity-60">{countIn(c.id)}</span>
                </button>
              ))}
              {isBoss && (
                <button
                  type="button"
                  onClick={() => setDialog({ kind: "category", category: null })}
                  className="flex w-full items-center gap-1.5 rounded-xl border border-dashed border-neutral-300 px-4 py-2.5 text-sm font-medium text-neutral-500"
                >
                  <Plus className="size-4" />
                  {t("menu.addCategory")}
                </button>
              )}
            </div>
          </aside>

          <div className="min-w-0 space-y-4">
            <div className="sticky top-0 z-10 -mx-4 bg-[#fdf8f1]/90 px-4 py-1 backdrop-blur md:mx-0 md:px-0 xl:hidden">
              <ChipRow>
                {categoryButtons}
                {isBoss && (
                  <button
                    type="button"
                    onClick={() => setDialog({ kind: "category", category: null })}
                    className="flex shrink-0 items-center gap-1 rounded-full border border-dashed border-neutral-300 px-3.5 py-2 text-sm font-medium text-neutral-500"
                  >
                    <Plus className="size-4" />
                    {t("menu.addCategory")}
                  </button>
                )}
              </ChipRow>
            </div>

            {categories.length === 0 && <EmptyState>{t("menu.noCategories")}</EmptyState>}

            {(current || q) && (
              <section className="space-y-3">
                <div className="flex items-center gap-2 px-1">
                  <h2 className="text-base font-semibold">{q ? t("menu.search") : current?.name}</h2>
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
                  <EmptyState>{t("menu.empty")}</EmptyState>
                )}

                <ul className={gridClass}>{shown.map(renderRow)}</ul>

                {hidden.length > 0 && (
                  <>
                    <h3 className="px-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                      {t("menu.hidden")} ({hidden.length})
                    </h3>
                    <ul className={gridClass}>{hidden.map(renderRow)}</ul>
                  </>
                )}
              </section>
            )}
          </div>
        </div>
      )}

      {dishItem && (
        <Dialog open onOpenChange={(open) => !open && close()}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{dishItem.name}</DialogTitle>
              <p className="text-sm text-neutral-500">{categoryName.get(dishItem.categoryId)}</p>
            </DialogHeader>
            <div className="space-y-4 pb-6">
              <Surface className="divide-y divide-black/5">
                {(portionsByItem.get(dishItem.id) ?? []).length > 0 ? (
                  (portionsByItem.get(dishItem.id) ?? []).map((p) => (
                    <div key={p.id} className="flex justify-between px-4 py-2.5 text-sm">
                      <span className="text-neutral-500">{p.name}</span>
                      <span className="font-semibold tabular-nums">{formatRs(p.priceCents)}</span>
                    </div>
                  ))
                ) : (
                  <div className="px-4 py-3 text-lg font-semibold tabular-nums">
                    {formatRs(dishItem.priceCents)}
                  </div>
                )}
              </Surface>

              <Surface className="flex items-center justify-between px-4 py-3">
                <span className="text-sm font-medium">
                  {dishItem.soldOut ? t("menu.soldOut") : t("menu.inStock")}
                </span>
                <Switch
                  checked={!dishItem.soldOut}
                  disabled={toggle.isPending}
                  label={dishItem.soldOut ? t("menu.markAvailable") : t("menu.markSoldOut")}
                  onChange={() => toggle.mutate(dishItem)}
                />
              </Surface>

              {(() => {
                const info = recipeInfo(dishItem)
                return (
                  info && (
                    <div className={cn("flex items-center gap-2 rounded-2xl px-4 py-3 text-sm", TONE[info.tone])}>
                      <CookingPot className="size-4 shrink-0" />
                      {info.text}
                    </div>
                  )
                )
              })()}

              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="outline"
                  className="h-11 rounded-full"
                  onClick={() => setDialog({ kind: "item", item: dishItem })}
                >
                  <Pencil className="size-4" />
                  {t("menu.editDish")}
                </Button>
                <Button
                  className="h-11 rounded-full bg-red-600 text-white hover:bg-red-700"
                  onClick={() => setDialog({ kind: "recipe", item: dishItem })}
                >
                  <CookingPot className="size-4" />
                  {t("recipe.edit")}
                </Button>
              </div>

              <TestSale
                key={dishItem.id}
                token={token}
                item={dishItem}
                portions={portionsByItem.get(dishItem.id) ?? []}
              />
            </div>
          </DialogContent>
        </Dialog>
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