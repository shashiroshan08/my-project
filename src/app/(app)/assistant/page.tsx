import { AssistantView } from "@/features/assistant/components/assistant-view";
import { requireSession } from "@/lib/dal/auth";
import {
  getAssistantThreadByIdDTO,
  getAssistantThreadsDTO,
  getLatestAssistantThreadDTO,
} from "@/lib/dal/assistant";
import { getActiveRoomId, getUserRoomsDTO } from "@/lib/dal/rooms";
import { isAuthConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function AssistantPage({
  searchParams,
}: {
  searchParams: Promise<{ thread?: string }>;
}) {
  const authConfigured = isAuthConfigured();
  if (authConfigured) {
    await requireSession();
  }

  const params = await searchParams;
  const requestedThreadId = params.thread?.trim() || null;

  const activeRoomId = authConfigured ? await getActiveRoomId() : null;
  const [rooms, threads, thread] =
    authConfigured && activeRoomId
      ? await Promise.all([
          getUserRoomsDTO(),
          getAssistantThreadsDTO(activeRoomId),
          requestedThreadId
            ? getAssistantThreadByIdDTO(activeRoomId, requestedThreadId)
            : getLatestAssistantThreadDTO(activeRoomId),
        ])
      : [[], [], null];

  const activeRoom = rooms.find((r) => r.id === activeRoomId) ?? rooms[0] ?? null;

  return (
    <AssistantView
      key={`${activeRoom?.id ?? "no-room"}:${thread?.id ?? "new"}`}
      roomId={activeRoom?.id ?? null}
      roomName={activeRoom?.name ?? null}
      initialThread={thread}
      threads={threads}
      authConfigured={authConfigured}
    />
  );
}
