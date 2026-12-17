import type { Role } from "@/lib/roles"

// 150000 cents -> "Rs 1,500"
export function rs(cents: number): string {
  const v = cents / 100
  return (
    "Rs " +
    v.toLocaleString("en-LK", { minimumFractionDigits: 0, maximumFractionDigits: 2 })
  )
}

// "1500" or "1,500.50" -> cents. Empty or invalid -> null
export function parseRs(text: string, allowNegative = false): number | null {
  const clean = text.replace(/[,\s]/g, "")
  const re = allowNegative ? /^-?\d+(\.\d{1,2})?$/ : /^\d+(\.\d{1,2})?$/
  if (!re.test(clean)) return null
  return Math.round(parseFloat(clean) * 100)
}

// Hours or days typed by a person -> hundredths (8.5 -> 850). Invalid -> null
export function parseQty(text: string): number | null {
  const clean = text.replace(/\s/g, "")
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null
  return Math.round(parseFloat(clean) * 100)
}

export const centsToText = (cents: number) =>
  cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2)

export const qtyText = (qtyX100: number) => String(qtyX100 / 100)

// 94771234567 -> 0771234567
export function displayPhone(digits: string | null): string {
  if (!digits) return ""
  if (digits.startsWith("94") && digits.length === 11) return "0" + digits.slice(2)
  return digits
}

// Today's date in Sri Lanka
export function todayColombo(): string {
  return new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10)
}

export const currentMonth = () => todayColombo().slice(0, 7)

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7)
}

export function lastDayOf(month: string): string {
  const [y, m] = month.split("-").map(Number)
  const day = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${month}-${String(day).padStart(2, "0")}`
}

export function monthLabel(month: string, locale: string): string {
  const [y, m] = month.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  })
}

export function dateLabel(date: string, locale: string): string {
  return new Date(date + "T00:00:00Z").toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  })
}

export const ROLE_STYLE: Record<Role, string> = {
  owner: "bg-amber-100 text-amber-800",
  manager: "bg-violet-100 text-violet-800",
  cashier: "bg-emerald-100 text-emerald-800",
  waiter: "bg-sky-100 text-sky-800",
  kitchen: "bg-orange-100 text-orange-800",
  delivery: "bg-rose-100 text-rose-800",
}