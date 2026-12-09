import { useCallback, useEffect, useState } from "react"
import { motion, useAnimationControls } from "framer-motion"
import { Delete } from "lucide-react"
import { Button } from "@/components/ui/button"
import { playKey } from "@/lib/sound"

type Props = {
  length?: number
  disabled?: boolean
  shakeKey?: number
  onComplete: (pin: string) => void
}

export default function PinPad({
  length = 4,
  disabled = false,
  shakeKey = 0,
  onComplete,
}: Props) {
  const [pin, setPin] = useState("")
  const controls = useAnimationControls()

  useEffect(() => {
    if (shakeKey > 0) {
      controls.start({
        x: [0, -12, 12, -8, 8, 0],
        transition: { duration: 0.4 },
      })
    }
  }, [shakeKey, controls])

  const press = useCallback(
    (d: string) => {
      if (disabled || pin.length >= length) return
      playKey()
      const next = pin + d
      setPin(next)
      if (next.length === length) {
        setTimeout(() => {
          onComplete(next)
          setPin("")
        }, 150)
      }
    },
    [disabled, pin, length, onComplete]
  )

  const back = useCallback(() => {
    if (disabled) return
    playKey()
    setPin((p) => p.slice(0, -1))
  }, [disabled])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key)
      else if (e.key === "Backspace") back()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [press, back])

  return (
    <div className="w-full max-w-xs space-y-5 sm:max-w-sm sm:space-y-6">
      <motion.div animate={controls} className="flex justify-center gap-4">
        {Array.from({ length }).map((_, i) => (
          <span
            key={i}
            className={
              "size-4 rounded-full border-2 transition-colors " +
              (i < pin.length
                ? "border-red-600 bg-red-600"
                : "border-neutral-300")
            }
          />
        ))}
      </motion.div>

      <div className="grid grid-cols-3 gap-3">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <Button
            key={d}
            type="button"
            variant="outline"
            disabled={disabled}
            className="h-14 touch-manipulation select-none text-2xl sm:h-16 md:h-[4.5rem]"
            onClick={() => press(d)}
          >
            {d}
          </Button>
        ))}
        <span />
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          className="h-14 touch-manipulation select-none text-2xl sm:h-16 md:h-[4.5rem]"
          onClick={() => press("0")}
        >
          0
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={disabled}
          className="h-14 touch-manipulation select-none sm:h-16 md:h-[4.5rem]"
          onClick={back}
        >
          <Delete className="size-6" />
        </Button>
      </div>
    </div>
  )
}