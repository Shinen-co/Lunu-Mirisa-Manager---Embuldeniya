import { useRef, useState, type FormEvent, type ReactNode } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Archive, ArchiveRestore, Banknote, CalendarDays, KeyRound, Pencil, Phone, Plus, Printer, Undo2, X } from "lucide-react"
import { useTranslation } from "react-i18next"
import { printPayslips, type Payslip } from "@/components/team/payslip"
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
import { formatMoneyText } from "@/components/ui-kit/money-input"
import { Line, Pills } from "@/components/team/TeamDialogs"
import {
  JOBS,
  JOB_LOGIN,
  jobLabel,
  jobOf,
  jobStyle,
  tenureDays,
  DEFAULT_PIN,
} from "@/components/team/jobs"
import {
  centsToText,
  dateLabel,
  displayPhone,
  monthLabel,
  parseQty,
  parseRs,
  qtyText,
  rs,
  todayColombo,
} from "@/components/team/team-utils"
import {
  ApiError,
  createStaff,
  createTeamPerson,
  getPersonProfile,
  getWorkLog,
  resetStaffPin,
  saveTeamSettings,
  saveWork,
  setStaffActive,
  updateStaff,
  updateTeamPerson,
  type PayType,
  type PersonInput,
  type SalaryAdvance,
  type SalaryPerson,
  type TeamPerson,
  type TeamSettings,
} from "@/lib/api"
import { staffErrorText, teamErrorText } from "@/lib/error-text"
import { canManageRole, pinLengthFor, type Role } from "@/lib/roles"
import { cn } from "@/lib/utils"

const BOX = "max-h-[90dvh] overflow-y-auto sm:max-w-md"
const WIDE = "max-h-[92dvh] overflow-y-auto sm:max-w-lg"

function useRefresh() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: ["team"] })
}

function fullDate(date: string, locale: string): string {
  return new Date(date + "T00:00:00Z").toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  })
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">{title}</h3>
      {children}
    </section>
  )
}

// ---------- Add or edit a team member ----------

export function MemberDialog({
  token,
  actorRole,
  person,
  onClose,
  onResetPin,
}: {
  token: string
  actorRole: Role
  person: TeamPerson | null // null = adding a new member
  onClose: () => void
  onResetPin?: () => void
}) {
  const { t } = useTranslation()
  const refresh = useRefresh()
  const stage = useRef<"account" | "pay">("pay")
  const linked = person?.linked ?? false

  // Adding: every job this person may create. Editing a pay-only person: jobs without a login.
  const jobChoices = JOBS.filter((j) => {
    const r = JOB_LOGIN[j]
    return person ? !r : !r || canManageRole(actorRole, r)
  })

  const initialJob = person ? jobOf(person) : "waiter"
  const preset = (JOBS as readonly string[]).includes(initialJob)
  const [job, setJob] = useState<string>(preset ? initialJob : "custom")
  const [customJob, setCustomJob] = useState(preset || initialJob === "other" ? "" : initialJob)
  const [name, setName] = useState(person?.name ?? "")
  const [phone, setPhone] = useState(displayPhone(person?.phone ?? null))
  const [payType, setPayType] = useState<PayType>(person?.payType ?? "monthly")
  const [rate, setRate] = useState(person?.rateCents ? centsToText(person.rateCents) : "")
  const [startDate, setStartDate] = useState(person?.startDate ?? "")
  const [note, setNote] = useState(person?.note ?? "")
  const [pin, setPin] = useState("")
  const [confirmArchive, setConfirmArchive] = useState(false)
  const [error, setError] = useState("")

  const loginRole: Role | null = person
    ? linked
      ? person.role
      : null
    : (JOB_LOGIN[job] ?? null)
  const pinLen = pinLengthFor(loginRole ?? "waiter")
  const title = job === "custom" ? customJob.trim() : job

  const save = useMutation({
    mutationFn: async () => {
      const rateCents = rate.trim() === "" ? 0 : parseRs(rate)
      if (rateCents === null) throw new ApiError("bad_rate", 400)

      if (!person) {
        if (loginRole) {
          // A person who logs in: the account (with PIN) first, then the pay details
          stage.current = "account"
          const acc = await createStaff(token, {
            name: name.trim(),
            role: loginRole,
            pin: loginRole === "waiter" ? DEFAULT_PIN : pin,
          })
          stage.current = "pay"
          await updateTeamPerson(token, `staff:${acc.id}`, {
            phone: phone.trim() || null,
            payType,
            rateCents,
            startDate: startDate || null,
            note: note.trim() || null,
          })
          return
        }
        stage.current = "pay"
        await createTeamPerson(token, {
          name: name.trim(),
          jobTitle: title || null,
          phone: phone.trim() || null,
          payType,
          rateCents,
          startDate: startDate || null,
          note: note.trim() || null,
        })
        return
      }

      if (person.linked && person.staffId) {
        stage.current = "account"
        if (name.trim() !== person.name) {
          await updateStaff(token, person.staffId, { name: name.trim() })
        }
      }

      stage.current = "pay"
      const patch: PersonInput = {}
      if (!person.linked) {
        if (name.trim() !== person.name) patch.name = name.trim()
        if ((title || null) !== (person.jobTitle || null)) patch.jobTitle = title || null
      }
      if (phone.trim() !== displayPhone(person.phone)) patch.phone = phone.trim() || null
      if (payType !== (person.payType ?? "monthly")) patch.payType = payType
      if (rateCents !== (person.rateCents ?? 0)) patch.rateCents = rateCents
      if ((startDate || null) !== (person.startDate || null)) patch.startDate = startDate || null
      if ((note.trim() || null) !== (person.note || null)) patch.note = note.trim() || null
      if (Object.keys(patch).length > 0) await updateTeamPerson(token, person.id, patch)
    },
    onSuccess: async () => {
      await refresh()
      onClose()
    },
    onError: (err) => {
      setError(
        stage.current === "account"
          ? staffErrorText(t, err, loginRole ?? undefined)
          : teamErrorText(t, err)
      )
      void refresh()
    },
  })

  // "Not working here" (archive) and "Restore to team". History is never deleted.
  const setWorking = useMutation({
    mutationFn: async (working: boolean) => {
      if (!person) return
      if (person.linked && person.staffId) {
        stage.current = "account"
        await setStaffActive(token, person.staffId, working)
      } else {
        stage.current = "pay"
        await updateTeamPerson(token, person.id, { active: working })
      }
    },
    onSuccess: async () => {
      await refresh()
      onClose()
    },
    onError: (err) => {
      setConfirmArchive(false)
      setError(
        stage.current === "account"
          ? staffErrorText(t, err, loginRole ?? undefined)
          : teamErrorText(t, err)
      )
      void refresh()
    },
  })

    // A new member needs a name, a job, a phone number and a pay amount.
  // The button only needs the phone filled in. The number is checked when Add is pressed.
  const phoneFilled = phone.trim().length > 0
  const phoneLooksRight = /^\d{9,15}$/.test(phone.replace(/[\s\-()+]/g, ""))
  const parsedRate = rate.trim() === "" ? null : parseRs(rate)
  const payOk = parsedRate !== null && parsedRate > 0
  const jobOk = job !== "custom" || linked || customJob.trim().length > 0
  const busy = save.isPending || setWorking.isPending
  const canSave =
    name.trim().length > 0 &&
    jobOk &&
    (person !== null ||
      (phoneFilled && payOk && (loginRole !== "manager" || pin.length === pinLen))) &&
    !busy
  const star = person ? null : <span className="text-red-600"> *</span>

  function submit(e: FormEvent) {
    e.preventDefault()
    setError("")
    if (phoneFilled && !phoneLooksRight) {
      setError(t("tm.checkPhone", { defaultValue: "Check the phone number" }))
      return
    }
    save.mutate()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} className={BOX}>
        <DialogHeader>
          <DialogTitle>{person ? t("tm.editMember") : t("tm.newMember")}</DialogTitle>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="mem-name">
              {t("team.name")}
              {star}
            </Label>
            <Input
              id="mem-name"
              value={name}
              maxLength={40}
              autoComplete="off"
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label>
              {t("tm.job")}
              {star}
            </Label>
            {linked && person ? (
              <span
                className={cn(
                  "inline-block rounded-full px-3 py-1.5 text-sm font-semibold",
                  jobStyle(jobOf(person))
                )}
              >
                {jobLabel(t, jobOf(person))}
              </span>
            ) : (
              <Pills<string>
                value={job}
                onChange={setJob}
                options={[
                  ...jobChoices.map((j) => ({ value: j as string, label: jobLabel(t, j) })),
                  { value: "custom", label: t("tm.jobs.other") },
                ]}
              />
            )}
            {job === "custom" && !linked && (
              <Input
                value={customJob}
                maxLength={40}
                placeholder={t("tm.customJob")}
                autoComplete="off"
                onChange={(e) => setCustomJob(e.target.value)}
              />
            )}
            <p className="text-xs text-neutral-500">
              {loginRole === "waiter"
                ? t("tm.loginWaiter")
                : loginRole
                  ? t("tm.loginYes")
                  : t("tm.loginNo")}
            </p>
          </div>

          {!person && loginRole === "manager" && (
            <div className="space-y-2 rounded-xl bg-neutral-50 p-3">
              <Label htmlFor="mem-pin">
                {t("tm.pinLabel", { n: pinLen })}
                {star}
              </Label>
              <Input
                id="mem-pin"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={pinLen}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              />
              <p className="text-xs text-neutral-500">{t("tm.pinHint")}</p>
            </div>
          )}

          {person && linked && person.canManage && onResetPin && (
            <div className="space-y-1.5">
              <Button type="button" variant="outline" className="h-10 rounded-full" onClick={onResetPin}>
                <KeyRound className="size-4" />
                {t("tm.resetPin")}
              </Button>
              {person.pinIsDefault ? (
                <p className="text-xs text-amber-700">{t("tm.pinStillDefault")}</p>
              ) : person.pinChangedAt ? (
                <p className="text-xs text-neutral-500">
                  {t("tm.pinChangedOn", {
                    date: new Date(person.pinChangedAt).toLocaleDateString(undefined, {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    }),
                  })}
                </p>
              ) : null}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="mem-phone">
                {t("team.phone")}
                {star}
              </Label>
              <Input
                id="mem-phone"
                type="tel"
                inputMode="tel"
                value={phone}
                placeholder={t("team.phoneHint")}
                autoComplete="off"
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="mem-start">{t("team.startDate")}</Label>
              <Input
                id="mem-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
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
            <Label htmlFor="mem-rate">
              {t(`team.rateLabel.${payType}`)}
              {star}
            </Label>
            <Input
              id="mem-rate"
              inputMode="decimal"
              value={formatMoneyText(rate)}
              autoComplete="off"
              onChange={(e) => setRate(formatMoneyText(e.target.value))}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="mem-note">{t("team.note")}</Label>
            <Input
              id="mem-note"
              value={note}
              maxLength={200}
              autoComplete="off"
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          {person && !person.isSelf && (
            <div className="space-y-3 rounded-xl bg-neutral-50 px-4 py-3">
              {!person.active ? (
                <Button
                  type="button"
                  variant="outline"
                  className="h-10 rounded-full"
                  disabled={busy}
                  onClick={() => {
                    setError("")
                    setWorking.mutate(true)
                  }}
                >
                  <ArchiveRestore className="size-4" />
                  {t("tm.restore", { defaultValue: "Restore to team" })}
                </Button>
              ) : confirmArchive ? (
                <div className="space-y-3">
                  <p className="text-sm text-neutral-700">
                    {linked
                      ? t("tm.archiveWarnLogin", {
                          defaultValue:
                            "They will not be able to log in and will leave the salaries list. Their payment history is kept. You can restore them from Archived.",
                        })
                      : t("tm.archiveWarn", {
                          defaultValue:
                            "They will leave the salaries list. Their payment history is kept. You can restore them from Archived.",
                        })}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      disabled={busy}
                      className="h-10 rounded-full bg-red-600 text-white hover:bg-red-700"
                      onClick={() => {
                        setError("")
                        setWorking.mutate(false)
                      }}
                    >
                      {t("tm.archiveYes", { defaultValue: "Yes, move to Archived" })}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-10 rounded-full"
                      onClick={() => setConfirmArchive(false)}
                    >
                      {t("team.cancel")}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  className="h-10 rounded-full"
                  onClick={() => setConfirmArchive(true)}
                >
                  <Archive className="size-4" />
                  {t("tm.notWorking", { defaultValue: "Not working here" })}
                </Button>
              )}
            </div>
          )}

          {error && <p className="text-sm text-red-600">{error}</p>}

          {!person && !canSave && !save.isPending && (
            <p className="text-xs text-neutral-500">
              {t("tm.fillAll", {
                defaultValue: "Fill in the name, job, phone number and pay to add.",
              })}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("team.cancel")}
            </Button>
            <Button
              type="submit"
              disabled={!canSave}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {person ? t("team.save") : t("team.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ---------- Reset a login PIN ----------

export function PinDialog({
  token,
  person,
  onClose,
}: {
  token: string
  person: TeamPerson
  onClose: () => void
}) {
  const { t } = useTranslation()
  const role: Role = person.role ?? "waiter"
  const pinLen = pinLengthFor(role)
  const [pin, setPin] = useState("")
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState("")

  const save = useMutation({
    mutationFn: () => resetStaffPin(token, person.staffId ?? "", pin),
    onSuccess: () => setSaved(true),
    onError: (err) => setError(staffErrorText(t, err, role)),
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
          <DialogTitle>{t("tm.pinTitle", { name: person.name })}</DialogTitle>
        </DialogHeader>

        {saved ? (
          <div className="space-y-4">
            <p className="text-sm font-medium text-emerald-700">{t("tm.pinSaved")}</p>
            <DialogFooter>
              <Button type="button" onClick={onClose}>
                {t("tm.close")}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
                            <Label htmlFor="reset-pin">{t("tm.pinLabel", { n: pinLen })}</Label>
              {role === "waiter" && (
                <button
                  type="button"
                  onClick={() => setPin(DEFAULT_PIN)}
                  className="block text-sm font-medium text-red-600"
                >
                  {t("tm.useDefaultPin")}
                </button>
              )}
              <Input
                id="reset-pin"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                autoFocus
                maxLength={pinLen}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              />
              <p className="text-xs text-neutral-500">{t("tm.pinHint")}</p>
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                {t("team.cancel")}
              </Button>
              <Button
                type="submit"
                disabled={pin.length !== pinLen || save.isPending}
                className="bg-red-600 text-white hover:bg-red-700"
              >
                {t("team.save")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

// ---------- Salary settings ----------

export function SettingsDialog({
  token,
  settings,
  onClose,
}: {
  token: string
  settings: TeamSettings
  onClose: () => void
}) {
  const { t } = useTranslation()
  const refresh = useRefresh()
  const [cycle, setCycle] = useState(String(settings.cycleStartDay))
  const [payDay, setPayDay] = useState(String(settings.payDay))
  const [maxAdv, setMaxAdv] = useState(String(settings.maxAdvancePct))
  const [error, setError] = useState("")

  const inRange = (v: string, min: number, max: number) =>
    /^\d+$/.test(v) && Number(v) >= min && Number(v) <= max
  const valid = inRange(cycle, 1, 28) && inRange(payDay, 1, 28) && inRange(maxAdv, 0, 100)

  const save = useMutation({
    mutationFn: () =>
      saveTeamSettings(token, {
        cycleStartDay: Number(cycle),
        payDay: Number(payDay),
        maxAdvancePct: Number(maxAdv),
      }),
    onSuccess: async () => {
      await refresh()
      onClose()
    },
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
          <DialogTitle>{t("tm.settings")}</DialogTitle>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="set-cycle">{t("tm.cycleStart")}</Label>
            <Input
              id="set-cycle"
              inputMode="numeric"
              value={cycle}
              onChange={(e) => setCycle(e.target.value.replace(/\D/g, ""))}
            />
            <p className="text-xs text-neutral-500">{t("tm.cycleHint")}</p>
            {Number(cycle) !== settings.cycleStartDay && (
              <p className="text-xs text-amber-700">{t("tm.cycleWarn")}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="set-payday">{t("tm.payDay")}</Label>
            <Input
              id="set-payday"
              inputMode="numeric"
              value={payDay}
              onChange={(e) => setPayDay(e.target.value.replace(/\D/g, ""))}
            />
            <p className="text-xs text-neutral-500">{t("tm.payDayHint")}</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="set-adv">{t("tm.maxAdvance")}</Label>
            <Input
              id="set-adv"
              inputMode="numeric"
              value={maxAdv}
              onChange={(e) => setMaxAdv(e.target.value.replace(/\D/g, ""))}
            />
            <p className="text-xs text-neutral-500">{t("tm.maxAdvanceHint")}</p>
          </div>

          {!valid && <p className="text-sm text-red-600">{t("tm.errors.bad_setting")}</p>}
          {error && <p className="text-sm text-red-600">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("team.cancel")}
            </Button>
            <Button
              type="submit"
              disabled={!valid || save.isPending}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {t("team.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ---------- Days or hours worked (daily and hourly people) ----------

export function WorkLogDialog({
  token,
  person,
  month,
  locked,
  onClose,
}: {
  token: string
  person: SalaryPerson
  month: string
  locked: boolean
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const qc = useQueryClient()
  const daily = person.payType === "daily"
  const today = todayColombo()

  const log = useQuery({
    queryKey: ["team", "work", person.id, month],
    queryFn: () => getWorkLog(token, person.id, month),
  })
  const period = log.data?.period
  const entries = log.data?.entries ?? []
  const maxDate = period ? (period.end < today ? period.end : today) : today

  const [pickedDate, setPickedDate] = useState("")
  const [dayQty, setDayQty] = useState(100)
  const [hours, setHours] = useState("")
  const [error, setError] = useState("")
  const date = pickedDate || maxDate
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
    setPickedDate(workedOn)
    if (daily) setDayQty(qtyX100 >= 100 ? 100 : 50)
    else setHours(qtyText(qtyX100))
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} className={BOX}>
        <DialogHeader>
          <DialogTitle>{t("team.workTitle", { name: person.name })}</DialogTitle>
          {period && (
            <p className="text-sm text-neutral-500">
              {dateLabel(period.start, i18n.language)} - {dateLabel(period.end, i18n.language)}
            </p>
          )}
        </DialogHeader>

        {locked && <p className="text-sm text-amber-700">{t("team.monthLocked")}</p>}

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="work-date">{t("team.workDate")}</Label>
            <Input
              id="work-date"
              type="date"
              min={period?.start}
              max={maxDate}
              value={date}
              disabled={locked || !period}
              onChange={(e) => {
                setPickedDate(e.target.value)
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
              disabled={locked || save.isPending || !period}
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
          <Line strong label={t(daily ? "team.days" : "team.hours")} value={qtyText(total)} />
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
                    <span className="font-medium">
                      {t(daily ? "team.daysCount" : "team.hoursCount", { n: qtyText(e.qtyX100) })}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("tm.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}



// ---------- The popup when you tap a person in Salaries ----------

export function ProfileDialog({
  token,
  person,
  month,
  canEdit,
  onClose,
  onAction,
  onEdit,
  onCancelAdvance,
}: {
  token: string
  person: SalaryPerson
  month: string
  canEdit: boolean
  onClose: () => void
  onAction: (kind: "pay" | "advance" | "work" | "void") => void
  onEdit: () => void
  onCancelAdvance: (a: SalaryAdvance) => void
}) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const [blocked, setBlocked] = useState(false)
  const profile = useQuery({
    queryKey: ["team", "profile", person.id, month],
    queryFn: () => getPersonProfile(token, person.id, month),
  })
  const d = profile.data

  const paid = person.payment !== null
  const noPay = person.rateCents === 0
  const variable = person.payType !== "monthly"
  const job = jobOf(person)
  const joined = d?.joinedOn ?? person.joinedOn
  const days = joined ? tenureDays(joined, todayColombo()) : null
  const tenure =
    days === null
      ? ""
      : days < 30
        ? t("tm.tenureDays", { n: days })
        : days < 365
          ? t("tm.tenureMonths", { n: Math.floor(days / 30) })
          : t("tm.tenureYears", { y: Math.floor(days / 365), m: Math.floor((days % 365) / 30) })
  const workTotal = (d?.work ?? []).reduce((sum, w) => sum + w.qtyX100, 0)
  const activePayment = d?.payments.find((p) => p.status === "active" && p.month === month)

  function printSlip() {
    const pay = person.payment
    if (!d || !pay) return
    const tEn = i18n.getFixedT("en")
    const slip: Payslip = {
      no: pay.id.slice(0, 8).toUpperCase(),
      name: person.name,
      job: jobLabel(tEn, job),
      phone: person.phone,
      joinedOn: joined ?? null,
      payType: person.payType,
      rateCents: person.rateCents,
      workQtyX100: person.workQtyX100,
      monthLabel: monthLabel(month, "en-GB"),
      periodStart: d.period.start,
      periodEnd: d.period.end,
      paidOn: pay.paidOn,
      method: pay.method,
      earnedCents: pay.earnedCents,
      adjustmentCents: pay.adjustmentCents,
      advances: person.advances,
      advancesCents: pay.advancesCents,
      netCents: pay.netCents,
      note: pay.note,
      paidBy: activePayment?.createdByName ?? "",
    }
    setBlocked(!printPayslips([slip]))
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} className={WIDE}>
        <DialogHeader>
          <div className="flex items-center gap-3.5">
            <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-red-50 text-xl font-semibold text-red-600">
              {person.name.trim().charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0">
              <DialogTitle className="truncate text-xl">{person.name}</DialogTitle>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span
                  className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", jobStyle(job))}
                >
                  {jobLabel(t, job)}
                </span>
                <span
                  className={cn(
                    "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                    paid ? "bg-emerald-100 text-emerald-800" : "bg-red-50 text-red-700"
                  )}
                >
                  {paid ? t("team.paid") : t("tm.notPaid")}
                </span>
              </div>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-x-4 gap-y-4 rounded-2xl bg-neutral-50 p-4 text-sm">
            <div>
              <div className="mb-0.5 text-xs text-neutral-500">{t("tm.phone")}</div>
              {person.phone ? (
                <a
                  href={`tel:+${person.phone}`}
                  className="inline-flex items-center gap-1 font-medium text-red-600"
                >
                  <Phone className="size-3.5" />
                  {displayPhone(person.phone)}
                </a>
              ) : (
                <span className="text-neutral-400">-</span>
              )}
            </div>
            <div>
              <div className="mb-0.5 text-xs text-neutral-500">{t("tm.payRate")}</div>
              <div className="font-medium">
                {noPay
                  ? t("team.payNotSet")
                  : `${rs(person.rateCents)} ${t(`team.perUnit.${person.payType}`)}`}
              </div>
            </div>
            <div>
              <div className="mb-0.5 text-xs text-neutral-500">{t("tm.joined")}</div>
              <div className="font-medium">{joined ? fullDate(joined, locale) : "-"}</div>
            </div>
            <div>
              <div className="mb-0.5 text-xs text-neutral-500">{t("tm.withUs")}</div>
              <div className="font-medium">{tenure || "-"}</div>
            </div>
          </div>

          <div className="space-y-2.5 rounded-2xl border border-black/10 p-4 text-sm">
            <Line label={t("team.earned")} value={rs(person.earnedCents)} />
            <Line
              label={t("team.advances")}
              value={person.advancesCents > 0 ? "- " + rs(person.advancesCents) : rs(0)}
            />
            <div className="border-t border-black/10 pt-2.5">
              {paid && person.payment ? (
                <Line
                  strong
                  label={t("team.paidOn", { date: dateLabel(person.payment.paidOn, locale) })}
                  value={rs(person.payment.netCents)}
                />
              ) : (
                <Line strong label={t("team.toPay")} value={rs(person.dueCents)} />
              )}
            </div>
          </div>

          {person.advancesExceedPay && (
            <p className="text-sm text-red-600">{t("team.advancesExceed")}</p>
          )}

          {variable && (
            <Section title={t("tm.workTime")}>
              <Line
                strong
                label={t(person.payType === "daily" ? "team.days" : "team.hours")}
                value={qtyText(workTotal)}
              />
              {profile.isPending && <p className="text-sm text-neutral-500">…</p>}
              {d && d.work.length === 0 && (
                <p className="text-sm text-neutral-500">{t("team.noWork")}</p>
              )}
              {d && d.work.length > 0 && (
                <ul className="max-h-44 divide-y divide-black/5 overflow-y-auto rounded-2xl bg-neutral-50">
                  {d.work.map((w) => (
                    <li key={w.workedOn} className="flex justify-between px-4 py-2.5 text-sm">
                      <span>{dateLabel(w.workedOn, locale)}</span>
                      <span className="font-medium">
                        {t(person.payType === "daily" ? "team.daysCount" : "team.hoursCount", {
                          n: qtyText(w.qtyX100),
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          )}

          {d && d.advances.length > 0 && (
            <Section title={t("tm.advancesTitle")}>
              <ul className="max-h-44 divide-y divide-black/5 overflow-y-auto rounded-2xl bg-neutral-50">
                {d.advances.map((a) => (
                  <li
                    key={a.id}
                    className={cn(
                      "flex items-center justify-between gap-3 px-4 py-2.5 text-sm",
                      a.status === "void" && "opacity-50"
                    )}
                  >
                    <span className="min-w-0 truncate">
                      {dateLabel(a.givenOn, locale)}
                      {a.note ? ` · ${a.note}` : ""}
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className={cn("font-medium", a.status === "void" && "line-through")}>
                        {rs(a.amountCents)}
                      </span>
                      {a.status === "active" && a.forMonth === month && !paid && (
                        <button
                          type="button"
                          aria-label={t("team.cancelAdvance")}
                          onClick={() =>
                            onCancelAdvance({
                              id: a.id,
                              givenOn: a.givenOn,
                              amountCents: a.amountCents,
                              note: a.note,
                            })
                          }
                          className="grid size-6 place-items-center rounded-full bg-white text-neutral-500 hover:text-red-600"
                        >
                          <X className="size-3.5" />
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title={t("tm.payments")}>
            {profile.isError && (
              <p className="text-sm text-red-600">{teamErrorText(t, profile.error)}</p>
            )}
            {d && d.payments.length === 0 && (
              <p className="text-sm text-neutral-500">{t("team.noHistory")}</p>
            )}
            {d && d.payments.length > 0 && (
              <ul className="max-h-56 space-y-2 overflow-y-auto">
                {d.payments.map((p) => (
                  <li
                    key={p.id}
                    className={cn(
                      "rounded-2xl bg-neutral-50 px-4 py-3 text-sm",
                      p.status === "void" && "opacity-60"
                    )}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-semibold">{monthLabel(p.month, locale)}</span>
                      <span className={cn("font-semibold", p.status === "void" && "line-through")}>
                        {rs(p.netCents)}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-neutral-500">
                      {t("team.paidOn", { date: dateLabel(p.paidOn, locale) })} ·{" "}
                      {t(`team.methods.${p.method}`)} · {p.createdByName}
                    </div>
                    {p.status === "void" && (
                      <div className="mt-0.5 text-xs font-medium text-red-600">
                        {t("team.cancelled")}
                        {p.voidReason ? `: ${p.voidReason}` : ""}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Section>

          {blocked && <p className="text-sm text-amber-700">{t("tm.popupBlocked")}</p>}

          <div className="grid grid-cols-2 gap-2 border-t border-black/10 pt-5">
            {paid ? (
              <Button
                className="h-11 rounded-full bg-red-600 text-white hover:bg-red-700"
                onClick={printSlip}
              >
                <Printer className="size-4" />
                {t("tm.printPayslip")}
              </Button>
            ) : noPay ? (
              canEdit && (
                <Button
                  className="h-11 rounded-full bg-red-600 text-white hover:bg-red-700"
                  onClick={onEdit}
                >
                  <Pencil className="size-4" />
                  {t("tm.setPay")}
                </Button>
              )
            ) : (
              <Button
                className="h-11 rounded-full bg-red-600 text-white hover:bg-red-700"
                disabled={person.advancesExceedPay}
                onClick={() => onAction("pay")}
              >
                <Banknote className="size-4" />
                {t("tm.markPaid")}
              </Button>
            )}
            {!paid && (
              <Button variant="outline" className="h-11 rounded-full" onClick={() => onAction("advance")}>
                <Plus className="size-4" />
                {t("team.advance")}
              </Button>
            )}
            {variable && (
              <Button variant="outline" className="h-11 rounded-full" onClick={() => onAction("work")}>
                <CalendarDays className="size-4" />
                {t(person.payType === "daily" ? "team.days" : "team.hours")}
              </Button>
            )}
            {canEdit && !noPay && (
              <Button variant="outline" className="h-11 rounded-full" onClick={onEdit}>
                <Pencil className="size-4" />
                {t("team.editPerson")}
              </Button>
            )}
            {paid && (
              <Button
                variant="outline"
                className="h-11 rounded-full text-red-700"
                onClick={() => onAction("void")}
              >
                <Undo2 className="size-4" />
                {t("team.undoPay")}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}