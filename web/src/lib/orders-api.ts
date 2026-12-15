import { API_URL, ApiError } from "@/lib/api"

// ---------- Types (what GET /api/orders/live sends) ----------

export type OrderType = "dine_in" | "takeaway" | "phone" | "delivery"
export type OrderStatus = "open" | "bill_requested" | "paid" | "closed" | "cancelled"
export type ItemStatus = "new" | "preparing" | "ready" | "served" | "cancelled"
export type PayMethod = "cash" | "card" | "other"

export type LiveOrder = {
  id: string
  type: OrderType
  number: number | null // takeaway, phone and delivery only
  tableId: string | null
  tableName: string | null
  waiterId: string | null
  waiterName: string | null
  phoneLast3: string | null
  status: OrderStatus
  note: string | null // delivery: the Uber / PickMe order id
  totalCents: number
  paymentMethod: PayMethod | null
  createdAt: number
  billRequestedAt: number | null
  billPrintedAt: number | null
  paidAt: number | null
}

export type LiveItem = {
  id: string
  orderId: string
  itemId: string
  portionId: string | null
  name: string
  unitPriceCents: number
  qty: number
  note: string | null
  status: ItemStatus
  round: number
  createdAt: number
  seenAt: number | null
  preparingAt: number | null
  readyAt: number | null
  readyAckAt: number | null
}

export type LiveWaiter = { id: string; name: string; tables: string[] } // tables = busy on these

export type LiveData = {
  now: number
  orders: LiveOrder[]
  items: LiveItem[]
  waiters: LiveWaiter[]
}

// One dish line sent from the screen. The id is made on the device (new one for each try).
export type LineInput = {
  id: string
  itemId: string
  portionId: string | null
  qty: number
  note?: string | null
}

export const newId = () => crypto.randomUUID()
export const newLine = (
  itemId: string,
  portionId: string | null,
  qty = 1,
  note: string | null = null
): LineInput => ({ id: newId(), itemId, portionId, qty, note })

// ---------- Calls ----------

async function call<T>(token: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError("network", 0)
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new ApiError(typeof data.error === "string" ? data.error : "generic", res.status, data)
  }
  return data as T
}

export const getLive = (token: string) => call<LiveData>(token, "/api/orders/live")

export const startOrder = (
  token: string,
  input: {
    id: string
    type: OrderType
    tableId?: string
    waiterId?: string
    phoneLast3?: string
    note?: string
    lines?: LineInput[]
  }
) => call<{ id: string; number: number | null; duplicate?: boolean }>(token, "/api/orders", input)

export const addLines = (token: string, orderId: string, lines: LineInput[]) =>
  call<{ ok: true }>(token, `/api/orders/${orderId}/items`, { lines })

export const cancelLine = (token: string, itemId: string) =>
  call<{ ok: true }>(token, `/api/orders/items/${itemId}/cancel`, {})

export const cancelOrder = (token: string, orderId: string) =>
  call<{ ok: true }>(token, `/api/orders/${orderId}/cancel`, {})

export const requestBill = (token: string, orderId: string) =>
  call<{ ok: true; totalCents?: number }>(token, `/api/orders/${orderId}/request-bill`, {})

export const markBillPrinted = (token: string, orderId: string) =>
  call<{ ok: true }>(token, `/api/orders/${orderId}/bill-printed`, {})

export const payOrder = (token: string, orderId: string, method: PayMethod) =>
  call<{ ok: true; totalCents: number }>(token, `/api/orders/${orderId}/pay`, { method })

// Kitchen: move dishes New -> Preparing -> Ready (or one step back)
export const moveLines = (token: string, ids: string[], status: "new" | "preparing" | "ready") =>
  call<{ ok: true }>(token, "/api/orders/items/status", { ids, status })

// "seen" = kitchen noticed new dishes (bell stops). "ready" = food collected (ding stops).
export const ackLines = (token: string, ids: string[], kind: "seen" | "ready") =>
  call<{ ok: true }>(token, "/api/orders/items/ack", { ids, kind })
