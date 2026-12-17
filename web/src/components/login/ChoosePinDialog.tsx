import { useState, type FormEvent } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui-kit/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { changeMyPin, login, type ApiStaff, type Session } from "@/lib/api"
import { staffErrorText } from "@/lib/error-text"

type Person = Pick<ApiStaff, "id" | "name" | "role" | "pinLength">

// Two uses:
// - right after a waiter signs in with the starting PIN (session given): choose a new PIN
// - a manager changing their own PIN (no session): needs the current PIN first
export default function ChoosePinDialog({
  person,
  session,
  onDone,
  onClose,
}: {
  person: Person
  session?: Session
  onDone: () => void // the PIN was changed
  onClose: () => void // dismissed without changing
}) {
  const { t } = useTranslation()
  const first = !!session
  const len = person.pinLength
  const [current, setCurrent] = useState("")
  const [next, setNext] = useState("")
  const [again, setAgain] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  const digits = (v: string) => v.replace(/\D/g, "").slice(0, len)
  const ready =
    (first || current.length === len) &&
    next.length === len &&
    again.length === len &&
    !busy

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError("")
    if (next !== again) {
      setError(t("tm.pinMismatch"))
      return
    }
    setBusy(true)
    let token = session?.token
    if (!token) {
      const res = await login(person.id, current)
      if (!res.ok) {
        setBusy(false)
        if (res.error === "invalid") {
          setError(
            t("login.wrongPin") +
              (res.triesLeft != null ? " " + t("login.triesLeft", { n: res.triesLeft }) : "")
          )
        } else if (res.error === "locked") {
          setError(t("login.locked", { n: Math.max(1, Math.ceil(res.retryAfterSeconds / 60)) }))
        } else if (res.error === "too_many") {
          setError(t("login.tooMany", { n: Math.max(1, Math.ceil(res.retryAfterSeconds / 60)) }))
        } else {
          setError(t("login.serverError"))
        }
        return
      }
      token = res.session.token
    }
    try {
      await changeMyPin(token, next)
      if (first) onDone()
      else setDone(true)
    } catch (err) {
      setError(staffErrorText(t, err, person.role))
    }
    setBusy(false)
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} className="max-h-[90dvh] overflow-y-auto sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>
            {first ? t("tm.chooseTitle") : t("tm.changePinTitle", { name: person.name })}
          </DialogTitle>
        </DialogHeader>

        {done ? (
          <div className="space-y-4">
            <p className="text-sm font-medium text-emerald-700">{t("tm.pinChangedOk")}</p>
            <DialogFooter>
              <Button type="button" onClick={onDone}>
                {t("tm.close")}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            {first && <p className="text-sm text-neutral-600">{t("tm.chooseHint")}</p>}

            {!first && (
              <div className="space-y-2">
                <Label htmlFor="cp-current">{t("tm.currentPin")}</Label>
                <Input
                  id="cp-current"
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  autoFocus
                  maxLength={len}
                  value={current}
                  onChange={(e) => setCurrent(digits(e.target.value))}
                />
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="cp-new">{t("tm.newPinField")}</Label>
              <Input
                id="cp-new"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                autoFocus={first}
                maxLength={len}
                value={next}
                onChange={(e) => setNext(digits(e.target.value))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cp-again">{t("tm.repeatPin")}</Label>
              <Input
                id="cp-again"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={len}
                value={again}
                onChange={(e) => setAgain(digits(e.target.value))}
              />
            </div>

            {error && <p className="text-sm text-red-600">{error}</p>}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                {first ? t("tm.notNow") : t("staff.cancel")}
              </Button>
              <Button
                type="submit"
                disabled={!ready}
                className="bg-red-600 text-white hover:bg-red-700"
              >
                {t("staff.save")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}