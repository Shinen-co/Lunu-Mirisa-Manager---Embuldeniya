import { useEffect, useMemo, useState, type ReactNode } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { AnimatePresence, motion } from "framer-motion"
import {
  ArrowLeft,
  ChevronDown,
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

function Chip({
  tone = "neutral",
  children,
}: {
  tone?: "neutral" | "amber"
  children: ReactNode
}) {
  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 text-[11px] font-semibold",
        tone === "amber"
          ? "bg-amber-100 text-amber-800"
          : "bg-neutral-200 text-neutral-700"
      )}
    >
      {children}
    </span>
  )
}

function ActionButton({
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
        "flex touch-manipulation select-none items-center justify-center gap-2 rounded-2xl px-3 py-3 text-sm font-semibold transition-colors",
        danger
          ? "bg-red-50 text-red-700 hover:bg-red-100"
          : "bg-neutral-100 text-neutral-800 hover:bg-neutral-200"
      )}
    >
      <Icon className="size-4 shrink-0" />
      <span className="truncate">{label}</span>
    </button>
  )
}

function StaffCard({
  m,
  open,
  onToggle,
  onEdit,
  onPin,
  onUnlock,
  onDeactivate,
  onReactivate,
}: {
  m: StaffMember
  open: boolean
  onToggle: () => void
  onEdit: () => void
  onPin: () => void
  onUnlock: () => void
  onDeactivate: () => void
  onReactivate: () => void
}) {
  const { t } = useTranslation()

  const header = (
    <>
      <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-red-500 to-red-700 text-lg font-semibold text-white shadow-md shadow-red-600/25">
        {m.name.trim().charAt(0).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="truncate text-base font-semibold">{m.name}</span>
          {m.isSelf && <Chip>{t("staff.you")}</Chip>}
          {m.locked && <Chip tone="amber">{t("staff.locked")}</Chip>}
        </span>
        <span
          className={cn(
            "mt-1 inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold",
            ROLE_STYLE[m.role]
          )}
        >
          {t(`roles.${m.role}`)}
        </span>
      </span>
    </>
  )

  return (
    <li
      className={cn(
        "overflow-hidden rounded-3xl border border-white/80 bg-white/80 shadow-[0_2px_20px_rgba(0,0,0,0.05)] backdrop-blur transition-shadow",
        open && "shadow-[0_8px_30px_rgba(0,0,0,0.10)] ring-1 ring-red-200",
        !m.active && "opacity-70"
      )}
    >
      {m.canManage ? (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="flex w-full touch-manipulation select-none items-center gap-4 p-4 text-left"
        >
          {header}
          <ChevronDown
            className={cn(
              "size-5 shrink-0 text-neutral-400 transition-transform",
              open && "rotate-180 text-red-600"
            )}
          />
        </button>
      ) : (
        <div className="flex w-full items-center gap-4 p-4">
          {header}
          <span className="flex shrink-0 items-center gap-1 text-xs text-neutral-400">
            <Lock className="size-3.5" />
            {t("staff.ownerOnly")}
          </span>
        </div>
      )}

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="grid grid-cols-2 gap-2 border-t border-black/5 p-3 sm:grid-cols-4">
              <ActionButton icon={Pencil} label={t("staff.edit")} onClick={onEdit} />
              <ActionButton
                icon={KeyRound}
                label={t("staff.resetPin")}
                onClick={onPin}
              />
              {m.locked && (
                <ActionButton
                  icon={LockOpen}
                  label={t("staff.unlock")}
                  onClick={onUnlock}
                />
              )}
              {m.active && !m.isSelf && (
                <ActionButton
                  icon={UserX}
                  danger
                  label={t("staff.deactivate")}
                  onClick={onDeactivate}
                />
              )}
              {!m.active && (
                <ActionButton
                  icon={UserCheck}
                  label={t("staff.reactivate")}
                  onClick={onReactivate}
                />
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  )
}

export default function StaffPage() {
  const { t } = useTranslation()
  const { session, logout } = useAuth()
  const qc = useQueryClient()
  const token = session.token
  const actorRole = session.user.role
  const [dialog, setDialog] = useState<DialogState>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [actionError, setActionError] = useState("")

  const query = useQuery({
    queryKey: ["staff"],
    queryFn: () => listStaff(token),
  })

  // An expired or revoked session sends the person back to the login page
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
          ROLES.indexOf(a.role) - ROLES.indexOf(b.role) ||
          a.name.localeCompare(b.name)
      ),
    [query.data]
  )
  const activeMembers = members.filter((m) => m.active)
  const inactiveMembers = members.filter((m) => !m.active)

  const pick = (next: DialogState) => {
    setOpenId(null)
    setDialog(next)
  }
  const runQuick = (kind: "unlock" | "reactivate", member: StaffMember) => {
    setOpenId(null)
    quick.mutate({ kind, member })
  }
  const close = () => setDialog(null)

  const renderCard = (m: StaffMember) => (
    <StaffCard
      key={m.id}
      m={m}
      open={openId === m.id}
      onToggle={() => setOpenId(openId === m.id ? null : m.id)}
      onEdit={() => pick({ kind: "form", member: m })}
      onPin={() => pick({ kind: "pin", member: m })}
      onUnlock={() => runQuick("unlock", m)}
      onDeactivate={() => pick({ kind: "deactivate", member: m })}
      onReactivate={() => runQuick("reactivate", m)}
    />
  )

  return (
    <div className="w-full space-y-5">
      <div className="flex items-end justify-between gap-3">
        <div>
          <Link
            to="/settings"
            className="flex items-center gap-1 text-sm font-medium text-red-600"
          >
            <ArrowLeft className="size-4" />
            {t("nav.settings")}
          </Link>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">
            {t("nav.accounts")}
          </h1>
        </div>
        <Button
          className="h-11 rounded-full bg-red-600 px-5 text-white shadow-md shadow-red-600/25 hover:bg-red-700"
          onClick={() => pick({ kind: "form", member: null })}
        >
          <UserPlus className="size-4" />
          {t("staff.add")}
        </Button>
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

      <ul className="grid items-start gap-3 md:grid-cols-2 min-[1700px]:grid-cols-3">{activeMembers.map(renderCard)}</ul>

      {inactiveMembers.length > 0 && (
        <section className="space-y-3">
          <h2 className="px-1 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
            {t("staff.inactive")} ({inactiveMembers.length})
          </h2>
          <ul className="grid items-start gap-3 md:grid-cols-2 min-[1700px]:grid-cols-3">{inactiveMembers.map(renderCard)}</ul>
        </section>
      )}

      {dialog?.kind === "form" && (
        <StaffFormDialog
          token={token}
          actorRole={actorRole}
          member={dialog.member}
          onClose={close}
        />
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