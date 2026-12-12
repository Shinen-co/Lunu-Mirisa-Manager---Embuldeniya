import type { StockUnit } from "@/lib/api"

// Units a person can type for each base unit (the base unit is what is stored)
export const INPUT_UNITS: Record<StockUnit, { label: string; factor: number }[]> = {
  g: [
    { label: "kg", factor: 1000 },
    { label: "g", factor: 1 },
  ],
  ml: [
    { label: "l", factor: 1000 },
    { label: "ml", factor: 1 },
  ],
  pcs: [{ label: "pcs", factor: 1 }],
}

// 50000 g -> "50 kg", 1234 g -> "1.234 kg", 850 g -> "850 g". Exact, no rounding.
export function formatQty(qty: number, unit: StockUnit): string {
  const sign = qty < 0 ? "-" : ""
  const abs = Math.abs(qty)
  if (unit === "pcs") return `${sign}${abs.toLocaleString("en-US")} pcs`
  const big = unit === "g" ? "kg" : "l"
  if (abs >= 1000) {
    const whole = Math.floor(abs / 1000)
    const rest = abs % 1000
    const decimals = String(rest).padStart(3, "0").replace(/0+$/, "")
    return `${sign}${whole.toLocaleString("en-US")}${decimals ? "." + decimals : ""} ${big}`
  }
  return `${sign}${abs} ${unit}`
}

// "+10 kg" / "-250 g" for changes
export function formatDelta(qty: number, unit: StockUnit): string {
  return (qty > 0 ? "+" : "") + formatQty(qty, unit)
}

// "2.5" typed in kg (factor 1000) -> 2500. Exact string maths; null if it is not valid.
export function parseQty(text: string, factor: number): number | null {
  const clean = text.trim().replace(/,/g, "")
  if (!/^\d+(\.\d+)?$/.test(clean)) return null
  const [intPart, frac = ""] = clean.split(".")
  const decimals = factor === 1000 ? 3 : 0
  if (frac.length > decimals) return null
  const value =
    Number(intPart) * factor + (decimals ? Number(frac.padEnd(decimals, "0")) : 0)
  return Number.isSafeInteger(value) && value <= 100_000_000 ? value : null
}

// Which unit and text to show when editing an existing quantity
export function initialQtyText(
  base: number | null,
  unit: StockUnit
): { choice: number; text: string } {
  if (base === null || base === 0) return { choice: 0, text: "" }
  if (unit === "pcs") return { choice: 0, text: String(base) }
  if (base >= 1000) {
    const whole = Math.floor(base / 1000)
    const rest = base % 1000
    const decimals = String(rest).padStart(3, "0").replace(/0+$/, "")
    return { choice: 0, text: decimals ? `${whole}.${decimals}` : String(whole) }
  }
  return { choice: 1, text: String(base) }
}

// "Rs 140.00 / kg": for display only. The books keep exact cents.
export function avgCostText(valueCents: number, qty: number, unit: StockUnit): string {
  if (qty <= 0) return "-"
  const perBase = valueCents / qty
  const per = unit === "pcs" ? perBase : perBase * 1000
  const label = unit === "g" ? "kg" : unit === "ml" ? "l" : "pc"
  return `Rs ${(per / 100).toLocaleString("en-LK", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} / ${label}`
}