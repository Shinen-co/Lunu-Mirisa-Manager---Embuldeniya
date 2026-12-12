import { useQuery } from "@tanstack/react-query"
import { getStockSummary } from "@/lib/api"
import { useAuth } from "@/lib/auth-context"

// How many ingredients are low or finished (owner and manager only), for the menu badge
export function useStockAlerts(): number {
  const { session } = useAuth()
  const role = session.user.role
  const enabled = role === "owner" || role === "manager"
  const query = useQuery({
    queryKey: ["stock", "summary"],
    queryFn: () => getStockSummary(session.token),
    enabled,
    refetchInterval: 60_000,
  })
  return enabled ? (query.data?.lowCount ?? 0) + (query.data?.finishedCount ?? 0) : 0
}