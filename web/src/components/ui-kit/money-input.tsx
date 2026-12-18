import type { ComponentProps } from "react"
import { Input } from "@/components/ui/input"

// "100000" -> "100,000", "1234.5" -> "1,234.5". Keeps digits and one dot, two decimals at most.
export function formatMoneyText(raw: string): string {
  const cleaned = raw.replace(/[^\d.]/g, "")
  const dot = cleaned.indexOf(".")
  let whole = dot === -1 ? cleaned : cleaned.slice(0, dot)
  const decimals = dot === -1 ? null : cleaned.slice(dot + 1).replace(/\./g, "").slice(0, 2)
  whole = whole.replace(/^0+(?=\d)/, "")
  if (whole === "" && decimals !== null) whole = "0"
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")
  return decimals === null ? grouped : `${grouped}.${decimals}`
}

type Props = Omit<ComponentProps<typeof Input>, "value" | "onChange" | "type"> & {
  value: string
  onValueChange: (value: string) => void
}

// A money box: commas come from the shared Input. This adds "no minus, two decimals".
export function MoneyInput({ value, onValueChange, ...rest }: Props) {
  return (
    <Input
      {...rest}
      inputMode="decimal"
      autoComplete="off"
      value={value}
      onChange={(e) => {
        const plain = e.target.value.replace(/-/g, "")
        const dot = plain.indexOf(".")
        onValueChange(dot === -1 ? plain : plain.slice(0, dot + 3))
      }}
    />
  )
}