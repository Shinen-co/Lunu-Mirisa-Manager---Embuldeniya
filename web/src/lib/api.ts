import type { Role } from "@/lib/roles"

export const API_URL: string =
  import.meta.env.VITE_API_URL ?? "http://localhost:8787"

// A random ID per device, kept in the browser, so the server can slow down
// one device without blocking the whole Wi-Fi network.
function getDeviceId(): string {
  try {
    let id = localStorage.getItem("deviceId")
    if (!id) {
      id = crypto.randomUUID()
      localStorage.setItem("deviceId", id)
    }
    return id
  } catch {
    return ""
  }
}

export type ApiStaff = {
  id: string
  name: string
  role: Role
    locked: boolean
  lockedUntil: number | null
  pinLength: number
}

export type SessionUser = {
  id: string
  name: string
  role: Role
  branchId: string | null
  pinIsDefault?: boolean
}

export type Session = { token: string; user: SessionUser }

export async function fetchStaff(branchId: string): Promise<ApiStaff[]> {
  const res = await fetch(`${API_URL}/api/branches/${branchId}/staff`)
  if (!res.ok) throw new Error("staff_failed")
  return res.json()
}

export type LoginResult =
  | { ok: true; session: Session }
  | { ok: false; error: "invalid"; triesLeft?: number }
  | { ok: false; error: "locked" | "too_many"; retryAfterSeconds: number }
  | { ok: false; error: "network" | "bad_request" }

export async function login(staffId: string, pin: string): Promise<LoginResult> {
  try {
    const res = await fetch(`${API_URL}/api/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Device-Id": getDeviceId(),
      },
      body: JSON.stringify({ staffId, pin }),
    })
    const data = await res.json().catch(() => ({}))
    if (res.ok) return { ok: true, session: data as Session }
    if (res.status === 423 || res.status === 429) {
      return {
        ok: false,
        error: res.status === 423 ? "locked" : "too_many",
        retryAfterSeconds: Number(data.retryAfterSeconds) || 900,
      }
    }
    if (res.status === 401) {
      return { ok: false, error: "invalid", triesLeft: data.triesLeft }
    }
    return { ok: false, error: "bad_request" }
  } catch {
    return { ok: false, error: "network" }
  }
}


// ---------- Staff management (owner and manager only) ----------

export type StaffMember = {
  id: string
  name: string
  role: Role
  active: boolean
  locked: boolean
  lockedUntil: number | null
  canManage: boolean
  isSelf: boolean
}

export class ApiError extends Error {
  code: string
  status: number
  data: unknown
  constructor(code: string, status: number, data?: unknown) {
    super(code)
    this.code = code
    this.status = status
    this.data = data
  }
}

async function authed<T>(
  token: string,
  path: string,
  body?: unknown
): Promise<T> {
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
        throw new ApiError(
      typeof data.error === "string" ? data.error : "generic",
      res.status,
      data
    )
  }
  return data as T
}

export const listStaff = (token: string) =>
  authed<StaffMember[]>(token, "/api/staff")

export const createStaff = (
  token: string,
  input: { name: string; role: Role; pin: string }
) => authed<{ id: string }>(token, "/api/staff", input)

export const updateStaff = (
  token: string,
  id: string,
  input: { name?: string; role?: Role }
) => authed<{ ok: true }>(token, `/api/staff/${id}/update`, input)

export const setStaffActive = (token: string, id: string, active: boolean) =>
  authed<{ ok: true }>(token, `/api/staff/${id}/active`, { active })

export const resetStaffPin = (token: string, id: string, pin: string) =>
  authed<{ ok: true }>(token, `/api/staff/${id}/reset-pin`, { pin })

export const unlockStaff = (token: string, id: string) =>
  authed<{ ok: true }>(token, `/api/staff/${id}/unlock`, {})


export type AuditEntry = {
  id: number
  createdAt: number
  actorName: string
  actorRole: string
  action: string
  targetName: string | null
}

export const listAudit = (token: string) =>
  authed<AuditEntry[]>(token, "/api/audit")



// ---------- Menu ----------

export type MenuCategory = {
  id: string
  name: string
  sortOrder: number
  active: boolean
}

export type MenuItem = {
  id: string
  categoryId: string
  name: string
  priceCents: number
  soldOut: boolean
  active: boolean
  sortOrder: number
}

export type MenuPortion = {
  id: string
  itemId: string
  name: string
  priceCents: number
  sortOrder: number
  active: boolean
}

export type PortionInput = { id?: string; name: string; priceCents: number }

export const getMenu = (token: string) =>
  authed<{
    categories: MenuCategory[]
    items: MenuItem[]
    portions: MenuPortion[]
  }>(token, "/api/menu")

export const createCategory = (token: string, name: string) =>
  authed<{ id: string }>(token, "/api/menu/categories", { name })

export const updateCategory = (
  token: string,
  id: string,
  input: { name?: string; active?: boolean }
) => authed<{ ok: true }>(token, `/api/menu/categories/${id}/update`, input)

export const createItem = (
  token: string,
  input: {
    categoryId: string
    name: string
    priceCents?: number
    portions?: PortionInput[]
  }
) => authed<{ id: string }>(token, "/api/menu/items", input)

export const updateItem = (
  token: string,
  id: string,
  input: {
    name?: string
    priceCents?: number
    categoryId?: string
    active?: boolean
    portions?: PortionInput[]
  }
) => authed<{ ok: true }>(token, `/api/menu/items/${id}/update`, input)

export const setSoldOut = (token: string, id: string, soldOut: boolean) =>
  authed<{ ok: true }>(token, `/api/menu/items/${id}/sold-out`, { soldOut })






// ---------- Stock ----------

export type StockUnit = "g" | "ml" | "pcs"
export type StockStatus = "ok" | "soon" | "low" | "finished"

export type StockItem = {
  id: string
  name: string
  unit: StockUnit
  category: string | null
  reorderLevel: number
    orderUpTo: number | null
  supplierId: string | null
  deliveryDays: number
  active: boolean
  qty: number
  valueCents: number
  status: StockStatus
}

export type StockMovement = {
  id: number
  createdAt: number
  type: string
  qtyDelta: number
  valueDelta: number
  note: string | null
    pinIsDefault: boolean
  pinChangedAt: number | null
  actorName: string
  qtyAfter: number
}

export const getStock = (token: string) =>
  authed<{
    items: StockItem[]
    totals: { valueCents: number; lowCount: number; finishedCount: number }
  }>(token, "/api/stock")

export const createStockItem = (
  token: string,
  input: {
    name: string
    unit: StockUnit
    category?: string | null
        reorderLevel: number
    orderUpTo?: number | null
    supplierId?: string | null
    deliveryDays?: number
  }
) => authed<{ id: string }>(token, "/api/stock/items", input)

export const updateStockItem = (
  token: string,
  id: string,
  input: {
    name?: string
    category?: string | null
    reorderLevel?: number
        orderUpTo?: number | null
    supplierId?: string | null
    deliveryDays?: number
    active?: boolean
  }
) => authed<{ ok: true }>(token, `/api/stock/items/${id}/update`, input)

export const countStockItem = (
  token: string,
  id: string,
  input: {
    countedQty: number
    expectedQty: number
    valueCents?: number
    note?: string
  }
) => authed<{ item: StockItem }>(token, `/api/stock/items/${id}/count`, input)

export const getStockMovements = (token: string, id: string) =>
  authed<{ item: StockItem; movements: StockMovement[] }>(
    token,
    `/api/stock/items/${id}/movements`
  )

export const getStockCheck = (token: string) =>
  authed<{
    ok: boolean
    items: number
    movements: number
    totalValueCents: number
    problems: string[]
  }>(token, "/api/stock/check")






  // ---------- Restock ----------

export type Supplier = {
  id: string
  name: string
  phone: string | null
  notes: string | null
  active: boolean
}

export type PurchaseLine = {
  itemId: string
  name: string
  unit: StockUnit
  qty: number
  costCents: number
}

export type Purchase = {
  id: string
  purchasedOn: string
  supplierName: string | null
  invoiceNo: string | null
  supplierId: string | null
  paid: boolean
  totalCents: number
  note: string | null
  status: "active" | "void"
  createdByName: string
  voidedByName: string | null
  voidReason: string | null
  lines: PurchaseLine[]
}

export type OrderItem = {
  id: string
  name: string
  unit: StockUnit
  qty: number
  reorderLevel: number
  status: StockStatus
  dailyUse: number
  daysLeft: number | null
  deliveryDays: number
  suggestedQty: number
  estCostCents: number | null
  supplierId: string | null
  supplierName: string | null
  supplierPhone: string | null
}

export const listSuppliers = (token: string) =>
  authed<Supplier[]>(token, "/api/restock/suppliers")

export const createSupplier = (
  token: string,
  input: { name: string; phone?: string | null; notes?: string | null }
) => authed<{ id: string }>(token, "/api/restock/suppliers", input)

export const updateSupplier = (
  token: string,
  id: string,
  input: {
    name?: string
    phone?: string | null
    notes?: string | null
    active?: boolean
  }
) => authed<{ ok: true }>(token, `/api/restock/suppliers/${id}/update`, input)

export const createPurchase = (
  token: string,
  input: {
    id: string
    purchasedOn: string
    supplierId?: string
    invoiceNo?: string
    paid: boolean
    lines: { itemId: string; qty: number; costCents: number }[]
  }
) =>
  authed<{
    id: string
    totalCents: number
    duplicate?: boolean
    warningLimitsSet?: { itemId: string; name: string; reorderLevel: number }[]
  }>(token, "/api/restock/purchases", input)

export const listPurchases = (token: string, month: string) =>
  authed<{
    month: string
    summary: { spentCents: number; count: number; unpaidCents: number }
    purchases: Purchase[]
  }>(token, `/api/restock/purchases?month=${month}`)

export const cancelPurchase = (token: string, id: string, reason?: string) =>
  authed<{ ok: true }>(token, `/api/restock/purchases/${id}/cancel`, { reason })

export const getOrderList = (token: string) =>
  authed<{
    items: OrderItem[]
    counts: { finished: number; low: number; soon: number }
    coverDays: number
    usageDays: number
  }>(token, "/api/restock/order-list")

  // ---------- Wastage and alerts ----------

export type WasteReason =
  | "spoiled"
  | "dropped"
  | "kitchen_error"
  | "returned"
  | "other"

export type WasteEntry = {
  id: string
  wastedOn: string
  itemId: string
  itemName: string
  unit: StockUnit
  qty: number
  reason: WasteReason
  note: string | null
  costCents: number
  status: "active" | "void"
  createdByName: string
}

export const listWastage = (token: string, month: string) =>
  authed<{
    month: string
    summary: {
      count: number
      costCents: number
      byReason: { reason: WasteReason; count: number; costCents: number }[]
    }
    entries: WasteEntry[]
  }>(token, `/api/wastage?month=${month}`)

export const logWaste = (
  token: string,
  input: {
    id: string
    itemId: string
    qty: number
    reason: WasteReason
    note?: string
  }
) =>
  authed<{ id: string; costCents: number; duplicate?: boolean }>(
    token,
    "/api/wastage",
    input
  )

export const cancelWaste = (token: string, id: string) =>
  authed<{ ok: true }>(token, `/api/wastage/${id}/cancel`, {})

export const getStockSummary = (token: string) =>
  authed<{ lowCount: number; finishedCount: number }>(token, "/api/stock/summary")



// ---------- Recipes ----------

export type RecipeLine = {
  itemId: string
  portionId: string | null
  stockItemId: string
  qty: number
}

export type RecipeIngredient = {
  id: string
  name: string
  unit: StockUnit
  qty: number
  valueCents: number
  costPerBase: number | null // cents per g / ml / piece, for showing costs only
}

export const getRecipes = (token: string) =>
  authed<{ lines: RecipeLine[]; ingredients: RecipeIngredient[] }>(token, "/api/recipes")

export const saveRecipe = (
  token: string,
  itemId: string,
  scopes: {
    portionId: string | null
    lines: { stockItemId: string; qty: number }[]
  }[]
) => authed<{ ok: true }>(token, `/api/recipes/items/${itemId}`, { scopes })





// ---------- Sale engine ----------

export type TestSaleResult = {
  status: "ok"
  deductions: {
    stockItemId: string
    name: string
    unit: StockUnit
    qty: number
    valueCents: number
  }[]
  costCents: number
}

export const testSale = (
  token: string,
  input: { key: string; itemId: string; portionId: string | null; qty: number }
) => authed<TestSaleResult>(token, "/api/recipes/test-sale", input)

export const undoTestSale = (token: string, key: string) =>
  authed<{ ok: true }>(token, "/api/recipes/test-sale/undo", { key })

export type PausedDish = { itemId: string; name: string; missing: string[] }

export const getPausedDishes = (token: string) =>
  authed<PausedDish[]>(token, "/api/recipes/paused")




// ---------- Floor plan ----------

export type Floor = {
  id: string
  name: string
  sortOrder: number
  backgroundFile: string | null
  active: boolean
}

export type TableShape = "round" | "square" | "wide"
export type TableState = "free" | "occupied" | "bill" | "reserved"

export type DiningTable = {
  id: string
  floorId: string
  name: string
  seats: number
  x: number // 0-1000 across the picture
  y: number // 0-1000 down the picture
  shape: TableShape
  active: boolean
  state: TableState
}

export type FloorPlan = { floors: Floor[]; tables: DiningTable[] }

export const getFloorPlan = (token: string) => authed<FloorPlan>(token, "/api/floor")

export const createFloor = (
  token: string,
  input: { name: string; backgroundFile?: string | null }
) => authed<{ id: string }>(token, "/api/floor/floors", input)

export const updateFloor = (
  token: string,
  id: string,
  input: { name?: string; backgroundFile?: string | null; active?: boolean }
) => authed<{ ok: true }>(token, `/api/floor/floors/${id}/update`, input)

export const createTable = (
  token: string,
  input: {
    floorId: string
    name?: string
    seats?: number
    x?: number
    y?: number
    shape?: TableShape
  }
) => authed<{ id: string; name: string }>(token, "/api/floor/tables", input)

export const updateTable = (
  token: string,
  id: string,
  input: {
    name?: string
    seats?: number
    floorId?: string
    x?: number
    y?: number
    shape?: TableShape
    active?: boolean
  }
) => authed<{ ok: true }>(token, `/api/floor/tables/${id}/update`, input)
export const deleteTable = (token: string, id: string) =>
  authed<{ ok: true; hidden: boolean }>(token, `/api/floor/tables/${id}/delete`, {})

export const renumberTables = (token: string) =>
  authed<{ ok: true; changed: number }>(token, "/api/floor/renumber", {})

// ---------- Team and salaries ----------

export type PayType = "monthly" | "daily" | "hourly"

export type TeamPerson = {
  id: string // employee id, or "staff:<id>" for an app user with no pay profile yet
  employeeId: string | null
  staffId: string | null
    linked: boolean // has an app login
  archivedAt: number | null // when a pay-only person was moved to Archived
  configured: boolean
  name: string
  role: Role | null
  active: boolean
  canManage: boolean
  isSelf: boolean
  jobTitle: string | null
  phone: string | null
  payType: PayType | null
  rateCents: number | null
  startDate: string | null
  joinedOn: string | null
  note: string | null
  pinIsDefault: boolean
  pinChangedAt: number | null
}

export type SalaryAdvance = {
  id: string
  givenOn: string
  amountCents: number
  note: string | null
}

export type SalaryPayment = {
  id: string
  paidOn: string
  earnedCents: number
  adjustmentCents: number
  advancesCents: number
  netCents: number
  method: "cash" | "bank" | "other"
  note: string | null
}

export type SalaryPerson = {
  id: string
  name: string
  role: Role | null
  jobTitle: string | null
  phone: string | null
  joinedOn: string | null
  active: boolean
  configured: boolean
  payType: PayType
  rateCents: number
  workQtyX100: number
  earnedCents: number
  advances: SalaryAdvance[]
  advancesCents: number
  dueCents: number
    advancesExceedPay: boolean
  todayQtyX100: number // what is logged for today (daily and hourly people)
  payment: SalaryPayment | null
}

export type TeamSettings = {
  cycleStartDay: number
  payDay: number
  maxAdvancePct: number
}

export type SalaryMonth = {
  month: string
  currentMonth: string
  period: { start: string; end: string }
  settings: TeamSettings
  summary: {
    earnedCents: number
    advancesCents: number
    paidCents: number
    dueCents: number
  }
  people: SalaryPerson[]
}

export type PayHistoryEntry = {
  id: string
  month: string
  paidOn: string
  earnedCents: number
  adjustmentCents: number
  advancesCents: number
  netCents: number
  method: "cash" | "bank" | "other"
  note: string | null
  status: "active" | "void"
  createdByName: string
  voidReason: string | null
}

export type PersonProfile = {
  name: string
  role: Role | null
  phone: string | null
  jobTitle: string | null
  payType: PayType
  rateCents: number
  joinedOn: string
  active: boolean
  month: string
  period: { start: string; end: string }
  work: { workedOn: string; qtyX100: number }[]
  advances: {
    id: string
    givenOn: string
    forMonth: string
    amountCents: number
    note: string | null
    status: "active" | "void"
  }[]
  payments: PayHistoryEntry[]
}

export type WorkLog = {
  period: { start: string; end: string }
  entries: { workedOn: string; qtyX100: number }[]
}

export type PersonInput = {
  name?: string
  jobTitle?: string | null
  phone?: string | null
  note?: string | null
  payType?: PayType
  rateCents?: number
  startDate?: string | null
  active?: boolean
}

export const listTeam = (token: string) => authed<TeamPerson[]>(token, "/api/team/people")

export const createTeamPerson = (token: string, input: PersonInput) =>
  authed<{ id: string }>(token, "/api/team/people", input)

export const updateTeamPerson = (token: string, id: string, input: PersonInput) =>
  authed<{ ok: true }>(token, `/api/team/people/${encodeURIComponent(id)}/update`, input)

export const getPersonProfile = (token: string, id: string, month?: string) =>
  authed<PersonProfile>(
    token,
    `/api/team/people/${encodeURIComponent(id)}/profile${month ? `?month=${month}` : ""}`
  )

export const getSalaries = (token: string, month?: string) =>
  authed<SalaryMonth>(token, `/api/team/salaries${month ? `?month=${month}` : ""}`)

export const getTeamSettings = (token: string) =>
  authed<TeamSettings>(token, "/api/team/settings")

export const saveTeamSettings = (token: string, input: Partial<TeamSettings>) =>
  authed<{ ok: true }>(token, "/api/team/settings", input)

export const getWorkLog = (token: string, employeeId: string, month: string) =>
  authed<WorkLog>(
    token,
    `/api/team/work?employeeId=${encodeURIComponent(employeeId)}&month=${month}`
  )

// Older screens only need the list of days
export const getWork = async (token: string, employeeId: string, month: string) =>
  (await getWorkLog(token, employeeId, month)).entries

export const saveWork = (
  token: string,
  input: { employeeId: string; workedOn: string; qtyX100: number }
) => authed<{ ok: true }>(token, "/api/team/work", input)

export const createAdvance = (
  token: string,
  input: {
    id: string
    employeeId: string
    amountCents: number
    givenOn?: string
    forMonth?: string
    note?: string
  }
) => authed<{ id: string }>(token, "/api/team/advances", input)

export const voidAdvance = (token: string, id: string) =>
  authed<{ ok: true }>(token, `/api/team/advances/${id}/void`, {})

export const payPerson = (
  token: string,
  input: {
    id: string
    employeeId: string
    month: string
    paidOn?: string
    adjustmentCents?: number
    method?: "cash" | "bank" | "other"
    note?: string
  }
) => authed<{ id: string; netCents: number }>(token, "/api/team/payments", input)

export const voidPayment = (token: string, id: string, reason?: string) =>
  authed<{ ok: true }>(token, `/api/team/payments/${id}/void`, { reason })

export const getPayHistory = (token: string, employeeId: string) =>
  authed<PayHistoryEntry[]>(
    token,
    `/api/team/history?employeeId=${encodeURIComponent(employeeId)}`
  )




  // ---------- Salary records ----------

export type RecordPayment = {
  id: string
  employeeId: string
  name: string
  role: Role | null
  jobTitle: string | null
  phone: string | null
  joinedOn: string | null
  payType: PayType
  rateCents: number
  workQtyX100: number
  paidOn: string
  method: "cash" | "bank" | "other"
  note: string | null
  createdByName: string
  earnedCents: number
  adjustmentCents: number
  advancesCents: number
  netCents: number
  advances: { givenOn: string; amountCents: number; note: string | null }[]
}

export type RecordMonth = {
  month: string
  period: { start: string; end: string }
  totals: { paidCents: number; earnedCents: number; advancesCents: number; count: number }
    payments: RecordPayment[]
  pendingAdvances: RecordAdvancePerson[] // advances given, salary not paid yet
}

export const getRecords = (token: string, months = 6) =>
  authed<{ months: RecordMonth[] }>(token, `/api/team/records?months=${months}`)


// ---------- Change my own PIN ----------

export const changeMyPin = (token: string, pin: string) =>
  authed<{ ok: true }>(token, "/api/me/pin", { pin })




export type RecordAdvancePerson = {
  employeeId: string
  name: string
  role: Role | null
  jobTitle: string | null
  phone: string | null
  totalCents: number
  advances: { givenOn: string; amountCents: number; note: string | null }[]
}






// ---------- Expenses and bills ----------

export type ExpenseItem = {
  id: string
  spentOn: string
  category: string
  description: string | null
  amountCents: number
  paid: boolean
    sourceType: "manual" | "salary" | "advance" | "purchase" | string
  supplierId: string | null
  status: "active" | "void"
  supplierName: string | null
  createdByName: string
  voidedByName: string | null
  voidReason: string | null
  canVoid: boolean
    canPay: boolean
  canEdit: boolean
}

export type ExpensesMonth = {
  month: string
  summary: { totalCents: number; unpaidCents: number; count: number }
  categories: { category: string; totalCents: number; count: number }[]
  trend: { month: string; totalCents: number }[]
    billCategories: string[]
  customCategories: string[]
  items: ExpenseItem[]
}

export const getExpenses = (token: string, month?: string) =>
  authed<ExpensesMonth>(token, `/api/expenses${month ? `?month=${month}` : ""}`)

export const createExpense = (
  token: string,
  input: {
    id: string
    category: string
    description: string
    amountCents: number
    spentOn?: string
        paid?: boolean
    customCategory?: string
    supplierId?: string
  }
) => authed<{ id: string; duplicate?: boolean }>(token, "/api/expenses", input)

export const payExpense = (token: string, id: string) =>
  authed<{ ok: true }>(token, `/api/expenses/${id}/pay`, {})

export const voidExpense = (token: string, id: string, reason?: string) =>
  authed<{ ok: true }>(token, `/api/expenses/${id}/void`, { reason })


export const updateExpense = (
  token: string,
  id: string,
  input: {
    category?: string
    customCategory?: string
    description?: string
    amountCents?: number
    spentOn?: string
    supplierId?: string | null
  }
) => authed<{ ok: true }>(token, `/api/expenses/${id}/update`, input)

// ---------- Money ----------

export type MoneyMonth = {
  month: string
  today: { date: string; salesCents: number; orders: number }
  income: {
    totalCents: number
    orders: number
    avgCents: number
    byMethod: { key: string; totalCents: number; count: number }[]
    byType: { key: string; totalCents: number; count: number }[]
  }
  outgoing: {
    totalCents: number
    paidCents: number
    unpaidCents: number
    bySource: { source: string; totalCents: number; count: number; unpaidCents: number }[]
    categories: { category: string; totalCents: number; count: number }[]
  }
  profitCents: number
  prev: { month: string; incomeCents: number; outgoingCents: number; profitCents: number }
  trend: { month: string; incomeCents: number; outgoingCents: number }[]
  days: { day: string; incomeCents: number; outgoingCents: number; orders: number }[]
  stock: { valueCents: number; wastedCents: number }
  checks: { key: string; aCents: number; bCents: number; ok: boolean; count: boolean }[]
  partial: boolean
}

export const getMoney = (token: string, month?: string) =>
  authed<MoneyMonth>(token, `/api/money${month ? `?month=${month}` : ""}`)

export const editPurchase = (
  token: string,
  id: string,
  input: {
    purchasedOn: string
    supplierId: string | null
    invoiceNo: string | null
    paid: boolean
    note: string | null
    lines: { itemId: string; qty: number; costCents: number }[]
  }
) => authed<{ ok: true; totalCents: number }>(token, `/api/restock/purchases/${id}/edit`, input)