import { useEffect, useRef, useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Archive, ArrowLeft, ChevronLeft, ChevronRight, Plus, Wallet } from "lucide-react"
import { useTranslation } from "react-i18next"
import { TrendChart } from "@/components/expenses/TrendChart"
import { Pills } from "@/components/team/TeamDialogs"
import { centsToText, parseRs, rs, todayColombo } from "@/components/team/team-utils"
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
import { MoneyInput } from "@/components/ui-kit/money-input"
import { Chip, ChipRow, EmptyState, PageHeader, Surface } from "@/components/ui-kit/page"
import {
  ApiError,
  createExpense,
  getExpenses,
  listSuppliers,
  payExpense,
  updateExpense,
  voidExpense,
  type ExpenseItem,
  type Supplier,
} from "@/lib/api"
import { useAuth } from "@/lib/auth-context"
import { LOCALE, colomboMonth, monthLabel, shiftMonth } from "@/lib/months"
import { cn } from "@/lib/utils"

type DialogState =
  | { kind: "bill"; item: ExpenseItem | null } // null = adding a new bill
  | { kind: "void"; item: ExpenseItem }
  | null

const BOX = "max-h-[92dvh] overflow-y-auto sm:max-w-lg"

const CAT_DOT: Record<string, string> = {
  Salaries: "bg-red-500",
  "Ingredients & stock": "bg-emerald-500",
  Rent: "bg-violet-500",
  Electricity: "bg-amber-500",
  Water: "bg-sky-500",
  Gas: "bg-orange-500",
  "Internet & phone": "bg-indigo-500",
  "Repairs & maintenance": "bg-stone-500",
  Packaging: "bg-teal-500",
  "Cleaning supplies": "bg-cyan-500",
  Marketing: "bg-pink-500",
  "Transport & fuel": "bg-lime-600",
  "Licenses & taxes": "bg-fuchsia-500",
  Other: "bg-neutral-400",
}
const catDot = (c: string) => CAT_DOT[c] ?? "bg-neutral-500"

const SOURCE = {
  salary: { label: "Salary", cls: "bg-sky-100 text-sky-800" },
  advance: { label: "Advance", cls: "bg-amber-100 text-amber-800" },
  purchase: { label: "Restock", cls: "bg-emerald-100 text-emerald-800" },
  manual: { label: "Bill", cls: "bg-violet-100 text-violet-800" },
}

const ERROR_TEXT: Record<string, string> = {
  bad_amount: "Enter an amount above 0.",
  bad_description: "Write what the bill is for.",
  bad_date: "Pick a valid date that is not in the future.",
  bad_category: "Choose a kind of bill. A custom name cannot be Salaries or Ingredients & stock.",
  bad_supplier: "That supplier is not available.",
  paid_locked:
    "A paid bill cannot be edited. Cancel it and add it again if the amount was wrong.",
  cancel_at_source:
    "This was made by Team or Restock. Undo it there so pay and stock stay correct.",
  already_void: "This was already cancelled.",
  already_paid: "This is already marked paid.",
  nothing_to_change: "Nothing was changed.",
  network: "No connection. Try again.",
  generic: "Something went wrong. Please try again.",
}

function useErrorText() {
  const { t } = useTranslation()
  return (err: unknown) => {
    const code = err instanceof ApiError ? err.code : "generic"
    return t(`ex.errors.${code}`, { defaultValue: ERROR_TEXT[code] ?? ERROR_TEXT.generic })
  }
}

// ---------- Add a bill, or change an unpaid one ----------

function BillDialog({
  token,
  item,
  categories,
  customCategories,
  suppliers,
  onClose,
  onSaved,
  onCancelBill,
}: {
  token: string
  item: ExpenseItem | null
  categories: string[]
  customCategories: string[]
  suppliers: Supplier[]
  onClose: () => void
  onSaved: (month: string) => void
  onCancelBill: (item: ExpenseItem) => void
}) {
  const { t } = useTranslation()
  const errText = useErrorText()
  const qc = useQueryClient()
  const idRef = useRef(crypto.randomUUID()) // a double tap saves a new bill once
  const editing = item !== null
  const isCustom = item !== null && !categories.includes(item.category)

  const [category, setCategory] = useState(item ? (isCustom ? "Other" : item.category) : "")
  const [custom, setCustom] = useState(item && isCustom ? item.category : "")
  const [description, setDescription] = useState(item?.description ?? "")
  const [amount, setAmount] = useState(item ? centsToText(item.amountCents) : "")
  const [date, setDate] = useState(item?.spentOn ?? todayColombo())
  const [supplierId, setSupplierId] = useState(item?.supplierId ?? "")
  const [paid, setPaid] = useState<"yes" | "no">("yes")
  const [error, setError] = useState("")

  const cents = amount.trim() === "" ? null : parseRs(amount)
  const customName = custom.trim()
  const effectiveCategory = category === "Other" && customName ? customName : category
  const valid =
    category !== "" &&
    (category !== "Other" || customName.length > 0 || item?.category === "Other") &&
    description.trim().length > 0 &&
    cents !== null &&
    cents > 0 &&
    date !== ""
  const dirty =
    item !== null &&
    (effectiveCategory !== item.category ||
      description.trim() !== (item.description ?? "") ||
      cents !== item.amountCents ||
      date !== item.spentOn ||
      (supplierId || null) !== (item.supplierId ?? null))

  const fields = () => ({
    category,
    ...(category === "Other" && customName ? { customCategory: customName } : {}),
    description: description.trim(),
    amountCents: cents ?? 0,
    spentOn: date,
  })
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ["expenses"] })
    await qc.invalidateQueries({ queryKey: ["money"] })
  }

  const add = useMutation({
    mutationFn: () =>
      createExpense(token, {
        id: idRef.current,
        ...fields(),
        paid: paid === "yes",
        ...(supplierId ? { supplierId } : {}),
      }),
    onSuccess: async () => {
      await refresh()
      onSaved(date.slice(0, 7))
      onClose()
    },
    onError: (err) => setError(errText(err)),
  })

  const save = useMutation({
    mutationFn: async () => {
      if (item) await updateExpense(token, item.id, { ...fields(), supplierId: supplierId || null })
    },
    onSuccess: async () => {
      await refresh()
      onClose()
    },
    onError: (err) => setError(errText(err)),
  })

  // Pay saves any change first, so the amount that is paid is the amount on screen
  const payNow = useMutation({
    mutationFn: async () => {
      if (!item) return
      if (dirty) await updateExpense(token, item.id, { ...fields(), supplierId: supplierId || null })
      await payExpense(token, item.id)
    },
    onSuccess: async () => {
      await refresh()
      onClose()
    },
    onError: (err) => setError(errText(err)),
  })

  const busy = add.isPending || save.isPending || payNow.isPending

  function submit(e: FormEvent) {
    e.preventDefault()
    setError("")
    if (!valid) return
    if (editing) {
      if (dirty) save.mutate()
    } else {
      add.mutate()
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} className={BOX}>
        <DialogHeader>
          <DialogTitle>
            {editing
              ? t("ex.editBill", { defaultValue: "Unpaid bill" })
              : t("ex.addBill", { defaultValue: "Add a bill" })}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label>
              {t("ex.category", { defaultValue: "What kind of bill" })}
              <span className="text-red-600"> *</span>
            </Label>
            <Pills<string>
              value={category}
              onChange={setCategory}
              options={categories.map((c) => ({
                value: c,
                label: t(`ex.cat.${c}`, { defaultValue: c }),
              }))}
            />
            {category === "Other" && (
              <div className="space-y-1.5 pt-1">
                <Input
                  value={custom}
                  maxLength={30}
                  list="custom-bill-types"
                  autoComplete="off"
                  autoFocus
                  placeholder={t("ex.customType", {
                    defaultValue: "Type what kind of bill it is, e.g. Music licence",
                  })}
                  onChange={(e) => setCustom(e.target.value)}
                />
                <datalist id="custom-bill-types">
                  {customCategories.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="bill-desc">
              {t("ex.description", { defaultValue: "Description" })}
              <span className="text-red-600"> *</span>
            </Label>
            <Input
              id="bill-desc"
              value={description}
              maxLength={100}
              autoComplete="off"
              placeholder={t("ex.descHint", { defaultValue: "e.g. December electricity bill" })}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="bill-amount">
                {t("ex.amount", { defaultValue: "Amount (Rs)" })}
                <span className="text-red-600"> *</span>
              </Label>
              <MoneyInput id="bill-amount" value={amount} onValueChange={setAmount} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="bill-date">{t("ex.date", { defaultValue: "Date" })}</Label>
              <Input
                id="bill-date"
                type="date"
                max={todayColombo()}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="bill-supplier">
              {t("ex.supplier", { defaultValue: "Supplier (optional)" })}
            </Label>
            <select
              id="bill-supplier"
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">{t("ex.noSupplier", { defaultValue: "No supplier" })}</option>
              {suppliers
                .filter((s) => s.active)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </select>
          </div>

          {!editing && (
            <div className="space-y-2">
              <Label>{t("ex.paidQ", { defaultValue: "Have you paid it?" })}</Label>
              <Pills<"yes" | "no">
                value={paid}
                onChange={setPaid}
                options={[
                  { value: "yes", label: t("ex.paidNow", { defaultValue: "Paid already" }) },
                  { value: "no", label: t("ex.notPaidYet", { defaultValue: "Not paid yet" }) },
                ]}
              />
              {paid === "no" && (
                <p className="text-xs text-neutral-500">
                  {t("ex.unpaidHint", {
                    defaultValue:
                      "It counts in this month's total now. Press Pay when you pay it.",
                  })}
                </p>
              )}
            </div>
          )}

          {error && <p className="text-sm text-red-600">{error}</p>}

          {editing ? (
            <DialogFooter className="flex-col items-stretch gap-2 sm:flex-col sm:items-stretch sm:justify-start">
              {dirty && (
                <Button
                  type="submit"
                  variant="outline"
                  disabled={!valid || busy}
                  className="h-11 w-full rounded-full"
                >
                  {t("ex.saveChanges", { defaultValue: "Save changes" })}
                </Button>
              )}
              <Button
                type="button"
                disabled={!valid || busy}
                onClick={() => {
                  setError("")
                  payNow.mutate()
                }}
                className="h-12 w-full rounded-full bg-emerald-600 text-base font-semibold text-white hover:bg-emerald-700"
              >
                {t("ex.payBill", { defaultValue: "Pay" })} {cents ? rs(cents) : ""}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                className="h-12 w-full rounded-full text-base"
                onClick={() => item && onCancelBill(item)}
              >
                {t("ex.cancelBill", { defaultValue: "Cancel bill" })}
              </Button>
            </DialogFooter>
          ) : (
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                {t("team.cancel")}
              </Button>
              <Button
                type="submit"
                disabled={!valid || busy}
                className="bg-red-600 text-white hover:bg-red-700"
              >
                {t("ex.addBillBtn", { defaultValue: "Add bill" })}
              </Button>
            </DialogFooter>
          )}
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ---------- Cancel a bill ----------

function CancelBillDialog({
  token,
  item,
  onClose,
}: {
  token: string
  item: ExpenseItem
  onClose: () => void
}) {
  const { t } = useTranslation()
  const errText = useErrorText()
  const qc = useQueryClient()
  const [reason, setReason] = useState("")
  const [error, setError] = useState("")

  const cancel = useMutation({
    mutationFn: () => voidExpense(token, item.id, reason.trim() || undefined),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["expenses"] })
      await qc.invalidateQueries({ queryKey: ["money"] })
      onClose()
    },
    onError: (err) => setError(errText(err)),
  })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("ex.cancelTitle", { defaultValue: "Cancel this bill?" })}</DialogTitle>
          <p className="text-sm text-neutral-600">
            {t("ex.cancelText2", {
              defaultValue:
                "It leaves the month's total and moves to the Cancelled archive. Cancelled items are cleared when the next month starts.",
            })}
          </p>
        </DialogHeader>
        <div className="rounded-xl bg-neutral-50 px-4 py-3 text-sm">
          <div className="font-semibold">{item.description ?? item.category}</div>
          <div className="text-neutral-500">{rs(item.amountCents)}</div>
        </div>
        <Input
          value={reason}
          maxLength={200}
          placeholder={t("ex.reason", { defaultValue: "Reason (optional)" })}
          autoComplete="off"
          onChange={(e) => setReason(e.target.value)}
        />
        {error && <p className="text-sm text-red-600">{error}</p>}
        <DialogFooter>
          <Button
            type="button"
            variant="destructive"
            disabled={cancel.isPending}
            onClick={() => {
              setError("")
              cancel.mutate()
            }}
          >
            {t("ex.cancelBill", { defaultValue: "Cancel bill" })}
          </Button>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("ex.keep", { defaultValue: "Keep it" })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ---------- One line in the list ----------

function Row({
  i,
  archived,
  open,
  onToggle,
  onEdit,
  onVoid,
}: {
  i: ExpenseItem
  archived: boolean
  open: boolean
  onToggle: () => void
  onEdit: () => void
  onVoid: () => void
}) {
  const { t } = useTranslation()
  const catLabel = t(`ex.cat.${i.category}`, { defaultValue: i.category })
  const srcKey = (i.sourceType in SOURCE ? i.sourceType : "manual") as keyof typeof SOURCE
  const src = SOURCE[srcKey]
  const unpaid = !archived && !i.paid

  return (
    <li
      className={cn(
        archived && "opacity-75",
        unpaid && "border-l-4 border-amber-500 bg-amber-50 ring-1 ring-inset ring-amber-200"
      )}
    >
      <button
        type="button"
        onClick={() => (i.canEdit ? onEdit() : onToggle())}
        className="flex w-full touch-manipulation items-center gap-3 px-3 py-3 text-left sm:px-5"
      >
        <span
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white",
            catDot(i.category)
          )}
        >
          {catLabel.charAt(0).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-semibold">
            {i.description ?? i.category}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-neutral-500">
            <span>{catLabel}</span>
            <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", src.cls)}>
              {t(`ex.src.${srcKey}`, { defaultValue: src.label })}
            </span>
            {i.supplierName && <span className="hidden sm:inline">{i.supplierName}</span>}
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span
            className={cn(
              "block text-lg font-semibold tabular-nums",
              archived && "line-through"
            )}
          >
            {rs(i.amountCents)}
          </span>
          {archived ? (
            <span className="mt-0.5 inline-block rounded-full bg-neutral-200 px-2.5 py-0.5 text-xs font-semibold text-neutral-700">
              {t("ex.cancelled", { defaultValue: "Cancelled" })}
            </span>
          ) : unpaid ? (
            <span className="mt-0.5 inline-block rounded-full bg-amber-500 px-2.5 py-0.5 text-xs font-bold text-white">
              {i.canEdit
                ? t("ex.unpaidTap", { defaultValue: "UNPAID · tap to pay" })
                : t("ex.unpaidOnly", { defaultValue: "UNPAID" })}
            </span>
          ) : null}
        </span>
      </button>

      {open && !i.canEdit && (
        <div className="space-y-2 border-t border-dashed border-neutral-300 bg-white/70 px-4 py-3 sm:px-5">
          <div className="text-sm text-neutral-500">
            {t("ex.addedBy", { defaultValue: "Added by {{name}}", name: i.createdByName })}
          </div>
          {archived && (
            <p className="text-sm italic text-neutral-500">
              {t("ex.cancelledBy", {
                defaultValue: "Cancelled by {{name}}",
                name: i.voidedByName ?? "",
              })}
              {i.voidReason ? `: ${i.voidReason}` : ""}
            </p>
          )}
          {!archived && unpaid && !i.canVoid && (
            <p className="text-sm font-medium text-amber-800">
              {t("ex.unpaidFixAtSource", {
                defaultValue:
                  "This delivery is not paid yet. Open Restock, tap the delivery and press Edit delivery to mark it paid.",
              })}
            </p>
          )}
          {!archived && !i.canVoid && (
            <p className="text-sm text-neutral-500">
              {t("ex.cancelAtSource", {
                defaultValue:
                  "To cancel this, undo it where it was made: Staff for salaries and advances, Restock for deliveries.",
              })}
            </p>
          )}
          {!archived && i.canVoid && (
            <Button
              variant="outline"
              className="h-10 rounded-full px-5 text-red-700"
              onClick={onVoid}
            >
              {t("ex.cancelBill", { defaultValue: "Cancel bill" })}
            </Button>
          )}
        </div>
      )}
    </li>
  )
}

// ---------- The page ----------

export default function ExpensesPage() {
  const { t, i18n } = useTranslation()
  const errText = useErrorText()
  const { session, logout } = useAuth()
  const token = session.token
  const locale = LOCALE[i18n.language] ?? "en-GB"
  const [month, setMonth] = useState(colomboMonth)
  const [filter, setFilter] = useState("all")
  const [openId, setOpenId] = useState<string | null>(null)
  const [dialog, setDialog] = useState<DialogState>(null)
  const [showCancelled, setShowCancelled] = useState(false)

  const query = useQuery({
    queryKey: ["expenses", month],
    queryFn: () => getExpenses(token, month),
  })
  const suppliers = useQuery({
    queryKey: ["restock", "suppliers"],
    queryFn: () => listSuppliers(token),
  })

  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 401) logout()
  }, [query.error, logout])

  const data = query.data
  const catLabel = (c: string) => t(`ex.cat.${c}`, { defaultValue: c })
  const catKeys = data ? data.categories.map((c) => c.category) : []
  const activeFilter =
    filter === "all" || filter === "unpaid" || catKeys.includes(filter) ? filter : "all"
  const live = (data?.items ?? []).filter((i) => i.status === "active")
  const cancelled = (data?.items ?? []).filter((i) => i.status === "void")
  const unpaidCount = live.filter((i) => !i.paid).length
  const shown = live.filter((i) =>
    activeFilter === "all" ? true : activeFilter === "unpaid" ? !i.paid : i.category === activeFilter
  )

  const dayMap = new Map<string, ExpenseItem[]>()
  for (const i of shown) dayMap.set(i.spentOn, [...(dayMap.get(i.spentOn) ?? []), i])
  const days = [...dayMap.entries()]

  const dayLabel = (d: string) =>
    new Date(`${d}T00:00:00Z`).toLocaleDateString(locale, {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    })

  const goMonth = (m: string) => {
    setMonth(m)
    setFilter("all")
    setOpenId(null)
  }
  const total = data?.summary.totalCents ?? 0

  return (
    <div className="w-full space-y-4">
      <PageHeader
        title={t("nav.expenses")}
        actions={
          <Button
            className="h-10 rounded-full bg-red-600 px-3.5 text-white hover:bg-red-700 sm:px-5"
            aria-label={t("ex.addBill", { defaultValue: "Add a bill" })}
            onClick={() => setDialog({ kind: "bill", item: null })}
          >
            <Plus className="size-4" />
            <span className="hidden sm:inline">
              {t("ex.addBill", { defaultValue: "Add a bill" })}
            </span>
          </Button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon"
            className="size-9 rounded-full"
            aria-label="‹"
            onClick={() => goMonth(shiftMonth(month, -1))}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <span className="min-w-32 text-center font-semibold sm:min-w-36">
            {monthLabel(month, locale)}
          </span>
          <Button
            variant="outline"
            size="icon"
            className="size-9 rounded-full"
            aria-label="›"
            disabled={month >= colomboMonth()}
            onClick={() => goMonth(shiftMonth(month, 1))}
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
        {data && (
          <Button
            variant="outline"
            className={cn(
              "h-9 rounded-full px-3.5",
              showCancelled && "border-neutral-900 bg-neutral-900 text-white hover:bg-neutral-800 hover:text-white"
            )}
            onClick={() => {
              setShowCancelled(!showCancelled)
              setOpenId(null)
            }}
          >
            {showCancelled ? <ArrowLeft className="size-4" /> : <Archive className="size-4" />}
            {showCancelled
              ? t("ex.backToList", { defaultValue: "Back to bills" })
              : `${t("ex.cancelledBtn", { defaultValue: "Cancelled" })}${
                  cancelled.length > 0 ? ` · ${cancelled.length}` : ""
                }`}
          </Button>
        )}
      </div>

      {query.isPending && <p className="text-neutral-500">…</p>}
      {query.isError && (
        <div className="space-y-3">
          <p className="text-sm text-red-600">{errText(query.error)}</p>
          <Button variant="outline" onClick={() => query.refetch()}>
            {t("login.retry")}
          </Button>
        </div>
      )}

      {data && showCancelled && (
        <section className="space-y-3">
          <p className="rounded-xl bg-neutral-100 px-4 py-3 text-sm text-neutral-600">
            {t("ex.archiveNote", {
              defaultValue:
                "Cancelled items for {{month}}. They are cleared automatically when the next month starts. Cancelled salaries and deliveries stay in the Staff and Restock history.",
              month: monthLabel(month, locale),
            })}
          </p>
          {cancelled.length === 0 ? (
            <EmptyState icon={<Archive className="size-7 opacity-50" />}>
              {t("ex.archiveEmpty", { defaultValue: "Nothing was cancelled this month." })}
            </EmptyState>
          ) : (
            <Surface className="overflow-hidden">
              <ul className="divide-y divide-black/5">
                {cancelled.map((i) => (
                  <Row
                    key={i.id}
                    i={i}
                    archived
                    open={openId === i.id}
                    onToggle={() => setOpenId(openId === i.id ? null : i.id)}
                    onEdit={() => undefined}
                    onVoid={() => undefined}
                  />
                ))}
              </ul>
            </Surface>
          )}
        </section>
      )}

      {data && !showCancelled && (
        <>
          <TrendChart
            points={data.trend.map((p) => ({ month: p.month, valueCents: p.totalCents }))}
            selected={month}
            onSelect={goMonth}
            locale={locale}
            title={t("ex.chartTitle", { defaultValue: "Money out" })}
          />

          {unpaidCount > 0 && (
            <button
              type="button"
              onClick={() => setFilter(activeFilter === "unpaid" ? "all" : "unpaid")}
              className="flex w-full touch-manipulation items-center justify-between gap-3 rounded-2xl border-2 border-amber-300 bg-amber-50 px-4 py-3 text-left"
            >
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-amber-900">
                  {t("ex.unpaidBanner", {
                    defaultValue: "{{n}} unpaid · {{amount}}",
                    n: unpaidCount,
                    amount: rs(data.summary.unpaidCents),
                  })}
                </span>
                <span className="block text-xs text-amber-800">
                  {t("ex.unpaidBannerHelp", {
                    defaultValue: "Tap a bill in the list to pay it.",
                  })}
                </span>
              </span>
              <span className="shrink-0 rounded-full bg-amber-500 px-3 py-1 text-xs font-bold text-white">
                {activeFilter === "unpaid"
                  ? t("ex.showAll", { defaultValue: "Show all" })
                  : t("ex.showOnly", { defaultValue: "Show only these" })}
              </span>
            </button>
          )}

          <Surface className="flex divide-x divide-black/5 py-3">
            <div className="min-w-0 flex-1 px-3 sm:px-5">
              <div className="truncate text-base font-semibold tabular-nums sm:text-xl">
                {rs(total)}
              </div>
              <div className="text-xs text-neutral-500">
                {t("ex.spent", { defaultValue: "Spent this month" })}
              </div>
            </div>
            <div className="flex-1 px-3 sm:px-5">
              <div className="text-base font-semibold tabular-nums sm:text-xl">
                {data.summary.count}
              </div>
              <div className="text-xs text-neutral-500">
                {t("ex.entries", { defaultValue: "Entries" })}
              </div>
            </div>
            {data.summary.unpaidCents > 0 && (
              <div className="min-w-0 flex-1 px-3 sm:px-5">
                <div className="truncate text-base font-semibold tabular-nums text-amber-600 sm:text-xl">
                  {rs(data.summary.unpaidCents)}
                </div>
                <div className="text-xs text-neutral-500">
                  {t("ex.unpaid", { defaultValue: "Still to pay" })}
                </div>
              </div>
            )}
          </Surface>

          {data.categories.length > 0 && (
            <Surface className="space-y-3 p-4 sm:p-5">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                {t("ex.whereTitle", { defaultValue: "Where the money went" })}
              </h2>
              <ul className="space-y-3">
                {data.categories.map((c) => {
                  const pct = total > 0 ? Math.round((c.totalCents / total) * 100) : 0
                  return (
                    <li key={c.category}>
                      <button
                        type="button"
                        onClick={() => setFilter(activeFilter === c.category ? "all" : c.category)}
                        className="block w-full touch-manipulation space-y-1.5 text-left"
                      >
                        <span className="flex items-center justify-between gap-3 text-sm">
                          <span className="flex min-w-0 items-center gap-2">
                            <span className={cn("size-2.5 shrink-0 rounded-full", catDot(c.category))} />
                            <span className="truncate font-medium">{catLabel(c.category)}</span>
                            <span className="text-xs text-neutral-400">{c.count}</span>
                          </span>
                          <span className="shrink-0 font-semibold tabular-nums">
                            {rs(c.totalCents)}{" "}
                            <span className="text-xs font-normal text-neutral-500">· {pct}%</span>
                          </span>
                        </span>
                        <span className="block h-2 overflow-hidden rounded-full bg-neutral-100">
                          <span
                            className={cn("block h-full rounded-full", catDot(c.category))}
                            style={{ width: `${pct}%` }}
                          />
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </Surface>
          )}

          {live.length === 0 ? (
            <EmptyState icon={<Wallet className="size-7 opacity-50" />}>
              {t("ex.empty", {
                defaultValue:
                  "Nothing spent this month yet. Salaries, advances and restock appear here by themselves. Add your own bills with the red button.",
              })}
            </EmptyState>
          ) : (
            <>
              <ChipRow>
                <Chip active={activeFilter === "all"} onClick={() => setFilter("all")}>
                  {t("stock.all")}
                </Chip>
                {unpaidCount > 0 && (
                  <Chip active={activeFilter === "unpaid"} onClick={() => setFilter("unpaid")}>
                    {t("ex.unpaidChip", { defaultValue: "Unpaid" })}
                  </Chip>
                )}
                {catKeys.map((c) => (
                  <Chip
                    key={c}
                    dot={catDot(c)}
                    active={activeFilter === c}
                    onClick={() => setFilter(c)}
                  >
                    {catLabel(c)}
                  </Chip>
                ))}
              </ChipRow>

              {shown.length === 0 && (
                <p className="px-1 text-sm text-neutral-500">
                  {t("ex.noneHere", { defaultValue: "Nothing in this view." })}
                </p>
              )}

              {days.map(([day, list]) => {
                const dayTotal = list.reduce((sum, i) => sum + i.amountCents, 0)
                return (
                  <section key={day} className="space-y-2">
                    <div className="flex items-baseline justify-between gap-3 px-1">
                      <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                        {dayLabel(day)}
                      </h2>
                      <span className="text-sm font-medium tabular-nums text-neutral-500">
                        {rs(dayTotal)}
                      </span>
                    </div>
                    <Surface className="overflow-hidden">
                      <ul className="divide-y divide-black/5">
                        {list.map((i) => (
                          <Row
                            key={i.id}
                            i={i}
                            archived={false}
                            open={openId === i.id}
                            onToggle={() => setOpenId(openId === i.id ? null : i.id)}
                            onEdit={() => setDialog({ kind: "bill", item: i })}
                            onVoid={() => setDialog({ kind: "void", item: i })}
                          />
                        ))}
                      </ul>
                    </Surface>
                  </section>
                )
              })}
            </>
          )}
        </>
      )}

      {dialog?.kind === "bill" && data && (
        <BillDialog
          key={dialog.item?.id ?? "new"}
          token={token}
          item={dialog.item}
          categories={data.billCategories}
          customCategories={data.customCategories}
          suppliers={suppliers.data ?? []}
          onClose={() => setDialog(null)}
          onSaved={goMonth}
          onCancelBill={(it) => setDialog({ kind: "void", item: it })}
        />
      )}
      {dialog?.kind === "void" && (
        <CancelBillDialog token={token} item={dialog.item} onClose={() => setDialog(null)} />
      )}
    </div>
  )
}