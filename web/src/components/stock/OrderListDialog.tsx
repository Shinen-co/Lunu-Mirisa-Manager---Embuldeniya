import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui-kit/dialog"
import { getOrderList } from "@/lib/api"
import { formatRs } from "@/lib/money"
import { formatQty } from "@/lib/units"

const SHOP_NAME = "Lunu Mirisa"

type Group = {
  key: string
  name: string | null
  phone: string | null
  lines: { name: string; qtyText: string; est: number | null }[]
  est: number
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

// Prints through a hidden frame, so no pop-up window is needed
function printHtml(html: string) {
  const frame = document.createElement("iframe")
  frame.style.cssText =
    "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden"
  document.body.appendChild(frame)
  const doc = frame.contentDocument
  if (!doc) {
    frame.remove()
    return
  }
  doc.open()
  doc.write(html)
  doc.close()
  setTimeout(() => {
    frame.contentWindow?.focus()
    frame.contentWindow?.print()
    setTimeout(() => frame.remove(), 1500)
  }, 250)
}

export function OrderListDialog({
  token,
  onClose,
}: {
  token: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState("")
  const query = useQuery({
    queryKey: ["stock", "order-list"],
    queryFn: () => getOrderList(token),
  })

  const groups: Group[] = []
  for (const i of query.data?.items ?? []) {
    if (i.suggestedQty <= 0) continue
    const key = i.supplierId ?? "none"
    let g = groups.find((x) => x.key === key)
    if (!g) {
      g = { key, name: i.supplierName, phone: i.supplierPhone, lines: [], est: 0 }
      groups.push(g)
    }
    g.lines.push({
      name: i.name,
      qtyText: formatQty(i.suggestedQty, i.unit),
      est: i.estCostCents,
    })
    g.est += i.estCostCents ?? 0
  }
  groups.sort((a, b) => (a.name === null ? 1 : b.name === null ? -1 : a.name.localeCompare(b.name)))

  const messageFor = (g: Group) =>
    [
      t("orderList.header", { shop: SHOP_NAME }),
      ...g.lines.map((l) => `- ${l.name}: ${l.qtyText}`),
      t("orderList.footer"),
    ].join("\n")

  function copy(g: Group) {
    navigator.clipboard?.writeText(messageFor(g)).catch(() => undefined)
    setCopied(g.key)
  }

  function whatsapp(g: Group) {
    window.open(
      `https://wa.me/${g.phone}?text=${encodeURIComponent(messageFor(g))}`,
      "_blank"
    )
  }

  function print() {
    const date = new Date().toLocaleDateString("en-GB")
    const body = groups
      .map(
        (g) =>
          `<h2>${esc(g.name ?? t("orderList.noSupplier"))}</h2><ul>${g.lines
            .map((l) => `<li>${esc(l.name)}: <b>${esc(l.qtyText)}</b></li>`)
            .join("")}</ul>`
      )
      .join("")
    printHtml(
      `<!doctype html><html><head><meta charset="utf-8"><title>${esc(
        t("orderList.title")
      )}</title><style>body{font-family:Arial,sans-serif;padding:24px}h1{font-size:20px;margin:0 0 4px}p{color:#666;margin:0 0 16px}h2{font-size:16px;margin:18px 0 6px;border-bottom:1px solid #ccc;padding-bottom:4px}li{font-size:15px;margin:4px 0}</style></head><body><h1>${esc(
        SHOP_NAME
      )}: ${esc(t("orderList.title"))}</h1><p>${date}</p>${body}</body></html>`
    )
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[92svh] overflow-y-auto sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle>{t("orderList.title")}</DialogTitle>
          <p className="text-sm text-neutral-500">{t("orderList.hint")}</p>
        </DialogHeader>

        {query.isPending && <p className="text-neutral-500">…</p>}
        {query.isError && <p className="text-sm text-red-600">{t("stock.errors.generic")}</p>}
        {query.isSuccess && groups.length === 0 && (
          <p className="py-6 text-center text-neutral-500">{t("orderList.empty")}</p>
        )}

        <div className="space-y-3">
          {groups.map((g) => (
            <div key={g.key} className="rounded-2xl border border-black/5 bg-neutral-50 p-4">
              <div className="flex items-baseline justify-between gap-3">
                <div className="font-semibold">{g.name ?? t("orderList.noSupplier")}</div>
                {g.est > 0 && (
                  <div className="text-xs text-neutral-500">
                    {t("orderList.about", { value: formatRs(g.est) })}
                  </div>
                )}
              </div>
              <ul className="mt-2 space-y-1 text-sm">
                {g.lines.map((l) => (
                  <li key={l.name} className="flex justify-between gap-3">
                    <span className="min-w-0 truncate">{l.name}</span>
                    <span className="shrink-0 font-semibold">{l.qtyText}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex flex-wrap gap-2">
                {g.phone && (
                  <Button
                    className="h-10 rounded-full bg-emerald-600 px-4 text-white hover:bg-emerald-700"
                    onClick={() => whatsapp(g)}
                  >
                    {t("orderList.send")}
                  </Button>
                )}
                <Button variant="outline" className="h-10 rounded-full px-4" onClick={() => copy(g)}>
                  {copied === g.key ? t("orderList.copied") : t("orderList.copy")}
                </Button>
              </div>
            </div>
          ))}
        </div>

        {groups.length > 0 && (
          <Button variant="outline" className="h-11 w-full rounded-full" onClick={print}>
            {t("orderList.print")}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  )
}