import { useEffect } from "react"
import { useQuery } from "@tanstack/react-query"
import { ApiError } from "@/lib/api"
import { useAuth } from "@/lib/auth-context"
import { getLive } from "@/lib/orders-api"

// The one live feed every order screen uses. It asks the server every 2 seconds, so a table
// turning red, a new dish for the kitchen or a bill request shows up on every device fast.
export function useLive() {
  const { session, logout } = useAuth()
  const query = useQuery({
    queryKey: ["live"],
    queryFn: () => getLive(session.token),
    refetchInterval: 2000,
    refetchIntervalInBackground: true,
  })
  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 401) logout()
  }, [query.error, logout])
  return query
}
