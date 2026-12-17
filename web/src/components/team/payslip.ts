import type { PayType } from "@/lib/api"
import { displayPhone, rs } from "@/components/team/team-utils"

// The logo file inside web/public. Change this to use a different picture.
const LOGO_FILE = "lunu-logo.jpg"

// true = two copies on one A4 (Employee copy on top, Office copy below)
// false = one copy per page
const TWO_COPIES = true

const BRAND = {
  name: "Lunu Mirisa",
  tagline: "ගමේ රසට - ගමේ කෑම",
  place: "Embuldeniya",
}

export type Payslip = {
  no: string
  name: string
  job: string
  phone: string | null
  joinedOn: string | null
  payType: PayType
  rateCents: number
  workQtyX100: number
  monthLabel: string
  periodStart: string | null
  periodEnd: string | null
  paidOn: string
  method: "cash" | "bank" | "other"
  earnedCents: number
  adjustmentCents: number
  advances: { givenOn: string; amountCents: number; note: string | null }[]
  advancesCents: number
  netCents: number
  note: string | null
  paidBy: string
}

const ESC: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
}
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c] ?? c)

const day = (d: string) =>
  new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  })

const qty = (n: number) => String(n / 100)
const METHOD = { cash: "Cash", bank: "Bank transfer", other: "Other" }

// ---------- amount in words ----------

const ONES = [
  "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
  "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen",
  "Eighteen", "Nineteen",
]
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"]

function below1000(n: number): string {
  const parts: string[] = []
  if (n >= 100) {
    parts.push(`${ONES[Math.floor(n / 100)]} Hundred`)
    n %= 100
  }
  if (n >= 20) {
    parts.push(TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : ""))
  } else if (n > 0) {
    parts.push(ONES[n])
  }
  return parts.join(" ")
}

function words(n: number): string {
  if (n === 0) return "Zero"
  const parts: string[] = []
  const billions = Math.floor(n / 1_000_000_000)
  const millions = Math.floor((n % 1_000_000_000) / 1_000_000)
  const thousands = Math.floor((n % 1_000_000) / 1000)
  const rest = n % 1000
  if (billions) parts.push(`${below1000(billions)} Billion`)
  if (millions) parts.push(`${below1000(millions)} Million`)
  if (thousands) parts.push(`${below1000(thousands)} Thousand`)
  if (rest) parts.push(below1000(rest))
  return parts.join(" ")
}

function rupeesInWords(cents: number): string {
  const rupees = Math.floor(cents / 100)
  const c = cents % 100
  return `Rupees ${words(rupees)}${c ? ` and ${words(c)} Cents` : ""} Only`
}

// ---------- the page ----------

type Row = { label: string; detail: string; amount: number }

function rowsOf(p: Payslip): { earn: Row[]; less: Row[] } {
  const earn: Row[] = []
  if (p.payType === "monthly") {
    earn.push({ label: "Basic salary", detail: "Fixed monthly salary", amount: p.earnedCents })
  } else {
    const unit = p.payType === "daily" ? "days" : "hours"
    // The rate is worked out from what was actually paid, so old payslips never change
    const rate =
      p.workQtyX100 > 0 ? Math.round((p.earnedCents * 100) / p.workQtyX100) : p.rateCents
    earn.push({
      label: p.payType === "daily" ? "Daily wages" : "Hourly wages",
      detail: `${qty(p.workQtyX100)} ${unit} x ${rs(rate)}`,
      amount: p.earnedCents,
    })
  }
  if (p.adjustmentCents > 0) {
    earn.push({ label: "Bonus", detail: p.note ?? "", amount: p.adjustmentCents })
  }
  const less: Row[] = p.advances.map((a) => ({
    label: "Salary advance",
    detail: day(a.givenOn) + (a.note ? ` - ${a.note}` : ""),
    amount: a.amountCents,
  }))
  if (p.adjustmentCents < 0) {
    less.push({ label: "Deduction", detail: p.note ?? "", amount: -p.adjustmentCents })
  }
  return { earn, less }
}

function lines(rows: Row[], sign: string): string {
  return rows
    .map(
      (r) =>
        `<div class="line"><div>${esc(r.label)}${
          r.detail ? `<small>${esc(r.detail)}</small>` : ""
        }</div><span>${sign}${rs(r.amount)}</span></div>`
    )
    .join("")
}

function copyHtml(p: Payslip, logo: string, label: string): string {
  const { earn, less } = rowsOf(p)
  const gross = p.earnedCents + Math.max(p.adjustmentCents, 0)
  const deductions = p.advancesCents + Math.max(-p.adjustmentCents, 0)
  const period =
    p.periodStart && p.periodEnd ? `${day(p.periodStart)} - ${day(p.periodEnd)}` : p.monthLabel
  const generalNote = p.adjustmentCents === 0 && p.note ? p.note : ""
  const initial = esc(p.name.trim().charAt(0).toUpperCase() || "?")
  const contact = [p.phone ? displayPhone(p.phone) : "", p.joinedOn ? `Joined ${day(p.joinedOn)}` : ""]
    .filter(Boolean)
    .join("  |  ")

  return `<div class="copy">
  <header class="top">
    <div class="brand">
      <img class="logo" src="${esc(logo)}" alt="" onerror="this.style.display='none'">
      <div>
        <h1>${esc(BRAND.name)}</h1>
        <p>${esc(BRAND.tagline)} · ${esc(BRAND.place)}</p>
      </div>
    </div>
    <div class="doc">
      <h2>PAYSLIP</h2>
      <span class="month">${esc(p.monthLabel)}</span>
      <p>No. ${esc(p.no)}</p>
    </div>
  </header>
  <div class="rule"></div>

  <div class="info">
    <div class="who">
      <div class="avatar">${initial}</div>
      <div>
        <h3>${esc(p.name)}</h3>
        <span class="pill">${esc(p.job)}</span>
        ${contact ? `<p>${esc(contact)}</p>` : ""}
      </div>
    </div>
    <div class="cell"><label>Salary period</label><b>${esc(period)}</b></div>
    <div class="cell"><label>Paid on</label><b>${esc(day(p.paidOn))}</b><small>${esc(METHOD[p.method])}</small></div>
  </div>

  <div class="cols">
    <div class="panel">
      <h3>Earnings</h3>
      ${lines(earn, "")}
      <div class="total"><span>Total earnings</span><b>${rs(gross)}</b></div>
    </div>
    <div class="panel">
      <h3>Deductions</h3>
      ${less.length > 0 ? lines(less, "- ") : `<p class="none">No advances or deductions.</p>`}
      <div class="total"><span>Total deductions</span><b>${deductions > 0 ? "- " : ""}${rs(deductions)}</b></div>
    </div>
  </div>

  <div class="net">
    <div>
      <span class="lbl">Net pay</span>
      <b class="amt">${rs(p.netCents)}</b>
      <em>${esc(rupeesInWords(p.netCents))}</em>
    </div>
    <div class="stamp"><b>PAID</b><small>${esc(day(p.paidOn))}</small></div>
  </div>
  ${generalNote ? `<p class="note"><b>Note:</b> ${esc(generalNote)}</p>` : ""}

  <div class="sign">
    <div>Prepared by<small>${esc(p.paidBy || "Name / Date")}</small></div>
    <div>Authorised by (Manager)<small>Name / Date</small></div>
    <div>Received by (Employee)<small>${esc(p.name)}</small></div>
  </div>

  <footer class="foot"><b>${esc(label)}</b><span>Computer-generated payslip. Thank you for being part of ${esc(BRAND.name)}.</span></footer>
</div>`
}

function pageHtml(p: Payslip, logo: string): string {
  const { earn, less } = rowsOf(p)
  // Few rows: both copies fit on one page. Many rows: one full page per copy.
  const compact = TWO_COPIES && Math.max(earn.length, less.length) <= 3
  if (compact) {
    return `<section class="page">${copyHtml(p, logo, "Employee copy")}<div class="cut"><span>CUT HERE</span></div>${copyHtml(p, logo, "Office copy")}</section>`
  }
  const labels = TWO_COPIES ? ["Employee copy", "Office copy"] : ["Employee copy"]
  return labels
    .map((label) => `<section class="page single">${copyHtml(p, logo, label)}</section>`)
    .join("")
}

const CSS = `
@page { size: A4; margin: 0 }
* { box-sizing: border-box }
body { margin: 0; font-family: "Segoe UI", Arial, "Noto Sans Sinhala", sans-serif; color: #231c16; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact }
.page { width: 210mm; height: 296mm; margin: 0 auto; display: flex; flex-direction: column; overflow: hidden; background: #fff; page-break-after: always }
.page:last-child { page-break-after: auto }
.page.single { height: auto; min-height: 296mm; overflow: visible }
.copy { position: relative; flex: 0 0 auto; height: 147mm; padding: 8mm 13mm 5mm; display: flex; flex-direction: column; overflow: hidden }
.page.single .copy { height: auto; flex: 1; padding: 14mm 16mm 9mm; overflow: visible }
.cut { position: relative; height: 0; margin: 0 6mm; border-top: 1.4px dashed #c8b79d }
.cut span { position: absolute; left: 50%; top: -7px; transform: translateX(-50%); background: #fff; padding: 0 10px; font-size: 8.5px; letter-spacing: 2px; color: #a8977e }
.top { display: flex; justify-content: space-between; align-items: center; gap: 14px }
.brand { display: flex; align-items: center; gap: 12px }
.logo { width: 17mm; height: 17mm; border-radius: 50%; object-fit: cover; background: #111; box-shadow: 0 0 0 1.1mm #fff, 0 0 0 1.7mm #d9a441 }
.brand h1 { margin: 0; font-family: Georgia, "Times New Roman", serif; font-size: 23px; letter-spacing: .5px; color: #8f1616 }
.brand p { margin: 2px 0 0; font-size: 10.5px; color: #7a6a58 }
.doc { text-align: right }
.doc h2 { margin: 0; font-size: 10.5px; letter-spacing: 5px; color: #b88a2b; font-weight: 700 }
.doc .month { display: block; margin-top: 2px; font-family: Georgia, "Times New Roman", serif; font-size: 20px; font-weight: 700 }
.doc p { margin: 2px 0 0; font-size: 10px; color: #8a7a66 }
.rule { height: 2px; margin: 3.5mm 0 4mm; background: linear-gradient(90deg, #b91c1c 0 30%, #eadfce 30% 100%) }
.info { display: grid; grid-template-columns: 1.75fr 1fr 1fr; gap: 5mm; align-items: center }
.who { display: flex; gap: 10px; align-items: center; min-width: 0 }
.avatar { width: 12mm; height: 12mm; flex-shrink: 0; border-radius: 50%; background: #fbe9e9; color: #b91c1c; font-size: 18px; font-weight: 700; display: flex; align-items: center; justify-content: center }
.who h3 { margin: 0; font-size: 16px }
.pill { display: inline-block; margin-top: 3px; background: #b91c1c; color: #fff; border-radius: 99px; padding: 1px 9px; font-size: 9.5px; letter-spacing: .6px }
.who p { margin: 3px 0 0; font-size: 10.5px; color: #7a6a58 }
.cell { border-left: 1px solid #eadfce; padding-left: 5mm }
.cell label { display: block; font-size: 8.5px; letter-spacing: 1.6px; text-transform: uppercase; color: #9a8a76 }
.cell b { display: block; margin-top: 2px; font-size: 12px }
.cell small { color: #7a6a58; font-size: 10.5px }
.cols { display: grid; grid-template-columns: 1fr 1fr; gap: 7mm; margin-top: 4.5mm }
.panel { display: flex; flex-direction: column }
.panel h3 { margin: 0 0 1mm; padding-bottom: 5px; border-bottom: 1.5px solid #231c16; font-size: 9px; letter-spacing: 2px; text-transform: uppercase; color: #8f1616 }
.line { display: flex; justify-content: space-between; gap: 10px; padding: 5px 0; border-bottom: 1px solid #f0e7d9; font-size: 11.5px; font-weight: 600 }
.line small { display: block; margin-top: 1px; font-size: 9.5px; font-weight: 400; color: #8a7a66 }
.line span { white-space: nowrap }
.none { margin: 8px 0; font-size: 11px; color: #9a8a76 }
.total { display: flex; justify-content: space-between; margin-top: auto; padding-top: 6px; font-size: 11.5px; font-weight: 700 }
.net { margin-top: 4.5mm; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 3.5mm 6mm; background: #fbf5ec; border-left: 2.2mm solid #b91c1c; border-radius: 3mm }
.net .lbl { display: block; font-size: 9px; letter-spacing: 3px; text-transform: uppercase; color: #8a7a66 }
.net .amt { display: block; font-family: Georgia, "Times New Roman", serif; font-size: 28px; line-height: 1.15; color: #b91c1c }
.net em { display: block; font-style: normal; font-size: 10px; color: #6b5d4d }
.stamp { flex-shrink: 0; transform: rotate(-7deg); border: 1.6px solid #b91c1c; color: #b91c1c; border-radius: 6px; padding: 3px 14px; text-align: center }
.stamp b { display: block; font-size: 16px; letter-spacing: 4px }
.stamp small { display: block; font-size: 8.5px; letter-spacing: 1px }
.note { margin: 3mm 0 0; font-size: 10.5px; color: #5a4c3c }
.sign { margin-top: auto; padding-top: 11mm; display: grid; grid-template-columns: repeat(3, 1fr); gap: 9mm }
.sign div { border-top: 1.2px solid #231c16; padding-top: 4px; text-align: center; font-size: 10px; font-weight: 600 }
.sign small { display: block; margin-top: 1px; font-size: 9px; font-weight: 400; color: #8a7a66 }
.foot { margin-top: 4mm; display: flex; justify-content: space-between; gap: 10px; font-size: 9px; color: #9a8a76 }
.foot b { letter-spacing: 1.5px; text-transform: uppercase; color: #8f1616 }
.page.single .cols { margin-top: 8mm }
.page.single .net { margin-top: 8mm }
.page.single .sign { padding-top: 24mm }
@media screen { body { background: #e9e3d9; padding: 16px 0 } .page { box-shadow: 0 2px 14px rgba(0,0,0,.15); margin-bottom: 16px } }
@media print { body { background: #fff } }
`

// Opens a print window with the payslips. Returns false if the browser blocked it.
export function printPayslips(list: Payslip[]): boolean {
  if (list.length === 0) return false
  const w = window.open("", "_blank")
  if (!w) return false
  const logo = new URL(`${import.meta.env.BASE_URL}${LOGO_FILE}`, window.location.href).href
  const title =
    list.length === 1
      ? `Payslip - ${list[0].name} - ${list[0].monthLabel}`
      : `Payslips - ${list[0].monthLabel}`
  w.document.open()
  w.document.write(
    `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>${list
      .map((p) => pageHtml(p, logo))
      .join("")}<script>window.addEventListener("load",function(){setTimeout(function(){window.focus();window.print()},450)})<\/script></body></html>`
  )
  w.document.close()
  return true
}