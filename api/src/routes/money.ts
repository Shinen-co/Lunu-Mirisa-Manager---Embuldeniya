import { Hono } from "hono"
import type { Role } from "../db/schema"
import { requireRole, type AuthEnv } from "../lib/auth"
import { HIDE_BOSS_PAY, clearOldCancelled } from "./expenses"

export const moneyRoutes = new Hono<AuthEnv>()

const BOSS: Role[] = ["owner", "manager"]
// An order counts as money in once it is paid
const PAID = `status IN ('paid', 'closed')`

function colomboDate(ms = Date.now()): string {
  return new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 10)
}

function validMonth(value: unknown): string | null {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : null
}

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7)
}

type Agg = { k: string; total: number; n: number }

moneyRoutes.get("/", requireRole(BOSS), async (c) => {
  const actor = c.get("actor")
  const d1 = c.env.DB
  const today = colomboDate()
  const thisMonth = today.slice(0, 7)
  const month = c.req.query("month") ?? thisMonth
  if (!validMonth(month)) return c.json({ error: "bad_request" }, 400)
  await clearOldCancelled(d1)
  const owner = actor.role === "owner"
  const hide = owner ? "" : HIDE_BOSS_PAY

  const prevMonth = shiftMonth(month, -1)
  const trendKeys = Array.from({ length: 12 }, (_, i) => shiftMonth(thisMonth, i - 11))
  const allKeys = Array.from(new Set([...trendKeys, month, prevMonth]))
  const marks = allKeys.map((_, i) => `?${i + 1}`).join(",")

  const [
    salesBy, spentBy, methods, types, saleDays, sources, cats, spentDays,
    todayRow, stockRow, wasteRow, noMethod,
  ] = await Promise.all([
    d1
      .prepare(
        `SELECT substr(day, 1, 7) AS m, SUM(total_cents) AS total, COUNT(*) AS n
         FROM orders WHERE ${PAID} AND substr(day, 1, 7) IN (${marks})
         GROUP BY substr(day, 1, 7)`
      )
      .bind(...allKeys)
      .all<{ m: string; total: number; n: number }>(),
    d1
      .prepare(
        `SELECT substr(x.spent_on, 1, 7) AS m, SUM(x.amount_cents) AS total
         FROM expenses x
         WHERE x.status = 'active' AND substr(x.spent_on, 1, 7) IN (${marks}) ${hide}
         GROUP BY substr(x.spent_on, 1, 7)`
      )
      .bind(...allKeys)
      .all<{ m: string; total: number }>(),
    d1
      .prepare(
        `SELECT COALESCE(payment_method, 'unknown') AS k, SUM(total_cents) AS total, COUNT(*) AS n
         FROM orders WHERE ${PAID} AND substr(day, 1, 7) = ?1
         GROUP BY COALESCE(payment_method, 'unknown')`
      )
      .bind(month)
      .all<Agg>(),
    d1
      .prepare(
        `SELECT type AS k, SUM(total_cents) AS total, COUNT(*) AS n
         FROM orders WHERE ${PAID} AND substr(day, 1, 7) = ?1 GROUP BY type`
      )
      .bind(month)
      .all<Agg>(),
    d1
      .prepare(
        `SELECT day AS k, SUM(total_cents) AS total, COUNT(*) AS n
         FROM orders WHERE ${PAID} AND substr(day, 1, 7) = ?1 GROUP BY day`
      )
      .bind(month)
      .all<Agg>(),
    d1
      .prepare(
        `SELECT COALESCE(x.source_type, 'manual') AS k, SUM(x.amount_cents) AS total,
                COUNT(*) AS n,
                SUM(CASE WHEN x.paid = 0 THEN x.amount_cents ELSE 0 END) AS unpaid
         FROM expenses x
         WHERE x.status = 'active' AND substr(x.spent_on, 1, 7) = ?1 ${hide}
         GROUP BY COALESCE(x.source_type, 'manual')`
      )
      .bind(month)
      .all<Agg & { unpaid: number }>(),
    d1
      .prepare(
        `SELECT x.category AS k, SUM(x.amount_cents) AS total, COUNT(*) AS n
         FROM expenses x
         WHERE x.status = 'active' AND substr(x.spent_on, 1, 7) = ?1 ${hide}
         GROUP BY x.category ORDER BY total DESC`
      )
      .bind(month)
      .all<Agg>(),
    d1
      .prepare(
        `SELECT x.spent_on AS k, SUM(x.amount_cents) AS total, COUNT(*) AS n
         FROM expenses x
         WHERE x.status = 'active' AND substr(x.spent_on, 1, 7) = ?1 ${hide}
         GROUP BY x.spent_on`
      )
      .bind(month)
      .all<Agg>(),
    d1
      .prepare(
        `SELECT COALESCE(SUM(total_cents), 0) AS total, COUNT(*) AS n
         FROM orders WHERE ${PAID} AND day = ?1`
      )
      .bind(today)
      .first<{ total: number; n: number }>(),
    d1
      .prepare(`SELECT COALESCE(SUM(value_delta), 0) AS v FROM stock_movements`)
      .first<{ v: number }>(),
    d1
      .prepare(
        `SELECT COALESCE(SUM(cost_cents), 0) AS v FROM wastage
         WHERE status = 'active' AND substr(wasted_on, 1, 7) = ?1`
      )
      .bind(month)
      .first<{ v: number }>(),
    d1
      .prepare(
        `SELECT COUNT(*) AS n FROM orders
         WHERE ${PAID} AND substr(day, 1, 7) = ?1 AND payment_method IS NULL`
      )
      .bind(month)
      .first<{ n: number }>(),
  ])

  const salesMap = new Map(salesBy.results.map((r) => [r.m, r]))
  const spentMap = new Map(spentBy.results.map((r) => [r.m, r.total]))
  const incomeOf = (m: string) => salesMap.get(m)?.total ?? 0
  const outgoingOf = (m: string) => spentMap.get(m) ?? 0

  const incomeTotal = incomeOf(month)
  const orders = salesMap.get(month)?.n ?? 0
  const outgoingTotal = outgoingOf(month)
  const unpaidTotal = sources.results.reduce((s, r) => s + (r.unpaid ?? 0), 0)

  // One row per day that had money moving
  const dayMap = new Map<string, { day: string; incomeCents: number; outgoingCents: number; orders: number }>()
  for (const r of saleDays.results) {
    dayMap.set(r.k, { day: r.k, incomeCents: r.total, outgoingCents: 0, orders: r.n })
  }
  for (const r of spentDays.results) {
    const cur = dayMap.get(r.k) ?? { day: r.k, incomeCents: 0, outgoingCents: 0, orders: 0 }
    cur.outgoingCents = r.total
    dayMap.set(r.k, cur)
  }

  // The books check: the same money counted two ways must match to the cent.
  // The owner sees it. A manager's view hides some pay, so it would never line up.
  type Check = { key: string; aCents: number; bCents: number; ok: boolean; count: boolean }
  let checks: Check[] = []
  if (owner) {
    const one = async (sql: string) =>
      (await d1.prepare(sql).bind(month).first<{ v: number }>())?.v ?? 0
    const [salaryPaid, salaryExp, advGiven, advExp, delivered, deliveredExp] = await Promise.all([
      one(`SELECT COALESCE(SUM(net_cents), 0) AS v FROM salary_payments
           WHERE status = 'active' AND substr(paid_on, 1, 7) = ?1`),
      one(`SELECT COALESCE(SUM(amount_cents), 0) AS v FROM expenses
           WHERE status = 'active' AND source_type = 'salary' AND substr(spent_on, 1, 7) = ?1`),
      one(`SELECT COALESCE(SUM(amount_cents), 0) AS v FROM salary_advances
           WHERE status = 'active' AND substr(given_on, 1, 7) = ?1`),
      one(`SELECT COALESCE(SUM(amount_cents), 0) AS v FROM expenses
           WHERE status = 'active' AND source_type = 'advance' AND substr(spent_on, 1, 7) = ?1`),
      one(`SELECT COALESCE(SUM(total_cents), 0) AS v FROM purchases
           WHERE status = 'active' AND substr(purchased_on, 1, 7) = ?1`),
      one(`SELECT COALESCE(SUM(amount_cents), 0) AS v FROM expenses
           WHERE status = 'active' AND source_type = 'purchase' AND substr(spent_on, 1, 7) = ?1`),
    ])
    const missing = noMethod?.n ?? 0
    checks = [
      { key: "salary", aCents: salaryPaid, bCents: salaryExp, ok: salaryPaid === salaryExp, count: false },
      { key: "advance", aCents: advGiven, bCents: advExp, ok: advGiven === advExp, count: false },
      { key: "purchase", aCents: delivered, bCents: deliveredExp, ok: delivered === deliveredExp, count: false },
      { key: "method", aCents: missing, bCents: 0, ok: missing === 0, count: true },
    ]
  }

  return c.json({
    month,
    today: { date: today, salesCents: todayRow?.total ?? 0, orders: todayRow?.n ?? 0 },
    income: {
      totalCents: incomeTotal,
      orders,
      avgCents: orders > 0 ? Math.round(incomeTotal / orders) : 0,
      byMethod: methods.results
        .map((r) => ({ key: r.k, totalCents: r.total, count: r.n }))
        .sort((a, b) => b.totalCents - a.totalCents),
      byType: types.results
        .map((r) => ({ key: r.k, totalCents: r.total, count: r.n }))
        .sort((a, b) => b.totalCents - a.totalCents),
    },
    outgoing: {
      totalCents: outgoingTotal,
      paidCents: outgoingTotal - unpaidTotal,
      unpaidCents: unpaidTotal,
      bySource: ["salary", "advance", "purchase", "manual"].map((key) => {
        const r = sources.results.find((s) => s.k === key)
        return {
          source: key,
          totalCents: r?.total ?? 0,
          count: r?.n ?? 0,
          unpaidCents: r?.unpaid ?? 0,
        }
      }),
      categories: cats.results.map((r) => ({
        category: r.k,
        totalCents: r.total,
        count: r.n,
      })),
    },
    profitCents: incomeTotal - outgoingTotal,
    prev: {
      month: prevMonth,
      incomeCents: incomeOf(prevMonth),
      outgoingCents: outgoingOf(prevMonth),
      profitCents: incomeOf(prevMonth) - outgoingOf(prevMonth),
    },
    trend: trendKeys.map((m) => ({
      month: m,
      incomeCents: incomeOf(m),
      outgoingCents: outgoingOf(m),
    })),
    days: Array.from(dayMap.values()).sort((a, b) => b.day.localeCompare(a.day)),
    stock: { valueCents: stockRow?.v ?? 0, wastedCents: wasteRow?.v ?? 0 },
    checks,
    partial: !owner,
  })
})