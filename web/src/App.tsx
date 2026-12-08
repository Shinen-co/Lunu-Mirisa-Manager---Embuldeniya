import { useState } from "react"
import LoginPage from "@/pages/LoginPage"
import { Button } from "@/components/ui/button"
import { roleHome } from "@/lib/roles"
import type { Staff } from "@/data/mockStaff"

export default function App() {
  const [user, setUser] = useState<Staff | null>(null)

  if (!user) return <LoginPage onLogin={setUser} />

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6">
      <h1 className="text-2xl font-semibold">Welcome, {user.name}</h1>
      <p className="text-muted-foreground">Next stop: {roleHome[user.role]}</p>
      <Button onClick={() => setUser(null)}>Log out</Button>
    </div>
  )
}