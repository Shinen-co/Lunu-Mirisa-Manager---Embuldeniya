import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core"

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