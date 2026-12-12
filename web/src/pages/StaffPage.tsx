import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import {
  ArrowLeft,
  ChevronRight,
  KeyRound,
  Lock,
  LockOpen,
  Pencil,
  UserCheck,
  UserPlus,
  UserX,
  type LucideIcon,
} from "lucide-react"
import { useTranslation } from "react-i18next"
import {
  DeactivateDialog,
  ResetPinDialog,
  StaffFormDialog,
} from "@/components/staff/StaffDialogs"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui-kit/dialog"
import { EmptyState, PageHeader, Surface } from "@/components/ui-kit/page"
import {
  ApiError,
  listStaff,
  setStaffActive,
  unlockStaff,
  type StaffMember,
} from "@/lib/api"
import { useAuth } from "@/lib/auth-context"
import { staffErrorText } from "@/lib/error-text"
import { ROLES, type Role } from "@/lib/roles"
import { cn } from "@/lib/utils"

type DialogState =
  | { kind: "form"; member: StaffMember | null }
  | { kind: "pin"; member: StaffMember }
  | { kind: "deactivate"; member: StaffMember }
  | null

const ROLE_STYLE: Record<Role, string> = {
  owner: "bg-amber-100 text-amber-800",
  manager: "bg-violet-100 text-violet-800",
  cashier: "bg-emerald-100 text-emerald-800",
  waiter: "bg-sky-100 text-sky-800",
  kitchen: "bg-orange-100 text-orange-800",
  delivery: "bg-rose-100 text-rose-800",
}

function ActionRow({
  icon: Icon,
  label,
  onClick,
  danger,
}: {
  icon: LucideIcon
  label: string
  onClick: () => void
  danger?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full touch-manipulation select-none items-center gap-3 rounded-xl px-4 py-3.5 text-left font-medium transition-colors",
        danger
          ? "bg-red-50 text-red-700 hover:bg-red-100"
          : "bg-neutral-50 text-neutral-800 hover:bg-neutral-100"
      )}
    >
      <Icon className="size-5 shrink-0" />
      {label}
    </button>
  )
}

export default function StaffPage() {
  const { t } = useTranslation()
  const { session, logout } = useAuth()
  const qc = useQueryClient()
  const token = session.token
  const actorRole = session.user.role
  const [dialog, setDialog] = useState<DialogState>(null)
  const [sheetId, setSheetId] = useState<string | null>(null)
  const [actionError, setActionError] = useState("")

  const query = useQuery({
    queryKey: ["staff"],
    queryFn: () => listStaff(token),
  })

  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 401) logout()
  }, [query.error, logout])

  // Unlock and reactivate happen straight away, with no extra question
  const quick = useMutation({
    mutationFn: (a: { kind: "unlock" | "reactivate"; member: StaffMember }) =>
      a.kind === "unlock"
        ? unlockStaff(token, a.member.id)
        : setStaffActive(token, a.member.id, true),
    onSuccess: () => {
      setActionError("")
      return qc.invalidateQueries({ queryKey: ["staff"] })
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 401) logout()
      setActionError(staffErrorText(t, err))
    },
  })

  const members = useMemo(
    () =>
      [...(query.data ?? [])].sort(
        (a, b) =>
          Number(b.active) - Number(a.active) ||
          ROLES.indexOf(a.role) - ROLES.indexOf(b.role) ||
          a.name.localeCompare(b.name)
      ),
    [query.data]
  )
  const sheetMember = members.find((m) => m.id === sheetId)
  const close = () => setDialog(null)
  const pick = (next: DialogState) => {
    setSheetId(null)
    setDialog(next)
  }
  const runQuick = (kind: "unlock" | "reactivate", member: StaffMember) => {
    setSheetId(null)
    quick.mutate({ kind, member })
  }

  return (
    <div className="w-full space-y-4">
      <div>
        <Link
          to="/settings"
          className="mb-1 flex w-fit items-center gap-1 text-sm font-medium text-red-600"
        >
          <ArrowLeft className="size-4" />
          {t("nav.settings")}
        </Link>
        <PageHeader
          title={t("nav.accounts")}
          actions={
            <Button
              className="h-10 rounded-full bg-red-600 px-3.5 text-white hover:bg-red-700 sm:px-5"
              aria-label={t("staff.add")}
              onClick={() => setDialog({ kind: "form", member: null })}
            >
              <UserPlus className="size-4" />
              <span className="hidden sm:inline">{t("staff.add")}</span>
            </Button>
          }
        />
      </div>

      {actionError && <p className="text-sm text-red-600">{actionError}</p>}
      {query.isPending && <p className="text-neutral-500">…</p>}
      {query.isError && (
        <div className="space-y-3">
          <p className="text-sm text-red-600">
            {t("staff.errors.generic")} ({query.error.message})
          </p>
          <Button variant="outline" onClick={() => query.refetch()}>
            {t("login.retry")}
          </Button>
        </div>
      )}
      {query.isSuccess && members.length === 0 && <EmptyState>{t("staff.errors.generic")}</EmptyState>}

      {members.length > 0 && (
        <Surface className="overflow-hidden">
          <ul className="divide-y divide-black/5">
            {members.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  disabled={!m.canManage}
                  onClick={() => setSheetId(m.id)}
                  className={cn(
                    "flex w-full touch-manipulation items-center gap-3 px-4 py-3 text-left sm:px-5",
                    !m.active && "opacity-60"
                  )}
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-red-50 font-semibold text-red-600">
                    {m.name.trim().charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="truncate font-semibold">{m.name}</span>
                      {m.isSelf && (
                        <span className="rounded-full bg-neutral-200 px-2 py-0.5 text-[10px] font-semibold text-neutral-700">
                          {t("staff.you")}
                        </span>
                      )}
                      {m.locked && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                          {t("staff.locked")}
                        </span>
                      )}
                      {!m.active && (
                        <span className="rounded-full bg-neutral-200 px-2 py-0.5 text-[10px] font-semibold text-neutral-700">
                          {t("staff.inactive")}
                        </span>
                      )}
                    </span>
                    <span
                      className={cn(
                        "mt-0.5 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold lg:hidden",
                        ROLE_STYLE[m.role]
                      )}
                    >
                      {t(`roles.${m.role}`)}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "hidden rounded-full px-2.5 py-0.5 text-xs font-semibold lg:inline-block",
                      ROLE_STYLE[m.role]
                    )}
                  >
                    {t(`roles.${m.role}`)}
                  </span>
                  {m.canManage ? (
                    <ChevronRight className="size-5 shrink-0 text-neutral-300" />
                  ) : (
                    <span className="flex shrink-0 items-center gap-1 text-xs text-neutral-400">
                      <Lock className="size-3.5" />
                      {t("staff.ownerOnly")}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </Surface>
      )}

      {sheetMember && (
        <Dialog open onOpenChange={(open) => !open && setSheetId(null)}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>{sheetMember.name}</DialogTitle>
              <p className="text-sm text-neutral-500">{t(`roles.${sheetMember.role}`)}</p>
            </DialogHeader>
            <div className="space-y-2 pb-6">
              <ActionRow
                icon={Pencil}
                label={t("staff.edit")}
                onClick={() => pick({ kind: "form", member: sheetMember })}
              />
              <ActionRow
                icon={KeyRound}
                label={t("staff.resetPin")}
                onClick={() => pick({ kind: "pin", member: sheetMember })}
              />
              {sheetMember.locked && (
                <ActionRow
                  icon={LockOpen}
                  label={t("staff.unlock")}
                  onClick={() => runQuick("unlock", sheetMember)}
                />
              )}
              {sheetMember.active && !sheetMember.isSelf && (
                <ActionRow
                  icon={UserX}
                  danger
                  label={t("staff.deactivate")}
                  onClick={() => pick({ kind: "deactivate", member: sheetMember })}
                />
              )}
              {!sheetMember.active && (
                <ActionRow
                  icon={UserCheck}
                  label={t("staff.reactivate")}
                  onClick={() => runQuick("reactivate", sheetMember)}
                />
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}

      {dialog?.kind === "form" && (
        <StaffFormDialog token={token} actorRole={actorRole} member={dialog.member} onClose={close} />
      )}
      {dialog?.kind === "pin" && (
        <ResetPinDialog token={token} member={dialog.member} onClose={close} />
      )}
      {dialog?.kind === "deactivate" && (
        <DeactivateDialog token={token} member={dialog.member} onClose={close} />
      )}
    </div>
  )
}