import { forwardRef, useLayoutEffect, useRef, type ComponentPropsWithoutRef } from "react"
import { Input as BaseInput } from "./base-input"

export type InputProps = ComponentPropsWithoutRef<"input">

// What the app keeps: digits, one dot and an optional leading minus. Never commas.
function plainNumber(typed: string): string {
  let s = typed.replace(/[^\d.-]/g, "")
  const negative = s.startsWith("-")
  s = s.replace(/-/g, "")
  const dot = s.indexOf(".")
  if (dot !== -1) s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, "")
  return (negative ? "-" : "") + s
}

// What the person sees: commas in the whole part, "1000000.5" -> "1,000,000.5"
function withCommas(plain: string): string {
  const negative = plain.startsWith("-")
  const body = negative ? plain.slice(1) : plain
  const dot = body.indexOf(".")
  const whole = dot === -1 ? body : body.slice(0, dot)
  const rest = dot === -1 ? "" : body.slice(dot)
  return (negative ? "-" : "") + whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + rest
}

// The project-wide Input. A text box in number mode (inputMode decimal or numeric) shows
// commas as you type and keeps the cursor in place. Every other box is untouched.
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { onChange, value, inputMode, type, ...rest },
  ref
) {
  const caret = useRef<{ el: HTMLInputElement; pos: number } | null>(null)

  useLayoutEffect(() => {
    const c = caret.current
    if (c) {
      c.el.setSelectionRange(c.pos, c.pos)
      caret.current = null
    }
  })

  const numberMode =
    (inputMode === "decimal" || inputMode === "numeric") &&
    (type === undefined || type === "text")

  if (!numberMode || typeof value !== "string") {
    return (
      <BaseInput
        {...rest}
        ref={ref}
        type={type}
        inputMode={inputMode}
        value={value}
        onChange={onChange}
      />
    )
  }

  return (
    <BaseInput
      {...rest}
      ref={ref}
      type="text"
      inputMode={inputMode}
      value={withCommas(plainNumber(value))}
      onChange={(e) => {
        const input = e.target
        const pos = input.selectionStart ?? input.value.length
        const wanted = input.value.slice(0, pos).replace(/[^\d.-]/g, "").length
        const plain = plainNumber(input.value)
        const shown = withCommas(plain)
        let at = 0
        let seen = 0
        while (at < shown.length && seen < wanted) {
          if (/[\d.-]/.test(shown[at])) seen++
          at++
        }
        caret.current = { el: input, pos: at }
        input.value = plain // the rest of the app gets the plain number
        onChange?.(e)
      }}
    />
  )
})