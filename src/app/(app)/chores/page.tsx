import { ChoresView } from "@/features/chores/components/chores-view";
import { requireSession } from "@/lib/dal/auth";
import { getRoomChoresDTO } from "@/lib/dal/chores";
import { getActiveRoomId } from "@/lib/dal/rooms";
import { isAuthConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function ChoresPage({
  searchParams,
}: {
  searchParams: Promise<{ occurrence?: string; tab?: string }>;
}) {
  const authConfigured = isAuthConfigured();
  if (authConfigured) {
    await requireSession();
  }

  const params = await searchParams;
  const activeRoomId = authConfigured ? await getActiveRoomId() : null;
  const chores =
    authConfigured && activeRoomId ? await getRoomChoresDTO(activeRoomId) : null;

  const initialTab =
    params.tab === "HISTORY" || params.tab === "MINE" ? params.tab : "ACTIVE";

  return (
    <ChoresView
      key={`${activeRoomId ?? "none"}:${initialTab}:${params.occurrence ?? ""}`}
      chores={chores}
      authConfigured={authConfigured}
      highlightOccurrenceId={params.occurrence ?? null}
      initialTab={initialTab}
    />
  );
}
