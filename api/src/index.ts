import { Hono } from "hono"
import { cors } from "hono/cors"
import { sign, verify } from "hono/jwt"
import { drizzle } from "drizzle-orm/d1"
import { and, count, eq, gt, isNull, lt, or } from "drizzle-orm"
import { loginAttempts, staff } from "./db/schema"
import { hashPin, randomSaltHex, verifyPin } from "./lib/pin"
import { PIN_LENGTH, STATION_ROLES } from "./lib/roles"
import { auditRoutes } from "./routes/audit"
import { floorRoutes } from "./routes/floor"
import { menuRoutes } from "./routes/menu"
import { orderRoutes } from "./routes/orders"
import { logAudit } from "./lib/audit"
import { recipeRoutes } from "./routes/recipes"
import { restockRoutes } from "./routes/restock"
import { stockRoutes } from "./routes/stock"
import { wastageRoutes } from "./routes/wastage"
import { staffRoutes } from "./routes/staff"
import { teamRoutes } from "./routes/team"
import { expenseRoutes } from "./routes/expenses"
import { moneyRoutes } from "./routes/money"

type Bindings = {
  DB: D1Database
  PIN_PEPPER: string
  JWT_SECRET: string
}

const MAX_TRIES = 5 // wrong PINs before an account locks
const LOCK_MINUTES = 15 // how long a lock lasts (it unlocks by itself)
const WINDOW_MINUTES = 15
const DEVICE_MAX_FAILS = 15 // wrong PINs per device in the window
const NETWORK_MAX_FAILS = 60 // loose safety net for a whole Wi-Fi network
const SESSION_HOURS = 12


const app = new Hono<{ Bindings: Bindings }>()

app.use(
  "/api/*",
  cors({
        origin: ["http://localhost:5173", "https://shinen-co.github.io"],
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "X-Device-Id"],
  })
)

app.get("/api/health", (c) => c.json({ ok: true }))

// Staff management (owner and manager only)
app.route("/api/staff", staffRoutes)

// Team and salaries: people, advances, days worked, salary payments (owner and manager)
app.route("/api/team", teamRoutes)

// Expenses and bills: every rupee going out, from salaries, restock and manual bills
app.route("/api/expenses", expenseRoutes)

// Money: the whole picture, sales in against everything going out
app.route("/api/money", moneyRoutes)

// Audit log (owner only)
app.route("/api/audit", auditRoutes)

// Menu (everyone reads; owner and manager edit; cashier can mark sold out)
app.route("/api/menu", menuRoutes)

// Floors and tables (everyone on the floor reads; owner and manager edit)
app.route("/api/floor", floorRoutes)

// Orders: kitchen board, waiters, cashier, takeaway and phone orders
app.route("/api/orders", orderRoutes)

// Stock ledger (owner and manager)
app.route("/api/stock", stockRoutes)

// Deliveries, suppliers and the order list (owner and manager)
app.route("/api/restock", restockRoutes)

// Recipes: what each dish uses (owner and manager)
app.route("/api/recipes", recipeRoutes)

// Wastage (owner and manager)
app.route("/api/wastage", wastageRoutes)

// Staff shown on the role screen (names and roles only, never PIN data)
app.get("/api/branches/:branchId/staff", async (c) => {
  const db = drizzle(c.env.DB)
  const branchId = c.req.param("branchId")
  const now = Date.now()
  const rows = await db
    .select({
      id: staff.id,
      name: staff.name,
      role: staff.role,
      lockedUntil: staff.lockedUntil,
    })
    .from(staff)
    .where(
      and(
        eq(staff.active, true),
        or(eq(staff.branchId, branchId), isNull(staff.branchId))
      )
    )
  return c.json(
    rows.map((r) => {
      const stillLocked = r.lockedUntil !== null && r.lockedUntil.getTime() > now
      return {
        id: r.id,
        name: r.name,
        role: r.role,
        locked: stillLocked,
        lockedUntil: stillLocked && r.lockedUntil ? r.lockedUntil.getTime() : null,
        pinLength: PIN_LENGTH[r.role],
      }
    })
  )
})

app.post("/api/login", async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    staffId?: unknown
    pin?: unknown
  } | null
  const staffId = typeof body?.staffId === "string" ? body.staffId : ""
  const pin = typeof body?.pin === "string" ? body.pin : ""
  if (!staffId || !/^\d{4,6}$/.test(pin)) {
    return c.json({ error: "bad_request" }, 400)
  }

  const db = drizzle(c.env.DB)
  const ip = c.req.header("CF-Connecting-IP") ?? "local"
  const rawDevice = c.req.header("X-Device-Id") ?? ""
  const deviceId = /^[0-9a-f-]{36}$/i.test(rawDevice) ? rawDevice : null
  const now = Date.now()
  const windowStart = now - WINDOW_MINUTES * 60_000




  // 1. Ask the database three things at once (one trip, not three):
  //    wrong PINs from this network, wrong PINs from this device, and the person logging in.
  const [netRows, devRows, userRows] = await Promise.all([
    db
      .select({ n: count() })
      .from(loginAttempts)
      .where(and(eq(loginAttempts.ip, ip), gt(loginAttempts.createdAt, windowStart))),
    deviceId
      ? db
          .select({ n: count() })
          .from(loginAttempts)
          .where(
            and(eq(loginAttempts.deviceId, deviceId), gt(loginAttempts.createdAt, windowStart))
          )
      : Promise.resolve([{ n: 0 }]),
    db.select().from(staff).where(eq(staff.id, staffId)).limit(1),
  ])
  if (
    (netRows[0]?.n ?? 0) >= NETWORK_MAX_FAILS ||
    (devRows[0]?.n ?? 0) >= DEVICE_MAX_FAILS
  ) {
    return c.json({ error: "too_many", retryAfterSeconds: WINDOW_MINUTES * 60 }, 429)
  }
  const user = userRows[0]
  if (!user || !user.active) return c.json({ error: "invalid" }, 401)

  // The PIN must have the right length for this role (the app always sends it right)
  if (pin.length !== PIN_LENGTH[user.role]) {
    return c.json({ error: "bad_request" }, 400)
  }

  // 2. Is this account locked right now? (even the right PIN is refused)
  if (user.lockedUntil && user.lockedUntil.getTime() > now) {
    return c.json(
      {
        error: "locked",
        retryAfterSeconds: Math.ceil((user.lockedUntil.getTime() - now) / 1000),
      },
      423
    )
  }

  const ok = await verifyPin(pin, user.pinSalt, user.pinHash, c.env.PIN_PEPPER)

  if (!ok) {
    await db.insert(loginAttempts).values({ ip, deviceId, createdAt: now })
    await db.delete(loginAttempts).where(lt(loginAttempts.createdAt, windowStart))

    const attempts = user.failedAttempts + 1
    if (attempts >= MAX_TRIES) {
      await db
        .update(staff)
        .set({
          failedAttempts: 0,
          lockedUntil: new Date(now + LOCK_MINUTES * 60_000),
        })
        .where(eq(staff.id, user.id))
      return c.json(
        { error: "locked", retryAfterSeconds: LOCK_MINUTES * 60 },
        423
      )
    }

    await db
      .update(staff)
      .set({ failedAttempts: attempts })
      .where(eq(staff.id, user.id))
    return c.json({ error: "invalid", triesLeft: MAX_TRIES - attempts }, 401)
  }

  if (user.failedAttempts > 0 || user.lockedUntil) {
    await db
      .update(staff)
      .set({ failedAttempts: 0, lockedUntil: null })
      .where(eq(staff.id, user.id))
  }

  const exp = Math.floor(Date.now() / 1000) + SESSION_HOURS * 3600
  const token = await sign(
    { sub: user.id, name: user.name, role: user.role, branchId: user.branchId, exp },
    c.env.JWT_SECRET,
    "HS256"
  )
  return c.json({
    token,
        user: {
      id: user.id,
      name: user.name,
      role: user.role,
      branchId: user.branchId,
      pinIsDefault: user.pinIsDefault,
    },
  })
})


// A person changes their own PIN. The app first logs them in with the current PIN
// (so every wrong-PIN limit applies), then sends the new PIN here with that session.
app.post("/api/me/pin", async (c) => {
  const auth = c.req.header("Authorization") ?? ""
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : ""
  let sub = ""
  try {
    const payload = await verify(token, c.env.JWT_SECRET, "HS256")
    sub = String(payload.sub ?? "")
  } catch {
    return c.json({ error: "unauthorized" }, 401)
  }
  const body = (await c.req.json().catch(() => null)) as { pin?: unknown } | null
  const db = drizzle(c.env.DB)
  const [user] = await db.select().from(staff).where(eq(staff.id, sub)).limit(1)
  if (!user || !user.active) return c.json({ error: "unauthorized" }, 401)
  if (STATION_ROLES.includes(user.role)) return c.json({ error: "station_login" }, 403)

  const pin = typeof body?.pin === "string" ? body.pin : ""
  if (!/^\d+$/.test(pin) || pin.length !== PIN_LENGTH[user.role]) {
    return c.json({ error: "bad_pin" }, 400)
  }


  const pinSalt = randomSaltHex()
  const pinHash = await hashPin(pin, pinSalt, c.env.PIN_PEPPER)
  await db
    .update(staff)
        .set({
      pinSalt,
      pinHash,
      failedAttempts: 0,
      lockedUntil: null,
      pinIsDefault: false,
      pinChangedAt: Date.now(),
    })
    .where(eq(staff.id, user.id))
  await logAudit(
    db,
    { id: user.id, name: user.name, role: user.role, branchId: user.branchId },
    { action: "staff.change_pin", targetType: "staff", targetId: user.id, targetName: user.name }
  )
  return c.json({ ok: true })
})

app.get("/api/me", async (c) => {
  const auth = c.req.header("Authorization") ?? ""
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : ""
  try {
    const payload = await verify(token, c.env.JWT_SECRET, "HS256")
    return c.json({ user: payload })
  } catch {
    return c.json({ error: "unauthorized" }, 401)
  }
})

export default app