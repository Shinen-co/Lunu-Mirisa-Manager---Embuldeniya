import { Link } from "@tanstack/react-router"
import { ChevronRight } from "lucide-react"
import { useTranslation } from "react-i18next"
import { PageHeader, Surface } from "@/components/ui-kit/page"
import { useAuth } from "@/lib/auth-context"
import { SETTINGS_PAGES } from "@/lib/nav"

export default function SettingsHubPage() {
  const { t } = useTranslation()
  const { session } = useAuth()
  const role = session.user.role
  const pages = SETTINGS_PAGES.filter((p) => p.roles.includes(role))

  return (
    <div className="w-full space-y-4">
      <PageHeader title={t("nav.settings")} />
      <Surface className="overflow-hidden">
        <ul className="divide-y divide-black/5">
          {pages.map((page) => {
            const Icon = page.icon
            return (
              <li key={page.key}>
                <Link
                  to={page.path}
                  className="flex items-center gap-4 px-4 py-4 transition-colors hover:bg-neutral-50 sm:px-5"
                >
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600">
                    <Icon className="size-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{t(`nav.${page.key}`)}</span>
                    <span className="block text-sm text-neutral-500">
                      {t(`settings.${page.key}Hint`)}
                    </span>
                  </span>
                  <ChevronRight className="size-5 shrink-0 text-neutral-300" />
                </Link>
              </li>
            )
          })}
        </ul>
      </Surface>
    </div>
  )
}