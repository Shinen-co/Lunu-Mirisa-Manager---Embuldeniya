const enc = new TextEncoder()

const toHex = (bytes: Uint8Array) =>
  [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")

export function randomSaltHex(): string {
  return toHex(crypto.getRandomValues(new Uint8Array(16)))
}

export async function hashPin(
  pin: string,
  saltHex: string,
  pepper: string
): Promise<string> {
  const salt = Uint8Array.from(
    (saltHex.match(/../g) ?? []).map((h) => parseInt(h, 16))
  )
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

export async function verifyPin(
  pin: string,
  saltHex: string,
  expectedHash: string,
  pepper: string
): Promise<boolean> {
  const actual = await hashPin(pin, saltHex, pepper)
  if (actual.length !== expectedHash.length) return false
  let diff = 0
  for (let i = 0; i < actual.length; i++) {
    diff |= actual.charCodeAt(i) ^ expectedHash.charCodeAt(i)
  }
  return diff === 0
}