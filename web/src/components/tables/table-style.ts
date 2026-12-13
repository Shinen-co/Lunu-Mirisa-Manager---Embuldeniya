import type { TableState } from "@/lib/api"

// The ONE place that decides how a table looks on the map.
// The real occupied colours and free-table icons get plugged in here later.
export function tableLook(state: TableState, selected: boolean): string {
  const fill = {
    free: "bg-white/95 text-neutral-900",
    occupied: "bg-red-500 text-white",
    bill: "bg-amber-400 text-neutral-900",
    reserved: "bg-sky-500 text-white",
  }[state]
  return `${fill} ${selected ? "ring-4 ring-red-500" : "ring-2 ring-white/80"} shadow-lg`
}

// The small coloured dot used in the list view
export const stateDot: Record<TableState, string> = {
  free: "bg-emerald-500",
  occupied: "bg-red-500",
  bill: "bg-amber-400",
  reserved: "bg-sky-500",
}