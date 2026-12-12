import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Input } from "@/components/ui/input"
import type { StockUnit } from "@/lib/api"
import { INPUT_UNITS, initialQtyText, parseQty } from "@/lib/units"
import { cn } from "@/lib/utils"

// A quantity box with a kg/g (or l/ml) switch. Reports the exact base amount
// (grams, millilitres or pieces), or null when blank, and whether the text is valid.
export function QtyInput({
  id,
  unit,
  initialBase,
  onChange,
}: {
  id: string
  unit: StockUnit
  initialBase: number | null
  onChange: (base: number | null, valid: boolean) => void
}) {
  const { t } = useTranslation()
  const options = INPUT_UNITS[unit]
  const start = initialQtyText(initialBase, unit)
  const [choice, setChoice] = useState(start.choice)
  const [text, setText] = useState(start.text)
  const invalid = text !== "" && parseQty(text, options[choice].factor) === null

  function update(nextText: string, nextChoice: number) {
    setText(nextText)
    setChoice(nextChoice)
    const base =
      nextText === "" ? null : parseQty(nextText, options[nextChoice].factor)
    onChange(base, nextText === "" || base !== null)
  }

  return (
    <div className="space-y-1">
      <div className="flex gap-2">
        <Input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          value={text}
          aria-invalid={invalid}
          className={cn("min-w-0 flex-1", invalid && "border-red-400")}
          onChange={(e) => update(e.target.value.replace(/[^\d.]/g, ""), choice)}
        />
        {options.length > 1 ? (
          <div className="grid shrink-0 grid-cols-2 gap-1 rounded-full bg-neutral-100 p-1">
            {options.map((o, i) => (
              <button
                key={o.label}
                type="button"
                onClick={() => update(text, i)}
                className={cn(
                  "touch-manipulation select-none rounded-full px-3 py-1.5 text-sm font-semibold",
                  i === choice ? "bg-white shadow-sm" : "text-neutral-500"
                )}
              >
                {o.label}
              </button>
            ))}
          </div>
        ) : (
          <span className="flex items-center px-2 text-sm text-neutral-500">
            {options[0].label}
          </span>
        )}
      </div>
      {invalid && <p className="text-xs text-red-600">{t("stock.errors.bad_qty")}</p>}
    </div>
  )
}