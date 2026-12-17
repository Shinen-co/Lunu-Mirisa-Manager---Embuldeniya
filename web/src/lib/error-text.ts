import type { TFunction } from "i18next"
import { ApiError } from "@/lib/api"
import { pinLengthFor, type Role } from "@/lib/roles"

// Turns an API error into a sentence in the current language
export function staffErrorText(t: TFunction, err: unknown, role?: Role): string {
  const code = err instanceof ApiError ? err.code : "generic"
  return t(`staff.errors.${code}`, {
    n: role ? pinLengthFor(role) : 4,
    defaultValue: t("staff.errors.generic"),
  })
}

export function menuErrorText(t: TFunction, err: unknown): string {
  const code = err instanceof ApiError ? err.code : "generic"
  return t(`menu.errors.${code}`, { defaultValue: t("menu.errors.generic") })
}

export function stockErrorText(t: TFunction, err: unknown): string {
  const code = err instanceof ApiError ? err.code : "generic"
  return t(`stock.errors.${code}`, { defaultValue: t("stock.errors.generic") })
}

// Restock messages first, then the stock ones, then a generic fallback
export function restockErrorText(t: TFunction, err: unknown): string {
  const code = err instanceof ApiError ? err.code : "generic"
  return t(`restock.errors.${code}`, {
    defaultValue: t(`stock.errors.${code}`, {
      defaultValue: t("stock.errors.generic"),
    }),
  })
}

export function wastageErrorText(t: TFunction, err: unknown): string {
  const code = err instanceof ApiError ? err.code : "generic"
  return t(`wastage.errors.${code}`, {
    defaultValue: t(`stock.errors.${code}`, {
      defaultValue: t("stock.errors.generic"),
    }),
  })
}




export function recipeErrorText(t: TFunction, err: unknown): string {
  const code = err instanceof ApiError ? err.code : "generic"
  return t(`recipe.errors.${code}`, { defaultValue: t("recipe.errors.generic") })
}




export function floorErrorText(t: TFunction, err: unknown): string {
  const code = err instanceof ApiError ? err.code : "generic"
  return t(`floorPlan.errors.${code}`, { defaultValue: t("floorPlan.errors.generic") })
}


export function teamErrorText(t: TFunction, err: unknown): string {
  const code = err instanceof ApiError ? err.code : "generic"
  const text = t(`team.errors.${code}`, {
    defaultValue: t(`tm.errors.${code}`, { defaultValue: t("team.errors.generic") }),
  })
  // Unknown failures also show a short code, so the real cause is easy to find
  if (err instanceof ApiError && (code === "generic" || code === "network")) {
    return `${text} (${code} ${err.status})`
  }
  return text
}