import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
     ArchiveRestore,
  ArrowLeft,
  Trash2,
  Check,
  ChevronLeft,
  ChevronRight,
  KeyRound,
  Lock,
  Plus,
  Settings,
  UserPlus,
} from "lucide-react"
import { useTranslation } from "react-i18next"
import {
  AdvanceDialog,
  CancelAdvanceDialog,
  PayDialog,
  VoidPaymentDialog,
} from "@/components/team/TeamDialogs"
import {
  MemberDialog,
  PinDialog,
  ProfileDialog,
  SettingsDialog,
  WorkLogDialog,
} from "@/components/team/MemberDialogs"
import {
  daysUntilPayDay,
  jobLabel,
  jobOf,
  jobOrder,
  jobStyle,
} from "@/components/team/jobs"
import {
  dateLabel,
  displayPhone,
  monthLabel,
  qtyText,
  rs,
  shiftMonth,
  todayColombo,
} from "@/components/team/team-utils"
import { Button } from "@/components/ui/button"
import {
  Chip,
  ChipRow,
  EmptyState,
  PageHeader,
  SearchField,
  Surface,
} from "@/components/ui-kit/page"
import {
  ApiError,
  getSalaries,
    listTeam,
  saveWork,
  setStaffActive,
  updateTeamPerson,
  type SalaryAdvance,
  type SalaryPerson,
  type TeamPerson,
  type TeamSettings,
} from "@/lib/api"
import { useAuth } from "@/lib/auth-context"
import { staffErrorText, teamErrorText } from "@/lib/error-text"
import { RecordsPanel } from "@/components/team/RecordsPanel"
import { cn } from "@/lib/utils"
import ChoosePinDialog from "@/components/login/ChoosePinDialog"
import { pinLengthFor } from "@/lib/roles"

type Tab = "team" | "salaries" | "records" | "archived"

type DialogState =
  | { kind: "ownPin"; person: TeamPerson }
  | { kind: "member"; person: TeamPerson | null }
  | { kind: "pin"; person: TeamPerson }
  | { kind: "settings"; settings: TeamSettings }
  | { kind: "pay" | "advance" | "work" | "void"; person: SalaryPerson }
  | { kind: "cancelAdvance"; advance: SalaryAdvance; name: string }
  | null

function groupByJob<T>(items: T[], keyOf: (item: T) => string) {
  const map = new Map<string, T[]>()
  for (const item of items) {
    const key = keyOf(item)
    map.set(key, [...(map.get(key) ?? []), item])
  }
  return Array.from(map.entries())
    .sort((a, b) => jobOrder(a[0]) - jobOrder(b[0]) || a[0].localeCompare(b[0]))
    .map(([key, list]) => ({ key, items: list }))
}

function Avatar({ name }: { name: string }) {
  return (
    <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-red-50 text-base font-semibold text-red-600">
      {name.trim().charAt(0).toUpperCase()}
    </span>
  )
}

function JobPill({ jobKey }: { jobKey: string }) {
  const { t } = useTranslation()
  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 text-[11px] font-semibold",
        jobStyle(jobKey)
      )}
    >
      {jobLabel(t, jobKey)}
    </span>
  )
}

function GroupHeader({ label, count }: { label: string; count: number }) {
  return (
    <div className="bg-neutral-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-neutral-500 sm:px-5">
      {label} · {count}
    </div>
  )
}

// ---------- One person in the Salaries list ----------

function SalaryRow({
  p,
  onOpen,
  onPay,
  onUndo,
  onAdvance,
  onSetPay,
  quick,
}: {
  p: SalaryPerson
  onOpen: () => void
  onPay: () => void
  onUndo: () => void
  onAdvance: () => void
  onSetPay: () => void
  // Daily and hourly people, current month, not paid yet. Otherwise null.
  quick: { busy: boolean; onDay: (qtyX100: number) => void; onHours: () => void } | null
}) {
  const { t } = useTranslation()
  const paid = p.payment !== null
  const noPay = p.rateCents === 0
  const variable = p.payType !== "monthly"
  const amount = paid && p.payment ? p.payment.netCents : p.dueCents

  const detail = [
    `${rs(p.rateCents)} ${t(`team.perUnit.${p.payType}`)}`,
    variable
      ? t(p.payType === "daily" ? "team.daysCount" : "team.hoursCount", {
          n: qtyText(p.workQtyX100),
        })
      : null,
  ]
    .filter(Boolean)
    .join(" · ")

  return (
    <li className="px-4 py-3 sm:px-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
        <button
          type="button"
          onClick={onOpen}
          className="flex min-w-0 flex-1 basis-56 touch-manipulation items-center gap-3 text-left"
        >
          <Avatar name={p.name} />
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="truncate text-base font-semibold">{p.name}</span>
              <JobPill jobKey={jobOf(p)} />
              {p.phone && (
                <span className="text-sm text-neutral-500">{displayPhone(p.phone)}</span>
              )}
            </span>
            {!noPay && (
              <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-neutral-500">
                <span>{detail}</span>
                {p.advancesCents > 0 && (
                  <span className="rounded-md bg-amber-100 px-2 py-0.5 text-sm font-semibold text-amber-800">
                    {t("team.advances")}: {rs(p.advancesCents)}
                  </span>
                )}
              </span>
            )}
          </span>
        </button>

        <div className="shrink-0 text-right">
          <div
            className={cn(
              "text-lg font-semibold tabular-nums",
              paid && "text-emerald-700",
              p.advancesExceedPay && "text-red-600"
            )}
          >
            {noPay ? "-" : rs(amount)}
          </div>
          <div className="mt-0.5">
            {noPay ? (
              <span className="inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                {t("team.payNotSet")}
              </span>
            ) : paid ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                <Check className="size-3.5" />
                {t("team.paid")}
              </span>
            ) : (
              <span className="inline-block rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700 ring-1 ring-red-200">
                {t("tm.notPaidYet", { defaultValue: "Not paid yet" })}
              </span>
            )}
          </div>
        </div>

        <div className="flex w-full items-center gap-2 sm:w-[17.5rem] sm:justify-end">
          {noPay ? (
            <Button
              variant="outline"
              className="h-10 rounded-full border-amber-300 bg-amber-50 px-5 text-amber-800 hover:bg-amber-100"
              onClick={onSetPay}
            >
              {t("tm.setPay")}
            </Button>
          ) : paid ? (
            <button
              type="button"
              onClick={onUndo}
              className="touch-manipulation text-sm font-medium text-neutral-500 underline underline-offset-2 hover:text-red-600"
            >
              {t("team.undoPay")}
            </button>
          ) : (
            <>
              <Button
                disabled={p.advancesExceedPay}
                onClick={onPay}
                className="h-10 flex-1 rounded-full bg-emerald-600 px-4 font-semibold text-white hover:bg-emerald-700 sm:flex-none"
              >
                {t("tm.payBtn", { defaultValue: "Pay" })} {rs(p.dueCents)}
              </Button>
              <Button
                variant="outline"
                onClick={onAdvance}
                className="h-10 flex-1 rounded-full px-4 sm:flex-none"
              >
                <Plus className="size-4" />
                {t("team.advance")}
              </Button>
            </>
          )}
        </div>
      </div>

      {quick && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 pl-[3.5rem]">
          <span className="text-sm text-neutral-500">{t("tm.today", { defaultValue: "Today" })}</span>
          {p.payType === "daily" ? (
            [100, 50].map((q) => {
              const on = p.todayQtyX100 === q
              return (
                <button
                  key={q}
                  type="button"
                  disabled={quick.busy}
                  onClick={() => quick.onDay(on ? 0 : q)}
                  className={cn(
                    "h-8 touch-manipulation rounded-full px-3.5 text-sm font-semibold ring-1 disabled:opacity-50",
                    on
                      ? "bg-emerald-100 text-emerald-800 ring-emerald-300"
                      : "bg-white text-neutral-700 ring-black/10 hover:bg-neutral-50"
                  )}
                >
                  {on ? "✓ " : ""}
                  {t(q === 100 ? "team.fullDay" : "team.halfDay")}
                </button>
              )
            })
          ) : (
            <button
              type="button"
              onClick={quick.onHours}
              className={cn(
                "h-8 touch-manipulation rounded-full px-3.5 text-sm font-semibold ring-1",
                p.todayQtyX100 > 0
                  ? "bg-emerald-100 text-emerald-800 ring-emerald-300"
                  : "bg-white text-neutral-700 ring-black/10 hover:bg-neutral-50"
              )}
            >
              {p.todayQtyX100 > 0
                ? t("team.hoursCount", { n: qtyText(p.todayQtyX100) })
                : t("tm.addHours", { defaultValue: "Add hours" })}
            </button>
          )}
        </div>
      )}
    </li>
  )
}
// ---------- The page ----------

export default function TeamPage() {
  const { t, i18n } = useTranslation()
  const { session, logout } = useAuth()
  const token = session.token
  const actorRole = session.user.role
  const [tab, setTab] = useState<Tab>("salaries")
  const [month, setMonth] = useState<string | null>(null) // null = the current salary month
  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState("all")
  const [dialog, setDialog] = useState<DialogState>(null)
  const [profileId, setProfileId] = useState<string | null>(null)
  const close = () => setDialog(null)

  const people = useQuery({
    queryKey: ["team", "people"],
    queryFn: () => listTeam(token),
  })
  const salaries = useQuery({
    queryKey: ["team", "salaries", month ?? "current"],
    queryFn: () => getSalaries(token, month ?? undefined),
    enabled: tab === "salaries",
  })

  useEffect(() => {
    const err = people.error ?? salaries.error
    if (err instanceof ApiError && err.status === 401) logout()
  }, [people.error, salaries.error, logout])

  const data = salaries.data
  const shownMonth = data?.month ?? ""
  const q = search.trim().toLowerCase()
  const digits = q.replace(/\D/g, "")

  const jobKeys = Array.from(
    new Set(
      tab === "team"
        ? (people.data ?? []).filter((p) => p.active).map((p) => jobOf(p))
        : (data?.people ?? []).map((p) => jobOf(p))
    )
  ).sort((a, b) => jobOrder(a) - jobOrder(b) || a.localeCompare(b))
  const activeFilter = jobKeys.includes(filter) ? filter : "all"

  const keep = (name: string, phone: string | null, jobKey: string) =>
    (activeFilter === "all" || jobKey === activeFilter) &&
    (!q ||
      name.toLowerCase().includes(q) ||
      jobLabel(t, jobKey).toLowerCase().includes(q) ||
      (digits.length > 0 && displayPhone(phone).includes(digits)))

  const teamGroups = groupByJob(
    (people.data ?? []).filter((p) => p.active && keep(p.name, p.phone, jobOf(p))),
    (p) => jobOf(p)
  )
  const salaryGroups = groupByJob(
    (data?.people ?? [])
      .filter((p) => keep(p.name, p.phone, jobOf(p)))
      .sort((a, b) => a.name.localeCompare(b.name)),
    (p) => jobOf(p)
  )

  const personById = (id: string) => people.data?.find((x) => x.id === id) ?? null
  const profilePerson = data?.people.find((p) => p.id === profileId) ?? null

  // Archived people: left the job, kept for the records, never in the normal lists
  const archivedTotal = (people.data ?? []).filter((p) => !p.active).length
  const archived = (people.data ?? [])
    .filter(
      (p) =>
        !p.active &&
        (!q ||
          p.name.toLowerCase().includes(q) ||
          jobLabel(t, jobOf(p)).toLowerCase().includes(q) ||
          (digits.length > 0 && displayPhone(p.phone).includes(digits)))
    )
    .sort((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0) || a.name.localeCompare(b.name))



  const qc = useQueryClient()

  // One tap for today's work (daily people). Tap the same button again to clear it.
  const [quickError, setQuickError] = useState("")
  const quickLog = useMutation({
    mutationFn: (v: { id: string; qty: number }) =>
      saveWork(token, { employeeId: v.id, workedOn: todayColombo(), qtyX100: v.qty }),
    onSuccess: async () => {
      setQuickError("")
      await qc.invalidateQueries({ queryKey: ["team"] })
    },
    onError: (err) => setQuickError(teamErrorText(t, err)),
  })
  const [restoreError, setRestoreError] = useState("")
  const restore = useMutation({
    mutationFn: async (p: TeamPerson) => {
      if (p.linked && p.staffId) await setStaffActive(token, p.staffId, true)
      else await updateTeamPerson(token, p.id, { active: true })
    },
    onSuccess: async () => {
      setRestoreError("")
      await qc.invalidateQueries({ queryKey: ["team"] })
    },
    onError: (err, p) =>
      setRestoreError(
        p.linked ? staffErrorText(t, err, p.role ?? undefined) : teamErrorText(t, err)
      ),
  })

  const openAction = (kind: "pay" | "advance" | "work" | "void", person: SalaryPerson) => {
    setProfileId(null)
    setDialog({ kind, person })
  }
  const openEdit = (id: string) => {
    const tp = personById(id)
    if (!tp) return
    setProfileId(null)
    setDialog({ kind: "member", person: tp })
  }

  const paidCount = (data?.people ?? []).filter((p) => p.payment !== null).length
  const totalCount = data?.people.length ?? 0
  const today = todayColombo()

  return (
    <div className="w-full space-y-4">
      <PageHeader
        title={t("nav.staff")}
        actions={
          <Button
            className="h-10 rounded-full bg-red-600 px-3.5 text-white hover:bg-red-700 sm:px-5"
            aria-label={t("tm.addMember")}
            onClick={() => setDialog({ kind: "member", person: null })}
          >
            <UserPlus className="size-4" />
            <span className="hidden sm:inline">{t("tm.addMember")}</span>
          </Button>
        }
      />

      <ChipRow>
                <Chip active={tab === "salaries"} onClick={() => setTab("salaries")}>
          {t("team.tabSalaries")}
        </Chip>
        <Chip
          active={tab === "team" || tab === "archived"}
          onClick={() => setTab("team")}
        >
          {t("team.tabTeam")}
        </Chip>
        <Chip active={tab === "records"} onClick={() => setTab("records")}>
          {t("tm.recordsTab")}
        </Chip>
      </ChipRow>

      <div className="space-y-2">
                <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            {tab !== "records" && (
              <SearchField value={search} onChange={setSearch} placeholder={t("team.search")} />
            )}
          </div>
          {(tab === "team" || tab === "archived") && (
            <button
              type="button"
              onClick={() => setTab(tab === "archived" ? "team" : "archived")}
              className={cn(
                "inline-flex h-11 shrink-0 touch-manipulation items-center gap-2 rounded-full px-4 text-sm font-semibold ring-1",
                tab === "archived"
                  ? "bg-neutral-900 text-white ring-neutral-900"
                  : "bg-white text-neutral-700 ring-black/10 hover:bg-neutral-50"
              )}
            >
              {tab === "archived" ? (
                <ArrowLeft className="size-4" />
              ) : (
                <Trash2 className="size-4" />
              )}
              <span className="hidden sm:inline">
                {tab === "archived"
                  ? t("tm.backToTeam", { defaultValue: "Back to team" })
                  : t("tm.archivedTab", { defaultValue: "Archived" })}
              </span>
              {tab !== "archived" && archivedTotal > 0 && (
                <span className="rounded-full bg-neutral-100 px-1.5 text-xs">
                  {archivedTotal}
                </span>
              )}
            </button>
          )}
        </div>
                {(tab === "team" || tab === "salaries") && jobKeys.length > 1 && (
          <ChipRow>
            <Chip active={activeFilter === "all"} onClick={() => setFilter("all")}>
              {t("stock.all")}
            </Chip>
            {jobKeys.map((k) => (
              <Chip key={k} active={activeFilter === k} onClick={() => setFilter(k)}>
                {jobLabel(t, k)}
              </Chip>
            ))}
          </ChipRow>
        )}
      </div>

      {/* ---------- Team ---------- */}
      {tab === "team" && (
        <div className="space-y-3">
          {people.isPending && <p className="text-neutral-500">…</p>}
          {people.isError && (
            <div className="space-y-3">
              <p className="text-sm text-red-600">{teamErrorText(t, people.error)}</p>
              <Button variant="outline" onClick={() => people.refetch()}>
                {t("login.retry")}
              </Button>
            </div>
          )}
          {people.isSuccess && teamGroups.length === 0 && (
            <EmptyState>{t("team.empty")}</EmptyState>
          )}

          {teamGroups.length > 0 && (
            <Surface className="overflow-hidden">
              {teamGroups.map((g) => (
                <div key={g.key}>
                  <GroupHeader label={jobLabel(t, g.key)} count={g.items.length} />
                  <ul className="divide-y divide-black/5">
                    {g.items.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          disabled={!p.canManage && !p.isSelf}
                          onClick={() =>
                            setDialog(
                              p.canManage
                                ? { kind: "member", person: p }
                                : { kind: "ownPin", person: p }
                            )
                          }
                          className={cn(
                            "flex w-full touch-manipulation items-center gap-3 px-4 py-3 text-left disabled:cursor-default sm:px-5",
                            !p.active && "opacity-60"
                          )}
                        >
                          <Avatar name={p.name} />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-2">
                              <span className="truncate font-semibold">{p.name}</span>
                              {!p.active && (
                                <span className="rounded-full bg-neutral-200 px-2 py-0.5 text-[10px] font-semibold text-neutral-700">
                                  {t("team.inactive")}
                                </span>
                              )}
                            </span>
                            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-neutral-500">
                              {p.phone && <span>{displayPhone(p.phone)}</span>}
                              <JobPill jobKey={jobOf(p)} />
                              {p.linked && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-neutral-600">
                                  <KeyRound className="size-3" />
                                  {t("tm.loginBadge")}
                                </span>
                              )}
                              {p.pinIsDefault && (
                                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                                  {t("tm.defaultPinBadge")}
                                </span>
                              )}
                            </span>
                          </span>
                          {p.canManage ? (
                            <span
                              className={cn(
                                "shrink-0 text-right text-sm font-medium",
                                !p.rateCents && "text-amber-700"
                              )}
                            >
                              {p.rateCents
                                ? `${rs(p.rateCents)} ${t(`team.perUnit.${p.payType ?? "monthly"}`)}`
                                : t("team.payNotSet")}
                            </span>
                          ) : (
                            <span className="flex shrink-0 items-center gap-1 text-xs text-neutral-400">
                              {p.isSelf ? (
                                <KeyRound className="size-3.5" />
                              ) : (
                                <Lock className="size-3.5" />
                              )}
                              {p.isSelf ? t("tm.changePin") : t("team.ownerOnly")}
                            </span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </Surface>
          )}
          <p className="text-xs text-neutral-500">{t("tm.stationNote")}</p>
        </div>
      )}

      {/* ---------- Salaries ---------- */}
      {tab === "salaries" && (
        <div className="space-y-3">
          {salaries.isPending && <p className="text-neutral-500">…</p>}
          {salaries.isError && (
            <div className="space-y-3">
              <p className="text-sm text-red-600">{teamErrorText(t, salaries.error)}</p>
              <Button variant="outline" onClick={() => salaries.refetch()}>
                {t("login.retry")}
              </Button>
            </div>
          )}

          {data && (
            <>
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label={t("team.prevMonth")}
                    onClick={() => setMonth(shiftMonth(shownMonth, -1))}
                  >
                    <ChevronLeft className="size-5" />
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label={t("team.nextMonth")}
                    disabled={shownMonth >= data.currentMonth}
                    onClick={() => {
                      const next = shiftMonth(shownMonth, 1)
                      setMonth(next >= data.currentMonth ? null : next)
                    }}
                  >
                    <ChevronRight className="size-5" />
                  </Button>
                </div>
                <div className="min-w-0 flex-1 px-1">
                  <div className="truncate text-lg font-semibold leading-tight">
                    {monthLabel(shownMonth, i18n.language)}
                  </div>
                  <div className="truncate text-xs text-neutral-500">
                    {dateLabel(data.period.start, i18n.language)} -{" "}
                    {dateLabel(data.period.end, i18n.language)}
                    {shownMonth === data.currentMonth && (
                      <>
                        {" · "}
                        {(() => {
                          const n = daysUntilPayDay(data.settings.payDay, today)
                          return n === 0 ? t("tm.payDayToday") : t("tm.payDayIn", { n })
                        })()}
                      </>
                    )}
                  </div>
                </div>
                <Button
                  variant="outline"
                  className="h-10 rounded-full px-3 sm:px-4"
                  aria-label={t("tm.settings")}
                  onClick={() => setDialog({ kind: "settings", settings: data.settings })}
                >
                  <Settings className="size-4" />
                  <span className="hidden sm:inline">{t("tm.settings")}</span>
                </Button>
              </div>

              <Surface className="space-y-3 p-4">
                <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
                  {[
                    { label: t("team.sumEarned"), value: data.summary.earnedCents, tone: "" },
                    { label: t("team.sumAdvances"), value: data.summary.advancesCents, tone: "" },
                    {
                      label: t("team.sumPaid"),
                      value: data.summary.paidCents,
                      tone: "text-emerald-700",
                    },
                    { label: t("team.sumDue"), value: data.summary.dueCents, tone: "text-red-600" },
                  ].map((s) => (
                    <div key={s.label}>
                      <div className="text-xs text-neutral-500">{s.label}</div>
                      <div className={cn("text-lg font-semibold", s.tone)}>{rs(s.value)}</div>
                    </div>
                  ))}
                </div>
                {totalCount > 0 && (
                  <div className="space-y-1">
                    <div className="h-1.5 overflow-hidden rounded-full bg-neutral-100">
                      <div
                        className="h-full rounded-full bg-emerald-500 transition-all"
                        style={{ width: `${(paidCount / totalCount) * 100}%` }}
                      />
                    </div>
                    <div className="text-xs text-neutral-500">
                      {t("tm.paidCount", { paid: paidCount, total: totalCount })}
                    </div>
                  </div>
                )}
              </Surface>

              {quickError && <p className="text-sm text-red-600">{quickError}</p>}
              {salaryGroups.length === 0 && <EmptyState>{t("team.empty")}</EmptyState>}

              {salaryGroups.length > 0 && (
                <Surface className="overflow-hidden">
                  {salaryGroups.map((g) => (
                    <div key={g.key}>
                      <GroupHeader label={jobLabel(t, g.key)} count={g.items.length} />
                      <ul className="divide-y divide-black/5">
                        {g.items.map((p) => (
                          <SalaryRow
                            key={p.id}
                            p={p}
                            onOpen={() => setProfileId(p.id)}
                            onPay={() => openAction("pay", p)}
                            onUndo={() => openAction("void", p)}
                            onAdvance={() => openAction("advance", p)}
                            onSetPay={() => openEdit(p.id)}
                            quick={
                              data.month === data.currentMonth &&
                              p.payment === null &&
                              p.rateCents > 0 &&
                              p.payType !== "monthly"
                                ? {
                                    busy: quickLog.isPending,
                                    onDay: (q) => quickLog.mutate({ id: p.id, qty: q }),
                                    onHours: () => openAction("work", p),
                                  }
                                : null
                            }
                          />
                        ))}
                      </ul>
                    </div>
                  ))}
                </Surface>
              )}
            </>
          )}
        </div>
      )}
      {tab === "archived" && (
        <div className="space-y-3">
          {people.isPending && <p className="text-neutral-500">…</p>}
          {restoreError && <p className="text-sm text-red-600">{restoreError}</p>}
          {people.isSuccess && archived.length === 0 && (
            <EmptyState>
              {archivedTotal === 0
                ? t("tm.archivedEmpty", {
                    defaultValue:
                      "Nobody is archived. When someone stops working here, open them and press Not working here.",
                  })
                : t("team.empty")}
            </EmptyState>
          )}
          {archived.length > 0 && (
            <Surface className="overflow-hidden">
              <ul className="divide-y divide-black/5">
                {archived.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                    <button
                      type="button"
                      disabled={!p.canManage}
                      onClick={() => setDialog({ kind: "member", person: p })}
                      className="flex min-w-0 flex-1 touch-manipulation items-center gap-3 text-left disabled:cursor-default"
                    >
                      <Avatar name={p.name} />
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-neutral-700">
                          {p.name}
                        </span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-neutral-500">
                          <JobPill jobKey={jobOf(p)} />
                          {p.phone && <span>{displayPhone(p.phone)}</span>}
                          {p.archivedAt && (
                            <span>
                              {t("tm.archivedOn", {
                                defaultValue: "Archived {{date}}",
                                date: new Date(p.archivedAt).toLocaleDateString(i18n.language, {
                                  day: "numeric",
                                  month: "short",
                                  year: "numeric",
                                }),
                              })}
                            </span>
                          )}
                        </span>
                      </span>
                    </button>
                    {p.canManage && (
                      <Button
                        variant="outline"
                        className="h-9 rounded-full px-3.5"
                        disabled={restore.isPending}
                        onClick={() => restore.mutate(p)}
                      >
                        <ArchiveRestore className="size-4" />
                        <span className="hidden sm:inline">
                          {t("tm.restore", { defaultValue: "Restore to team" })}
                        </span>
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </Surface>
          )}
          <p className="text-xs text-neutral-500">
            {t("tm.archivedNote", {
              defaultValue:
                "People with pay history stay here so your records and payslips keep working. People who were never paid are removed automatically 30 days after they are archived.",
            })}
          </p>
        </div>
      )}
      {tab === "records" && <RecordsPanel token={token} />}
      {profilePerson && (
        <ProfileDialog
          token={token}
          person={profilePerson}
          month={shownMonth}
          canEdit={personById(profilePerson.id) !== null}
          onClose={() => setProfileId(null)}
          onAction={(kind) => openAction(kind, profilePerson)}
          onEdit={() => openEdit(profilePerson.id)}
          onCancelAdvance={(a) => {
            setProfileId(null)
            setDialog({ kind: "cancelAdvance", advance: a, name: profilePerson.name })
          }}
        />
      )}

      {dialog?.kind === "member" && (
        <MemberDialog
          token={token}
          actorRole={actorRole}
          person={dialog.person}
          onClose={close}
          onResetPin={
            dialog.person
              ? () => {
                  const target = dialog.person
                  if (target) setDialog({ kind: "pin", person: target })
                }
              : undefined
          }
        />
      )}
      {dialog?.kind === "ownPin" && dialog.person.staffId && dialog.person.role && (
        <ChoosePinDialog
          person={{
            id: dialog.person.staffId,
            name: dialog.person.name,
            role: dialog.person.role,
            pinLength: pinLengthFor(dialog.person.role),
          }}
          onDone={close}
          onClose={close}
        />
      )}
      {dialog?.kind === "pin" && <PinDialog token={token} person={dialog.person} onClose={close} />}
      {dialog?.kind === "settings" && (
        <SettingsDialog token={token} settings={dialog.settings} onClose={close} />
      )}
      {dialog?.kind === "advance" && (
        <AdvanceDialog token={token} person={dialog.person} month={shownMonth} onClose={close} />
      )}
      {dialog?.kind === "pay" && (
                <PayDialog
          token={token}
          person={dialog.person}
          month={shownMonth}
          period={data?.period ?? null}
          onClose={close}
        />
        
      )}
      {dialog?.kind === "work" && (
        <WorkLogDialog
          token={token}
          person={dialog.person}
          month={shownMonth}
          locked={dialog.person.payment !== null}
          onClose={close}
        />
      )}
      {dialog?.kind === "void" && (
        <VoidPaymentDialog token={token} person={dialog.person} onClose={close} />
      )}
      {dialog?.kind === "cancelAdvance" && (
        <CancelAdvanceDialog
          token={token}
          advance={dialog.advance}
          name={dialog.name}
          onClose={close}
        />
      )}
    </div>
  )
}