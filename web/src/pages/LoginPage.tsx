import { useEffect, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import {
  ArrowLeft,
  Download,
  HelpCircle,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import AuroraBackground from "@/components/login/AuroraBackground"
import BrandPanel from "@/components/login/BrandPanel"
import BranchPicker from "@/components/login/BranchPicker"
import RoleGrid from "@/components/login/RoleGrid"
import PinPad from "@/components/login/PinPad"
import { LANGS } from "@/i18n"
import { clearBranch, getSavedBranch, saveBranch } from "@/lib/branch"
import { fetchStaff, login, type ApiStaff, type Session } from "@/lib/api"
import {
  initSound,
  isSoundReady,
  playChime,
  subscribeSound,
  unlockSound,
} from "@/lib/sound"
import { ringBell, unlockBell } from "@/lib/bell"
import { useClock } from "@/hooks/useClock"
import { useOnline } from "@/hooks/useOnline"
import ChoosePinDialog from "@/components/login/ChoosePinDialog"


const APP_VERSION = "0.1.0"
const SUPPORT_PHONE = "+94000000000" // replace with the real support number

type InstallEvent = Event & { prompt: () => Promise<void> }

type Props = { onLogin: (s: Session) => void }

const minutesLeft = (until: number, now: number) =>
  Math.max(1, Math.ceil((until - now) / 60000))

export default function LoginPage({ onLogin }: Props) {
  const { t, i18n } = useTranslation()
  const online = useOnline()
  const now = useClock().getTime()
  const [branch, setBranch] = useState<string | null>(getSavedBranch())
  const [selected, setSelected] = useState<ApiStaff | null>(null)
  const [localLocks, setLocalLocks] = useState<Record<string, number>>({})
  const [blockedUntil, setBlockedUntil] = useState(0)
  const [triesLeft, setTriesLeft] = useState<number | null>(null)
  const [message, setMessage] = useState<"wrong" | "server" | null>(null)
  const [busy, setBusy] = useState(false)
  const [firstLogin, setFirstLogin] = useState<Session | null>(null)
  const [shakeKey, setShakeKey] = useState(0)
  const [soundOn, setSoundOn] = useState(isSoundReady)
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null)

  const staffQuery = useQuery({
    queryKey: ["staff", branch],
    queryFn: () => fetchStaff(branch ?? ""),
    enabled: !!branch,
  })

  const lockUntilOf = (s: ApiStaff) =>
    Math.max(s.lockedUntil ?? 0, localLocks[s.id] ?? 0)

  const staffList: ApiStaff[] = (staffQuery.data ?? []).map((s) => {
    const until = lockUntilOf(s)
    return {
      ...s,
      locked: until > now,
      lockedUntil: until > now ? until : null,
    }
  })

  useEffect(() => {
    initSound()
    return subscribeSound(setSoundOn)
  }, [])

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault()
      setInstallEvent(e as InstallEvent)
    }
    window.addEventListener("beforeinstallprompt", handler)
    return () => window.removeEventListener("beforeinstallprompt", handler)
  }, [])

  const selectedLockUntil = selected ? lockUntilOf(selected) : 0
  const locked = selectedLockUntil > now
  const blocked = blockedUntil > now

  async function handlePin(pin: string) {
    if (!selected || locked || blocked || busy) return
    setBusy(true)
       const result = await login(selected.id, pin)

    if (result.ok) {
      setMessage(null)
      // A waiter on the starting PIN is asked to choose their own first
      if (selected.role === "waiter" && result.session.user.pinIsDefault) {
        setBusy(false)
        setFirstLogin(result.session)
        return
      }
      onLogin(result.session)
      return
    }
    setBusy(false)
    if (result.error === "locked") {
      const until = Date.now() + result.retryAfterSeconds * 1000
      setLocalLocks((prev) => ({ ...prev, [selected.id]: until }))
      setShakeKey((k) => k + 1)
      return
    }
    if (result.error === "too_many") {
      setBlockedUntil(Date.now() + result.retryAfterSeconds * 1000)
      setShakeKey((k) => k + 1)
      return
    }
    if (result.error === "invalid") {
      setTriesLeft(result.triesLeft ?? null)
      setMessage("wrong")
      setShakeKey((k) => k + 1)
      return
    }
    setMessage("server")
  }

  function backToRoles() {
    setSelected(null)
    setMessage(null)
    setTriesLeft(null)
    staffQuery.refetch()
  }

  function changeBranch() {
    clearBranch()
    setBranch(null)
    setSelected(null)
    setMessage(null)
  }

  function changeLang(code: string) {
    i18n.changeLanguage(code)
    try {
      localStorage.setItem("lang", code)
    } catch {
      // storage unavailable, ignore
    }
  }

  async function testSound() {
    await unlockSound()
    await unlockBell()
    playChime()
    // the three real bells: kitchen now, waiter ding, cashier ding
    ringBell("kitchen")
    window.setTimeout(() => ringBell("waiter"), 3600)
    window.setTimeout(() => ringBell("cashier"), 5600)
  }

  async function install() {
    if (!installEvent) return
    await installEvent.prompt()
    setInstallEvent(null)
  }

  const pill =
    "inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-sm font-medium transition-colors"
  const pillLight =
    "bg-white/70 text-neutral-700 ring-1 ring-black/5 backdrop-blur hover:bg-white"

  const pinMessage = busy
    ? t("login.signingIn", { defaultValue: "Signing in…" })
    : locked
    ? t("login.locked", { n: minutesLeft(selectedLockUntil, now) })
    : blocked
      ? t("login.tooMany", { n: minutesLeft(blockedUntil, now) })
      : message === "wrong"
        ? `${t("login.wrongPin")}${
            triesLeft !== null ? " " + t("login.triesLeft", { n: triesLeft }) : ""
          }`
        : message === "server"
          ? t("login.serverError")
          : ""

  return (
    <div className="relative min-h-dvh text-neutral-900">
      <AuroraBackground />
      {firstLogin && selected && (
        <ChoosePinDialog
          person={selected}
          session={firstLogin}
          onDone={() => onLogin(firstLogin)}
          onClose={() => onLogin(firstLogin)}
        />
      )}

      <div className="relative flex min-h-dvh w-full flex-col px-4 py-4 sm:px-8 sm:py-6">
        <header className="flex items-center justify-between gap-2">
          <div className="flex gap-1.5">
            {LANGS.map((l) => (
              <button
                key={l.code}
                type="button"
                onClick={() => changeLang(l.code)}
                className={
                  pill +
                  " " +
                  (i18n.language === l.code ? "bg-neutral-900 text-white" : pillLight)
                }
              >
                {l.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={testSound}
              aria-label={soundOn ? t("sound.on") : t("sound.enable")}
              className={
                pill +
                " " +
                (soundOn ? "bg-green-100 text-green-700" : pillLight)
              }
            >
              {soundOn ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
              <span className="hidden md:inline">
                {soundOn ? t("sound.on") : t("sound.enable")}
              </span>
            </button>
            <div
              className={
                pill +
                " " +
                (online ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700")
              }
            >
              {online ? <Wifi className="size-4" /> : <WifiOff className="size-4" />}
              <span className="hidden sm:inline">
                {online ? t("status.online") : t("status.offline")}
              </span>
            </div>
          </div>
        </header>

        <main className="flex flex-1 flex-col items-center justify-center gap-5 py-6 sm:gap-8">
          <BrandPanel compact={!!selected} />

          {!online && (
            <div className="flex w-full max-w-2xl items-start gap-2 rounded-lg bg-red-100 p-3 text-sm text-red-700">
              <WifiOff className="mt-0.5 size-4 shrink-0" />
              {t("status.offlineMsg")}
            </div>
          )}

          <div className="w-full max-w-2xl rounded-3xl border border-white/70 bg-white/55 p-5 shadow-[0_20px_60px_-20px_rgba(0,0,0,0.25)] backdrop-blur-2xl sm:p-8">
            {!branch ? (
              <div className="flex justify-center">
                <BranchPicker
                  onSelect={(id) => {
                    saveBranch(id)
                    setBranch(id)
                  }}
                />
              </div>
            ) : !selected ? (
              <div className="space-y-3">
                <Button variant="ghost" size="sm" onClick={changeBranch}>
                  <ArrowLeft className="size-4" />
                  {t("login.back")}
                </Button>

                {staffQuery.isPending ? (
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    {[0, 1, 2, 3].map((i) => (
                      <div
                        key={i}
                        className="h-36 animate-pulse rounded-2xl bg-white/60"
                      />
                    ))}
                  </div>
                ) : staffQuery.isError ? (
                  <div className="flex flex-col items-center gap-3 py-6 text-center">
                    <p className="text-sm text-red-600">{t("login.serverError")}</p>
                    <Button variant="outline" onClick={() => staffQuery.refetch()}>
                      {t("login.retry")}
                    </Button>
                  </div>
                ) : (
                  <RoleGrid
                    staff={staffList}
                    onSelect={(s) => {
                      setSelected(s)
                      setMessage(null)
                      setTriesLeft(null)
                    }}
                  />
                )}
              </div>
            ) : (
              <div className="mx-auto flex w-full max-w-sm flex-col items-center gap-4 sm:gap-6">
                <div className="flex w-full items-center gap-3">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("login.back")}
                    onClick={backToRoles}
                  >
                    <ArrowLeft className="size-5" />
                  </Button>
                  <div>
                    <div className="font-semibold">{t(`roles.${selected.role}`)}</div>
                    {selected.name.toLowerCase() !== selected.role &&
                      !["cashier", "kitchen", "delivery"].includes(selected.role) && (
                      <div className="text-xs text-neutral-500">{selected.name}</div>
                    )}
                  </div>
                </div>

                <h2 className="text-lg">{t("login.enterPin")}</h2>

                <PinPad
                  length={selected.pinLength}
                  shakeKey={shakeKey}
                  disabled={locked || blocked || busy}
                  onComplete={handlePin}
                />

                <p className={"min-h-5 text-center text-sm " + (busy ? "text-neutral-500" : "text-red-600")}>{pinMessage}</p>
              </div>
            )}
          </div>
        </main>

        <footer className="flex flex-col items-center gap-2 border-t border-black/10 pt-4 text-xs text-neutral-500">
          <div className="flex flex-wrap items-center justify-center gap-4">
            {installEvent && (
              <button
                type="button"
                onClick={install}
                className="flex items-center gap-1 hover:text-neutral-900"
              >
                <Download className="size-4" />
                {t("install")}
              </button>
            )}
            <a
              href={`tel:${SUPPORT_PHONE}`}
              className="flex items-center gap-1 hover:text-neutral-900"
            >
              <HelpCircle className="size-4" />
              {t("help")}
            </a>
          </div>
          <div>
            {t("footer.poweredBy")} · {t("footer.version")} {APP_VERSION}
          </div>
        </footer>
      </div>
    </div>
  )
}