// Developer tool: sets a new PIN for the owner or a manager and prints the commands to run.
// It needs the same PIN_PEPPER the server uses (local: api\.dev.vars, live: the secret you set).
//
//   $env:PIN_PEPPER = "the-pepper"
//   node scripts\reset-pin.mjs owner 123456
//   node scripts\reset-pin.mjs manager 654321 "Manager Name"   (name is optional)
import { pbkdf2Sync, randomBytes } from "node:crypto"

const [role, pin, name] = process.argv.slice(2)
const pepper = process.env.PIN_PEPPER

if ((role !== "owner" && role !== "manager") || !/^\d{6}$/.test(pin ?? "") || !pepper) {
  console.log("Usage: set $env:PIN_PEPPER first, then: node scripts\\reset-pin.mjs owner|manager 123456 [name]")
  console.log("The PIN must be exactly 6 digits.")
  process.exit(1)
}

const salt = randomBytes(16).toString("hex")
const hash = pbkdf2Sync(pin + pepper, Buffer.from(salt, "hex"), 100000, 32, "sha256").toString("hex")
const who = name ? ` AND name='${name.replace(/'/g, "''")}'` : ""
const sql = `UPDATE staff SET pin_salt='${salt}', pin_hash='${hash}', failed_attempts=0, locked_until=NULL, pin_is_default=0, pin_changed_at=${Date.now()} WHERE role='${role}'${who};`

console.log("\nRun ONE of these from the api folder (local database, or the live one):\n")
console.log(`npx wrangler d1 execute lunumirisa-dev --local --command "${sql}"`)
console.log(`npx wrangler d1 execute lunumirisa-dev --remote --command "${sql}"`)