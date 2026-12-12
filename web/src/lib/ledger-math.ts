import type { StockUnit } from "@/lib/api"

// Mirrors the server's SQL exactly: a proportional share of the money, rounded to the
// nearest cent (half up), using whole numbers only.
function share(value: number, part: number, whole: number): number {
  return Number(
    (BigInt(value) * BigInt(part) * 2n + BigInt(whole)) / (2n * BigInt(whole))
  )
}


export function costFromUnitPrice(
  priceCents: number,
  qtyBase: number,
  unit: StockUnit
): number {
  if (unit === "pcs") return priceCents * qtyBase
  return share(priceCents, qtyBase, 1000)
}

// How the stock's value changes when a count differs from what the system expects
export function countValueDelta(
  expectedQty: number,
  expectedValue: number,
  countedQty: number,
  costOfNewStockCents: number
): number {
  if (countedQty < expectedQty) {
    // Everything left goes with the last unit, so no cent is ever stranded
    return -(countedQty === 0
      ? expectedValue
      : share(expectedValue, expectedQty - countedQty, expectedQty))
  }
  if (countedQty > expectedQty) {
    return expectedQty > 0
      ? share(expectedValue, countedQty - expectedQty, expectedQty)
      : costOfNewStockCents
  }
  return 0
}