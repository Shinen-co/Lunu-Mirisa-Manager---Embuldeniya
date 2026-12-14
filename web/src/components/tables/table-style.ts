import type { TableState } from "@/lib/api"

// The ONE place that decides how a table looks on the map.
// free = white, occupied = red, reserved = yellow. "bill" reuses the red icon with an amber ring.
export const tableIcon: Record<TableState, string> = {
  free: "table-free.webp",
  occupied: "table-occupied.webp",
  bill: "table-occupied.webp",
  reserved: "table-reserved.webp",
}

// Text colour on top of each picture
export const tableText: Record<TableState, string> = {
  free: "text-neutral-900",
  occupied: "text-white",
  bill: "text-white",
  reserved: "text-neutral-900",
}

export function tableLook(state: TableState, selected: boolean): string {
  const fill = {
    free: "bg-white/95 text-neutral-900",
    occupied: "bg-red-500 text-white",
    bill: "bg-amber-400 text-neutral-900",
    reserved: "bg-yellow-400 text-neutral-900",
  }[state]
  return `${fill} ${selected ? "ring-4 ring-red-500" : "ring-2 ring-white/80"} shadow-lg`
}

// The small coloured dot used in the list view
export const stateDot: Record<TableState, string> = {
  free: "bg-neutral-300",
  occupied: "bg-red-500",
  bill: "bg-orange-500",
  reserved: "bg-yellow-400",
}