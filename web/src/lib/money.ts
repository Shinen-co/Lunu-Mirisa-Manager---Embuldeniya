// Prices are stored in cents (LKR x 100) and shown as rupees
export function formatRs(cents: number): string {
  return (
    "Rs " +
    (cents / 100).toLocaleString("en-LK", {
      minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    })
  )
}

// "1450" or "1450.50" -> cents, or null when it isn't a valid price
export function rupeesToCents(text: string): number | null {
  const clean = text.replace(/,/g, "").trim()
  if (clean === "") return null
  const n = Number(clean)
  if (!Number.isFinite(n) || n < 0) return null
  return Math.round(n * 100)
}






// "7000" or "7000.50" -> 700050 cents. Exact string maths, no floating point.
export function parseMoney(text: string): number | null {
  const clean = text.trim().replace(/,/g, "")
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null
  const [intPart, frac = ""] = clean.split(".")
  const cents = Number(intPart) * 100 + Number(frac.padEnd(2, "0"))
  return Number.isSafeInteger(cents) && cents <= 10_000_000_000 ? cents : null
}

// "-Rs 1,400" / "+Rs 250" for changes
export function formatRsSigned(cents: number): string {
  return (cents > 0 ? "+" : cents < 0 ? "-" : "") + formatRs(Math.abs(cents))
}