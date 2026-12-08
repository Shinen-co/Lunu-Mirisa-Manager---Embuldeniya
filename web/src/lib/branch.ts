export const BRANCHES = [
  { id: "embuldeniya", labelKey: "brand.branch" },
] as const

const KEY = "branch"

export function getSavedBranch(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

export function saveBranch(id: string) {
  try {
    localStorage.setItem(KEY, id)
  } catch {
    // storage unavailable, ignore
  }
}

export function clearBranch() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // storage unavailable, ignore
  }
}