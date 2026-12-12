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
import { createSupplier, updateSupplier, type Supplier } from "@/lib/api"
import { restockErrorText } from "@/lib/error-text"

export function SupplierDialog({
  token,
  supplier,
  onClose,
}: {
  token: string
  supplier: Supplier | null // null = adding a new supplier
  onClose: () => void
}) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [name, setName] = useState(supplier?.name ?? "")
  const [phone, setPhone] = useState(supplier?.phone ?? "")
  const [notes, setNotes] = useState(supplier?.notes ?? "")
  const [error, setError] = useState("")

  const done = async () => {
    await qc.invalidateQueries({ queryKey: ["restock"] })
    onClose()
  }

  const save = useMutation({
    mutationFn: async () => {
      const input = {
        name: name.trim(),
        phone: phone.trim() || null,
        notes: notes.trim() || null,
      }
      if (supplier) await updateSupplier(token, supplier.id, input)
      else await createSupplier(token, input)
    },
    onSuccess: done,
    onError: (err) => setError(restockErrorText(t, err)),
  })

  const toggle = useMutation({
    mutationFn: async () => {
      await updateSupplier(token, supplier!.id, { active: !supplier!.active })
    },
    onSuccess: done,
    onError: (err) => setError(restockErrorText(t, err)),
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
            {supplier ? t("restock.editSupplier") : t("restock.newSupplier")}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="sup-name">{t("stock.name")}</Label>
            <Input
              id="sup-name"
              value={name}
              maxLength={60}
              autoComplete="off"
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="sup-phone">{t("restock.whatsapp")}</Label>
            <Input
              id="sup-phone"
              inputMode="tel"
              placeholder={t("restock.phoneHint")}
              value={phone}
              maxLength={20}
              autoComplete="off"
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="sup-notes">{t("restock.notes")}</Label>
            <Input
              id="sup-notes"
              value={notes}
              maxLength={200}
              autoComplete="off"
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}

          <DialogFooter className="gap-2">
            {supplier && (
              <Button
                type="button"
                variant="outline"
                disabled={toggle.isPending}
                onClick={() => {
                  setError("")
                  toggle.mutate()
                }}
              >
                {supplier.active ? t("restock.switchOff") : t("restock.switchOn")}
              </Button>
            )}
            <Button type="submit" disabled={name.trim().length === 0 || save.isPending}>
              {t("stock.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}