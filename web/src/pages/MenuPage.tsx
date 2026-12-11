import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Pencil, Plus } from "lucide-react"
import { useTranslation } from "react-i18next"
import { CategoryDialog, ItemDialog } from "@/components/menu/MenuDialogs"
import { Button } from "@/components/ui/button"
import { ApiError, getMenu, setSoldOut, type MenuCategory, type MenuItem } from "@/lib/api"
import { useAuth } from "@/lib/auth-context"
import { menuErrorText } from "@/lib/error-text"
import { formatRs } from "@/lib/money"
import { cn } from "@/lib/utils"

type DialogState =
  | { kind: "item"; item: MenuItem | null }
  | { kind: "category"; category: MenuCategory | null }
  | null

export default function MenuPage() {
  const { t } = useTranslation()
  const { session, logout } = useAuth()
  const qc = useQueryClient()
  const token = session.token
  const isBoss = session.user.role === "owner" || session.user.role === "manager"
  const [selected, setSelected] = useState<string | null>(null)
  const [dialog, setDialog] = useState<DialogState>(null)
  const [actionError, setActionError] = useState("")

  const query = useQuery({ queryKey: ["menu"], queryFn: () => getMenu(token) })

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
  const current = categories.find((c) => c.id === selected) ?? categories[0]
  const allItems = query.data?.items ?? []
  const countIn = (categoryId: string) =>
    allItems.filter((i) => i.categoryId === categoryId && i.active).length
  const inCategory = allItems.filter((i) => i.categoryId === current?.id)
  const shown = inCategory.filter((i) => i.active)
  const hidden = isBoss ? inCategory.filter((i) => !i.active) : []

  const close = () => setDialog(null)

  const renderItem = (i: MenuItem) => (
    <li
      key={i.id}
      className={cn(
        "flex items-center gap-3 rounded-3xl border border-white/80 bg-white/80 p-4 shadow-[0_2px_20px_rgba(0,0,0,0.05)] backdrop-blur",
        !i.active && "opacity-60"
      )}
    >
      <button
        type="button"
        disabled={!isBoss}
        onClick={() => setDialog({ kind: "item", item: i })}
        className="min-w-0 flex-1 touch-manipulation select-none text-left"
      >
        <span className="flex items-center gap-2">
          <span
            className={cn(
              "truncate text-base font-semibold",
              i.soldOut && "text-neutral-400 line-through"
            )}
          >
            {i.name}
          </span>
          {!i.active && (
            <span className="rounded-full bg-neutral-200 px-2 py-0.5 text-[11px] font-semibold text-neutral-700">
              {t("menu.hidden")}
            </span>
          )}
        </span>
        <span className="mt-0.5 block text-sm text-neutral-500">
          {formatRs(i.priceCents)}
        </span>
      </button>

      <button
        type="button"
        aria-pressed={i.soldOut}
        aria-label={i.soldOut ? t("menu.markAvailable") : t("menu.markSoldOut")}
        disabled={toggle.isPending}
        onClick={() => toggle.mutate(i)}
        className={cn(
          "shrink-0 touch-manipulation select-none rounded-full px-4 py-2 text-xs font-semibold transition-colors",
          i.soldOut
            ? "bg-red-600 text-white"
            : "bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
        )}
      >
        {i.soldOut ? t("menu.soldOut") : t("menu.inStock")}
      </button>
    </li>
  )

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex items-end justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">{t("nav.menu")}</h1>
        {isBoss && (
          <Button
            className="h-11 rounded-full bg-red-600 px-5 text-white shadow-md shadow-red-600/25 hover:bg-red-700"
            disabled={!current}
            onClick={() => setDialog({ kind: "item", item: null })}
          >
            <Plus className="size-4" />
            {t("menu.addItem")}
          </Button>
        )}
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
        <>
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelected(c.id)}
                className={cn(
                  "shrink-0 touch-manipulation select-none rounded-full px-4 py-2.5 text-sm font-semibold transition-colors",
                  c.id === current?.id
                    ? "bg-red-600 text-white shadow-md shadow-red-600/25"
                    : "bg-white/80 text-neutral-700 ring-1 ring-black/10"
                )}
              >
                {c.name}
                <span className="ml-1.5 opacity-70">{countIn(c.id)}</span>
              </button>
            ))}
            {isBoss && (
              <button
                type="button"
                onClick={() => setDialog({ kind: "category", category: null })}
                className="flex shrink-0 touch-manipulation select-none items-center gap-1 rounded-full border border-dashed border-neutral-300 px-4 py-2.5 text-sm font-medium text-neutral-500"
              >
                <Plus className="size-4" />
                {t("menu.addCategory")}
              </button>
            )}
          </div>

          {categories.length === 0 && (
            <p className="text-neutral-500">{t("menu.noCategories")}</p>
          )}

          {current && (
            <section className="space-y-3">
              <div className="flex items-center gap-2 px-1">
                <h2 className="text-lg font-semibold">{current.name}</h2>
                {isBoss && (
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

              <ul className="grid gap-3 sm:grid-cols-2">{shown.map(renderItem)}</ul>

              {hidden.length > 0 && (
                <>
                  <h3 className="px-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                    {t("menu.hidden")} ({hidden.length})
                  </h3>
                  <ul className="grid gap-3 sm:grid-cols-2">{hidden.map(renderItem)}</ul>
                </>
              )}
            </section>
          )}
        </>
      )}

      {dialog?.kind === "item" && current && (
        <ItemDialog
          token={token}
          categories={categories}
          item={dialog.item}
          defaultCategoryId={current.id}
          onClose={close}
        />
      )}
      {dialog?.kind === "category" && (
        <CategoryDialog token={token} category={dialog.category} onClose={close} />
      )}
    </div>
  )
}