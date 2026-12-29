import { BalancesView } from "@/features/expenses/components/balances-view";
import { requireSession } from "@/lib/dal/auth";
import { getRoomBalancesDTO } from "@/lib/dal/expenses";
import { getActiveRoomId } from "@/lib/dal/rooms";
import { isAuthConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function BalancesPage({
  searchParams,
}: {
  searchParams: Promise<{ settlement?: string }>;
}) {
  const authConfigured = isAuthConfigured();

  if (authConfigured) {
    await requireSession();
  }

  const params = await searchParams;
  const activeRoomId = authConfigured ? await getActiveRoomId() : null;
  const balances =
    authConfigured && activeRoomId ? await getRoomBalancesDTO(activeRoomId) : null;

  return (
    <BalancesView
      balances={balances}
      authConfigured={authConfigured}
      highlightSettlementId={params.settlement ?? null}
    />
  );
}
