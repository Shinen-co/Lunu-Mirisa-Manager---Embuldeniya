import { createContext, useContext, type ElementType, type ReactNode } from "react"
import {
  Dialog as UiDialog,
  DialogContent as UiDialogContent,
  DialogTitle as UiDialogTitle,
} from "@/components/ui/dialog"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { useIsPhone } from "@/lib/use-phone"
import { cn } from "@/lib/utils"

// Same names as the normal dialog, so a screen only changes its import line.
// Phones get a bottom sheet; larger screens get a centered window. Both scroll
// inside, and DialogFooter stays stuck to the bottom so Save is always visible.

const PhoneContext = createContext(false)

export function Dialog({
  open,
  onOpenChange,
  children,
}: {
  open: boolean
  onOpenChange?: (open: boolean) => void
  children: ReactNode
}) {
  const phone = useIsPhone()
  const Root = (phone ? Sheet : UiDialog) as ElementType
  return (
    <PhoneContext.Provider value={phone}>
      <Root open={open} onOpenChange={onOpenChange}>
        {children}
      </Root>
    </PhoneContext.Provider>
  )
}

// Keep only the caller's width classes; this shell controls height and scrolling
const widthOnly = (className?: string) =>
  (className ?? "")
    .split(/\s+/)
    .filter((c) => /(^|:)(max-w|w)-/.test(c))
    .join(" ")

export function DialogContent({
  className,
  children,
}: {
  className?: string
  children: ReactNode
}) {
  const phone = useContext(PhoneContext)
  if (phone) {
    return (
      <SheetContent
        side="bottom"
        aria-describedby={undefined}
        className="flex max-h-[92svh] flex-col gap-0 overflow-hidden rounded-t-3xl bg-white p-0"
      >
        <div className="mx-auto mt-3 h-1.5 w-10 shrink-0 rounded-full bg-neutral-300" />
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pt-3">
          {children}
        </div>
      </SheetContent>
    )
  }
  return (
    <UiDialogContent
      aria-describedby={undefined}
      className={cn("flex max-h-[90svh] flex-col gap-0 overflow-hidden p-0", widthOnly(className))}
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pt-6">{children}</div>
    </UiDialogContent>
  )
}

export function DialogHeader({ children }: { children: ReactNode }) {
  return <div className="mb-4 space-y-1 pr-8">{children}</div>
}

export function DialogTitle({
  className,
  children,
}: {
  className?: string
  children: ReactNode
}) {
  const phone = useContext(PhoneContext)
  const Title = (phone ? SheetTitle : UiDialogTitle) as ElementType
  return <Title className={cn("text-lg font-semibold leading-snug", className)}>{children}</Title>
}

export function DialogFooter({
  className,
  children,
}: {
  className?: string
  children: ReactNode
}) {
  return (
    <div
      className={cn(
        "sticky bottom-0 -mx-5 mt-5 flex flex-col-reverse gap-2 border-t border-black/5 bg-white px-5 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-3.5 sm:-mx-6 sm:flex-row sm:justify-end sm:px-6 sm:pb-4",
        className
      )}
    >
      {children}
    </div>
  )
}