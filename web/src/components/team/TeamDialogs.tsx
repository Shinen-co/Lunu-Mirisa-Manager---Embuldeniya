import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui-kit/dialog"
import { Switch } from "@/components/ui-kit/page"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  ApiError,
  createAdvance,
  createTeamPerson,
  getPayHistory,
  getWork,
  payPerson,
  saveWork,
  updateTeamPerson,
  voidAdvance,
  voidPayment,
  type PayType,
  type PersonInput,
  type SalaryAdvance,
  type SalaryPerson,
  type TeamPerson,
} from "@/lib/api"
import { teamErrorText } from "@/lib/error-text"
import { Check, Printer } from "lucide-react"
import { jobLabel, jobOf } from "@/components/team/jobs"
import { printPayslips, type Payslip } from "@/components/team/payslip"
import { useAuth } from "@/lib/auth-context"
import { cn } from "@/lib/utils"
import {
  centsToText,
  dateLabel,
  displayPhone,
  lastDayOf,
  monthLabel,
  parseQty,
  parseRs,
  qtyText,
  rs,
  todayColombo,
} from "@/components/team/team-utils"

const BOX = "max-h-[90dvh] overflow-y-auto sm:max-w-md"

// After a successful change: refresh everything about the team, then close
function useDone(onClose: () => void) {
  const qc = useQueryClient()
  return async () => {
    await qc.invalidateQueries({ queryKey: ["team"] })
    onClose()
  }
}

export function Pills<T extends string>({
  options,
  value,
  onChange,
  disabled,
}: {
  options: { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
  disabled?: boolean
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          disabled={disabled}
          onClick={() => onChange(o.value)}
          className={cn(
            "touch-manipulation select-none rounded-full px-4 py-2 text-sm font-medium disabled:opacity-50",
            o.value === value
              ? "bg-red-600 text-white"
              : "bg-white text-neutral-700 ring-1 ring-black/10"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Line({
  label,
  value,
  strong,
  tone,
}: {
  label: string
  value: string
  strong?: boolean
  tone?: "bad"
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 text-sm",
        strong && "text-base font-semibold",
        tone === "bad" && "text-red-600"
      )}
    >
      <span className="text-neutral-600">{label}</span>
      <span>{value}</span>
    </div>
  )
}

// ---------- Add or edit a person ----------

export function PersonFormDialog({
  token,
  person,
  onClose,
}: {
  token: string
  person: TeamPerson | null // null = adding a pay-only person
  onClose: () => void
}) {
  const { t } = useTranslation()
  const done = useDone(onClose)
  const linked = person?.linked ?? false

  const [name, setName] = useState(person?.name ?? "")
  const [jobTitle, setJobTitle] = useState(person?.jobTitle ?? "")
  const [phone, setPhone] = useState(displayPhone(person?.phone ?? null))
  const [payType, setPayType] = useState<PayType>(person?.payType ?? "monthly")
  const [rate, setRate] = useState(person?.rateCents ? centsToText(person.rateCents) : "")
  const [startDate, setStartDate] = useState(person?.startDate ?? "")
  const [note, setNote] = useState(person?.note ?? "")
  const [active, setActive] = useState(person?.active ?? true)
  const [error, setError] = useState("")

  const save = useMutation({
    mutationFn: async (): Promise<unknown> => {
      const rateCents = rate.trim() === "" ? 0 : parseRs(rate)
      if (rateCents === null) throw new ApiError("bad_rate", 400)

      if (!person) {
        return createTeamPerson(token, {
          name: name.trim(),
          jobTitle: jobTitle.trim() || null,
          phone: phone.trim() || null,
          payType,
          rateCents,
          startDate: startDate || null,
          note: note.trim() || null,
        })
      }

      // Only what changed is sent
      const patch: PersonInput = {}
      if (!linked) {
        if (name.trim() !== person.name) patch.name = name.trim()
        if ((jobTitle.trim() || null) !== (person.jobTitle || null)) {
          patch.jobTitle = jobTitle.trim() || null
        }
        if (active !== person.active) patch.active = active
      }
      if (phone.trim() !== displayPhone(person.phone)) patch.phone = phone.trim() || null
      if (payType !== (person.payType ?? "monthly")) patch.payType = payType
      if (rateCents !== (person.rateCents ?? 0)) patch.rateCents = rateCents
      if ((startDate || null) !== (person.startDate || null)) {
        patch.startDate = startDate || null
      }
      if ((note.trim() || null) !== (person.note || null)) patch.note = note.trim() || null
      if (Object.keys(patch).length === 0) return { ok: true }
      return updateTeamPerson(token, person.id, patch)
    },
    onSuccess: done,
    onError: (err) => setError(teamErrorText(t, err)),
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    setError("")
    save.mutate()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} className={BOX}>
        <DialogHeader>
          <DialogTitle>{person ? t("team.editPerson") : t("team.newPerson")}</DialogTitle>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="team-name">{t("team.name")}</Label>
            <Input
              id="team-name"
              value={name}
              maxLength={40}
              disabled={linked}
              autoComplete="off"
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          {!linked && (
            <div className="space-y-2">
              <Label htmlFor="team-job">{t("team.jobTitle")}</Label>
              <Input
                id="team-job"
                value={jobTitle}
                maxLength={40}
                autoComplete="off"
                onChange={(e) => setJobTitle(e.target.value)}
              />
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="team-phone">{t("team.phone")}</Label>
            <Input
              id="team-phone"
              type="tel"
              inputMode="tel"
              value={phone}
              placeholder={t("team.phoneHint")}
              autoComplete="off"
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label>{t("team.payType")}</Label>
            <Pills<PayType>
              value={payType}
              onChange={setPayType}
              options={(["monthly", "daily", "hourly"] as PayType[]).map((p) => ({
                value: p,
                label: t(`team.payTypes.${p}`),
              }))}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="team-rate">{t(`team.rateLabel.${payType}`)}</Label>
            <Input
              id="team-rate"
              inputMode="decimal"
              value={rate}
              autoComplete="off"
              onChange={(e) => setRate(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="team-start">{t("team.startDate")}</Label>
            <Input
              id="team-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="team-note">{t("team.note")}</Label>
            <Input
              id="team-note"
              value={note}
              maxLength={200}
              autoComplete="off"
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          {person && !linked && (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-neutral-50 px-4 py-3">
              <span className="text-sm font-medium">{t("team.stillWorking")}</span>
              <Switch
                checked={active}
                label={t("team.stillWorking")}
                onChange={() => setActive((a) => !a)}
              />
            </div>
          )}

          {linked && (
            <div className="space-y-1 rounded-xl bg-neutral-50 px-4 py-3 text-sm text-neutral-600">
              <p>{t("team.accountsNote")}</p>
              <Link to="/settings/accounts" className="font-medium text-red-600">
                {t("team.openAccounts")}
              </Link>
            </div>
          )}

          {error && <p className="text-sm text-red-600">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("team.cancel")}
            </Button>
            <Button type="submit" disabled={save.isPending || (!linked && !name.trim())}>
              {person ? t("team.save") : t("team.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ---------- Give an advance ----------

export function AdvanceDialog({
  token,
  person,
  month,
  onClose,
}: {
  token: string
  person: SalaryPerson
  month: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const done = useDone(onClose)
  const [id] = useState(() => crypto.randomUUID()) // same id on a retry, so it saves once
  const [amount, setAmount] = useState("")
  const [givenOn, setGivenOn] = useState(todayColombo())
  const [forMonth, setForMonth] = useState(month)
  const [note, setNote] = useState("")
  const [error, setError] = useState("")

  const save = useMutation({
    mutationFn: () => {
      const amountCents = parseRs(amount)
      if (!amountCents) throw new ApiError("bad_amount", 400)
      return createAdvance(token, {
        id,
        employeeId: person.id,
        amountCents,
        givenOn,
        forMonth,
        note: note.trim() || undefined,
      })
    },
    onSuccess: done,
    onError: (err) => setError(teamErrorText(t, err)),
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    setError("")
    save.mutate()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} className={BOX}>
        <DialogHeader>
          <DialogTitle>{t("team.advanceTitle", { name: person.name })}</DialogTitle>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="adv-amount">{t("team.amount")}</Label>
            <Input
              id="adv-amount"
              inputMode="decimal"
              autoFocus
              value={amount}
              autoComplete="off"
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="adv-date">{t("team.givenOn")}</Label>
            <Input
              id="adv-date"
              type="date"
              max={todayColombo()}
              value={givenOn}
              onChange={(e) => setGivenOn(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="adv-month">{t("team.forMonth")}</Label>
            <Input
              id="adv-month"
              type="month"
              value={forMonth}
              onChange={(e) => setForMonth(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="adv-note">{t("team.note")}</Label>
            <Input
              id="adv-note"
              value={note}
              maxLength={200}
              autoComplete="off"
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("team.cancel")}
            </Button>
            <Button type="submit" disabled={save.isPending || !parseRs(amount)}>
              {t("team.advance")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ---------- Cancel an advance ----------

export function CancelAdvanceDialog({
  token,
  advance,
  name,
  onClose,
}: {
  token: string
  advance: SalaryAdvance
  name: string
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const done = useDone(onClose)
  const [error, setError] = useState("")

  const save = useMutation({
    mutationFn: () => voidAdvance(token, advance.id),
    onSuccess: done,
    onError: (err) => setError(teamErrorText(t, err)),
  })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} className={BOX}>
        <DialogHeader>
          <DialogTitle>{t("team.cancelAdvance")}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-neutral-600">
          {name} · {rs(advance.amountCents)} · {dateLabel(advance.givenOn, i18n.language)}
        </p>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("team.keep")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={save.isPending}
            onClick={() => {
              setError("")
              save.mutate()
            }}
          >
            {t("team.cancelAdvance")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ---------- Pay ----------

type AdjKind = "none" | "bonus" | "deduction"

export function PayDialog({
  token,
  person,
  month,
  period,
  onClose,
}: {
  token: string
  person: SalaryPerson
  month: string
  period?: { start: string; end: string } | null
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const { session } = useAuth()
  const qc = useQueryClient()
  const [id] = useState(() => crypto.randomUUID()) // same id on a retry, so it pays once
  const [kind, setKind] = useState<AdjKind>("none")
  const [amount, setAmount] = useState("")
  const [method, setMethod] = useState<"cash" | "bank" | "other">("cash")
  const [note, setNote] = useState("")
  const [error, setError] = useState("")
  const [blocked, setBlocked] = useState(false)
  const [done, setDone] = useState<{ netCents: number; adjustmentCents: number } | null>(null)

  const amt = kind === "none" ? 0 : amount.trim() === "" ? null : parseRs(amount)
  const adj = amt === null ? null : kind === "deduction" ? -amt : amt
  const net = adj === null ? null : person.earnedCents + adj - person.advancesCents
  const canPay =
    net !== null &&
    net >= 0 &&
    (kind === "none" || (amt ?? 0) > 0) &&
    person.earnedCents + (adj ?? 0) > 0

  const save = useMutation({
    mutationFn: () =>
      payPerson(token, {
        id,
        employeeId: person.id,
        month,
        adjustmentCents: adj ?? 0,
        method,
        note: note.trim() || undefined,
      }),
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: ["team"] })
      setDone({ netCents: res.netCents, adjustmentCents: adj ?? 0 })
    },
    onError: (err) => setError(teamErrorText(t, err)),
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    setError("")
    save.mutate()
  }

  function printSlip() {
    if (!done) return
    const tEn = i18n.getFixedT("en")
    const slip: Payslip = {
      no: id.slice(0, 8).toUpperCase(),
      name: person.name,
      job: jobLabel(tEn, jobOf(person)),
      phone: person.phone,
      joinedOn: person.joinedOn,
      payType: person.payType,
      rateCents: person.rateCents,
      workQtyX100: person.workQtyX100,
      monthLabel: monthLabel(month, "en-GB"),
      periodStart: period?.start ?? null,
      periodEnd: period?.end ?? null,
      paidOn: todayColombo(),
      method,
      earnedCents: person.earnedCents,
      adjustmentCents: done.adjustmentCents,
      advances: person.advances,
      advancesCents: person.advancesCents,
      netCents: done.netCents,
      note: note.trim() || null,
      paidBy: session.user.name,
    }
    setBlocked(!printPayslips([slip]))
  }

  if (done) {
    return (
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent aria-describedby={undefined} className={BOX}>
          <DialogHeader>
            <DialogTitle>{t("team.payTitle", { name: person.name })}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col items-center gap-3 py-4 text-center">
            <span className="grid size-14 place-items-center rounded-full bg-emerald-100 text-emerald-700">
              <Check className="size-7" />
            </span>
            <p className="font-medium">
              {t("tm.paidDone", { name: person.name, amount: rs(done.netCents) })}
            </p>
            {blocked && <p className="text-sm text-amber-700">{t("tm.popupBlocked")}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("tm.done")}
            </Button>
            <Button type="button" className="bg-red-600 text-white hover:bg-red-700" onClick={printSlip}>
              <Printer className="size-4" />
              {t("tm.printPayslip")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} className={BOX}>
        <DialogHeader>
          <DialogTitle>{t("team.payTitle", { name: person.name })}</DialogTitle>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-5">
          <div className="space-y-2.5 rounded-2xl bg-neutral-50 p-4">
            <Line label={t("team.earned")} value={rs(person.earnedCents)} />
            <Line
              label={t("team.advances")}
              value={person.advancesCents > 0 ? "- " + rs(person.advancesCents) : rs(0)}
            />
            {adj !== null && adj !== 0 && (
              <Line
                label={adj > 0 ? t("tm.bonus") : t("tm.deduction")}
                value={(adj > 0 ? "+ " : "- ") + rs(Math.abs(adj))}
              />
            )}
            <div className="border-t border-black/10 pt-2.5">
              <Line
                strong
                tone={net !== null && net < 0 ? "bad" : undefined}
                label={t("team.net")}
                value={net === null ? "-" : rs(net)}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Pills<AdjKind>
              value={kind}
              onChange={(k) => {
                setKind(k)
                setAmount("")
              }}
              options={[
                { value: "none", label: t("tm.normalSalary") },
                { value: "bonus", label: t("tm.bonus") },
                { value: "deduction", label: t("tm.deduction") },
              ]}
            />
            {kind !== "none" && (
              <div className="space-y-2 pt-1">
                <Label htmlFor="pay-adj">{t("tm.adjAmount")}</Label>
                <Input
                  id="pay-adj"
                  inputMode="decimal"
                  autoFocus
                  value={amount}
                  autoComplete="off"
                  onChange={(e) => setAmount(e.target.value)}
                />
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Label>{t("team.method")}</Label>
            <Pills
              value={method}
              onChange={setMethod}
              options={(["cash", "bank", "other"] as const).map((m) => ({
                value: m,
                label: t(`team.methods.${m}`),
              }))}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="pay-note">{kind === "none" ? t("team.note") : t("tm.adjReason")}</Label>
            <Input
              id="pay-note"
              value={note}
              maxLength={200}
              autoComplete="off"
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("team.cancel")}
            </Button>
            <Button
              type="submit"
              disabled={!canPay || save.isPending}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {t("team.confirmPay", { amount: net === null ? "" : rs(net) })}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
// ---------- Undo a payment ----------

export function VoidPaymentDialog({
  token,
  person,
  onClose,
}: {
  token: string
  person: SalaryPerson
  onClose: () => void
}) {
  const { t } = useTranslation()
  const done = useDone(onClose)
  const [reason, setReason] = useState("")
  const [error, setError] = useState("")

  const save = useMutation({
    mutationFn: () => voidPayment(token, person.payment!.id, reason.trim() || undefined),
    onSuccess: done,
    onError: (err) => setError(teamErrorText(t, err)),
  })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} className={BOX}>
        <DialogHeader>
          <DialogTitle>{t("team.voidTitle")}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-neutral-600">
          {person.name} · {person.payment ? rs(person.payment.netCents) : ""}
        </p>
        <p className="text-sm text-neutral-600">{t("team.voidText")}</p>
        <div className="space-y-2">
          <Label htmlFor="void-reason">{t("team.reason")}</Label>
          <Input
            id="void-reason"
            value={reason}
            maxLength={200}
            autoComplete="off"
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("team.keep")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={save.isPending || !person.payment}
            onClick={() => {
              setError("")
              save.mutate()
            }}
          >
            {t("team.undoPay")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ---------- Days or hours worked (daily and hourly people) ----------

export function WorkDialog({
  token,
  person,
  month,
  locked,
  onClose,
}: {
  token: string
  person: SalaryPerson
  month: string
  locked: boolean // the month is already paid
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const qc = useQueryClient()
  const daily = person.payType === "daily"
  const today = todayColombo()
  const last = lastDayOf(month)
  const maxDate = last < today ? last : today

  const [date, setDate] = useState(maxDate)
  const [dayQty, setDayQty] = useState(100)
  const [hours, setHours] = useState("")
  const [error, setError] = useState("")

  const log = useQuery({
    queryKey: ["team", "work", person.id, month],
    queryFn: () => getWork(token, person.id, month),
  })
  const entries = log.data ?? []
  const current = entries.find((e) => e.workedOn === date)
  const total = entries.reduce((sum, e) => sum + e.qtyX100, 0)

  const save = useMutation({
    mutationFn: (qtyX100: number) =>
      saveWork(token, { employeeId: person.id, workedOn: date, qtyX100 }),
    onSuccess: async () => {
      setError("")
      await qc.invalidateQueries({ queryKey: ["team"] })
    },
    onError: (err) => setError(teamErrorText(t, err)),
  })

  function saveDay() {
    setError("")
    if (daily) return save.mutate(dayQty)
    const qty = parseQty(hours)
    if (!qty) return setError(t("team.errors.bad_qty"))
    save.mutate(qty)
  }

  function pick(workedOn: string, qtyX100: number) {
    setDate(workedOn)
    if (daily) setDayQty(qtyX100 >= 100 ? 100 : 50)
    else setHours(qtyText(qtyX100))
  }

  const qtyLabel = (q: number) =>
    t(daily ? "team.daysCount" : "team.hoursCount", { n: qtyText(q) })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} className={BOX}>
        <DialogHeader>
          <DialogTitle>{t("team.workTitle", { name: person.name })}</DialogTitle>
          <p className="text-sm text-neutral-500">{monthLabel(month, i18n.language)}</p>
        </DialogHeader>

        {locked && <p className="text-sm text-amber-700">{t("team.monthLocked")}</p>}

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="work-date">{t("team.workDate")}</Label>
            <Input
              id="work-date"
              type="date"
              min={`${month}-01`}
              max={maxDate}
              value={date}
              disabled={locked}
              onChange={(e) => {
                setDate(e.target.value)
                setError("")
              }}
            />
          </div>

          {daily ? (
            <Pills
              disabled={locked}
              value={String(dayQty)}
              onChange={(v) => setDayQty(Number(v))}
              options={[
                { value: "100", label: t("team.fullDay") },
                { value: "50", label: t("team.halfDay") },
              ]}
            />
          ) : (
            <div className="space-y-2">
              <Label htmlFor="work-hours">{t("team.workHours")}</Label>
              <Input
                id="work-hours"
                inputMode="decimal"
                value={hours}
                disabled={locked}
                autoComplete="off"
                onChange={(e) => setHours(e.target.value)}
              />
            </div>
          )}

          {error && <p className="text-sm text-red-600">{error}</p>}

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={locked || save.isPending || !date}
              onClick={saveDay}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {t("team.save")}
            </Button>
            {current && (
              <Button
                type="button"
                variant="outline"
                disabled={locked || save.isPending}
                onClick={() => save.mutate(0)}
              >
                {t("team.clearDay")}
              </Button>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <Line
            strong
            label={t(daily ? "team.days" : "team.hours")}
            value={qtyText(total)}
          />
          {entries.length === 0 ? (
            <p className="text-sm text-neutral-500">{t("team.noWork")}</p>
          ) : (
            <ul className="divide-y divide-black/5 rounded-xl bg-neutral-50">
              {entries.map((e) => (
                <li key={e.workedOn}>
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => pick(e.workedOn, e.qtyX100)}
                    className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm disabled:opacity-60"
                  >
                    <span>{dateLabel(e.workedOn, i18n.language)}</span>
                    <span className="font-medium">{qtyLabel(e.qtyX100)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("team.cancel")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ---------- Payment history ----------

export function HistoryDialog({
  token,
  person,
  onClose,
}: {
  token: string
  person: SalaryPerson
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const history = useQuery({
    queryKey: ["team", "history", person.id],
    queryFn: () => getPayHistory(token, person.id),
  })
  const rows = history.data ?? []

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} className={BOX}>
        <DialogHeader>
          <DialogTitle>
            {t("team.history")}: {person.name}
          </DialogTitle>
        </DialogHeader>

        {history.isPending && <p className="text-neutral-500">…</p>}
        {history.isError && <p className="text-sm text-red-600">{teamErrorText(t, history.error)}</p>}
        {history.isSuccess && rows.length === 0 && (
          <p className="text-sm text-neutral-500">{t("team.noHistory")}</p>
        )}

        <ul className="space-y-2">
          {rows.map((p) => (
            <li
              key={p.id}
              className={cn(
                "rounded-xl bg-neutral-50 px-4 py-3 text-sm",
                p.status === "void" && "opacity-60"
              )}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold">{monthLabel(p.month, i18n.language)}</span>
                <span className={cn("font-semibold", p.status === "void" && "line-through")}>
                  {rs(p.netCents)}
                </span>
              </div>
              <div className="mt-0.5 text-xs text-neutral-500">
                {t("team.paidOn", { date: dateLabel(p.paidOn, i18n.language) })} ·{" "}
                {t(`team.methods.${p.method}`)} · {p.createdByName}
              </div>
              {p.status === "void" && (
                <div className="mt-1 text-xs font-medium text-red-600">
                  {t("team.cancelled")}
                  {p.voidReason ? `: ${p.voidReason}` : ""}
                </div>
              )}
            </li>
          ))}
        </ul>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("team.cancel")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}