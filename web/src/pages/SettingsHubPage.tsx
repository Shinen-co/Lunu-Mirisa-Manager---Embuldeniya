import { Link } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { useAuth } from "@/lib/auth-context"
import { SETTINGS_PAGES } from "@/lib/nav"

export default function SettingsHubPage() {
  const { t } = useTranslation()
  const { session } = useAuth()
  const role = session.user.role
  const pages = SETTINGS_PAGES.filter((p) => p.roles.includes(role))

  return (
    <div className="w-full space-y-4">
      <h1 className="text-2xl font-semibold">{t("nav.settings")}</h1>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {pages.map((page) => {
          const Icon = page.icon
          return (
            <Link
              key={page.key}
              to={page.path}
              className="flex items-center gap-4 rounded-2xl border border-white/70 bg-white/70 p-4 shadow-sm backdrop-blur transition-colors hover:bg-white"
            >
              <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-red-50 text-red-600">
                <Icon className="size-6" />
              </span>
              <span className="min-w-0">
                <span className="block font-semibold">{t(`nav.${page.key}`)}</span>
                <span className="block text-sm text-neutral-500">
                  {t(`settings.${page.key}Hint`)}
                </span>
              </span>
            </Link>
          )
        })}
      </div>
    </div>
  )
}