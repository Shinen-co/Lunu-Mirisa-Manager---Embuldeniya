import { useState } from "react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { RouterProvider } from "@tanstack/react-router"
import LoginPage from "@/pages/LoginPage"
import { AuthProvider } from "@/lib/auth-context"
import { clearSession, loadSession, saveSession } from "@/lib/session"
import { router } from "@/router"
import type { Session } from "@/lib/api"

// Fail fast (one retry) instead of spinning, and never pause when a phone
// wrongly reports being offline
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, networkMode: "always" } },
})

export default function App() {
  const [session, setSession] = useState<Session | null>(() => loadSession())

  function handleLogin(s: Session) {
    saveSession(s)
    setSession(s)
  }

  function handleLogout() {
    clearSession()
    window.location.hash = ""
    setSession(null)
  }

  return (
    <QueryClientProvider client={queryClient}>
      {!session ? (
        <LoginPage onLogin={handleLogin} />
      ) : (
        <AuthProvider value={{ session, logout: handleLogout }}>
          <RouterProvider router={router} context={{ role: session.user.role }} />
        </AuthProvider>
      )}
    </QueryClientProvider>
  )
}