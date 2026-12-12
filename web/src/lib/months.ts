export const LOCALE: Record<string, string> = {
  en: "en-GB",
  si: "si-LK",
  ta: "ta-LK",
}

// This month in Sri Lanka, as YYYY-MM
export const colomboMonth = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Colombo" }).slice(0, 7)

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`
}

export function monthLabel(month: string, locale: string): string {
  const [y, m] = month.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  })
}