import type { Session } from "@/lib/api"

const KEY = "lunu-session"
// The server token lasts 12 hours, so we stop trusting the saved copy a bit earlier
const MAX_AGE_MS = 11 * 60 * 60 * 1000

type Stored = { session: Session; savedAt: number }

export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const stored = JSON.parse(raw) as Stored
    if (Date.now() - stored.savedAt > MAX_AGE_MS) {
      localStorage.removeItem(KEY)
      return null
    }
    return stored.session
  } catch {
    // storage unavailable or corrupted, treat as signed out
    return null
  }
}

export function saveSession(session: Session) {
  try {
    const stored: Stored = { session, savedAt: Date.now() }
    localStorage.setItem(KEY, JSON.stringify(stored))
  } catch {
    // storage unavailable, ignore
  }
}

export function clearSession() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // storage unavailable, ignore
  }
}