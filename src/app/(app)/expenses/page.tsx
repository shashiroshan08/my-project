import { ExpensesView } from "@/features/expenses/components/expenses-view";
import { requireSession } from "@/lib/dal/auth";
import {
  getRoomExpensesDTO,
  getRoomMembersForExpenses,
} from "@/lib/dal/expenses";
import { getActiveRoomId, getUserRoomsDTO } from "@/lib/dal/rooms";
import { isAuthConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ add?: string; undo?: string }> }) {
  const params = await searchParams;
  const authConfigured = isAuthConfigured();

  if (authConfigured) {
    await requireSession();
  }

  const activeRoomId = authConfigured ? await getActiveRoomId() : null;
  const [rooms, expenses, members] =
    authConfigured && activeRoomId
      ? await Promise.all([
          getUserRoomsDTO(),
          getRoomExpensesDTO(activeRoomId),
          getRoomMembersForExpenses(activeRoomId),
        ])
      : [[], [], []];

  const activeRoom = rooms.find((room) => room.id === activeRoomId) ?? null;

  return (
    <ExpensesView
      roomId={activeRoom?.id ?? null}
      roomName={activeRoom?.name ?? null}
      expenses={expenses}
      members={members}
      authConfigured={authConfigured}
      initialAddOpen={params.add === "1"}
      undoExpenseId={typeof params.undo === "string" && params.undo.length <= 100 ? params.undo : null}
    />
  );
}
