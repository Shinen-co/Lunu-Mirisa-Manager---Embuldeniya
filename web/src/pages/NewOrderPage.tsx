import { useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Check, Delete, Minus, Plus } from "lucide-react"
import { useTranslation } from "react-i18next"
import { FloorMap } from "@/components/tables/FloorMap"
import {
  ApiError,
  getFloorPlan,
  getMenu,
  type DiningTable,
  type MenuItem,
  type MenuPortion,
} from "@/lib/api"
import { useAuth } from "@/lib/auth-context"
import { formatRs } from "@/lib/money"
import {
  addLines,
  newId,
  payOrder,
  requestBill,
  startOrder,
  type LiveItem,
  type LiveOrder,
  type OrderType,
  type PayMethod,
} from "@/lib/orders-api"
import { useLive } from "@/lib/use-live"
import { cn } from "@/lib/utils"
import "@/lib/orders-i18n"

type Step = "type" | "table" | "waiter" | "phone" | "ref" | "menu" | "done"
type CartLine = {
  key: string
  itemId: string
  portionId: string | null
  name: string
  priceCents: number
  qty: number
}
type Result = {
  id: string
  number: number | null
  totalCents: number
  added: boolean // more dishes added to a table that was already ordering
  billAsked: boolean
}
type Held = {
  id: string
  type: OrderType
  table: DiningTable | null
  waiterId: string | null
  phone: string
  ref: string
  cart: CartLine[]
}

// Soft white cards like the demo
const card =
  "touch-manipulation rounded-2xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(40,25,10,0.05),0_10px_28px_-16px_rgba(40,25,10,0.22)] transition active:scale-[0.98]"
const chip =
  "touch-manipulation rounded-lg border border-black/10 bg-white px-3 py-1.5 text-[13px] font-semibold shadow-sm"

const EMOJI: Record<string, string> = {
  "fried rice": "🍚",
  "rice & curry": "🍛",
  "chopsey rice": "🥘",
  kottu: "🥙",
  pizza: "🍕",
  pasta: "🍝",
  "burger & sub": "🍔",
  "veg & starters": "🥗",
  spaghetti: "🍜",
  noodles: "🍜",
  "mee goreng": "🍲",
  bites: "🍗",
  beverages: "🥤",
  drinks: "🥤",
  dessert: "🍨",
}
const emojiFor = (name: string) => EMOJI[name.trim().toLowerCase()] ?? "🍽"

const TYPE_EMOJI: Record<OrderType, string> = { dine_in: "🍽", takeaway: "🥡", phone: "📞", delivery: "🛵" }

// ---------- Cash / card / other, with the "cash received" calculator ----------
function PayBox({
  totalCents,
  busy,
  onPay,
  onlineOnly,
}: {
  totalCents: number
  busy: boolean
  onPay: (m: PayMethod) => void
  onlineOnly?: boolean // delivery orders are always paid Online
}) {
  const { t } = useTranslation()
  const [cash, setCash] = useState(false)
  const [got, setGot] = useState("")
  const gotCents = Math.round((Number(got) || 0) * 100)
  const diff = gotCents - totalCents
  const rs = totalCents / 100
  const quick = [...new Set([rs, Math.ceil(rs / 500) * 500, Math.ceil(rs / 1000) * 1000, 5000])]
    .filter((x) => x >= rs && x > 0)
    .slice(0, 4)

  if (onlineOnly) {
    return (
      <button
        type="button"
        disabled={busy}
        onClick={() => onPay("other")}
        className="h-12 w-full rounded-xl bg-red-600 font-semibold text-white disabled:opacity-40"
      >
        📱 {t("order.markPaidOnline", { defaultValue: "Mark as paid (Online)" })}
      </button>
    )
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-neutral-600">
        {t("order.pay", { defaultValue: "How is the customer paying?" })}
      </p>
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => setCash(true)}
          className={cn(card, "h-14 text-sm font-semibold disabled:opacity-50", cash && "ring-2 ring-red-600")}
        >
          💵 {t("order.cash")}
        </button>
        {(["card", "other"] as const).map((m) => (
          <button
            key={m}
            type="button"
            disabled={busy}
            onClick={() => onPay(m)}
            className={cn(card, "h-14 text-sm font-semibold disabled:opacity-50")}
          >
            {m === "card" ? "💳" : "📱"} {t(`order.${m}`)}
          </button>
        ))}
      </div>
      {cash && (
        <div className="space-y-2 rounded-2xl bg-neutral-50 p-3 text-left">
          <label className="block text-sm font-medium">
            {t("order.cashReceived", { defaultValue: "Cash received" })}
            <input
              type="number"
              inputMode="numeric"
              min={0}
              value={got}
              onChange={(e) => setGot(e.target.value)}
              placeholder="0"
              className="mt-1 h-12 w-full rounded-xl border border-black/10 bg-white px-3 text-lg"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            {quick.map((x) => (
              <button
                key={x}
                type="button"
                onClick={() => setGot(String(x))}
                className="rounded-full bg-white px-3 py-1.5 text-sm font-semibold ring-1 ring-black/10"
              >
                {formatRs(x * 100)}
              </button>
            ))}
          </div>
          {gotCents > 0 && (
            <div
              className={cn(
                "flex items-baseline justify-between rounded-xl px-3 py-2 font-semibold",
                diff < 0 ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"
              )}
            >
              <span>
                {diff < 0
                  ? t("order.stillNeeded", { defaultValue: "Still needed" })
                  : t("order.change", { defaultValue: "Change to give back" })}
              </span>
              <span className="text-xl">{formatRs(Math.abs(diff))}</span>
            </div>
          )}
          <button
            type="button"
            disabled={busy || (gotCents > 0 && diff < 0)}
            onClick={() => onPay("cash")}
            className="h-12 w-full rounded-xl bg-red-600 font-semibold text-white disabled:opacity-40"
          >
            {t("order.confirmCash", { defaultValue: "Confirm cash paid" })}
          </button>
        </div>
      )}
    </div>
  )
}

// ---------- Phone orders waiting to be collected ----------
function PhoneWaiting({
  orders,
  items,
  canPay,
  busyId,
  onPay,
}: {
  orders: LiveOrder[]
  items: LiveItem[]
  canPay: boolean
  busyId: string | null
  onPay: (id: string, m: PayMethod) => void
}) {
  const { t } = useTranslation()
  const [q, setQ] = useState("")
  const [open, setOpen] = useState<string | null>(null)
  const list = orders.filter((o) => !q.trim() || (o.phoneLast3 ?? "").includes(q.trim()))
  return (
    <div className="space-y-2">
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={`🔍 ${t("order.searchPhone", { defaultValue: "Last 3 digits or name…" })}`}
        className="h-11 w-full rounded-xl border border-black/10 bg-white px-3 text-sm"
      />
      {list.length === 0 && (
        <div className="rounded-2xl bg-white p-5 text-sm text-neutral-600 shadow-sm ring-1 ring-black/[0.04]">
          {t("order.noPhone", { defaultValue: "No waiting phone orders." })}
        </div>
      )}
      {list.map((o) => {
        const lines = items.filter((i) => i.orderId === o.id && i.status !== "cancelled")
        return (
          <div key={o.id} className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-black/[0.06]">
            <button
              type="button"
              onClick={() => setOpen(open === o.id ? null : o.id)}
              className="flex w-full items-center justify-between text-left"
            >
              <span className="font-semibold">
                📞 #{o.number} · {o.phoneLast3}
              </span>
              <span className="font-semibold">{formatRs(o.totalCents)}</span>
            </button>
            {open === o.id && (
              <div className="mt-2 space-y-3">
                <ul className="space-y-1 text-sm text-neutral-700">
                  {lines.map((l) => (
                    <li key={l.id} className="flex justify-between">
                      <span>
                        {l.qty}× {l.name}
                      </span>
                      <span className="text-neutral-500">{t(`order.item.${l.status}`, { defaultValue: l.status })}</span>
                    </li>
                  ))}
                </ul>
                {canPay && <PayBox totalCents={o.totalCents} busy={busyId === o.id} onPay={(m) => onPay(o.id, m)} />}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

export default function NewOrderPage() {
  const { t } = useTranslation()
  const { session, logout } = useAuth()
  const token = session.token
  const role = session.user.role
  const isWaiter = role === "waiter"
  const isDelivery = role === "delivery"
  const canTakeMoney = role === "owner" || role === "manager" || role === "cashier"
  const canDeliver = role === "owner" || role === "manager" || role === "delivery"
  const canFloor = !isDelivery // dine-in, takeaway, phone
  const qc = useQueryClient()

  const [step, setStep] = useState<Step>(isWaiter ? "table" : "type")
  const [type, setType] = useState<OrderType>(isDelivery ? "delivery" : "dine_in")
  const [table, setTable] = useState<DiningTable | null>(null)
  const [waiterId, setWaiterId] = useState<string | null>(null)
  const [phone, setPhone] = useState("")
  const [ref, setRef] = useState("")
  const [cart, setCart] = useState<CartLine[]>([])
  const [catPick, setCatPick] = useState<string | null>(null)
  const [floorPick, setFloorPick] = useState<string | null>(null)
  const [sizing, setSizing] = useState<MenuItem | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [paidWith, setPaidWith] = useState<PayMethod | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [phoneModal, setPhoneModal] = useState(false)
  const [heldModal, setHeldModal] = useState(false)
  const [held, setHeld] = useState<Held[]>([])

  // Ids for one send. Kept if the Wi-Fi drops (a second try cannot make a second order),
  // thrown away when the cart changes or the server said no.
  const ids = useRef<{ orderId: string; lines: Record<string, string> } | null>(null)

  const plan = useQuery({
    queryKey: ["floor"],
    queryFn: () => getFloorPlan(token),
    refetchInterval: 2000,
    enabled: step === "table",
  })
  const menu = useQuery({ queryKey: ["menu"], queryFn: () => getMenu(token) })
  const live = useLive()

  const liveOrders = live.data?.orders ?? []
  const liveItems = live.data?.items ?? []
  const waitingPhone = liveOrders.filter((o) => o.type === "phone" && o.status === "open")
  // The running order of the chosen table ("add more dishes")
  const existing: LiveOrder | null =
    type === "dine_in" && table
      ? (liveOrders.find(
          (o) => o.tableId === table.id && (o.status === "open" || o.status === "bill_requested")
        ) ?? null)
      : null
  const earlier = existing ? liveItems.filter((i) => i.orderId === existing.id && i.status !== "cancelled") : []
  const waiterName = live.data?.waiters.find((w) => w.id === waiterId)?.name ?? existing?.waiterName ?? null

  const errText = (e: unknown) => {
    if (!(e instanceof ApiError)) return t("order.errors.generic")
    const missing = (e.data as { missing?: string[] } | undefined)?.missing
    return t(`order.errors.${e.code}`, {
      defaultValue: t("order.errors.generic"),
      items: missing?.join(", ") ?? "",
    })
  }

  const send = useMutation({
    mutationFn: async (): Promise<Result> => {
      if (!ids.current) ids.current = { orderId: newId(), lines: {} }
      const r0 = ids.current
      const lines = cart.map((l) => ({
        id: (r0.lines[l.key] ??= newId()),
        itemId: l.itemId,
        portionId: l.portionId,
        qty: l.qty,
      }))
      const sum = cart.reduce((s, l) => s + l.priceCents * l.qty, 0)
      if (existing) {
        await addLines(token, existing.id, lines)
        return { id: existing.id, number: existing.number, totalCents: sum, added: true, billAsked: false }
      }
      const r = await startOrder(token, {
        id: r0.orderId,
        type,
        tableId: table?.id,
        waiterId: waiterId ?? undefined,
        phoneLast3: type === "phone" ? phone : undefined,
        note: type === "delivery" ? ref.trim().slice(0, 60) : undefined,
        lines,
      })
      return { id: r.id, number: r.number, totalCents: sum, added: false, billAsked: false }
    },
    onSuccess: (r) => {
      ids.current = null
      void qc.invalidateQueries({ queryKey: ["live"] })
      void qc.invalidateQueries({ queryKey: ["floor"] })
      setNotice(null)
      setResult(r)
      setStep("done")
    },
    onError: (e) => {
      if (!(e instanceof ApiError && e.code === "network")) ids.current = null
      if (e instanceof ApiError && e.status === 401) logout()
      if (e instanceof ApiError && e.code === "table_busy") {
        void qc.invalidateQueries({ queryKey: ["floor"] })
        setStep("table")
      }
      setNotice(errText(e))
    },
  })

  const pay = useMutation({
    mutationFn: (v: { id: string; method: PayMethod }) => payOrder(token, v.id, v.method).then(() => v.method),
    onSuccess: (m) => {
      setPaidWith(m)
      void qc.invalidateQueries({ queryKey: ["live"] })
      setNotice(null)
    },
    onError: (e) => setNotice(errText(e)),
  })

  // "Proceed to payment" rings the cashier
  const bill = useMutation({
    mutationFn: (id: string) => requestBill(token, id),
    onSuccess: (_d, id) => {
      void qc.invalidateQueries({ queryKey: ["live"] })
      void qc.invalidateQueries({ queryKey: ["floor"] })
      setNotice(null)
      setResult((r) =>
        r ? { ...r, billAsked: true } : { id, number: null, totalCents: 0, added: true, billAsked: true }
      )
      setStep("done")
    },
    onError: (e) => setNotice(errText(e)),
  })

  const total = cart.reduce((s, l) => s + l.priceCents * l.qty, 0)
  const count = cart.reduce((s, l) => s + l.qty, 0)
  const typeLabel = (k: OrderType) =>
    k === "dine_in"
      ? t("order.dineIn")
      : k === "takeaway"
        ? t("order.takeaway")
        : k === "phone"
          ? t("order.phone")
          : t("order.delivery", { defaultValue: "Uber / PickMe" })

  function edit(fn: (c: CartLine[]) => CartLine[]) {
    ids.current = null
    setCart(fn)
  }
  function add(item: MenuItem, portion: MenuPortion | null) {
    const key = `${item.id}:${portion?.id ?? ""}`
    edit((c) =>
      c.some((l) => l.key === key)
        ? c.map((l) => (l.key === key ? { ...l, qty: Math.min(50, l.qty + 1) } : l))
        : [
            ...c,
            {
              key,
              itemId: item.id,
              portionId: portion?.id ?? null,
              name: portion ? `${item.name} · ${portion.name}` : item.name,
              priceCents: portion ? portion.priceCents : item.priceCents,
              qty: 1,
            },
          ]
    )
  }
  function change(key: string, delta: number) {
    edit((c) =>
      c.flatMap((l) =>
        l.key !== key ? [l] : l.qty + delta <= 0 ? [] : [{ ...l, qty: Math.min(50, l.qty + delta) }]
      )
    )
  }
  function reset() {
    ids.current = null
    setStep(isWaiter ? "table" : "type")
    setType(isDelivery ? "delivery" : "dine_in")
    setTable(null)
    setWaiterId(null)
    setPhone("")
    setRef("")
    setCart([])
    setCatPick(null)
    setResult(null)
    setPaidWith(null)
    setNotice(null)
    setSizing(null)
  }
  function back() {
    setNotice(null)
    if (step === "table" || step === "phone" || step === "ref") setStep("type")
    else if (step === "waiter") setStep("table")
    else if (step === "menu") {
      if (type === "dine_in") setStep(isWaiter || existing ? "table" : "waiter")
      else if (type === "phone") setStep("phone")
      else if (type === "delivery") setStep("ref")
      else setStep("type")
    }
  }
  function chooseType(next: OrderType) {
    setType(next)
    setNotice(null)
    setCatPick(null)
    setStep(
      next === "dine_in" ? "table" : next === "phone" ? "phone" : next === "delivery" ? "ref" : "menu"
    )
  }
  function tapTable(tb: DiningTable) {
    setNotice(null)
    if (tb.state === "reserved") {
      setNotice(t("order.tableTaken"))
      return
    }
    setTable(tb)
    setCatPick(null)
    // Red or amber table = it already has an order: open it and add more
    if (tb.state !== "free") {
      setStep("menu")
      return
    }
    setStep(isWaiter ? "menu" : "waiter")
  }

  // Hold: park this order and start a fresh one
  function hold() {
    if (cart.length === 0) return
    setHeld((h) => [...h, { id: newId(), type, table, waiterId, phone, ref, cart }])
    reset()
  }
  function resume(h: Held) {
    setHeld((all) => all.filter((x) => x.id !== h.id))
    ids.current = null
    setType(h.type)
    setTable(h.table)
    setWaiterId(h.waiterId)
    setPhone(h.phone)
    setRef(h.ref)
    setCart(h.cart)
    setCatPick(null)
    setNotice(null)
    setStep("menu")
    setHeldModal(false)
  }

  // ----- menu data -----
  const cats = (menu.data?.categories ?? []).filter((c) => c.active)
  const cat = cats.find((c) => c.id === catPick) ?? null
  const dishes = (menu.data?.items ?? []).filter((i) => i.active && i.categoryId === cat?.id)
  const sizesOf = (id: string) => (menu.data?.portions ?? []).filter((p) => p.itemId === id && p.active)
  const countIn = (id: string) => (menu.data?.items ?? []).filter((i) => i.active && i.categoryId === id).length

  const stepText: Record<Step, string> = {
    type: t("order.step1", { defaultValue: "Step 1 · How is the customer ordering?" }),
    table: t("order.step2Table", { defaultValue: "Step 2 · Choose the table" }),
    waiter: t("order.step2Waiter", { defaultValue: "Step 2 · Choose the waiter" }),
    phone: t("order.step2Phone", { defaultValue: "Step 2 · Last 3 digits of the phone number" }),
    ref: t("order.step2Ref", { defaultValue: "Step 2 · Uber / PickMe order number" }),
    menu: cat
      ? t("order.step3Food", { defaultValue: "Step 3 · Tap the food to add it" })
      : t("order.step3Cat", { defaultValue: "Step 3 · Pick a category" }),
    done: "",
  }

  const showPhonePickups = !isWaiter && !isDelivery

  // ---------- The "Current order" panel (always on the right, like the demo) ----------
  const panel = (
    <aside id="current-order" className="lg:sticky lg:top-4 lg:self-start">
      <div className={cn(card, "overflow-hidden active:scale-100")}>
        <div className="bg-gradient-to-br from-[#1c1917] to-[#3a2a22] px-4 py-3 text-white">
          <small className="block text-[11px] font-semibold uppercase tracking-widest opacity-70">
            {t("order.currentOrder", { defaultValue: "Current order" })}
          </small>
          <b className="text-base">
            {TYPE_EMOJI[type]} {typeLabel(type)}
            {type === "dine_in" && table ? ` · ${t("order.forTable", { table: table.name })}` : ""}
            {type === "phone" && phone ? ` · ${phone}` : ""}
            {type === "delivery" && ref ? ` · ${ref}` : ""}
            {waiterName && type === "dine_in" ? ` · ${waiterName}` : ""}
          </b>
        </div>

        <div className="space-y-3 p-4">
          {existing && (
            <details className="rounded-xl bg-emerald-50 px-3 py-2 text-sm" open={earlier.length <= 4}>
              <summary className="cursor-pointer font-semibold text-emerald-800">
                🍽 {t("order.forTable", { table: table?.name ?? "" })}{" "}
                {t("order.alreadyOrdered", { defaultValue: "already ordered" })} · {formatRs(existing.totalCents)}
              </summary>
              <ul className="mt-2 space-y-1 text-neutral-700">
                {earlier.map((l) => (
                  <li key={l.id} className="flex justify-between">
                    <span>
                      {l.qty}× {l.name}
                    </span>
                    <span className="text-neutral-500">{t(`order.item.${l.status}`, { defaultValue: l.status })}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-emerald-800">
                {t("order.addedToSame", { defaultValue: "New food is added to the same table." })}
              </p>
            </details>
          )}

          {existing?.status === "bill_requested" ? (
            <p className="rounded-xl bg-amber-50 px-3 py-3 text-sm font-medium text-amber-800">
              {t("order.billAsked", { defaultValue: "The bill was asked for. The cashier is on it." })}
            </p>
          ) : cart.length === 0 ? (
            <div className="py-8 text-center text-neutral-500">
              <div className="text-3xl">🛒</div>
              <p className="mt-1 text-2xl text-neutral-700">
                {t("order.noFood", { defaultValue: "No food added yet" })}
              </p>
              <small className="mt-3 block text-sm">
                {t("order.tapFood", { defaultValue: "Tap food on the left to add it" })}
              </small>
            </div>
          ) : (
            <ul className="max-h-[44vh] space-y-2 overflow-auto">
              {cart.map((l) => (
                <li key={l.key} className="rounded-2xl bg-neutral-50 p-3">
                  <div className="flex justify-between gap-2">
                    <b className="text-sm leading-tight">{l.name}</b>
                    <span className="text-sm font-semibold">{formatRs(l.priceCents * l.qty)}</span>
                  </div>
                  <div className="mt-2 flex items-center justify-end gap-3">
                    <button
                      type="button"
                      onClick={() => change(l.key, -1)}
                      className="flex size-10 items-center justify-center rounded-full bg-white ring-1 ring-black/10"
                    >
                      <Minus className="size-4" />
                    </button>
                    <span className="w-6 text-center text-lg font-semibold">{l.qty}</span>
                    <button
                      type="button"
                      onClick={() => change(l.key, 1)}
                      className="flex size-10 items-center justify-center rounded-full bg-white ring-1 ring-black/10"
                    >
                      <Plus className="size-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {cart.length > 0 && (
            <div className="flex items-baseline justify-between border-t-2 border-dashed pt-3">
              <span className="font-semibold">{t("order.total")}</span>
              <b className="text-3xl">{formatRs(total)}</b>
            </div>
          )}

          <button
            type="button"
            disabled={count === 0 || send.isPending || step !== "menu" || existing?.status === "bill_requested"}
            onClick={() => send.mutate()}
            className="flex h-14 w-full items-center justify-between rounded-2xl bg-[#e4432f] px-5 text-lg font-bold text-white shadow-md disabled:cursor-not-allowed"
          >
            <span>
              👨‍🍳 {send.isPending ? t("order.sending") : t("order.sendKitchen")}
            </span>
            <span>{formatRs(total)}</span>
          </button>

          {existing?.status === "open" && (
            <button
              type="button"
              disabled={bill.isPending || cart.length > 0}
              onClick={() => bill.mutate(existing.id)}
              className="h-12 w-full rounded-2xl bg-neutral-900 font-semibold text-white disabled:opacity-40"
            >
              🧾 {t("order.proceedPay", { defaultValue: "Proceed to payment" })}
            </button>
          )}

          <div className="grid grid-cols-3 gap-2">
            <button type="button" onClick={hold} className={cn(chip, "h-11 text-center")}>
              ⏸ {t("order.hold", { defaultValue: "Hold" })}
            </button>
            <button type="button" onClick={() => setHeldModal(true)} className={cn(chip, "h-11 text-center")}>
              ▶ {t("order.held", { defaultValue: "Held" })} ({held.length})
            </button>
            <button type="button" onClick={() => edit(() => [])} className={cn(chip, "h-11 text-center")}>
              🗑 {t("order.clear", { defaultValue: "Clear" })}
            </button>
          </div>
        </div>
      </div>
    </aside>
  )

  return (
    <div className="mx-auto w-full max-w-[1320px] p-3 sm:p-5">
      <h1 className="text-[28px] font-bold leading-tight">{t("order.title")}</h1>
      <p className="mb-4 mt-1 text-sm text-neutral-500">
        {t("order.subtitle", {
          defaultValue: "Tap items to add them to the bill, then press Send to kitchen. Stock updates automatically.",
        })}
      </p>

      {step !== "done" ? (
        <div className="grid items-start gap-4 lg:grid-cols-[1fr_23.5rem]">
          {/* LEFT: the big white card */}
          <section className="min-w-0 rounded-3xl bg-white p-4 shadow-[0_1px_2px_rgba(40,25,10,0.05),0_10px_28px_-16px_rgba(40,25,10,0.22)] ring-1 ring-black/[0.04] sm:p-5">
            {/* Step bar */}
            <div className="mb-4 flex flex-wrap items-center gap-2">
              {step !== "type" && !(isWaiter && step === "table") && (
                <button type="button" className={chip} onClick={back}>
                  ← {t("order.back")}
                </button>
              )}
              {step !== "type" && !(isWaiter && step === "table") && (
                <button type="button" className={chip} onClick={() => setStep("type")}>
                  {TYPE_EMOJI[type]} {typeLabel(type)} ✎
                </button>
              )}
              {type === "dine_in" && table && step !== "table" && (
                <button type="button" className={chip} onClick={() => setStep("table")}>
                  {t("order.forTable", { table: table.name })} ✎
                </button>
              )}
              {type === "phone" && phone && step !== "phone" && (
                <button type="button" className={chip} onClick={() => setStep("phone")}>
                  📞 {phone} ✎
                </button>
              )}
              {showPhonePickups && (
                <button
                  type="button"
                  onClick={() => setPhoneModal(true)}
                  className={cn(chip, waitingPhone.length > 0 && "border-red-600 bg-red-600 text-white")}
                >
                  📞 {t("order.phonePickups", { defaultValue: "Phone pickups" })} ({waitingPhone.length})
                </button>
              )}
              <span className="text-[13px] font-semibold text-neutral-500">{stepText[step]}</span>
            </div>

            {notice && (
              <p className="mb-3 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{notice}</p>
            )}

            {/* 1. What kind of order */}
            {step === "type" && (
              <div className="space-y-5">
                <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,10rem))] gap-3">
                  {(
                    [
                      ["dine_in", "order.dineIn", "Customer eats here", canFloor],
                      ["takeaway", "order.takeaway", "Pays now, takes food home", canFloor],
                      ["phone", "order.phone", "Customer phoned – pays when collecting", canFloor],
                      ["delivery", "order.delivery", "Order from the Uber / PickMe app", canDeliver],
                    ] as const
                  )
                    .filter((c) => c[3])
                    .map(([k, label, hint]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => chooseType(k)}
                        className={cn(
                          card,
                          "flex min-h-[11.5rem] flex-col items-center justify-center gap-1 p-3 text-center hover:-translate-y-0.5 hover:border-red-500"
                        )}
                      >
                        <span className="text-5xl leading-none">{TYPE_EMOJI[k]}</span>
                        <span className="mt-3 text-[15px] font-bold">
                          {k === "delivery" ? t(label, { defaultValue: "Uber" }) : t(label)}
                        </span>
                        <span className="text-xs leading-snug text-neutral-500">
                          {t(`${label}Hint`, { defaultValue: hint })}
                        </span>
                      </button>
                    ))}
                </div>

                {showPhonePickups && (
                  <div className="space-y-2">
                    <h2 className="text-base font-bold">
                      📞 {t("order.phoneWaiting", { defaultValue: "Phone orders waiting" })} ({waitingPhone.length})
                    </h2>
                    <PhoneWaiting
                      orders={waitingPhone}
                      items={liveItems}
                      canPay={canTakeMoney}
                      busyId={pay.isPending ? (pay.variables?.id ?? null) : null}
                      onPay={(id, method) => pay.mutate({ id, method })}
                    />
                  </div>
                )}
              </div>
            )}

            {/* 2. Dine-in: the table map */}
            {step === "table" && (
              <div className="space-y-3">
                {!plan.data ? (
                  <p className="text-neutral-500">{t("order.loading")}</p>
                ) : (
                  (() => {
                    const floors = plan.data.floors.filter((f) => f.active)
                    const floor = floors.find((f) => f.id === floorPick) ?? floors[0]
                    if (!floor) return null
                    return (
                      <>
                        <div className="flex flex-wrap gap-2">
                          {floors.map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => setFloorPick(f.id)}
                              className={cn(
                                "rounded-full px-4 py-2 text-sm font-semibold ring-2 ring-white",
                                f.id === floor.id ? "bg-red-600 text-white" : "bg-white text-neutral-800 shadow-sm"
                              )}
                            >
                              {f.name}
                            </button>
                          ))}
                        </div>
                        <FloorMap
                          key={floor.id}
                          floor={floor}
                          tables={plan.data.tables.filter((x) => x.floorId === floor.id && x.active)}
                          mode="view"
                          selectedId={table?.id ?? null}
                          reservedHeight="20rem"
                          onTap={tapTable}
                        />
                        <p className="text-sm text-neutral-500">
                          {t("order.tableHint", {
                            defaultValue:
                              "White = free · Red = guests eating. Tap a free table to seat guests. Tap a red table to add more food to the same table.",
                          })}
                        </p>
                      </>
                    )
                  })()
                )}
              </div>
            )}

            {/* 3. Dine-in: who serves this table (free first; busy waiters can still be chosen) */}
            {step === "waiter" && table && (
              <div className="space-y-3">
                <h2 className="text-lg font-semibold">{t("order.pickWaiter", { table: table.name })}</h2>
                {!live.data ? (
                  <p className="text-neutral-500">{t("order.loading")}</p>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {[...live.data.waiters]
                      .sort((a, b) => a.tables.length - b.tables.length)
                      .map((w) => (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => {
                            setWaiterId(w.id)
                            setCatPick(null)
                            setStep("menu")
                          }}
                          className={cn(card, "flex items-center justify-between gap-3 p-4 text-left hover:shadow-lg")}
                        >
                          <span className="text-lg font-semibold">{w.name}</span>
                          <span
                            className={cn(
                              "rounded-full px-3 py-1 text-xs font-semibold",
                              w.tables.length === 0 ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
                            )}
                          >
                            {w.tables.length === 0
                              ? t("order.free")
                              : t("order.onTable", { tables: w.tables.join(", ") })}
                          </span>
                        </button>
                      ))}
                  </div>
                )}
              </div>
            )}

            {/* 4. Phone orders: last 3 digits */}
            {step === "phone" && (
              <div className="mx-auto max-w-xs space-y-4">
                <div className="flex justify-center gap-2">
                  {[0, 1, 2].map((i) => (
                    <span
                      key={i}
                      className="flex size-16 items-center justify-center rounded-2xl bg-white text-3xl font-bold shadow-sm ring-1 ring-black/10"
                    >
                      {phone[i] ?? ""}
                    </span>
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setPhone((p) => (p.length < 3 ? p + d : p))}
                      className={cn(card, "h-16 text-2xl font-semibold")}
                    >
                      {d}
                    </button>
                  ))}
                  <span />
                  <button
                    type="button"
                    onClick={() => setPhone((p) => (p.length < 3 ? p + "0" : p))}
                    className={cn(card, "h-16 text-2xl font-semibold")}
                  >
                    0
                  </button>
                  <button
                    type="button"
                    onClick={() => setPhone((p) => p.slice(0, -1))}
                    aria-label="Delete"
                    className={cn(card, "flex h-16 items-center justify-center")}
                  >
                    <Delete className="size-6" />
                  </button>
                </div>
                <button
                  type="button"
                  disabled={phone.length !== 3}
                  onClick={() => {
                    setCatPick(null)
                    setStep("menu")
                  }}
                  className="h-14 w-full rounded-2xl bg-[#e4432f] text-lg font-semibold text-white disabled:opacity-40"
                >
                  {t("order.next")}
                </button>
              </div>
            )}

            {/* 4b. Delivery: the Uber / PickMe order number */}
            {step === "ref" && (
              <div className="max-w-sm space-y-3">
                <label className="block text-sm font-medium">
                  {t("order.refLabel", { defaultValue: "Uber / PickMe order number" })}
                  <input
                    value={ref}
                    onChange={(e) => setRef(e.target.value)}
                    placeholder="e.g. A1B2C"
                    className="mt-1 h-12 w-full rounded-xl border border-black/10 bg-white px-3 text-lg"
                  />
                </label>
                <button
                  type="button"
                  disabled={ref.trim().length === 0}
                  onClick={() => {
                    setCatPick(null)
                    setStep("menu")
                  }}
                  className="h-14 w-full rounded-2xl bg-[#e4432f] text-lg font-semibold text-white disabled:opacity-40"
                >
                  {t("order.next")}
                </button>
              </div>
            )}

            {/* 5. Menu: categories, then food */}
            {step === "menu" && (
              <div className="space-y-3">
                {menu.isLoading && <p className="text-neutral-500">{t("order.loading")}</p>}

                {!cat && (
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(8.75rem,1fr))] gap-3">
                    {cats.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setCatPick(c.id)}
                        className={cn(
                          card,
                          "flex flex-col items-center px-2 py-5 hover:-translate-y-0.5 hover:border-red-500 hover:shadow-lg"
                        )}
                      >
                        <span className="text-4xl leading-none">{emojiFor(c.name)}</span>
                        <span className="mt-2 font-bold">{c.name}</span>
                        <span className="text-sm text-neutral-500">
                          {countIn(c.id)} {t("order.itemsWord", { defaultValue: "items" })}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {cat && (
                  <>
                    <div className="flex items-center gap-3">
                      <button type="button" className={chip} onClick={() => setCatPick(null)}>
                        ← {t("order.allCategories", { defaultValue: "All categories" })}
                      </button>
                      <b className="text-lg">
                        {emojiFor(cat.name)} {cat.name}
                      </b>
                      <small className="text-neutral-500">
                        {dishes.length} {t("order.itemsWord", { defaultValue: "items" })}
                      </small>
                    </div>
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                      {dishes.map((d) => {
                        const sizes = sizesOf(d.id)
                        return (
                          <button
                            key={d.id}
                            type="button"
                            disabled={d.soldOut}
                            onClick={() => (sizes.length > 0 ? setSizing(d) : add(d, null))}
                            className={cn(
                              card,
                              "flex min-h-24 flex-col items-start justify-between gap-2 p-3 text-left hover:shadow-md",
                              d.soldOut && "opacity-50"
                            )}
                          >
                            <span className="font-semibold leading-tight">{d.name}</span>
                            <span className="text-sm font-bold text-neutral-700">
                              {d.soldOut ? (
                                <b className="text-red-600">{t("order.soldOut")}</b>
                              ) : (
                                <>
                                  {sizes.length > 0 && `${t("order.from")} `}
                                  {formatRs(d.priceCents)}
                                </>
                              )}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </>
                )}
              </div>
            )}
          </section>

          {panel}
        </div>
      ) : (
        result && (
          /* 6. Sent */
          <div className="mx-auto max-w-md space-y-5 rounded-3xl bg-white p-6 text-center shadow-sm ring-1 ring-black/5">
            <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
              <Check className="size-8" />
            </span>
            <h2 className="text-xl font-semibold">
              {result.billAsked
                ? t("order.billSent", { defaultValue: "Bill sent to the cashier" })
                : result.added
                  ? t("order.addedTitle", { defaultValue: "Added to the table" })
                  : t("order.sentTitle")}
            </h2>
            {result.number !== null ? (
              <div>
                <p className="text-sm text-neutral-500">{t("order.orderNumber")}</p>
                <p className="text-6xl font-bold text-red-600">#{result.number}</p>
              </div>
            ) : (
              table && <p className="text-lg font-medium">{t("order.forTable", { table: table.name })}</p>
            )}
            {!result.billAsked && <p className="text-lg font-semibold">{formatRs(result.totalCents)}</p>}

            {notice && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{notice}</p>}

            {(type === "takeaway" || type === "phone") &&
              canTakeMoney &&
              (paidWith ? (
                <p className="rounded-xl bg-emerald-50 py-3 font-semibold text-emerald-700">{t("order.paid")}</p>
              ) : (
                <PayBox
                  totalCents={result.totalCents}
                  busy={pay.isPending}
                  onPay={(method) => pay.mutate({ id: result.id, method })}
                />
              ))}

            {type === "delivery" &&
              canDeliver &&
              (paidWith ? (
                <p className="rounded-xl bg-emerald-50 py-3 font-semibold text-emerald-700">{t("order.paid")}</p>
              ) : (
                <PayBox
                  onlineOnly
                  totalCents={result.totalCents}
                  busy={pay.isPending}
                  onPay={(method) => pay.mutate({ id: result.id, method })}
                />
              ))}

            {type === "dine_in" && !result.billAsked && (
              <button
                type="button"
                disabled={bill.isPending}
                onClick={() => bill.mutate(result.id)}
                className="h-12 w-full rounded-2xl bg-neutral-900 font-semibold text-white disabled:opacity-40"
              >
                🧾 {t("order.proceedPay", { defaultValue: "Proceed to payment" })}
              </button>
            )}

            <button
              type="button"
              onClick={reset}
              className="h-14 w-full rounded-2xl bg-[#e4432f] text-lg font-semibold text-white"
            >
              {t("order.newOrder")}
            </button>
          </div>
        )
      )}

      {/* Floating "items" button on phones */}
      {step === "menu" && count > 0 && (
        <button
          type="button"
          onClick={() => document.getElementById("current-order")?.scrollIntoView({ behavior: "smooth" })}
          className="fixed bottom-24 right-4 z-30 rounded-full bg-[#e4432f] px-5 py-3 font-semibold text-white shadow-xl lg:hidden"
        >
          🧾 {count} · {formatRs(total)}
        </button>
      )}

      {/* Size picker */}
      {sizing && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center"
          onClick={() => setSizing(null)}
        >
          <div
            className="w-full max-w-md space-y-3 rounded-t-3xl bg-white p-5 sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-semibold">{sizing.name}</h3>
            <p className="text-sm text-neutral-500">{t("order.chooseSize")}</p>
            <div className="grid gap-2">
              {sizesOf(sizing.id).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    add(sizing, p)
                    setSizing(null)
                  }}
                  className="flex h-14 items-center justify-between rounded-2xl bg-neutral-50 px-4 text-left font-semibold ring-1 ring-black/5 active:scale-[0.98]"
                >
                  <span>{p.name}</span>
                  <span>{formatRs(p.priceCents)}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setSizing(null)}
              className="h-12 w-full rounded-2xl bg-neutral-100 font-semibold"
            >
              {t("order.cancel", { defaultValue: "Cancel" })}
            </button>
          </div>
        </div>
      )}

      {/* Phone pickups popup */}
      {phoneModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center"
          onClick={() => setPhoneModal(false)}
        >
          <div
            className="max-h-[85vh] w-full max-w-lg space-y-3 overflow-auto rounded-t-3xl bg-white p-5 sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-semibold">
              📞 {t("order.phoneWaiting", { defaultValue: "Phone orders waiting" })}
            </h3>
            <PhoneWaiting
              orders={waitingPhone}
              items={liveItems}
              canPay={canTakeMoney}
              busyId={pay.isPending ? (pay.variables?.id ?? null) : null}
              onPay={(id, method) => pay.mutate({ id, method })}
            />
            <button
              type="button"
              onClick={() => setPhoneModal(false)}
              className="h-12 w-full rounded-2xl bg-neutral-100 font-semibold"
            >
              {t("order.close", { defaultValue: "Close" })}
            </button>
          </div>
        </div>
      )}

      {/* Held orders popup */}
      {heldModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center"
          onClick={() => setHeldModal(false)}
        >
          <div
            className="max-h-[85vh] w-full max-w-lg space-y-3 overflow-auto rounded-t-3xl bg-white p-5 sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-semibold">▶ {t("order.heldTitle", { defaultValue: "Held orders" })}</h3>
            {held.length === 0 && (
              <p className="text-sm text-neutral-500">{t("order.noHeld", { defaultValue: "No held orders." })}</p>
            )}
            {held.map((h) => (
              <div key={h.id} className="flex items-center justify-between gap-2 rounded-2xl bg-neutral-50 p-3">
                <div className="min-w-0">
                  <b className="block truncate">
                    {TYPE_EMOJI[h.type]} {typeLabel(h.type)}
                    {h.table ? ` · ${t("order.forTable", { table: h.table.name })}` : ""}
                    {h.phone ? ` · ${h.phone}` : ""}
                    {h.ref ? ` · ${h.ref}` : ""}
                  </b>
                  <small className="text-neutral-500">
                    {h.cart.reduce((s, l) => s + l.qty, 0)} · {formatRs(h.cart.reduce((s, l) => s + l.priceCents * l.qty, 0))}
                  </small>
                </div>
                <div className="flex gap-2">
                  <button type="button" className={chip} onClick={() => resume(h)}>
                    ▶
                  </button>
                  <button
                    type="button"
                    className={chip}
                    onClick={() => setHeld((all) => all.filter((x) => x.id !== h.id))}
                  >
                    🗑
                  </button>
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setHeldModal(false)}
              className="h-12 w-full rounded-2xl bg-neutral-100 font-semibold"
            >
              {t("order.close", { defaultValue: "Close" })}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
