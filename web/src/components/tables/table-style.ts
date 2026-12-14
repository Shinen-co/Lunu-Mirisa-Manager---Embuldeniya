import type { DiningTable, Floor, TableState } from "@/lib/api"

// The ONE place that decides how a table looks on the map.
// free = white marble, occupied = red, reserved = yellow. "bill" reuses red with an amber glow.
export const tableIcon: Record<TableState, string> = {
  free: "table-free.webp",
  occupied: "table-occupied.webp",
  bill: "table-occupied.webp",
  reserved: "table-reserved.webp",
}

// Text colour on top of each picture
export const tableText: Record<TableState, string> = {
  free: "#2b1d0e",
  occupied: "#ffffff",
  bill: "#ffffff",
  reserved: "#2b1d0e",
}

// The cropped pictures are 1104 x 1012
export const TABLE_RATIO = 1104 / 1012

// Table width as % of the floor picture (chairs included). More seats = bigger.
// 2 seats ~9.5%, 4 seats ~11%, 6 seats ~12.5%
// Every table is the same size, whatever the seat count. Change this one number to resize all.
export const TABLE_SIZE_PCT = 12

export function tableSizePct(_table: Pick<DiningTable, "seats" | "shape">): number {
  return TABLE_SIZE_PCT
}

// The fast WebP of a floor picture, plus its tiny blurry preview
export function floorPictures(floor: Pick<Floor, "backgroundFile">) {
  const raw = floor.backgroundFile ?? "floor-plan.webp"
  const file = raw === "floor-plan.png" ? "floor-plan.webp" : raw
  return { file, tiny: file.replace(/\.\w+$/, "-tiny.webp") }
}

// The small coloured dot used in the list view
export const stateDot: Record<TableState, string> = {
  free: "bg-neutral-300",
  occupied: "bg-red-500",
  bill: "bg-orange-500",
  reserved: "bg-yellow-400",
}