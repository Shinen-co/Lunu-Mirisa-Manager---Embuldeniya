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