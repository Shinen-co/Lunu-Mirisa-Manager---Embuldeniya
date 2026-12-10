import { createContext, useContext } from "react"
import type { Session } from "@/lib/api"

type Auth = { session: Session; logout: () => void }

const AuthContext = createContext<Auth | null>(null)

export const AuthProvider = AuthContext.Provider

export function useAuth(): Auth {
  const value = useContext(AuthContext)
  if (!value) throw new Error("useAuth must be used inside AuthProvider")
  return value
}