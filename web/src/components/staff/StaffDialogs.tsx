import { useState, type FormEvent } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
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
import {
  createStaff,
  resetStaffPin,
  setStaffActive,
  updateStaff,
  type StaffMember,
} from "@/lib/api"
import { staffErrorText } from "@/lib/error-text"
import { ROLES, canManageRole, pinLengthFor, type Role } from "@/lib/roles"
import { cn } from "@/lib/utils"

// After a successful change: refresh the list, then close the dialog
function useDone(onClose: () => void) {
  const qc = useQueryClient()
  return async () => {
    await qc.invalidateQueries({ queryKey: ["staff"] })
    onClose()
  }
}

// ---------- Add or edit ----------

export function StaffFormDialog({
  token,
  actorRole,
  member,
  onClose,
}: {
  token: string
  actorRole: Role
  member: StaffMember | null // null = adding a new person
  onClose: () => void
}) {
  const { t } = useTranslation()
  const done = useDone(onClose)

  // Only roles this person may manage; when editing, only roles with the same PIN length
  const roleOptions = ROLES.filter(
    (r) =>
      canManageRole(actorRole, r) &&
      (!member || pinLengthFor(r) === pinLengthFor(member.role))
  )
  const [name, setName] = useState(member?.name ?? "")
  const [role, setRole] = useState<Role>(member?.role ?? roleOptions[0])
  const [pin, setPin] = useState("")
  const [error, setError] = useState("")
  const pinLen = pinLengthFor(role)

  const save = useMutation({
    mutationFn: async () => {
      if (!member) return createStaff(token, { name: name.trim(), role, pin })
      const patch: { name?: string; role?: Role } = {}
      if (name.trim() !== member.name) patch.name = name.trim()
      if (role !== member.role) patch.role = role
      if (Object.keys(patch).length === 0) return { ok: true }
      return updateStaff(token, member.id, patch)
    },
    onSuccess: done,
    onError: (err) => setError(staffErrorText(t, err, role)),
  })

  const canSave =
    name.trim().length > 0 &&
    (member !== null || pin.length === pinLen) &&
    !save.isPending

  function submit(e: FormEvent) {
    e.preventDefault()
    setError("")
    save.mutate()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{member ? t("staff.edit") : t("staff.add")}</DialogTitle>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="staff-name">{t("staff.name")}</Label>
            <Input
              id="staff-name"
              value={name}
              maxLength={40}
              autoComplete="off"
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label>{t("staff.role")}</Label>
            <div className="flex flex-wrap gap-2">
              {roleOptions.map((r) => (
                <button
                  key={r}
                  type="button"
                  disabled={member?.isSelf}
                  onClick={() => {
                    setRole(r)
                    if (pinLengthFor(r) !== pinLen) setPin("")
                  }}
                  className={cn(
                    "touch-manipulation select-none rounded-full px-4 py-2 text-sm font-medium disabled:opacity-50",
                    r === role
                      ? "bg-red-600 text-white"
                      : "bg-white text-neutral-700 ring-1 ring-black/10"
                  )}
                >
                  {t(`roles.${r}`)}
                </button>
              ))}
            </div>
          </div>

          {!member && (
            <div className="space-y-2">
              <Label htmlFor="staff-pin">{t("staff.pin", { n: pinLen })}</Label>
              <Input
                id="staff-pin"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={pinLen}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              />
            </div>
          )}

          {error && <p className="text-sm text-red-600">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("staff.cancel")}
            </Button>
            <Button type="submit" disabled={!canSave}>
              {member ? t("staff.save") : t("staff.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ---------- Reset PIN ----------

export function ResetPinDialog({
  token,
  member,
  onClose,
}: {
  token: string
  member: StaffMember
  onClose: () => void
}) {
  const { t } = useTranslation()
  const done = useDone(onClose)
  const [pin, setPin] = useState("")
  const [error, setError] = useState("")
  const pinLen = pinLengthFor(member.role)

  const save = useMutation({
    mutationFn: () => resetStaffPin(token, member.id, pin),
    onSuccess: done,
    onError: (err) => setError(staffErrorText(t, err, member.role)),
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    setError("")
    save.mutate()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {t("staff.resetPin")}: {member.name}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="new-pin">{t("staff.newPin", { n: pinLen })}</Label>
            <Input
              id="new-pin"
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              maxLength={pinLen}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            />
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("staff.cancel")}
            </Button>
            <Button type="submit" disabled={pin.length !== pinLen || save.isPending}>
              {t("staff.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ---------- Deactivate (asks first; reactivating needs no question) ----------

export function DeactivateDialog({
  token,
  member,
  onClose,
}: {
  token: string
  member: StaffMember
  onClose: () => void
}) {
  const { t } = useTranslation()
  const done = useDone(onClose)
  const [error, setError] = useState("")

  const save = useMutation({
    mutationFn: () => setStaffActive(token, member.id, false),
    onSuccess: done,
    onError: (err) => setError(staffErrorText(t, err)),
  })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("staff.deactivateTitle", { name: member.name })}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-neutral-600">{t("staff.deactivateText")}</p>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("staff.cancel")}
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
            {t("staff.deactivate")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}