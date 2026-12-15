import { useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowLeft, Check, Delete, Minus, Phone, Plus, ShoppingBag, UtensilsCrossed } from "lucide-react"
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
import { newId, payOrder, startOrder, type OrderType, type PayMethod } from "@/lib/orders-api"
import { useLive } from "@/lib/use-live"
import { cn } from "@/lib/utils"
import "@/lib/orders-i18n"

type Step = "type" | "table" | "waiter" | "phone" | "menu" | "done"
type CartLine = {
  key: string
  itemId: string
  portionId: string | null
  name: string
  priceCents: number
  qty: number
}
type Result = { id: string; number: number | null; totalCents: number }

const big =
  "touch-manipulation rounded-2xl border border-black/5 bg-white shadow-sm transition active:scale-[0.98]"

export default function NewOrderPage() {
  const { t } = useTranslation()
  const { session, logout } = useAuth()
  const token = session.token
  const role = session.user.role
  const isWaiter = role === "waiter"
  const canTakeMoney = role === "owner" || role === "manager" || role === "cashier"
  const qc = useQueryClient()

  const [step, setStep] = useState<Step>(isWaiter ? "table" : "type")
  const [type, setType] = useState<OrderType>("dine_in")
  const [table, setTable] = useState<DiningTable | null>(null)
  const [waiterId, setWaiterId] = useState<string | null>(null)
  const [phone, setPhone] = useState("")
  const [cart, setCart] = useState<CartLine[]>([])
  const [catPick, setCatPick] = useState<string | null>(null)
  const [floorPick, setFloorPick] = useState<string | null>(null)
  const [sizing, setSizing] = useState<MenuItem | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [paidWith, setPaidWith] = useState<PayMethod | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  // Ids for one send. They are kept if the Wi-Fi drops (so a second try cannot make a second
  // order) and thrown away when the cart changes or the server said no.
  const ids = useRef<{ orderId: string; lines: Record<string, string> } | null>(null)

  const plan = useQuery({
    queryKey: ["floor"],
    queryFn: () => getFloorPlan(token),
    refetchInterval: 2000,
    enabled: step === "table",
  })
  const menu = useQuery({ queryKey: ["menu"], queryFn: () => getMenu(token) })
  const live = useLive()

  const errText = (e: unknown) => {
    if (!(e instanceof ApiError)) return t("order.errors.generic")
    const missing = (e.data as { missing?: string[] } | undefined)?.missing
    return t(`order.errors.${e.code}`, {
      defaultValue: t("order.errors.generic"),
      items: missing?.join(", ") ?? "",
    })
  }

  const send = useMutation({
    mutationFn: () => {
      if (!ids.current) ids.current = { orderId: newId(), lines: {} }
      const ref = ids.current
      const lines = cart.map((l) => ({
        id: (ref.lines[l.key] ??= newId()),
        itemId: l.itemId,
        portionId: l.portionId,
        qty: l.qty,
      }))
      return startOrder(token, {
        id: ref.orderId,
        type,
        tableId: table?.id,
        waiterId: waiterId ?? undefined,
        phoneLast3: type === "phone" ? phone : undefined,
        lines,
      })
    },
    onSuccess: (r) => {
      ids.current = null
      void qc.invalidateQueries({ queryKey: ["live"] })
      void qc.invalidateQueries({ queryKey: ["floor"] })
      setNotice(null)
      setResult({ id: r.id, number: r.number, totalCents: total })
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
    mutationFn: (method: PayMethod) => payOrder(token, result!.id, method).then(() => method),
    onSuccess: (m) => setPaidWith(m),
    onError: (e) => setNotice(errText(e)),
  })

  const total = cart.reduce((s, l) => s + l.priceCents * l.qty, 0)
  const count = cart.reduce((s, l) => s + l.qty, 0)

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
    setType("dine_in")
    setTable(null)
    setWaiterId(null)
    setPhone("")
    setCart([])
    setResult(null)
    setPaidWith(null)
    setNotice(null)
    setSizing(null)
  }
  function back() {
    setNotice(null)
    if (step === "table") setStep("type")
    else if (step === "waiter") setStep("table")
    else if (step === "phone") setStep("type")
    else if (step === "menu") {
      if (type === "dine_in") setStep(isWaiter ? "table" : "waiter")
      else if (type === "phone") setStep("phone")
      else setStep("type")
    }
  }
  function chooseType(next: OrderType) {
    setType(next)
    setNotice(null)
    setStep(next === "dine_in" ? "table" : next === "phone" ? "phone" : "menu")
  }
  function tapTable(tb: DiningTable) {
    if (tb.state !== "free") {
      setNotice(t("order.tableTaken"))
      return
    }
    setNotice(null)
    setTable(tb)
    setStep(isWaiter ? "menu" : "waiter")
  }

  // ----- menu data -----
  const cats = (menu.data?.categories ?? []).filter((c) => c.active)
  const catId = catPick ?? cats[0]?.id ?? null
  const dishes = (menu.data?.items ?? []).filter((i) => i.active && i.categoryId === catId)
  const sizesOf = (id: string) => (menu.data?.portions ?? []).filter((p) => p.itemId === id && p.active)

  const title =
    step === "menu" && type === "dine_in" && table
      ? t("order.forTable", { table: table.name })
      : t("order.title")

  return (
    <div className="mx-auto w-full max-w-6xl p-3 sm:p-5">
      <div className="mb-4 flex items-center gap-3">
        {step !== "type" && step !== "done" && !(isWaiter && step === "table") && (
          <button
            type="button"
            onClick={back}
            aria-label={t("order.back")}
            className={cn(big, "flex size-11 items-center justify-center")}
          >
            <ArrowLeft className="size-5" />
          </button>
        )}
        <h1 className="text-xl font-semibold sm:text-2xl">{title}</h1>
      </div>

      {notice && (
        <p className="mb-3 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{notice}</p>
      )}

      {/* 1. What kind of order */}
      {step === "type" && (
        <div className="space-y-4">
          <h2 className="text-lg font-medium text-neutral-600">{t("order.chooseType")}</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            {(
              [
                ["dine_in", UtensilsCrossed, "order.dineIn"],
                ["takeaway", ShoppingBag, "order.takeaway"],
                ["phone", Phone, "order.phone"],
              ] as const
            ).map(([k, Icon, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => chooseType(k)}
                className={cn(big, "flex min-h-32 flex-col items-center justify-center gap-3 p-4 hover:shadow-lg")}
              >
                <span className="flex size-14 items-center justify-center rounded-2xl bg-red-50 text-red-600">
                  <Icon className="size-7" />
                </span>
                <span className="text-lg font-semibold">{t(label)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 2. Dine-in: the table map */}
      {step === "table" && (
        <div className="space-y-3">
          <h2 className="text-lg font-medium text-neutral-600">{t("order.pickTable")}</h2>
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
                          f.id === floor.id ? "bg-red-600 text-white" : "bg-white text-neutral-800"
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
                    reservedHeight="15rem"
                    onTap={tapTable}
                  />
                </>
              )
            })()
          )}
        </div>
      )}

      {/* 3. Dine-in: who serves this table */}
      {step === "waiter" && table && (
        <div className="space-y-3">
          <h2 className="text-lg font-medium text-neutral-600">{t("order.pickWaiter", { table: table.name })}</h2>
          {!live.data ? (
            <p className="text-neutral-500">{t("order.loading")}</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[...live.data.waiters]
                .sort((a, b) => a.tables.length - b.tables.length)
                .map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => {
                      setWaiterId(w.id)
                      setStep("menu")
                    }}
                    className={cn(big, "flex items-center justify-between gap-3 p-4 text-left hover:shadow-lg")}
                  >
                    <span className="text-lg font-semibold">{w.name}</span>
                    <span
                      className={cn(
                        "rounded-full px-3 py-1 text-xs font-semibold",
                        w.tables.length === 0 ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
                      )}
                    >
                      {w.tables.length === 0 ? t("order.free") : t("order.onTable", { tables: w.tables.join(", ") })}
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
          <h2 className="text-center text-lg font-medium text-neutral-600">{t("order.phoneLast3")}</h2>
          <div className="flex justify-center gap-2">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="flex size-16 items-center justify-center rounded-2xl bg-white text-3xl font-bold shadow-sm ring-1 ring-black/5"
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
                className={cn(big, "h-16 text-2xl font-semibold")}
              >
                {d}
              </button>
            ))}
            <span />
            <button
              type="button"
              onClick={() => setPhone((p) => (p.length < 3 ? p + "0" : p))}
              className={cn(big, "h-16 text-2xl font-semibold")}
            >
              0
            </button>
            <button
              type="button"
              onClick={() => setPhone((p) => p.slice(0, -1))}
              aria-label="Delete"
              className={cn(big, "flex h-16 items-center justify-center")}
            >
              <Delete className="size-6" />
            </button>
          </div>
          <button
            type="button"
            disabled={phone.length !== 3}
            onClick={() => setStep("menu")}
            className="h-14 w-full rounded-2xl bg-red-600 text-lg font-semibold text-white disabled:opacity-40"
          >
            {t("order.next")}
          </button>
        </div>
      )}

      {/* 5. The menu and the order */}
      {step === "menu" && (
        <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
          <div className="space-y-3 lg:order-1">
            {menu.isLoading && <p className="text-neutral-500">{t("order.loading")}</p>}
            <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
              {cats.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCatPick(c.id)}
                  className={cn(
                    "shrink-0 rounded-full px-4 py-2 text-sm font-semibold ring-2 ring-white",
                    c.id === catId ? "bg-red-600 text-white" : "bg-white text-neutral-800"
                  )}
                >
                  {c.name}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {dishes.map((d) => {
                const sizes = sizesOf(d.id)
                return (
                  <button
                    key={d.id}
                    type="button"
                    disabled={d.soldOut}
                    onClick={() => (sizes.length > 0 ? setSizing(d) : add(d, null))}
                    className={cn(
                      big,
                      "flex min-h-24 flex-col items-start justify-between gap-2 p-3 text-left hover:shadow-md",
                      d.soldOut && "opacity-50"
                    )}
                  >
                    <span className="font-semibold leading-tight">{d.name}</span>
                    <span className="text-sm text-neutral-600">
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
          </div>

          {/* The order so far (on a phone it sits first so the Send button is easy to reach) */}
          <aside className="order-first lg:order-2 lg:sticky lg:top-4 lg:self-start">
            <div className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
              <h2 className="font-semibold">{t("order.yourOrder")}</h2>
              {cart.length === 0 ? (
                <p className="text-sm text-neutral-500">{t("order.empty")}</p>
              ) : (
                <ul className="space-y-2">
                  {cart.map((l) => (
                    <li key={l.key} className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 text-sm font-medium leading-tight">{l.name}</span>
                      <button
                        type="button"
                        onClick={() => change(l.key, -1)}
                        className="flex size-9 items-center justify-center rounded-full bg-neutral-100"
                      >
                        <Minus className="size-4" />
                      </button>
                      <span className="w-6 text-center font-semibold">{l.qty}</span>
                      <button
                        type="button"
                        onClick={() => change(l.key, 1)}
                        className="flex size-9 items-center justify-center rounded-full bg-neutral-100"
                      >
                        <Plus className="size-4" />
                      </button>
                      <span className="w-20 text-right text-sm">{formatRs(l.priceCents * l.qty)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex items-center justify-between border-t pt-3 text-lg font-semibold">
                <span>{t("order.total")}</span>
                <span>{formatRs(total)}</span>
              </div>
              <button
                type="button"
                disabled={count === 0 || send.isPending}
                onClick={() => send.mutate()}
                className="h-14 w-full rounded-2xl bg-red-600 text-lg font-semibold text-white disabled:opacity-40"
              >
                {send.isPending ? t("order.sending") : t("order.sendKitchen")}
              </button>
            </div>
          </aside>
        </div>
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
          </div>
        </div>
      )}

      {/* 6. Sent */}
      {step === "done" && result && (
        <div className="mx-auto max-w-md space-y-5 rounded-3xl bg-white p-6 text-center shadow-sm ring-1 ring-black/5">
          <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <Check className="size-8" />
          </span>
          <h2 className="text-xl font-semibold">{t("order.sentTitle")}</h2>
          {result.number !== null ? (
            <div>
              <p className="text-sm text-neutral-500">{t("order.orderNumber")}</p>
              <p className="text-6xl font-bold text-red-600">#{result.number}</p>
            </div>
          ) : (
            table && <p className="text-lg font-medium">{t("order.forTable", { table: table.name })}</p>
          )}
          <p className="text-lg font-semibold">{formatRs(result.totalCents)}</p>

          {type !== "dine_in" && canTakeMoney && (
            paidWith ? (
              <p className="rounded-xl bg-emerald-50 py-3 font-semibold text-emerald-700">{t("order.paid")}</p>
            ) : (
              <div className="space-y-2">
                <p className="text-sm font-medium text-neutral-600">{t("order.pay")}</p>
                <div className="grid grid-cols-3 gap-2">
                  {(["cash", "card", "other"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      disabled={pay.isPending}
                      onClick={() => pay.mutate(m)}
                      className={cn(big, "h-14 text-sm font-semibold disabled:opacity-50")}
                    >
                      {t(`order.${m}`)}
                    </button>
                  ))}
                </div>
              </div>
            )
          )}
          <button
            type="button"
            onClick={reset}
            className="h-14 w-full rounded-2xl bg-red-600 text-lg font-semibold text-white"
          >
            {t("order.newOrder")}
          </button>
        </div>
      )}
    </div>
  )
}
