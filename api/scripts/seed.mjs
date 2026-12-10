import { readFileSync, writeFileSync } from "node:fs"
const varsFile = process.argv[2] ?? ".dev.vars"
const outFile = process.argv[3] ?? "seed.local.sql"

const vars = Object.fromEntries(
  readFileSync(varsFile, "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const i = line.indexOf("=")
      return [line.slice(0, i), line.slice(i + 1)]
    })
)
const pepper = vars.PIN_PEPPER
const enc = new TextEncoder()

const toHex = (bytes) =>
  [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")

async function hashPin(pin, saltHex) {
  const salt = Uint8Array.from(saltHex.match(/../g).map((h) => parseInt(h, 16)))
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(pin + pepper),
    "PBKDF2",
    false,
    ["deriveBits"]
  )
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: 100000 },
    key,
    256
  )
  return toHex(new Uint8Array(bits))
}

const people = [
    { name: "Owner", role: "owner", pin: "111111", branch: null },
  { name: "Manager", role: "manager", pin: "222222", branch: "embuldeniya" },
    { name: "Cashier", role: "cashier", pin: "3333", branch: "embuldeniya" },
  { name: "Waiter", role: "waiter", pin: "5555", branch: "embuldeniya" },
  { name: "Kitchen", role: "kitchen", pin: "6666", branch: "embuldeniya" },
  { name: "Delivery Desk", role: "delivery", pin: "4444", branch: "embuldeniya" },

]

const now = Date.now()
let sql = "DELETE FROM staff;\nDELETE FROM branches;\n"
sql += `INSERT INTO branches (id, name, created_at) VALUES ('embuldeniya', 'Embuldeniya', ${now});\n`

for (const p of people) {
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)))
  const hash = await hashPin(p.pin, salt)
  const branch = p.branch ? `'${p.branch}'` : "NULL"
  sql += `INSERT INTO staff (id, branch_id, name, role, pin_hash, pin_salt, active, failed_attempts, created_at) VALUES ('${crypto.randomUUID()}', ${branch}, '${p.name}', '${p.role}', '${hash}', '${salt}', 1, 0, ${now});\n`
}

writeFileSync(outFile, sql)
console.log("Wrote seed.local.sql with", people.length, "staff")