import { useEffect, useMemo, useState, type ReactNode } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { ArrowLeft, EllipsisVertical, UserPlus } from "lucide-react"
import { useTranslation } from "react-i18next"
import {
  DeactivateDialog,
  ResetPinDialog,
  StaffFormDialog,
} from "@/components/staff/StaffDialogs"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  ApiError,
  listStaff,
  setStaffActive,
  unlockStaff,
  type StaffMember,
} from "@/lib/api"
import { useAuth } from "@/lib/auth-context"
import { staffErrorText } from "@/lib/error-text"
import { ROLES } from "@/lib/roles"
import { cn } from "@/lib/utils"

type DialogState =
  | { kind: "form"; member: StaffMember | null }
  | { kind: "pin"; member: StaffMember }
  | { kind: "deactivate"; member: StaffMember }
  | null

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

export default function StaffPage() {
  const { t } = useTranslation()
  const { session, logout } = useAuth()
  const qc = useQueryClient()
  const token = session.token
  const actorRole = session.user.role
  const [dialog, setDialog] = useState<DialogState>(null)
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
          Number(b.active) - Number(a.active) ||
          ROLES.indexOf(a.role) - ROLES.indexOf(b.role) ||
          a.name.localeCompare(b.name)
      ),
    [query.data]
  )

  const close = () => setDialog(null)

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center justify-between gap-3">
                <div>
          <Link
            to="/settings"
            className="flex items-center gap-1 text-sm font-medium text-red-600"
          >
            <ArrowLeft className="size-4" />
            {t("nav.settings")}
          </Link>
          <h1 className="text-2xl font-semibold">{t("nav.accounts")}</h1>
        </div>
        <Button onClick={() => setDialog({ kind: "form", member: null })}>
          <UserPlus className="size-4" />
          {t("staff.add")}
        </Button>
      </div>

      {actionError && <p className="text-sm text-red-600">{actionError}</p>}

      {query.isPending && <p className="text-neutral-500">…</p>}

      {query.isError && (
        <div className="space-y-3">
          <p className="text-sm text-red-600">{t("staff.errors.generic")}</p>
          <Button variant="outline" onClick={() => query.refetch()}>
            {t("login.retry")}
          </Button>
        </div>
      )}

      <ul className="space-y-2">
        {members.map((m) => (
          <li
            key={m.id}
            className={cn(
              "flex items-center gap-3 rounded-2xl border border-white/70 bg-white/70 p-3 shadow-sm backdrop-blur",
              !m.active && "opacity-60"
            )}
          >
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-red-50 text-lg font-semibold text-red-600">
              {m.name.trim().charAt(0).toUpperCase()}
            </span>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="truncate font-semibold">{m.name}</span>
                {m.isSelf && <Chip>{t("staff.you")}</Chip>}
                {m.locked && <Chip tone="amber">{t("staff.locked")}</Chip>}
                {!m.active && <Chip>{t("staff.inactive")}</Chip>}
              </div>
              <div className="text-sm text-neutral-500">{t(`roles.${m.role}`)}</div>
            </div>

            {m.canManage ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label={t("staff.edit")}>
                    <EllipsisVertical className="size-5" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    onSelect={() => setDialog({ kind: "form", member: m })}
                  >
                    {t("staff.edit")}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => setDialog({ kind: "pin", member: m })}
                  >
                    {t("staff.resetPin")}
                  </DropdownMenuItem>
                  {m.locked && (
                    <DropdownMenuItem
                      onSelect={() => quick.mutate({ kind: "unlock", member: m })}
                    >
                      {t("staff.unlock")}
                    </DropdownMenuItem>
                  )}
                  {m.active && !m.isSelf && (
                    <DropdownMenuItem
                      onSelect={() => setDialog({ kind: "deactivate", member: m })}
                    >
                      {t("staff.deactivate")}
                    </DropdownMenuItem>
                  )}
                  {!m.active && (
                    <DropdownMenuItem
                      onSelect={() => quick.mutate({ kind: "reactivate", member: m })}
                    >
                      {t("staff.reactivate")}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              !m.isSelf && (
                <span className="text-xs text-neutral-400">{t("staff.ownerOnly")}</span>
              )
            )}
          </li>
        ))}
      </ul>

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