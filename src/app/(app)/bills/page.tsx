import { BillsView } from "@/features/bills/components/bills-view";
import { requireSession } from "@/lib/dal/auth";
import { getRoomBillsDTO } from "@/lib/dal/bills";
import { getActiveRoomId } from "@/lib/dal/rooms";
import { isAuthConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function BillsPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; cycle?: string }>;
}) {
  const authConfigured = isAuthConfigured();
  if (authConfigured) {
    await requireSession();
  }

  const params = await searchParams;
  const activeRoomId = authConfigured ? await getActiveRoomId() : null;
  const bills =
    authConfigured && activeRoomId
      ? await getRoomBillsDTO(activeRoomId, params.month)
      : null;

  return (
    <BillsView
      bills={bills}
      authConfigured={authConfigured}
      highlightCycleId={params.cycle ?? null}
    />
  );
}
