import { AnalyticsView } from "@/features/analytics/components/analytics-view";
import { requireSession } from "@/lib/dal/auth";
import {
  getRoomAnalyticsDTO,
  type AnalyticsPeriod,
} from "@/lib/dal/analytics";
import { getActiveRoomId } from "@/lib/dal/rooms";
import { isAuthConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>;
}) {
  const authConfigured = isAuthConfigured();
  if (authConfigured) {
    await requireSession();
  }

  const params = await searchParams;
  const period: AnalyticsPeriod =
    params.period === "12m" || params.period === "yearly" ? params.period : "6m";

  const activeRoomId = authConfigured ? await getActiveRoomId() : null;
  const analytics =
    authConfigured && activeRoomId
      ? await getRoomAnalyticsDTO(activeRoomId, period)
      : null;

  return <AnalyticsView analytics={analytics} authConfigured={authConfigured} />;
}
