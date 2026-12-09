import { useState } from "react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import LoginPage from "@/pages/LoginPage"
import { Button } from "@/components/ui/button"
import { roleHome } from "@/lib/roles"
import type { Session } from "@/lib/api"

const queryClient = new QueryClient()

export default function App() {
  const [session, setSession] = useState<Session | null>(null)

  return (
    <QueryClientProvider client={queryClient}>
      {!session ? (
        <LoginPage onLogin={setSession} />
      ) : (
        <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6">
          <h1 className="text-2xl font-semibold">Welcome, {session.user.name}</h1>
          <p className="text-muted-foreground">
            Next stop: {roleHome[session.user.role]}
          </p>
          <Button onClick={() => setSession(null)}>Log out</Button>
        </div>
      )}
    </QueryClientProvider>
  )
}