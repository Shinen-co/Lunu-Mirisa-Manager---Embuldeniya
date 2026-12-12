import type { RecipeIngredient, RecipeLine } from "@/lib/api"

export function linesFor(
  lines: RecipeLine[],
  itemId: string,
  portionId: string | null
): RecipeLine[] {
  return lines.filter((l) => l.itemId === itemId && l.portionId === portionId)
}

// Cost of one portion in cents (for showing only). `unknown` counts ingredients with no price yet.
export function portionCost(
  lines: { stockItemId: string; qty: number }[],
  ingredients: Map<string, RecipeIngredient>
): { cents: number; unknown: number } {
  let cents = 0
  let unknown = 0
  for (const l of lines) {
    const per = ingredients.get(l.stockItemId)?.costPerBase
    if (per === null || per === undefined) unknown += 1
    else cents += Math.round(per * l.qty)
  }
  return { cents, unknown }
}

// How many portions the stock on hand can make, and which ingredient is short.
// null = no recipe yet.
export function portionsPossible(
  lines: { stockItemId: string; qty: number }[],
  ingredients: Map<string, RecipeIngredient>
): { count: number; short: string[] } | null {
  if (lines.length === 0) return null
  let count = Infinity
  const short: string[] = []
  for (const l of lines) {
    const have = ingredients.get(l.stockItemId)?.qty ?? 0
    const n = Math.floor(have / l.qty)
    if (n < count) count = n
    if (n === 0) short.push(ingredients.get(l.stockItemId)?.name ?? "?")
  }
  return { count, short }
}

export function marginPct(priceCents: number, costCents: number): number {
  return priceCents > 0 ? Math.round(((priceCents - costCents) / priceCents) * 100) : 0
}