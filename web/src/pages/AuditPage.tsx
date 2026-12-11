import { useEffect } from "react"
import { useQuery } from "@tanstack/react-query"
import { ScrollText } from "lucide-react"
import { useTranslation } from "react-i18next"
import { ApiError, listAudit } from "@/lib/api"
import { useAuth } from "@/lib/auth-context"

const LOCALE: Record<string, string> = { en: "en-GB", si: "si-LK", ta: "ta-LK" }

export default function AuditPage() {
  const { t, i18n } = useTranslation()
  const { session, logout } = useAuth()

  const query = useQuery({
    queryKey: ["audit"],
    queryFn: () => listAudit(session.token),
  })

  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 401) logout()
  }, [query.error, logout])

  const when = (ms: number) =>
    new Date(ms).toLocaleString(LOCALE[i18n.language] ?? "en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
    })

  return (
    <div className="w-full space-y-5">
      <h1 className="text-3xl font-semibold tracking-tight">{t("nav.audit")}</h1>

      {query.isPending && <p className="text-neutral-500">…</p>}
      {query.isError && (
        <p className="text-sm text-red-600">{t("staff.errors.generic")}</p>
      )}
      {query.data?.length === 0 && (
        <p className="text-neutral-500">{t("audit.empty")}</p>
      )}

      <ul className="grid gap-2 xl:grid-cols-2">
        {query.data?.map((e) => (
          <li
            key={e.id}
            className="flex items-start gap-3 rounded-2xl border border-white/80 bg-white/80 p-4 shadow-sm backdrop-blur"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600">
              <ScrollText className="size-5" />
            </span>
            <div className="min-w-0">
              <p className="font-medium">
                {t(`audit.${e.action.replace(/\./g, "_")}`, {
                  actor: e.actorName,
                  target: e.targetName ?? "",
                  defaultValue: e.action,
                })}
              </p>
              <p className="text-xs text-neutral-500">
                {when(e.createdAt)} · {t(`roles.${e.actorRole}`, { defaultValue: e.actorRole })}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}