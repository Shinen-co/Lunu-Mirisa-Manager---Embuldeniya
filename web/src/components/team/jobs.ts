import type { TFunction } from "i18next"
import type { Role } from "@/lib/roles"

// Real jobs in the restaurant (not login screens)
export const JOBS = [
  "manager",
  "chef",
  "waiter",
  "cashier",
  "kitchen_helper",
  "delivery_rider",
  "dishwasher",
  "cleaner",
] as const
export const DEFAULT_PIN = "0000"

// Jobs that log in to the app, and the login role each one uses
export const JOB_LOGIN: Partial<Record<string, Role>> = {
  manager: "manager",
  waiter: "waiter",

}

const ROLE_JOB: Partial<Record<Role, string>> = {
  manager: "manager",
  waiter: "waiter",

}

const JOB_STYLE: Record<string, string> = {
  manager: "bg-violet-100 text-violet-800",
  chef: "bg-orange-100 text-orange-800",
  waiter: "bg-sky-100 text-sky-800",
  cashier: "bg-emerald-100 text-emerald-800",
  kitchen_helper: "bg-amber-100 text-amber-800",
  delivery_rider: "bg-rose-100 text-rose-800",
  dishwasher: "bg-cyan-100 text-cyan-800",
  cleaner: "bg-lime-100 text-lime-800",
}

export const jobStyle = (key: string) => JOB_STYLE[key] ?? "bg-neutral-100 text-neutral-700"

// The job of a person: from their login role, or the job saved for pay-only people
export function jobOf(p: { role: Role | null; jobTitle: string | null }): string {
  if (p.role) return ROLE_JOB[p.role] ?? p.role
  return p.jobTitle?.trim() || "other"
}

export function jobLabel(t: TFunction, key: string): string {
  const preset = (JOBS as readonly string[]).includes(key) || key === "other"
  return preset ? t(`tm.jobs.${key}`) : key
}

export function jobOrder(key: string): number {
  const i = (JOBS as readonly string[]).indexOf(key)
  return i === -1 ? 100 : i
}

// Days until the next pay day (0 = today)
export function daysUntilPayDay(payDay: number, today: string): number {
  const [y, m, d] = today.split("-").map(Number)
  if (d <= payDay) return payDay - d
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return daysInMonth - d + payDay
}

export function tenureDays(joinedOn: string, today: string): number {
  const a = Date.parse(joinedOn + "T00:00:00Z")
  const b = Date.parse(today + "T00:00:00Z")
  return Math.max(0, Math.floor((b - a) / 86_400_000))
}