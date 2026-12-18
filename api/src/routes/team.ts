import { Hono } from "hono"
import { drizzle } from "drizzle-orm/d1"
import type { Role } from "../db/schema"
import { logAudit } from "../lib/audit"
import { requireRole, type AuthEnv } from "../lib/auth"
import { canManage } from "../lib/roles"

export const teamRoutes = new Hono<AuthEnv>()

type Actor = AuthEnv["Variables"]["actor"]
type PayType = "monthly" | "daily" | "hourly"

const BOSS: Role[] = ["owner", "manager"]
// Logins that are screens or desks, not people: never listed or paid
const NOT_PEOPLE: string[] = ["owner", "cashier", "kitchen", "delivery"]
const PAY_TYPES: PayType[] = ["monthly", "daily", "hourly"]
const MAX_CENTS = 10_000_000_000
const SALARY_CATEGORY = "Salaries"
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// ---------- small checks ----------

function whole(value: unknown, min: number, max: number): number | null {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
    ? value
    : null
}

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null
  const text = value.trim()
  return text.length >= 1 && text.length <= max ? text : null
}

// Blank means none; too long or not text is "bad"
function optionalText(value: unknown, max: number): string | null | "bad" {
  if (value === undefined || value === null || value === "") return null
  return cleanText(value, max) ?? "bad"
}

// 0771234567 or +94 77 123 4567 -> 94771234567
function normalizePhone(value: unknown): string | null | "bad" {
  if (value === undefined || value === null || value === "") return null
  if (typeof value !== "string") return "bad"
  let digits = value.replace(/[\s\-()]/g, "")
  if (digits.startsWith("+")) digits = digits.slice(1)
  if (!/^\d+$/.test(digits)) return "bad"
  if (digits.startsWith("00")) digits = digits.slice(2)
  if (digits.length === 10 && digits.startsWith("0")) digits = "94" + digits.slice(1)
  return digits.length >= 9 && digits.length <= 15 ? digits : "bad"
}

// ---------- dates and salary cycles ----------

// Today's date in Sri Lanka (UTC+5:30)
function colomboDate(ms = Date.now()): string {
  return new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 10)
}

function realDate(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const d = new Date(value + "T00:00:00Z")
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) return null
  return value
}

// A real date that is not in the future
function pastDate(value: unknown): string | null {
  const v = realDate(value)
  return v && v <= colomboDate() ? v : null
}

function validMonth(value: unknown): string | null {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : null
}

const pad2 = (n: number) => String(n).padStart(2, "0")

function shiftMonthKey(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7)
}

// The days a salary month covers. Start day 1 = the normal calendar month.
// Start day 25 and month "2026-12" = 25 Dec to 24 Jan.
function periodOf(month: string, startDay: number): { start: string; end: string } {
  if (startDay <= 1) {
    const [y, m] = month.split("-").map(Number)
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
    return { start: `${month}-01`, end: `${month}-${pad2(last)}` }
  }
  return {
    start: `${month}-${pad2(startDay)}`,
    end: `${shiftMonthKey(month, 1)}-${pad2(startDay - 1)}`,
  }
}

// Which salary month a date belongs to
function keyForDate(date: string, startDay: number): string {
  const day = Number(date.slice(8, 10))
  const month = date.slice(0, 7)
  return day >= startDay ? month : shiftMonthKey(month, -1)
}

type Settings = { cycleStartDay: number; payDay: number; maxAdvancePct: number }

async function loadSettings(d1: D1Database): Promise<Settings> {
  const defaults: Settings = { cycleStartDay: 1, payDay: 1, maxAdvancePct: 0 }
  let rows: { key: string; value: string }[] = []
  try {
    const res = await d1
      .prepare(`SELECT key, value FROM team_settings`)
      .all<{ key: string; value: string }>()
    rows = res.results
  } catch {
    return defaults // table not created yet: use the defaults instead of failing
  }
  const map = new Map(rows.map((r) => [r.key, Number(r.value)]))
  const pick = (key: string, min: number, max: number, fallback: number) => {
    const v = map.get(key)
    return v !== undefined && Number.isInteger(v) && v >= min && v <= max ? v : fallback
  }
  return {
    cycleStartDay: pick("cycleStartDay", 1, 28, defaults.cycleStartDay),
    payDay: pick("payDay", 1, 28, defaults.payDay),
    maxAdvancePct: pick("maxAdvancePct", 0, 100, defaults.maxAdvancePct),
  }
}

const isPayType = (v: unknown): v is PayType =>
  typeof v === "string" && (PAY_TYPES as string[]).includes(v)

function earnedFor(payType: PayType, rateCents: number, workQtyX100: number): number {
  return payType === "monthly" ? rateCents : Math.round((rateCents * workQtyX100) / 100)
}

// ---------- finding people ----------

type StaffRow = {
  id: string
  name: string
  role: Role
  active: number
  branch_id: string | null
  created_at: number | null
}

type EmpRow = {
  id: string
  staff_id: string | null
  name: string
  job_title: string | null
  phone: string | null
  pay_type: PayType
  rate_cents: number
  start_date: string | null
  note: string | null
  active: number
  created_at: number
}

type Emp = {
  id: string
  staffId: string | null
  name: string
  role: Role | null
  jobTitle: string | null
  phone: string | null
  payType: PayType
  rateCents: number
  active: boolean
  startDate: string | null
  createdAt: number
}

type Resolved =
  | { ok: true; emp: Emp }
  | { ok: false; error: string; status: 403 | 404 }

const notFound = { ok: false, error: "not_found", status: 404 } as const
const forbidden = { ok: false, error: "forbidden", status: 403 } as const
const STAFF_COLS = `id, name, role, active, branch_id, created_at`

function staffAllowed(actor: Actor, s: StaffRow): boolean {
  if (actor.branchId && s.branch_id && s.branch_id !== actor.branchId) return false
  return true
}

function toEmp(e: EmpRow, s: StaffRow | null): Emp {
  return {
    id: e.id,
    staffId: e.staff_id,
    name: s ? s.name : e.name,
    role: s ? s.role : null,
    jobTitle: e.job_title,
    phone: e.phone,
    payType: e.pay_type,
    rateCents: e.rate_cents,
    active: s ? s.active === 1 : e.active === 1,
    startDate: e.start_date,
    createdAt: s?.created_at ?? e.created_at,
  }
}

// An id is either an employee id, or "staff:<id>" for an app user who has no pay profile yet.
// With create = true, the profile is made on the spot. The owner is never a team member.
async function resolvePerson(
  d1: D1Database,
  actor: Actor,
  id: string,
  create: boolean
): Promise<Resolved> {
  if (id.startsWith("staff:")) {
    const s = await d1
      .prepare(`SELECT ${STAFF_COLS} FROM staff WHERE id = ?1`)
      .bind(id.slice(6))
      .first<StaffRow>()
    if (!s || NOT_PEOPLE.includes(s.role) || !staffAllowed(actor, s)) return notFound
    if (!canManage(actor.role, s.role)) return forbidden
    let e = await d1
      .prepare(`SELECT * FROM employees WHERE staff_id = ?1`)
      .bind(s.id)
      .first<EmpRow>()
    if (!e) {
      if (!create) return notFound
      await d1
        .prepare(
          `INSERT OR IGNORE INTO employees
             (id, staff_id, name, pay_type, rate_cents, active, created_at)
           VALUES (?1, ?2, ?3, 'monthly', 0, 1, ?4)`
        )
        .bind(crypto.randomUUID(), s.id, s.name, Date.now())
        .run()
      e = await d1
        .prepare(`SELECT * FROM employees WHERE staff_id = ?1`)
        .bind(s.id)
        .first<EmpRow>()
      if (!e) return notFound
    }
    return { ok: true, emp: toEmp(e, s) }
  }

  const e = await d1.prepare(`SELECT * FROM employees WHERE id = ?1`).bind(id).first<EmpRow>()
  if (!e) return notFound
  let s: StaffRow | null = null
  if (e.staff_id) {
    s = await d1
      .prepare(`SELECT ${STAFF_COLS} FROM staff WHERE id = ?1`)
      .bind(e.staff_id)
      .first<StaffRow>()
    if (!s || NOT_PEOPLE.includes(s.role)|| !staffAllowed(actor, s)) return notFound
    if (!canManage(actor.role, s.role)) return forbidden
  }
  return { ok: true, emp: toEmp(e, s) }
}

type PersonRow = {
  staff_id: string | null
  staff_name: string | null
  role: Role | null
  staff_active: number | null
  branch_id: string | null
  staff_created: number | null
  id: string | null
  name: string | null
  job_title: string | null
  phone: string | null
  pay_type: PayType | null
  rate_cents: number | null
  start_date: string | null
  note: string | null
  active: number | null
    emp_created: number | null
  archived_at: number | null
}

// Every app user except the owner (with or without a pay profile) plus every pay-only person
async function loadPeople(d1: D1Database, actor: Actor): Promise<PersonRow[]> {
  const res = await d1
    .prepare(
      `SELECT s.id AS staff_id, s.name AS staff_name, s.role AS role, s.active AS staff_active,
              s.branch_id AS branch_id, s.created_at AS staff_created,
              e.id AS id, e.name AS name, e.job_title AS job_title, e.phone AS phone,
              e.pay_type AS pay_type, e.rate_cents AS rate_cents, e.start_date AS start_date,
              e.note AS note, e.active AS active, e.created_at AS emp_created, e.archived_at AS archived_at
       FROM staff s LEFT JOIN employees e ON e.staff_id = s.id
       WHERE s.role NOT IN ('owner', 'cashier', 'kitchen', 'delivery')
       UNION ALL
       SELECT NULL, NULL, NULL, NULL, NULL, NULL,
              e.id, e.name, e.job_title, e.phone, e.pay_type, e.rate_cents,
              e.start_date, e.note, e.active, e.created_at, e.archived_at
       FROM employees e WHERE e.staff_id IS NULL`
    )
    .all<PersonRow>()
  return res.results.filter(
    (r) => !(actor.branchId && r.branch_id && r.branch_id !== actor.branchId)
  )
}

function shapePerson(r: PersonRow, actor: Actor) {
  const linked = r.staff_id !== null
  const manageable = linked ? canManage(actor.role, r.role as Role) : true
  const createdMs = linked ? r.staff_created : r.emp_created
  const joined = r.start_date ?? (createdMs ? colomboDate(createdMs) : null)
  return {
    id: r.id ?? `staff:${r.staff_id}`,
    employeeId: r.id,
    staffId: r.staff_id,
    linked,
    configured: r.id !== null,
    name: (linked ? r.staff_name : r.name) ?? "",
    role: r.role,
    active: linked ? r.staff_active === 1 : r.active === 1,
    canManage: manageable,
        isSelf: r.staff_id === actor.id,
    archivedAt: r.archived_at ?? null,
    // Pay details of manager accounts stay hidden from a manager
    jobTitle: manageable ? r.job_title : null,
    phone: manageable ? r.phone : null,
    payType: (manageable ? (r.pay_type ?? "monthly") : null) as PayType | null,
    rateCents: manageable ? (r.rate_cents ?? 0) : null,
    startDate: manageable ? r.start_date : null,
    joinedOn: manageable ? joined : null,
    note: manageable ? r.note : null,
  }
}

// ---------- settings ----------

teamRoutes.get("/settings", requireRole(BOSS), async (c) => {
  return c.json(await loadSettings(c.env.DB))
})

teamRoutes.post("/settings", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null

  const stmts: D1PreparedStatement[] = []
  const changed: Record<string, number> = {}
  const set = (key: string, min: number, max: number) => {
    if (body?.[key] === undefined) return true
    const v = whole(body[key], min, max)
    if (v === null) return false
    changed[key] = v
    stmts.push(
      d1
        .prepare(
          `INSERT INTO team_settings (key, value) VALUES (?1, ?2)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`
        )
        .bind(key, String(v))
    )
    return true
  }
  if (
    !set("cycleStartDay", 1, 28) ||
    !set("payDay", 1, 28) ||
    !set("maxAdvancePct", 0, 100)
  ) {
    return c.json({ error: "bad_setting" }, 400)
  }
  if (stmts.length === 0) return c.json({ error: "nothing_to_change" }, 400)

  await d1.batch(stmts)
  await logAudit(drizzle(d1), actor, {
    action: "team.settings",
    targetType: "settings",
    targetName: "salaries",
    details: changed,
  })
  return c.json({ ok: true })
})

// ---------- team ----------
// Pay-only people archived over 30 days ago, with no pay, advance or work ever logged,
// are removed for good. Anyone with money history is kept so records and payslips work.
// A failure here must never break the Team page.
const CLEAN_AFTER_DAYS = 30
async function removeNeverPaid(d1: D1Database) {
  try {
    const cutoff = Date.now() - CLEAN_AFTER_DAYS * 86_400_000
    await d1
      .prepare(
        `DELETE FROM employees
         WHERE staff_id IS NULL AND active = 0
           AND archived_at IS NOT NULL AND archived_at < ?1
           AND NOT EXISTS (SELECT 1 FROM salary_payments p WHERE p.employee_id = employees.id)
           AND NOT EXISTS (SELECT 1 FROM salary_advances a WHERE a.employee_id = employees.id)
           AND NOT EXISTS (SELECT 1 FROM employee_work w WHERE w.employee_id = employees.id)`
      )
      .bind(cutoff)
      .run()
  } catch {
    // ignore
  }
}

teamRoutes.get("/people", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
    await removeNeverPaid(d1)
  const rows = await loadPeople(d1, actor)
  const pins = await d1
    .prepare(`SELECT id, pin_is_default, pin_changed_at FROM staff`)
    .all<{ id: string; pin_is_default: number; pin_changed_at: number | null }>()
  const pinBy = new Map(pins.results.map((p) => [p.id, p]))
  const people = rows.map((r) => {
    const p = shapePerson(r, actor)
    const pin = p.staffId ? pinBy.get(p.staffId) : undefined
    return {
      ...p,
      pinIsDefault: p.canManage && pin ? pin.pin_is_default === 1 : false,
      pinChangedAt: p.canManage && pin ? pin.pin_changed_at : null,
    }
  })
  people.sort(
    (a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name)
  )
  return c.json(people)
})

// Add a pay-only person (no login): cleaner, dishwasher, helper...
teamRoutes.post("/people", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null

  const name = cleanText(body?.name, 40)
  if (!name) return c.json({ error: "bad_name" }, 400)
  const jobTitle = optionalText(body?.jobTitle, 40)
  if (jobTitle === "bad") return c.json({ error: "bad_title" }, 400)
  const phone = normalizePhone(body?.phone)
  if (phone === "bad") return c.json({ error: "bad_phone" }, 400)
  const note = optionalText(body?.note, 200)
  if (note === "bad") return c.json({ error: "bad_note" }, 400)
  const payType = body?.payType === undefined ? "monthly" : body.payType
  if (!isPayType(payType)) return c.json({ error: "bad_pay_type" }, 400)
  const rate = whole(body?.rateCents ?? 0, 0, MAX_CENTS)
  if (rate === null) return c.json({ error: "bad_rate" }, 400)
  let startDate: string | null = null
  if (body?.startDate !== undefined && body.startDate !== null && body.startDate !== "") {
    startDate = realDate(body.startDate)
    if (!startDate) return c.json({ error: "bad_date" }, 400)
  }

  const taken = await d1
    .prepare(
      `SELECT id FROM employees WHERE staff_id IS NULL AND active = 1 AND lower(name) = lower(?1)`
    )
    .bind(name)
    .first()
  if (taken) return c.json({ error: "name_taken" }, 409)

  const id = crypto.randomUUID()
  await d1
    .prepare(
      `INSERT INTO employees
         (id, staff_id, name, job_title, phone, pay_type, rate_cents, start_date, note, active, created_at)
       VALUES (?1, NULL, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, ?9)`
    )
    .bind(id, name, jobTitle, phone, payType, rate, startDate, note, Date.now())
    .run()
  await logAudit(drizzle(d1), actor, {
    action: "team.person_create",
    targetType: "employee",
    targetId: id,
    targetName: name,
    details: { payType },
  })
  return c.json({ id }, 201)
})

// Edit pay details. Name, job title and active apply to pay-only people;
// for app users the name, role, PIN and active come from their login account.
teamRoutes.post("/people/:id/update", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const found = await resolvePerson(d1, actor, c.req.param("id"), true)
  if (!found.ok) return c.json({ error: found.error }, found.status)
  const emp = found.emp
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null

  const sets: string[] = []
  const vals: unknown[] = []
  const add = (col: string, v: unknown) => {
    vals.push(v)
    sets.push(`${col} = ?${vals.length}`)
  }

  if (body?.name !== undefined) {
    if (emp.staffId) return c.json({ error: "use_accounts" }, 400)
    const name = cleanText(body.name, 40)
    if (!name) return c.json({ error: "bad_name" }, 400)
    const taken = await d1
      .prepare(
        `SELECT id FROM employees
         WHERE staff_id IS NULL AND active = 1 AND lower(name) = lower(?1) AND id <> ?2`
      )
      .bind(name, emp.id)
      .first()
    if (taken) return c.json({ error: "name_taken" }, 409)
    add("name", name)
  }
  if (body?.jobTitle !== undefined) {
    if (emp.staffId) return c.json({ error: "use_accounts" }, 400)
    const v = optionalText(body.jobTitle, 40)
    if (v === "bad") return c.json({ error: "bad_title" }, 400)
    add("job_title", v)
  }
  if (body?.phone !== undefined) {
    const v = normalizePhone(body.phone)
    if (v === "bad") return c.json({ error: "bad_phone" }, 400)
    add("phone", v)
  }
  if (body?.note !== undefined) {
    const v = optionalText(body.note, 200)
    if (v === "bad") return c.json({ error: "bad_note" }, 400)
    add("note", v)
  }
  if (body?.payType !== undefined) {
    if (!isPayType(body.payType)) return c.json({ error: "bad_pay_type" }, 400)
    add("pay_type", body.payType)
  }
  if (body?.rateCents !== undefined) {
    const v = whole(body.rateCents, 0, MAX_CENTS)
    if (v === null) return c.json({ error: "bad_rate" }, 400)
    add("rate_cents", v)
  }
  if (body?.startDate !== undefined) {
    if (body.startDate === null || body.startDate === "") add("start_date", null)
    else {
      const v = realDate(body.startDate)
      if (!v) return c.json({ error: "bad_date" }, 400)
      add("start_date", v)
    }
  }
  if (body?.active !== undefined) {
    if (emp.staffId) return c.json({ error: "use_accounts" }, 400)
    if (typeof body.active !== "boolean") return c.json({ error: "bad_request" }, 400)
        add("active", body.active ? 1 : 0)
    add("archived_at", body.active ? null : Date.now())
  }
  if (sets.length === 0) return c.json({ error: "nothing_to_change" }, 400)

  vals.push(emp.id)
  await d1
    .prepare(`UPDATE employees SET ${sets.join(", ")} WHERE id = ?${vals.length}`)
    .bind(...vals)
    .run()
  await logAudit(drizzle(d1), actor, {
    action: "team.person_update",
    targetType: "employee",
    targetId: emp.id,
    targetName: emp.name,
    details: { fields: sets.map((s) => s.split(" ")[0]) },
  })
  return c.json({ ok: true })
})

// Everything about one person for the popup: join date, work log, advances, payments
teamRoutes.get("/people/:id/profile", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const id = c.req.param("id")
  const settings = await loadSettings(d1)
  const queryMonth = c.req.query("month")
  const month =
    queryMonth === undefined
      ? keyForDate(colomboDate(), settings.cycleStartDay)
      : validMonth(queryMonth)
  if (!month) return c.json({ error: "bad_request" }, 400)
  const period = periodOf(month, settings.cycleStartDay)

  const found = await resolvePerson(d1, actor, id, false)
  if (!found.ok) {
    // An app user with no pay profile yet: only the basics
    if (found.status === 404 && id.startsWith("staff:")) {
      const s = await d1
        .prepare(`SELECT ${STAFF_COLS} FROM staff WHERE id = ?1`)
        .bind(id.slice(6))
        .first<StaffRow>()
      if (s && !NOT_PEOPLE.includes(s.role) && staffAllowed(actor, s) && canManage(actor.role, s.role)) {
        return c.json({
          name: s.name,
          role: s.role,
          phone: null,
          jobTitle: null,
          payType: "monthly",
          rateCents: 0,
          joinedOn: colomboDate(s.created_at ?? Date.now()),
          active: s.active === 1,
          month,
          period,
          work: [],
          advances: [],
          payments: [],
        })
      }
    }
    return c.json({ error: found.error }, found.status)
  }
  const emp = found.emp

  const [work, advances, payments] = await Promise.all([
    d1
      .prepare(
        `SELECT worked_on, qty_x100 FROM employee_work
         WHERE employee_id = ?1 AND worked_on >= ?2 AND worked_on <= ?3 ORDER BY worked_on`
      )
      .bind(emp.id, period.start, period.end)
      .all<{ worked_on: string; qty_x100: number }>(),
    d1
      .prepare(
        `SELECT id, given_on, for_month, amount_cents, note, status FROM salary_advances
         WHERE employee_id = ?1 ORDER BY given_on DESC, created_at DESC LIMIT 30`
      )
      .bind(emp.id)
      .all<{
        id: string
        given_on: string
        for_month: string
        amount_cents: number
        note: string | null
        status: string
      }>(),
    d1
      .prepare(
        `SELECT id, month, paid_on, earned_cents, adjustment_cents, advances_cents, net_cents,
                method, note, status, created_by_name, void_reason
         FROM salary_payments WHERE employee_id = ?1 ORDER BY month DESC, created_at DESC LIMIT 36`
      )
      .bind(emp.id)
      .all<{
        id: string
        month: string
        paid_on: string
        earned_cents: number
        adjustment_cents: number
        advances_cents: number
        net_cents: number
        method: string
        note: string | null
        status: string
        created_by_name: string
        void_reason: string | null
      }>(),
  ])

  return c.json({
    name: emp.name,
    role: emp.role,
    phone: emp.phone,
    jobTitle: emp.jobTitle,
    payType: emp.payType,
    rateCents: emp.rateCents,
    joinedOn: emp.startDate ?? colomboDate(emp.createdAt),
    active: emp.active,
    month,
    period,
    work: work.results.map((w) => ({ workedOn: w.worked_on, qtyX100: w.qty_x100 })),
    advances: advances.results.map((a) => ({
      id: a.id,
      givenOn: a.given_on,
      forMonth: a.for_month,
      amountCents: a.amount_cents,
      note: a.note,
      status: a.status,
    })),
    payments: payments.results.map((p) => ({
      id: p.id,
      month: p.month,
      paidOn: p.paid_on,
      earnedCents: p.earned_cents,
      adjustmentCents: p.adjustment_cents,
      advancesCents: p.advances_cents,
      netCents: p.net_cents,
      method: p.method,
      note: p.note,
      status: p.status,
      createdByName: p.created_by_name,
      voidReason: p.void_reason,
    })),
  })
})

// ---------- salaries ----------

teamRoutes.get("/salaries", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const settings = await loadSettings(d1)
  const currentMonth = keyForDate(colomboDate(), settings.cycleStartDay)
  const queryMonth = c.req.query("month")
  const month = queryMonth === undefined ? currentMonth : validMonth(queryMonth)
  if (!month) return c.json({ error: "bad_request" }, 400)
  const period = periodOf(month, settings.cycleStartDay)

  const [rows, work, adv, pay] = await Promise.all([
    loadPeople(d1, actor),
    d1
      .prepare(
        `SELECT employee_id, SUM(qty_x100) AS q FROM employee_work
         WHERE worked_on >= ?1 AND worked_on <= ?2 GROUP BY employee_id`
      )
      .bind(period.start, period.end)
      .all<{ employee_id: string; q: number }>(),
    d1
      .prepare(
        `SELECT id, employee_id, given_on, amount_cents, note FROM salary_advances
         WHERE for_month = ?1 AND status = 'active' ORDER BY given_on, created_at`
      )
      .bind(month)
      .all<{
        id: string
        employee_id: string
        given_on: string
        amount_cents: number
        note: string | null
      }>(),
    d1
      .prepare(
        `SELECT id, employee_id, paid_on, earned_cents, adjustment_cents, advances_cents,
                net_cents, method, note
         FROM salary_payments WHERE month = ?1 AND status = 'active'`
      )
      .bind(month)
      .all<{
        id: string
        employee_id: string
        paid_on: string
        earned_cents: number
        adjustment_cents: number
        advances_cents: number
        net_cents: number
        method: string
        note: string | null
      }>(),
  ])

    const workBy = new Map(work.results.map((w) => [w.employee_id, w.q]))
  // What each daily or hourly person has logged for today
  const todayRows = await d1
    .prepare(`SELECT employee_id, qty_x100 FROM employee_work WHERE worked_on = ?1`)
    .bind(colomboDate())
    .all<{ employee_id: string; qty_x100: number }>()
  const todayBy = new Map(todayRows.results.map((w) => [w.employee_id, w.qty_x100]))
  const advBy = new Map<string, typeof adv.results>()
  for (const a of adv.results) {
    const list = advBy.get(a.employee_id) ?? []
    list.push(a)
    advBy.set(a.employee_id, list)
  }
  const payBy = new Map(pay.results.map((p) => [p.employee_id, p]))

  const people = rows
    .map((r) => shapePerson(r, actor))
    .filter((p) => {
      if (!p.canManage) return false
      if (p.active) return true
      const key = p.employeeId
      return !!key && (payBy.has(key) || advBy.has(key) || workBy.has(key))
    })
    .map((p) => {
      const key = p.employeeId
      const payType = (p.payType ?? "monthly") as PayType
      const rate = p.rateCents ?? 0
      const qty = key ? (workBy.get(key) ?? 0) : 0
      const advances = key ? (advBy.get(key) ?? []) : []
      const advancesCents = advances.reduce((s, a) => s + a.amount_cents, 0)
      const earnedCents = earnedFor(payType, rate, qty)
      const payment = key ? (payBy.get(key) ?? null) : null
      return {
        id: p.id,
        name: p.name,
        role: p.role,
        jobTitle: p.jobTitle,
        phone: p.phone,
        joinedOn: p.joinedOn,
        active: p.active,
        configured: p.configured,
        payType,
        rateCents: rate,
                workQtyX100: qty,
        todayQtyX100: key ? (todayBy.get(key) ?? 0) : 0,
        earnedCents,
        advances: advances.map((a) => ({
          id: a.id,
          givenOn: a.given_on,
          amountCents: a.amount_cents,
          note: a.note,
        })),
        advancesCents,
        dueCents: payment ? 0 : Math.max(0, earnedCents - advancesCents),
        advancesExceedPay: !payment && advancesCents > earnedCents,
        payment: payment
          ? {
              id: payment.id,
              paidOn: payment.paid_on,
              earnedCents: payment.earned_cents,
              adjustmentCents: payment.adjustment_cents,
              advancesCents: payment.advances_cents,
              netCents: payment.net_cents,
              method: payment.method,
              note: payment.note,
            }
          : null,
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))

  return c.json({
    month,
    currentMonth,
    period,
    settings,
    summary: {
      earnedCents: people.reduce((s, p) => s + p.earnedCents, 0),
      advancesCents: people.reduce((s, p) => s + p.advancesCents, 0),
      paidCents: people.reduce((s, p) => s + (p.payment?.netCents ?? 0), 0),
      dueCents: people.reduce((s, p) => s + p.dueCents, 0),
    },
    people,
  })
})

// Days or hours worked (daily and hourly people)
teamRoutes.get("/work", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const month = validMonth(c.req.query("month"))
  if (!month) return c.json({ error: "bad_request" }, 400)
  const found = await resolvePerson(d1, actor, c.req.query("employeeId") ?? "", false)
  if (!found.ok) return c.json({ error: found.error }, found.status)
  const settings = await loadSettings(d1)
  const period = periodOf(month, settings.cycleStartDay)
  const res = await d1
    .prepare(
      `SELECT worked_on, qty_x100 FROM employee_work
       WHERE employee_id = ?1 AND worked_on >= ?2 AND worked_on <= ?3 ORDER BY worked_on`
    )
    .bind(found.emp.id, period.start, period.end)
    .all<{ worked_on: string; qty_x100: number }>()
  return c.json({
    period,
    entries: res.results.map((w) => ({ workedOn: w.worked_on, qtyX100: w.qty_x100 })),
  })
})

async function monthIsPaid(d1: D1Database, employeeId: string, month: string) {
  const row = await d1
    .prepare(
      `SELECT id FROM salary_payments WHERE employee_id = ?1 AND month = ?2 AND status = 'active'`
    )
    .bind(employeeId, month)
    .first()
  return !!row
}

// Set the days or hours for one date (0 clears it)
teamRoutes.post("/work", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
  if (typeof body?.employeeId !== "string") return c.json({ error: "bad_request" }, 400)
  const found = await resolvePerson(d1, actor, body.employeeId, true)
  if (!found.ok) return c.json({ error: found.error }, found.status)
  const emp = found.emp
  if (emp.payType === "monthly") return c.json({ error: "not_daily_or_hourly" }, 400)

  const workedOn = pastDate(body.workedOn)
  if (!workedOn) return c.json({ error: "bad_date" }, 400)
  const qty = whole(body.qtyX100, 0, emp.payType === "daily" ? 100 : 2400)
  if (qty === null) return c.json({ error: "bad_qty" }, 400)
  const settings = await loadSettings(d1)
  if (await monthIsPaid(d1, emp.id, keyForDate(workedOn, settings.cycleStartDay))) {
    return c.json({ error: "month_paid" }, 409)
  }

  if (qty === 0) {
    await d1
      .prepare(`DELETE FROM employee_work WHERE employee_id = ?1 AND worked_on = ?2`)
      .bind(emp.id, workedOn)
      .run()
  } else {
    await d1
      .prepare(
        `INSERT INTO employee_work (id, employee_id, worked_on, qty_x100, created_at, created_by_name)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(employee_id, worked_on) DO UPDATE SET qty_x100 = excluded.qty_x100`
      )
      .bind(crypto.randomUUID(), emp.id, workedOn, qty, Date.now(), actor.name)
      .run()
  }
  return c.json({ ok: true })
})

// ---------- advances ----------

teamRoutes.post("/advances", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null

  const id = typeof body?.id === "string" && UUID.test(body.id) ? body.id : null
  if (!id || typeof body?.employeeId !== "string") return c.json({ error: "bad_request" }, 400)

  const already = await d1
    .prepare(`SELECT id FROM salary_advances WHERE id = ?1`)
    .bind(id)
    .first()
  if (already) return c.json({ id, duplicate: true })

  const found = await resolvePerson(d1, actor, body.employeeId, true)
  if (!found.ok) return c.json({ error: found.error }, found.status)
  const emp = found.emp
  const settings = await loadSettings(d1)

  const givenOn = body.givenOn === undefined ? colomboDate() : pastDate(body.givenOn)
  if (!givenOn) return c.json({ error: "bad_date" }, 400)
  const forMonth =
    body.forMonth === undefined
      ? keyForDate(givenOn, settings.cycleStartDay)
      : validMonth(body.forMonth)
  if (!forMonth) return c.json({ error: "bad_month" }, 400)
  const amount = whole(body.amountCents, 1, MAX_CENTS)
  if (amount === null) return c.json({ error: "bad_amount" }, 400)
  const note = optionalText(body.note, 200)
  if (note === "bad") return c.json({ error: "bad_note" }, 400)
  if (await monthIsPaid(d1, emp.id, forMonth)) return c.json({ error: "month_paid" }, 409)

  // Optional limit: advances in one month can't pass a share of the monthly salary
  if (settings.maxAdvancePct > 0 && emp.payType === "monthly" && emp.rateCents > 0) {
    const sum = await d1
      .prepare(
        `SELECT COALESCE(SUM(amount_cents), 0) AS total FROM salary_advances
         WHERE employee_id = ?1 AND for_month = ?2 AND status = 'active'`
      )
      .bind(emp.id, forMonth)
      .first<{ total: number }>()
    const limit = Math.floor((emp.rateCents * settings.maxAdvancePct) / 100)
    if ((sum?.total ?? 0) + amount > limit) {
      return c.json({ error: "advance_limit", limitCents: limit }, 409)
    }
  }

  await d1
    .prepare(
      `INSERT INTO salary_advances
         (id, employee_id, given_on, for_month, amount_cents, note, status,
          created_at, created_by_id, created_by_name)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'active', ?7, ?8, ?9)`
    )
    .bind(id, emp.id, givenOn, forMonth, amount, note, Date.now(), actor.id, actor.name)
    .run()
  await logAudit(drizzle(d1), actor, {
    action: "team.advance",
    targetType: "employee",
    targetId: emp.id,
    targetName: emp.name,
    details: { amountCents: amount, forMonth },
  })
  return c.json({ id }, 201)
})

teamRoutes.post("/advances/:id/void", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const adv = await d1
    .prepare(`SELECT id, employee_id, for_month, amount_cents, status FROM salary_advances WHERE id = ?1`)
    .bind(c.req.param("id"))
    .first<{
      id: string
      employee_id: string
      for_month: string
      amount_cents: number
      status: string
    }>()
  if (!adv) return c.json({ error: "not_found" }, 404)
  const found = await resolvePerson(d1, actor, adv.employee_id, false)
  if (!found.ok) return c.json({ error: found.error }, found.status)
  if (adv.status !== "active") return c.json({ error: "already_void" }, 409)
  if (await monthIsPaid(d1, adv.employee_id, adv.for_month)) {
    return c.json({ error: "month_paid" }, 409)
  }
  await d1
    .prepare(
      `UPDATE salary_advances SET status = 'void', voided_at = ?2, voided_by_name = ?3
       WHERE id = ?1 AND status = 'active'`
    )
    .bind(adv.id, Date.now(), actor.name)
    .run()
  await logAudit(drizzle(d1), actor, {
    action: "team.advance_void",
    targetType: "employee",
    targetId: adv.employee_id,
    targetName: found.emp.name,
    details: { amountCents: adv.amount_cents, forMonth: adv.for_month },
  })
  return c.json({ ok: true })
})

// ---------- paying ----------

teamRoutes.post("/payments", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null

  const id = typeof body?.id === "string" && UUID.test(body.id) ? body.id : null
  if (!id || typeof body?.employeeId !== "string") return c.json({ error: "bad_request" }, 400)

  const already = await d1
    .prepare(`SELECT net_cents FROM salary_payments WHERE id = ?1`)
    .bind(id)
    .first<{ net_cents: number }>()
  if (already) return c.json({ id, netCents: already.net_cents, duplicate: true })

  const settings = await loadSettings(d1)
  const month = validMonth(body.month)
  if (!month) return c.json({ error: "bad_month" }, 400)
  if (month > keyForDate(colomboDate(), settings.cycleStartDay)) {
    return c.json({ error: "future_month" }, 400)
  }
  const paidOn = body.paidOn === undefined ? colomboDate() : pastDate(body.paidOn)
  if (!paidOn) return c.json({ error: "bad_date" }, 400)
  const adjustment = whole(body.adjustmentCents ?? 0, -MAX_CENTS, MAX_CENTS)
  if (adjustment === null) return c.json({ error: "bad_amount" }, 400)
  const method = body.method === undefined ? "cash" : body.method
  if (method !== "cash" && method !== "bank" && method !== "other") {
    return c.json({ error: "bad_request" }, 400)
  }
  const note = optionalText(body.note, 200)
  if (note === "bad") return c.json({ error: "bad_note" }, 400)

  const found = await resolvePerson(d1, actor, body.employeeId, true)
  if (!found.ok) return c.json({ error: found.error }, found.status)
  const emp = found.emp
  if (await monthIsPaid(d1, emp.id, month)) return c.json({ error: "already_paid" }, 409)

  // Everything is worked out here, never trusted from the screen
  const period = periodOf(month, settings.cycleStartDay)
  const w = await d1
    .prepare(
      `SELECT COALESCE(SUM(qty_x100), 0) AS q FROM employee_work
       WHERE employee_id = ?1 AND worked_on >= ?2 AND worked_on <= ?3`
    )
    .bind(emp.id, period.start, period.end)
    .first<{ q: number }>()
  const a = await d1
    .prepare(
      `SELECT COALESCE(SUM(amount_cents), 0) AS total FROM salary_advances
       WHERE employee_id = ?1 AND for_month = ?2 AND status = 'active'`
    )
    .bind(emp.id, month)
    .first<{ total: number }>()
  const earned = earnedFor(emp.payType, emp.rateCents, w?.q ?? 0)
  const advances = a?.total ?? 0
  const net = earned + adjustment - advances
  if (net < 0) return c.json({ error: "net_negative", netCents: net }, 400)

  const now = Date.now()
  const expenseId = net > 0 ? crypto.randomUUID() : null
  const stmts: D1PreparedStatement[] = []
  if (expenseId) {
    stmts.push(
      d1
        .prepare(
          `INSERT INTO expenses
             (id, spent_on, category, description, amount_cents, paid, supplier_id,
              source_type, source_id, status, created_at, created_by_id, created_by_name)
           VALUES (?1, ?2, ?3, ?4, ?5, 1, NULL, 'salary', ?6, 'active', ?7, ?8, ?9)`
        )
        .bind(
          expenseId,
          paidOn,
          SALARY_CATEGORY,
          `Salary · ${emp.name} · ${month}`,
          net,
          id,
          now,
          actor.id,
          actor.name
        )
    )
  }
  stmts.push(
    d1
      .prepare(
        `INSERT INTO salary_payments
           (id, employee_id, month, paid_on, earned_cents, adjustment_cents, advances_cents,
            net_cents, method, note, expense_id, status, created_at, created_by_id, created_by_name)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 'active', ?12, ?13, ?14)`
      )
      .bind(
        id, emp.id, month, paidOn, earned, adjustment, advances, net,
        method, note, expenseId, now, actor.id, actor.name
      )
  )

  try {
    await d1.batch(stmts)
  } catch {
    if (await monthIsPaid(d1, emp.id, month)) return c.json({ error: "already_paid" }, 409)
    return c.json({ error: "generic" }, 500)
  }

  await logAudit(drizzle(d1), actor, {
    action: "team.pay",
    targetType: "employee",
    targetId: emp.id,
    targetName: emp.name,
    details: { month, netCents: net, advancesCents: advances, method },
  })
  return c.json({ id, netCents: net }, 201)
})

// Undo a payment: it stays in the history as void, and its expense is voided too
teamRoutes.post("/payments/:id/void", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const body = (await c.req.json().catch(() => null)) as { reason?: unknown } | null
  const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 200) : ""

  const p = await d1
    .prepare(
      `SELECT id, employee_id, month, net_cents, status, expense_id FROM salary_payments WHERE id = ?1`
    )
    .bind(c.req.param("id"))
    .first<{
      id: string
      employee_id: string
      month: string
      net_cents: number
      status: string
      expense_id: string | null
    }>()
  if (!p) return c.json({ error: "not_found" }, 404)
  const found = await resolvePerson(d1, actor, p.employee_id, false)
  if (!found.ok) return c.json({ error: found.error }, found.status)
  if (p.status !== "active") return c.json({ error: "already_void" }, 409)

  const stmts: D1PreparedStatement[] = [
    d1
      .prepare(
        `UPDATE salary_payments SET status = 'void', voided_at = ?2, voided_by_name = ?3, void_reason = ?4
         WHERE id = ?1 AND status = 'active'`
      )
      .bind(p.id, Date.now(), actor.name, reason || null),
  ]
  if (p.expense_id) {
    stmts.push(d1.prepare(`UPDATE expenses SET status = 'void', voided_at = ?2, voided_by_name = ?3 WHERE id = ?1`).bind(p.expense_id, Date.now(), actor.name))
  }
  await d1.batch(stmts)

  await logAudit(drizzle(d1), actor, {
    action: "team.pay_void",
    targetType: "employee",
    targetId: p.employee_id,
    targetName: found.emp.name,
    details: { month: p.month, netCents: p.net_cents, ...(reason ? { reason } : {}) },
  })
  return c.json({ ok: true })
})

// Payment history of one person (newest first, voided ones included)
teamRoutes.get("/history", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const found = await resolvePerson(d1, actor, c.req.query("employeeId") ?? "", false)
  if (!found.ok) {
    // An app user with no pay profile yet has no history
    if (found.status === 404) return c.json([])
    return c.json({ error: found.error }, found.status)
  }
  const res = await d1
    .prepare(
      `SELECT id, month, paid_on, earned_cents, adjustment_cents, advances_cents, net_cents,
              method, note, status, created_by_name, void_reason
       FROM salary_payments WHERE employee_id = ?1 ORDER BY month DESC, created_at DESC LIMIT 36`
    )
    .bind(found.emp.id)
    .all<{
      id: string
      month: string
      paid_on: string
      earned_cents: number
      adjustment_cents: number
      advances_cents: number
      net_cents: number
      method: string
      note: string | null
      status: string
      created_by_name: string
      void_reason: string | null
    }>()
  return c.json(
    res.results.map((p) => ({
      id: p.id,
      month: p.month,
      paidOn: p.paid_on,
      earnedCents: p.earned_cents,
      adjustmentCents: p.adjustment_cents,
      advancesCents: p.advances_cents,
      netCents: p.net_cents,
      method: p.method,
      note: p.note,
      status: p.status,
      createdByName: p.created_by_name,
      voidReason: p.void_reason,
    }))
  )
})



// ---------- records: salaries paid and advances given, month by month ----------

type RecordRow = {
  id: string
  employee_id: string
  month: string
  paid_on: string
  earned_cents: number
  adjustment_cents: number
  advances_cents: number
  net_cents: number
  method: string
  note: string | null
  created_by_name: string
  e_name: string
  job_title: string | null
  phone: string | null
  pay_type: PayType
  rate_cents: number
  start_date: string | null
  e_created: number
  s_name: string | null
  s_role: Role | null
  s_created: number | null
}

type RecordAdvanceRow = {
  employee_id: string
  for_month: string
  given_on: string
  amount_cents: number
  note: string | null
  e_name: string
  job_title: string | null
  phone: string | null
  s_name: string | null
  s_role: Role | null
}

teamRoutes.get("/records", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const settings = await loadSettings(d1)
  const count = Math.min(24, Math.max(1, Math.floor(Number(c.req.query("months") ?? 6)) || 6))
  const current = keyForDate(colomboDate(), settings.cycleStartDay)
  const keys = Array.from({ length: count }, (_, i) => shiftMonthKey(current, -i))
  const marks = keys.map((_, i) => `?${i + 1}`).join(",")

  const [pays, advs, works] = await Promise.all([
    d1
      .prepare(
        `SELECT p.id, p.employee_id, p.month, p.paid_on, p.earned_cents, p.adjustment_cents,
                p.advances_cents, p.net_cents, p.method, p.note, p.created_by_name,
                e.name AS e_name, e.job_title, e.phone, e.pay_type, e.rate_cents, e.start_date,
                e.created_at AS e_created, s.name AS s_name, s.role AS s_role,
                s.created_at AS s_created
         FROM salary_payments p
         JOIN employees e ON e.id = p.employee_id
         LEFT JOIN staff s ON s.id = e.staff_id
         WHERE p.status = 'active' AND p.month IN (${marks})
         ORDER BY p.month DESC, p.paid_on DESC`
      )
      .bind(...keys)
      .all<RecordRow>(),
    d1
      .prepare(
        `SELECT a.employee_id, a.for_month, a.given_on, a.amount_cents, a.note,
                e.name AS e_name, e.job_title, e.phone, s.name AS s_name, s.role AS s_role
         FROM salary_advances a
         JOIN employees e ON e.id = a.employee_id
         LEFT JOIN staff s ON s.id = e.staff_id
         WHERE a.status = 'active' AND a.for_month IN (${marks})
         ORDER BY a.given_on, a.created_at`
      )
      .bind(...keys)
      .all<RecordAdvanceRow>(),
    Promise.all(
      keys.map((k) => {
        const per = periodOf(k, settings.cycleStartDay)
        return d1
          .prepare(
            `SELECT employee_id, SUM(qty_x100) AS q FROM employee_work
             WHERE worked_on >= ?1 AND worked_on <= ?2 GROUP BY employee_id`
          )
          .bind(per.start, per.end)
          .all<{ employee_id: string; q: number }>()
      })
    ),
  ])

  // A manager never sees the pay of other manager accounts
  const visible = (role: Role | null) =>
    !role || (!NOT_PEOPLE.includes(role) && canManage(actor.role, role))
  const advances = advs.results.filter((a) => visible(a.s_role))

  const advBy = new Map<string, { givenOn: string; amountCents: number; note: string | null }[]>()
  for (const a of advances) {
    const key = `${a.employee_id}|${a.for_month}`
    advBy.set(key, [
      ...(advBy.get(key) ?? []),
      { givenOn: a.given_on, amountCents: a.amount_cents, note: a.note },
    ])
  }

  const months = keys.map((month, i) => {
    const period = periodOf(month, settings.cycleStartDay)
    const workBy = new Map(works[i].results.map((w) => [w.employee_id, w.q]))
    const payments = pays.results
      .filter((r) => r.month === month && visible(r.s_role))
      .map((r) => ({
        id: r.id,
        employeeId: r.employee_id,
        name: r.s_name ?? r.e_name,
        role: r.s_role,
        jobTitle: r.job_title,
        phone: r.phone,
        joinedOn: r.start_date ?? colomboDate(r.s_created ?? r.e_created),
        payType: r.pay_type,
        rateCents: r.rate_cents,
        workQtyX100: workBy.get(r.employee_id) ?? 0,
        paidOn: r.paid_on,
        method: r.method,
        note: r.note,
        createdByName: r.created_by_name,
        earnedCents: r.earned_cents,
        adjustmentCents: r.adjustment_cents,
        advancesCents: r.advances_cents,
        netCents: r.net_cents,
        advances: advBy.get(`${r.employee_id}|${month}`) ?? [],
      }))
      .sort((a, b) => a.name.localeCompare(b.name))

    // Advances given this month to people whose salary is not paid yet
    const monthAdvances = advances.filter((a) => a.for_month === month)
    const paidIds = new Set(
      pays.results.filter((r) => r.month === month).map((r) => r.employee_id)
    )
    const pending = new Map<
      string,
      {
        employeeId: string
        name: string
        role: Role | null
        jobTitle: string | null
        phone: string | null
        totalCents: number
        advances: { givenOn: string; amountCents: number; note: string | null }[]
      }
    >()
    for (const a of monthAdvances) {
      if (paidIds.has(a.employee_id)) continue
      const cur = pending.get(a.employee_id) ?? {
        employeeId: a.employee_id,
        name: a.s_name ?? a.e_name,
        role: a.s_role,
        jobTitle: a.job_title,
        phone: a.phone,
        totalCents: 0,
        advances: [],
      }
      cur.totalCents += a.amount_cents
      cur.advances.push({ givenOn: a.given_on, amountCents: a.amount_cents, note: a.note })
      pending.set(a.employee_id, cur)
    }

    return {
      month,
      period,
      totals: {
        paidCents: payments.reduce((s, p) => s + p.netCents, 0),
        earnedCents: payments.reduce((s, p) => s + p.earnedCents, 0),
        // Every advance given for this month, whether or not the salary is paid yet
        advancesCents: monthAdvances.reduce((s, a) => s + a.amount_cents, 0),
        count: payments.length,
      },
      payments,
      pendingAdvances: Array.from(pending.values()).sort((a, b) => a.name.localeCompare(b.name)),
    }
  })

  return c.json({ months })
})