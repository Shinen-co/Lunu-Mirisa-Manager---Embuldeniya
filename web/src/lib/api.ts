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


// ---------- Staff management (owner and manager only) ----------

export type StaffMember = {
  id: string
  name: string
  role: Role
  active: boolean
  locked: boolean
  lockedUntil: number | null
  canManage: boolean
  isSelf: boolean
}

export class ApiError extends Error {
  code: string
  status: number
  constructor(code: string, status: number) {
    super(code)
    this.code = code
    this.status = status
  }
}

async function authed<T>(
  token: string,
  path: string,
  body?: unknown
): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError("network", 0)
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new ApiError(
      typeof data.error === "string" ? data.error : "generic",
      res.status
    )
  }
  return data as T
}

export const listStaff = (token: string) =>
  authed<StaffMember[]>(token, "/api/staff")

export const createStaff = (
  token: string,
  input: { name: string; role: Role; pin: string }
) => authed<{ id: string }>(token, "/api/staff", input)

export const updateStaff = (
  token: string,
  id: string,
  input: { name?: string; role?: Role }
) => authed<{ ok: true }>(token, `/api/staff/${id}/update`, input)

export const setStaffActive = (token: string, id: string, active: boolean) =>
  authed<{ ok: true }>(token, `/api/staff/${id}/active`, { active })

export const resetStaffPin = (token: string, id: string, pin: string) =>
  authed<{ ok: true }>(token, `/api/staff/${id}/reset-pin`, { pin })

export const unlockStaff = (token: string, id: string) =>
  authed<{ ok: true }>(token, `/api/staff/${id}/unlock`, {})


export type AuditEntry = {
  id: number
  createdAt: number
  actorName: string
  actorRole: string
  action: string
  targetName: string | null
}

export const listAudit = (token: string) =>
  authed<AuditEntry[]>(token, "/api/audit")



// ---------- Menu ----------

export type MenuCategory = {
  id: string
  name: string
  sortOrder: number
  active: boolean
}

export type MenuItem = {
  id: string
  categoryId: string
  name: string
  priceCents: number
  soldOut: boolean
  active: boolean
  sortOrder: number
}

export type MenuPortion = {
  id: string
  itemId: string
  name: string
  priceCents: number
  sortOrder: number
  active: boolean
}

export type PortionInput = { id?: string; name: string; priceCents: number }

export const getMenu = (token: string) =>
  authed<{
    categories: MenuCategory[]
    items: MenuItem[]
    portions: MenuPortion[]
  }>(token, "/api/menu")

export const createCategory = (token: string, name: string) =>
  authed<{ id: string }>(token, "/api/menu/categories", { name })

export const updateCategory = (
  token: string,
  id: string,
  input: { name?: string; active?: boolean }
) => authed<{ ok: true }>(token, `/api/menu/categories/${id}/update`, input)

export const createItem = (
  token: string,
  input: {
    categoryId: string
    name: string
    priceCents?: number
    portions?: PortionInput[]
  }
) => authed<{ id: string }>(token, "/api/menu/items", input)

export const updateItem = (
  token: string,
  id: string,
  input: {
    name?: string
    priceCents?: number
    categoryId?: string
    active?: boolean
    portions?: PortionInput[]
  }
) => authed<{ ok: true }>(token, `/api/menu/items/${id}/update`, input)

export const setSoldOut = (token: string, id: string, soldOut: boolean) =>
  authed<{ ok: true }>(token, `/api/menu/items/${id}/sold-out`, { soldOut })