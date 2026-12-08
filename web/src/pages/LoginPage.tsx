import { useEffect, useState } from "react"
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
import { MAX_TRIES, mockStaff, type Staff } from "@/data/mockStaff"
import { useOnline } from "@/hooks/useOnline"

const APP_VERSION = "0.1.0"
const SUPPORT_PHONE = "+94000000000" // replace with the real support number

type InstallEvent = Event & { prompt: () => Promise<void> }

type Props = { onLogin: (s: Staff) => void }

export default function LoginPage({ onLogin }: Props) {
  const { t, i18n } = useTranslation()
  const online = useOnline()
  const [branch, setBranch] = useState<string | null>(getSavedBranch())
  const [selected, setSelected] = useState<Staff | null>(null)
  const [tries, setTries] = useState<Record<string, number>>({})
  const [shakeKey, setShakeKey] = useState(0)
  const [wrong, setWrong] = useState(false)
  const [soundOn, setSoundOn] = useState(false)
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null)

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault()
      setInstallEvent(e as InstallEvent)
    }
    window.addEventListener("beforeinstallprompt", handler)
    return () => window.removeEventListener("beforeinstallprompt", handler)
  }, [])

  const used = selected ? (tries[selected.id] ?? 0) : 0
  const locked = used >= MAX_TRIES
  const left = MAX_TRIES - used

  function handlePin(pin: string) {
    if (!selected || locked) return
    if (pin === selected.pin) {
      setWrong(false)
      onLogin(selected)
      return
    }
    setTries((prev) => ({ ...prev, [selected.id]: (prev[selected.id] ?? 0) + 1 }))
    setWrong(true)
    setShakeKey((k) => k + 1)
  }

  function changeBranch() {
    clearBranch()
    setBranch(null)
    setSelected(null)
    setWrong(false)
  }

  function changeLang(code: string) {
    i18n.changeLanguage(code)
    try {
      localStorage.setItem("lang", code)
    } catch {
      // storage unavailable, ignore
    }
  }

  function enableSound() {
    const ctx = new AudioContext()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    gain.gain.value = 0.05
    osc.frequency.value = 880
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.15)
    setSoundOn(true)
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

  return (
    <div className="relative min-h-dvh text-neutral-900">
      <AuroraBackground />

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
              disabled={soundOn}
              onClick={enableSound}
              aria-label={soundOn ? t("sound.on") : t("sound.enable")}
              className={pill + " " + pillLight}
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
                <RoleGrid staff={mockStaff} onSelect={setSelected} />
              </div>
            ) : (
              <div className="mx-auto flex w-full max-w-sm flex-col items-center gap-4 sm:gap-6">
                <div className="flex w-full items-center gap-3">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("login.back")}
                    onClick={() => {
                      setSelected(null)
                      setWrong(false)
                    }}
                  >
                    <ArrowLeft className="size-5" />
                  </Button>
                  <div>
                    <div className="font-semibold">{t(`roles.${selected.role}`)}</div>
                    {selected.name.toLowerCase() !== selected.role && (
                      <div className="text-xs text-neutral-500">{selected.name}</div>
                    )}
                  </div>
                </div>

                <h2 className="text-lg">{t("login.enterPin")}</h2>

                <PinPad shakeKey={shakeKey} disabled={locked} onComplete={handlePin} />

                <p className="min-h-5 text-center text-sm text-red-600">
                  {locked
                    ? t("login.locked")
                    : wrong
                      ? `${t("login.wrongPin")} ${t("login.triesLeft", { n: left })}`
                      : ""}
                </p>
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