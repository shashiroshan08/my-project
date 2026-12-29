import { AssistantView } from "@/features/assistant/components/assistant-view";
import { requireSession } from "@/lib/dal/auth";
import { getLatestAssistantThreadDTO } from "@/lib/dal/assistant";
import { getActiveRoomId, getUserRoomsDTO } from "@/lib/dal/rooms";
import { isAuthConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function AssistantPage() {
  const authConfigured = isAuthConfigured();
  if (authConfigured) {
    await requireSession();
  }

  const activeRoomId = authConfigured ? await getActiveRoomId() : null;
  const [rooms, thread] =
    authConfigured && activeRoomId
      ? await Promise.all([
          getUserRoomsDTO(),
          getLatestAssistantThreadDTO(activeRoomId),
        ])
      : [[], null];

  const activeRoom = rooms.find((r) => r.id === activeRoomId) ?? null;

  return (
    <AssistantView
      key={activeRoom?.id ?? "no-room"}
      roomId={activeRoom?.id ?? null}
      roomName={activeRoom?.name ?? null}
      initialThread={thread}
      authConfigured={authConfigured}
    />
  );
}
