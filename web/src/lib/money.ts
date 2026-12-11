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