import type { Role } from "@/lib/roles"

export const API_URL: string =
  import.meta.env.VITE_API_URL ?? "http://localhost:8787"

// A random ID per device, kept in the browser, so the server can slow down
// one device without blocking the whole Wi-Fi network.
function getDeviceId(): string {
  try {
    let id = localStorage.getItem("deviceId")
    if (!id) {
      id = crypto.randomUUID()
      localStorage.setItem("deviceId", id)
    }
    return id
  } catch {
    return ""
  }
}

export type ApiStaff = {
  id: string
  name: string
  role: Role
    locked: boolean
  lockedUntil: number | null
  pinLength: number
}

export type SessionUser = {
  id: string
  name: string
  role: Role
  branchId: string | null
}

export type Session = { token: string; user: SessionUser }

export async function fetchStaff(branchId: string): Promise<ApiStaff[]> {
  const res = await fetch(`${API_URL}/api/branches/${branchId}/staff`)
  if (!res.ok) throw new Error("staff_failed")
  return res.json()
}

export type LoginResult =
  | { ok: true; session: Session }
  | { ok: false; error: "invalid"; triesLeft?: number }
  | { ok: false; error: "locked" | "too_many"; retryAfterSeconds: number }
  | { ok: false; error: "network" | "bad_request" }

export async function login(staffId: string, pin: string): Promise<LoginResult> {
  try {
    const res = await fetch(`${API_URL}/api/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Device-Id": getDeviceId(),
      },
      body: JSON.stringify({ staffId, pin }),
    })
    const data = await res.json().catch(() => ({}))
    if (res.ok) return { ok: true, session: data as Session }
    if (res.status === 423 || res.status === 429) {
      return {
        ok: false,
        error: res.status === 423 ? "locked" : "too_many",
        retryAfterSeconds: Number(data.retryAfterSeconds) || 900,
      }
    }
    if (res.status === 401) {
      return { ok: false, error: "invalid", triesLeft: data.triesLeft }
    }
    return { ok: false, error: "bad_request" }
  } catch {
    return { ok: false, error: "network" }
  }
}