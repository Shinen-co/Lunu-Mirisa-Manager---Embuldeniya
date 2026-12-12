import { useEffect, useMemo } from "react"
import { useQuery } from "@tanstack/react-query"
import { ScrollText } from "lucide-react"
import { useTranslation } from "react-i18next"
import { EmptyState, PageHeader, Surface } from "@/components/ui-kit/page"
import { ApiError, listAudit } from "@/lib/api"
import { useAuth } from "@/lib/auth-context"
import { LOCALE } from "@/lib/months"

export default function AuditPage() {
  const { t, i18n } = useTranslation()
  const { session, logout } = useAuth()
  const locale = LOCALE[i18n.language] ?? "en-GB"

  const query = useQuery({
    queryKey: ["audit"],
    queryFn: () => listAudit(session.token),
  })

  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 401) logout()
  }, [query.error, logout])

  // Entries grouped by day (Sri Lanka time), newest first
  const days = useMemo(() => {
    const map = new Map<string, NonNullable<typeof query.data>>()
    for (const e of query.data ?? []) {
      const key = new Date(e.createdAt).toLocaleDateString("en-CA", { timeZone: "Asia/Colombo" })
      map.set(key, [...(map.get(key) ?? []), e])
    }
    return [...map.entries()]
  }, [query.data])

  const dayLabel = (key: string) =>
    new Date(`${key}T00:00:00Z`).toLocaleDateString(locale, {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    })
  const timeLabel = (ms: number) =>
    new Date(ms).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })

  return (
    <div className="w-full space-y-4">
      <PageHeader title={t("nav.audit")} />

      {query.isPending && <p className="text-neutral-500">…</p>}
      {query.isError && <p className="text-sm text-red-600">{t("staff.errors.generic")}</p>}
      {query.data?.length === 0 && <EmptyState>{t("audit.empty")}</EmptyState>}

      {days.map(([day, list]) => (
        <section key={day} className="space-y-2">
          <h2 className="px-1 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
            {dayLabel(day)}
          </h2>
          <Surface className="overflow-hidden">
            <ul className="divide-y divide-black/5">
              {list.map((e) => (
                <li key={e.id} className="flex items-start gap-3 px-4 py-3 sm:px-5">
                  <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-neutral-100 text-neutral-500">
                    <ScrollText className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">
                      {t(`audit.${e.action.replace(/\./g, "_")}`, {
                        actor: e.actorName,
                        target: e.targetName ?? "",
                        defaultValue: e.action,
                      })}
                    </p>
                    <p className="text-xs text-neutral-500">
                      {t(`roles.${e.actorRole}`, { defaultValue: e.actorRole })}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs tabular-nums text-neutral-400">
                    {timeLabel(e.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          </Surface>
        </section>
      ))}
    </div>
  )
}