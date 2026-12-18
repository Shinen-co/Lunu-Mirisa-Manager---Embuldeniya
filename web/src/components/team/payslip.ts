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

  // The four boxes under the employee card (worked out from what was paid)
  const basis =
    p.payType === "monthly" ? "Monthly salary" : p.payType === "daily" ? "Daily wage" : "Hourly wage"
  const per = p.payType === "monthly" ? "month" : p.payType === "daily" ? "day" : "hour"
  const rate =
    p.payType === "monthly"
      ? p.earnedCents
      : p.workQtyX100 > 0
        ? Math.round((p.earnedCents * 100) / p.workQtyX100)
        : p.rateCents
  const worked =
    p.payType === "monthly"
      ? "Full month"
      : `${qty(p.workQtyX100)} ${p.payType === "daily" ? "days" : "hours"}`
  const advanceText = p.advancesCents > 0 ? rs(p.advancesCents) : "None"

  return `<div class="copy">
  <header class="band">
    <div class="brand">
      <img class="logo" src="${esc(logo)}" alt="" onerror="this.style.display='none'">
      <div>
        <h1>${esc(BRAND.name)}</h1>
        <p>${esc(BRAND.tagline)} · ${esc(BRAND.place)}</p>
      </div>
    </div>
    <div class="doc">
      <span class="tag">PAYSLIP</span>
      <b>${esc(p.monthLabel)}</b>
      <small>No. ${esc(p.no)}</small>
    </div>
  </header>

  <div class="emp">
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

  <div class="strip">
    <div><label>Pay basis</label><b>${esc(basis)}</b></div>
    <div><label>Rate</label><b>${rs(rate)} / ${per}</b></div>
    <div><label>Worked</label><b>${esc(worked)}</b></div>
    <div><label>Advances taken</label><b>${esc(advanceText)}</b></div>
  </div>

  <div class="cols">
    <div class="panel">
      <h3>Earnings</h3>
      ${lines(earn, "")}
      <div class="total"><span>Total earnings</span><b>${rs(gross)}</b></div>
    </div>
    <div class="panel less">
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
.copy { position: relative; flex: 0 0 auto; height: 147mm; padding: 6mm 12mm 3mm; display: flex; flex-direction: column; overflow: hidden }
.page.single .copy { height: auto; flex: 1; padding: 14mm 16mm 9mm; overflow: visible }
.cut { position: relative; height: 0; margin: 0 6mm; border-top: 1.4px dashed #c8b79d }
.cut span { position: absolute; left: 50%; top: -7px; transform: translateX(-50%); background: #fff; padding: 0 10px; font-size: 8.5px; letter-spacing: 2px; color: #a8977e }

.band { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 2.5mm 5.5mm; color: #fff; background: linear-gradient(115deg, #6e0f0f 0%, #a31919 60%, #b91c1c 100%); border-radius: 3mm; border-bottom: 1.1mm solid #d9a441 }
.brand { display: flex; align-items: center; gap: 11px }
.logo { width: 14mm; height: 14mm; border-radius: 50%; object-fit: cover; background: #111; box-shadow: 0 0 0 .7mm #fff, 0 0 0 1.2mm #d9a441 }
.brand h1 { margin: 0; font-family: Georgia, "Times New Roman", serif; font-size: 22px; letter-spacing: .6px }
.brand p { margin: 2px 0 0; font-size: 10px; color: rgba(255,255,255,.82) }
.doc { text-align: right }
.doc .tag { display: block; font-size: 9px; letter-spacing: 5px; font-weight: 700; color: #f3d58a }
.doc b { display: block; margin-top: 2px; font-family: Georgia, "Times New Roman", serif; font-size: 19px }
.doc small { display: block; margin-top: 1px; font-size: 9.5px; color: rgba(255,255,255,.78) }

.emp { display: grid; grid-template-columns: 1.55fr 1fr 1fr; gap: 4mm; align-items: center; margin-top: 2.8mm; padding: 2.2mm 4mm; background: #fffdf9; border: 1px solid #eadfce; border-radius: 3mm }
.who { display: flex; gap: 10px; align-items: center; min-width: 0 }
.avatar { width: 11mm; height: 11mm; flex-shrink: 0; border-radius: 50%; background: #fbe9e9; color: #b91c1c; font-size: 17px; font-weight: 700; display: flex; align-items: center; justify-content: center }
.who h3 { margin: 0; font-size: 15px }
.pill { display: inline-block; margin-top: 2px; background: #b91c1c; color: #fff; border-radius: 99px; padding: 1px 9px; font-size: 9px; letter-spacing: .6px }
.who p { margin: 3px 0 0; font-size: 10px; color: #7a6a58 }
.cell { border-left: 1px solid #eadfce; padding-left: 4mm }
.cell label { display: block; font-size: 8px; letter-spacing: 1.5px; text-transform: uppercase; color: #9a8a76 }
.cell b { display: block; margin-top: 2px; font-size: 11.5px }
.cell small { color: #7a6a58; font-size: 10px }

.strip { display: grid; grid-template-columns: repeat(4, 1fr); margin-top: 2.2mm; padding: 1.6mm 0; background: #faf3e6; border-radius: 2.5mm }
.strip div { padding: 0 4mm; border-left: 1px solid #eadcc4 }
.strip div:first-child { border-left: 0 }
.strip label { display: block; font-size: 7.5px; letter-spacing: 1.4px; text-transform: uppercase; color: #9a8a76 }
.strip b { display: block; margin-top: 1px; font-size: 10.5px }

.cols { display: grid; grid-template-columns: 1fr 1fr; gap: 5mm; margin-top: 2.8mm }
.panel { display: flex; flex-direction: column; border: 1px solid #eadfce; border-radius: 2.4mm; overflow: hidden }
.panel h3 { margin: 0; padding: 1.5mm 3mm; font-size: 8px; letter-spacing: 2px; text-transform: uppercase; color: #fff; background: #231c16 }
.panel.less h3 { background: #8f1616 }
.line { display: flex; justify-content: space-between; gap: 10px; padding: 1.3mm 3mm; border-bottom: 1px solid #f0e7d9; font-size: 11px; font-weight: 600 }
.line small { display: block; margin-top: 1px; font-size: 9px; font-weight: 400; color: #8a7a66 }
.line span { white-space: nowrap; font-variant-numeric: tabular-nums }
.none { margin: 0; padding: 2.5mm 3mm; font-size: 10.5px; color: #9a8a76 }
.total { display: flex; justify-content: space-between; margin-top: auto; padding: 1.6mm 3mm; background: #f7efe2; font-size: 11px; font-weight: 700 }

.net { margin-top: 2.8mm; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 2.6mm 6mm; color: #fff; background: linear-gradient(115deg, #231c16, #3b2d22); border-radius: 3mm; border-left: 2.2mm solid #d9a441 }
.net .lbl { display: block; font-size: 8.5px; letter-spacing: 3px; text-transform: uppercase; color: #d9c9a8 }
.net .amt { display: block; font-family: Georgia, "Times New Roman", serif; font-size: 26px; line-height: 1.15; color: #f3d58a }
.net em { display: block; font-style: normal; font-size: 9.5px; color: rgba(255,255,255,.72) }
.stamp { flex-shrink: 0; transform: rotate(-7deg); border: 1.6px solid #86efac; color: #86efac; border-radius: 6px; padding: 3px 14px; text-align: center }
.stamp b { display: block; font-size: 15px; letter-spacing: 4px }
.stamp small { display: block; font-size: 8px; letter-spacing: 1px }

.note { margin: 2.5mm 0 0; font-size: 10px; color: #5a4c3c }
.sign { margin-top: auto; padding-top: 6mm; display: grid; grid-template-columns: repeat(3, 1fr); gap: 9mm }
.sign div { border-top: 1.2px solid #231c16; padding-top: 3px; text-align: center; font-size: 9.5px; font-weight: 600 }
.sign small { display: block; margin-top: 1px; font-size: 8.5px; font-weight: 400; color: #8a7a66 }
.foot { margin-top: 2.5mm; display: flex; justify-content: space-between; gap: 10px; font-size: 8.5px; color: #9a8a76 }
.foot b { letter-spacing: 1.5px; text-transform: uppercase; color: #8f1616 }

.page.single .emp { margin-top: 6mm }
.page.single .strip { margin-top: 4mm }
.page.single .cols { margin-top: 7mm }
.page.single .net { margin-top: 7mm }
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