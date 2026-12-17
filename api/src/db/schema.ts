import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core"
import { sql } from "drizzle-orm"

export const roles = ["owner", "manager", "cashier", "waiter", "kitchen", "delivery"] as const
export type Role = (typeof roles)[number]

export const branches = sqliteTable("branches", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
})

export const staff = sqliteTable("staff", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  // null = works across all branches (for example the owner)
  branchId: text("branch_id").references(() => branches.id),
  name: text("name").notNull(),
  role: text("role", { enum: roles }).notNull(),
  pinHash: text("pin_hash").notNull(),
  pinSalt: text("pin_salt").notNull(),
    // True while a waiter still has the starting PIN. The PIN itself is never stored.
  pinIsDefault: integer("pin_is_default", { mode: "boolean" }).notNull().default(false),
  pinChangedAt: integer("pin_changed_at"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  lockedUntil: integer("locked_until", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
})

// One row per wrong PIN, used to rate-limit a device and a network
export const loginAttempts = sqliteTable(
  "login_attempts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    ip: text("ip").notNull(),
    deviceId: text("device_id"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("login_attempts_ip_idx").on(t.ip, t.createdAt),
    index("login_attempts_device_idx").on(t.deviceId, t.createdAt),
  ]
)




// Who did what, written by the server. Rows are never edited or deleted.
export const auditLog = sqliteTable(
  "audit_log",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    createdAt: integer("created_at").notNull(),
    branchId: text("branch_id"),
    actorId: text("actor_id").notNull(),
    actorName: text("actor_name").notNull(), // copied, so old rows stay readable
    actorRole: text("actor_role").notNull(),
    action: text("action").notNull(), // e.g. staff.create, staff.reset_pin
    targetType: text("target_type"),
    targetId: text("target_id"),
    targetName: text("target_name"),
    details: text("details"), // small JSON note, never secrets
  },
  (t) => [index("audit_log_created_idx").on(t.createdAt)]
)


export const menuCategories = sqliteTable("menu_categories", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
})

// Prices are stored in cents (LKR x 100) so money never has rounding errors.
// Items are hidden (active = false), never deleted, so old orders keep their names.
export const menuItems = sqliteTable("menu_items", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  categoryId: text("category_id")
    .notNull()
    .references(() => menuCategories.id),
  name: text("name").notNull(),
  priceCents: integer("price_cents").notNull(),
  soldOut: integer("sold_out", { mode: "boolean" }).notNull().default(false),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
})

// Sizes of a dish (Small, Medium, Large, Half, Full...), each with its own price.
// A dish with no active sizes uses its own price. Sizes are hidden, never deleted,
// so old orders and recipes keep pointing at a real row.
export const menuPortions = sqliteTable("menu_portions", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  itemId: text("item_id")
    .notNull()
    .references(() => menuItems.id),
  name: text("name").notNull(),
  priceCents: integer("price_cents").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
})





// An ingredient. Quantities are always whole base units: g, ml or pcs.
export const stockItems = sqliteTable("stock_items", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name").notNull(),
  unit: text("unit", { enum: ["g", "ml", "pcs"] }).notNull(),
  category: text("category"),
  reorderLevel: integer("reorder_level").notNull().default(0), // warning limit
    orderUpTo: integer("order_up_to"), // quantity to have after re-ordering
  supplierId: text("supplier_id").references(() => suppliers.id),
  deliveryDays: integer("delivery_days").notNull().default(1),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at")
    .notNull()
    .$defaultFn(() => Date.now()),
})

// The ledger. Every change to stock is one row here and rows are never edited or
// deleted (the database refuses). Quantity on hand = sum of qty_delta, stock value
// = sum of value_delta (cents).
export const stockMovements = sqliteTable(
  "stock_movements",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    itemId: text("item_id")
      .notNull()
      .references(() => stockItems.id),
    createdAt: integer("created_at").notNull(),
    type: text("type", {
      enum: ["opening", "count", "purchase", "sale", "waste", "reversal"],
    }).notNull(),
    qtyDelta: integer("qty_delta").notNull(),
    valueDelta: integer("value_delta").notNull(),
    note: text("note"),
    refType: text("ref_type"),
    refId: text("ref_id"),
    // Stops the same event (e.g. one order line) from being applied twice
    refKey: text("ref_key").unique(),
    actorId: text("actor_id").notNull(),
    actorName: text("actor_name").notNull(),
  },
  (t) => [index("stock_movements_item_idx").on(t.itemId, t.id)]
)






export const suppliers = sqliteTable("suppliers", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name").notNull(),
  phone: text("phone"), // digits only, with country code, e.g. 94771234567
  notes: text("notes"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at")
    .notNull()
    .$defaultFn(() => Date.now()),
})

// Money going out. Restock creates one automatically; the Expenses page will add
// the other kinds later. Rows are voided, never deleted.
export const expenses = sqliteTable("expenses", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  spentOn: text("spent_on").notNull(), // YYYY-MM-DD, Sri Lanka date
  category: text("category").notNull(),
  description: text("description"),
  amountCents: integer("amount_cents").notNull(),
  paid: integer("paid", { mode: "boolean" }).notNull().default(true),
  supplierId: text("supplier_id"),
  sourceType: text("source_type"), // e.g. "purchase"
  sourceId: text("source_id"),
  status: text("status", { enum: ["active", "void"] })
    .notNull()
    .default("active"),
  createdAt: integer("created_at").notNull(),
  createdById: text("created_by_id").notNull(),
  createdByName: text("created_by_name").notNull(),
})

// A delivery. The id is made by the screen, so sending it twice saves it once.
export const purchases = sqliteTable("purchases", {
  id: text("id").primaryKey(),
  purchasedOn: text("purchased_on").notNull(), // YYYY-MM-DD
  supplierId: text("supplier_id"),
  invoiceNo: text("invoice_no"),
  paid: integer("paid", { mode: "boolean" }).notNull().default(true),
  totalCents: integer("total_cents").notNull(),
  note: text("note"),
  expenseId: text("expense_id"),
  status: text("status", { enum: ["active", "void"] })
    .notNull()
    .default("active"),
  createdAt: integer("created_at").notNull(),
  createdById: text("created_by_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  voidedAt: integer("voided_at"),
  voidedByName: text("voided_by_name"),
  voidReason: text("void_reason"),
})

export const purchaseLines = sqliteTable("purchase_lines", {
  id: text("id").primaryKey(),
  purchaseId: text("purchase_id")
    .notNull()
    .references(() => purchases.id),
  itemId: text("item_id")
    .notNull()
    .references(() => stockItems.id),
  qty: integer("qty").notNull(), // base units
  costCents: integer("cost_cents").notNull(), // total for this line
})



// Food thrown away or lost. Its cost is the exact money taken out of the stock.
export const wastage = sqliteTable("wastage", {
  id: text("id").primaryKey(), // made by the screen, so a double tap saves once
  wastedOn: text("wasted_on").notNull(), // YYYY-MM-DD, Sri Lanka date
  itemId: text("item_id")
    .notNull()
    .references(() => stockItems.id),
  qty: integer("qty").notNull(), // base units
  reason: text("reason", {
    enum: ["spoiled", "dropped", "kitchen_error", "returned", "other"],
  }).notNull(),
  note: text("note"),
  costCents: integer("cost_cents").notNull(),
  status: text("status", { enum: ["active", "void"] })
    .notNull()
    .default("active"),
  createdAt: integer("created_at").notNull(),
  createdById: text("created_by_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  voidedAt: integer("voided_at"),
  voidedByName: text("voided_by_name"),
})



// What one portion of a dish uses. If a dish has sizes, each size has its own lines
// (portion_id set); otherwise the dish has one set (portion_id empty).
export const recipeLines = sqliteTable("recipe_lines", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  itemId: text("item_id")
    .notNull()
    .references(() => menuItems.id),
  portionId: text("portion_id").references(() => menuPortions.id),
  stockItemId: text("stock_item_id")
    .notNull()
    .references(() => stockItems.id),
  qty: integer("qty").notNull(), // base units (g, ml, pcs) per one portion
})





// A floor (or area) of the restaurant: a picture with tables placed on it
export const floors = sqliteTable("floors", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  // A file in the web "public" folder. Empty means the default floor-plan.png
  backgroundFile: text("background_file"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
})

export const diningTables = sqliteTable("dining_tables", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  floorId: text("floor_id")
    .notNull()
    .references(() => floors.id),
  name: text("name").notNull(), // what staff see, e.g. "5"
  seats: integer("seats").notNull().default(4),
  x: integer("x").notNull().default(500), // 0-1000 across the picture, left to right
  y: integer("y").notNull().default(500), // 0-1000 down the picture, top to bottom
  shape: text("shape", { enum: ["round", "square", "wide"] })
    .notNull()
    .default("round"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
})

// One row per order. Dine-in has a table and a waiter but no number; takeaway and phone
// orders get a number that starts at 1 every day. Rows are never deleted.
export const orders = sqliteTable(
  "orders",
  {
    id: text("id").primaryKey(), // made by the screen, so a double tap saves once
    branchId: text("branch_id"),
    type: text("type", { enum: ["dine_in", "takeaway", "phone", "delivery"] }).notNull(),
    day: text("day").notNull(), // YYYY-MM-DD, Sri Lanka date
    number: integer("number"), // takeaway and phone only
    tableId: text("table_id").references(() => diningTables.id),
    waiterId: text("waiter_id").references(() => staff.id),
    waiterName: text("waiter_name"),
    phoneLast3: text("phone_last3"),
    status: text("status", {
      enum: ["open", "bill_requested", "paid", "closed", "cancelled"],
    })
      .notNull()
      .default("open"),
    note: text("note"),
    totalCents: integer("total_cents").notNull().default(0),
    paymentMethod: text("payment_method", { enum: ["cash", "card", "other"] }),
    createdAt: integer("created_at").notNull(),
    createdById: text("created_by_id").notNull(),
    createdByName: text("created_by_name").notNull(),
    billRequestedAt: integer("bill_requested_at"),
    billPrintedAt: integer("bill_printed_at"),
    paidAt: integer("paid_at"),
    paidByName: text("paid_by_name"),
    closedAt: integer("closed_at"),
  },
  (t) => [
    index("orders_day_idx").on(t.day),
    index("orders_status_idx").on(t.status),
    // Two devices can never take the same table at the same time
    uniqueIndex("orders_one_live_per_table")
      .on(t.tableId)
      .where(sql`${t.tableId} IS NOT NULL AND ${t.status} IN ('open','bill_requested','paid')`),
  ]
)

// One row per dish on an order. Name and price are copied, so old bills never change.
export const orderItems = sqliteTable(
  "order_items",
  {
    id: text("id").primaryKey(), // made by the screen
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id),
    itemId: text("item_id")
      .notNull()
      .references(() => menuItems.id),
    portionId: text("portion_id").references(() => menuPortions.id),
    name: text("name").notNull(),
    unitPriceCents: integer("unit_price_cents").notNull(),
    qty: integer("qty").notNull(),
    note: text("note"),
    status: text("status", {
      enum: ["new", "preparing", "ready", "served", "cancelled"],
    })
      .notNull()
      .default("new"),
    round: integer("round").notNull().default(1), // 1 = first send, 2 = "add more"...
    createdAt: integer("created_at").notNull(),
    seenAt: integer("seen_at"), // kitchen noticed it (stops the bell)
    preparingAt: integer("preparing_at"),
    readyAt: integer("ready_at"),
    readyAckAt: integer("ready_ack_at"), // waiter noticed it (stops the ding)
    servedAt: integer("served_at"),
    cancelledAt: integer("cancelled_at"),
    cancelledByName: text("cancelled_by_name"),
  },
  (t) => [index("order_items_order_idx").on(t.orderId), index("order_items_status_idx").on(t.status)]
)

// Last order number used per day and type
export const orderCounters = sqliteTable(
  "order_counters",
  {
    day: text("day").notNull(),
    type: text("type").notNull(),
    n: integer("n").notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.type] })]
)





// ---------- Team and salaries ----------
// Money is in cents (LKR x 100), like everywhere else.

// One row per person who is paid. Linked people also have a login in "staff";
// pay-only people (cleaner, dishwasher...) have staff_id empty and no PIN.
export const employees = sqliteTable("employees", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  staffId: text("staff_id")
    .unique()
    .references(() => staff.id),
  name: text("name").notNull(), // pay-only people; linked people use the staff name
  jobTitle: text("job_title"), // pay-only people, e.g. "Cleaner"
  phone: text("phone"),
  payType: text("pay_type", { enum: ["monthly", "daily", "hourly"] })
    .notNull()
    .default("monthly"),
  rateCents: integer("rate_cents").notNull().default(0), // per month, per day or per hour
  startDate: text("start_date"), // YYYY-MM-DD
  note: text("note"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at")
    .notNull()
    .$defaultFn(() => Date.now()),
})

// Money given before pay day. It is taken off the pay of the month in for_month.
export const salaryAdvances = sqliteTable(
  "salary_advances",
  {
    id: text("id").primaryKey(), // made by the screen, so a double tap saves once
    employeeId: text("employee_id")
      .notNull()
      .references(() => employees.id),
    givenOn: text("given_on").notNull(), // YYYY-MM-DD
    forMonth: text("for_month").notNull(), // YYYY-MM it is taken off
    amountCents: integer("amount_cents").notNull(),
    note: text("note"),
    status: text("status", { enum: ["active", "void"] })
      .notNull()
      .default("active"),
    createdAt: integer("created_at").notNull(),
    createdById: text("created_by_id").notNull(),
    createdByName: text("created_by_name").notNull(),
    voidedAt: integer("voided_at"),
    voidedByName: text("voided_by_name"),
  },
  (t) => [index("salary_advances_month_idx").on(t.forMonth, t.employeeId)]
)

// Days or hours worked by daily and hourly people. One row per person per date.
// qty_x100: 1 day = 100, half a day = 50, 8.5 hours = 850.
export const employeeWork = sqliteTable(
  "employee_work",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    employeeId: text("employee_id")
      .notNull()
      .references(() => employees.id),
    workedOn: text("worked_on").notNull(), // YYYY-MM-DD
    qtyX100: integer("qty_x100").notNull(),
    createdAt: integer("created_at").notNull(),
    createdByName: text("created_by_name").notNull(),
  },
  (t) => [uniqueIndex("employee_work_one_per_day").on(t.employeeId, t.workedOn)]
)

// One salary payment. net = earned + adjustment - advances. Voided, never deleted.
// Only one active payment per person per month.
export const salaryPayments = sqliteTable(
  "salary_payments",
  {
    id: text("id").primaryKey(), // made by the screen
    employeeId: text("employee_id")
      .notNull()
      .references(() => employees.id),
    month: text("month").notNull(), // YYYY-MM
    paidOn: text("paid_on").notNull(), // YYYY-MM-DD
    earnedCents: integer("earned_cents").notNull(),
    adjustmentCents: integer("adjustment_cents").notNull().default(0), // bonus (+) or deduction (-)
    advancesCents: integer("advances_cents").notNull().default(0),
    netCents: integer("net_cents").notNull(),
    method: text("method", { enum: ["cash", "bank", "other"] })
      .notNull()
      .default("cash"),
    note: text("note"),
    expenseId: text("expense_id"),
    status: text("status", { enum: ["active", "void"] })
      .notNull()
      .default("active"),
    createdAt: integer("created_at").notNull(),
    createdById: text("created_by_id").notNull(),
    createdByName: text("created_by_name").notNull(),
    voidedAt: integer("voided_at"),
    voidedByName: text("voided_by_name"),
    voidReason: text("void_reason"),
  },
  (t) => [
    uniqueIndex("salary_payments_one_per_month")
      .on(t.employeeId, t.month)
      .where(sql`${t.status} = 'active'`),
  ]
)




// Team settings: salary cycle start day, pay day, advance limit (one row per setting)
export const teamSettings = sqliteTable("team_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
})