import { SettingsView } from "@/features/profile/components/settings-view";
import { checkAccountDeletionBlockers } from "@/lib/dal/account-deletion";
import { requireSession } from "@/lib/dal/auth";
import { getActiveSessionsDTO, getCurrentProfileDTO } from "@/lib/dal/profile";
import { getActiveRoomId, getUserRoomsDTO } from "@/lib/dal/rooms";
import { isEmailDeliveryConfigured } from "@/lib/email/provider";
import { isAuthConfigured } from "@/lib/env";
import { parseSettingsSection } from "@/lib/profile/session-helpers";

export const dynamic = "force-dynamic";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ section?: string }>;
}) {
  const authConfigured = isAuthConfigured();

  if (authConfigured) {
    await requireSession();
  }

  const params = await searchParams;
  const initialSection = parseSettingsSection(params.section);
  const emailDeliveryConfigured = isEmailDeliveryConfigured();

  const [profile, activeSessions, rooms, activeRoomId] = authConfigured
    ? await Promise.all([
        getCurrentProfileDTO(),
        getActiveSessionsDTO(),
        getUserRoomsDTO(),
        getActiveRoomId(),
      ])
    : [null, [], [], null];

  // Only run account-deletion blocker queries eagerly when opening the Privacy & Data tab
  const deletionStatus =
    profile && initialSection === "privacy"
      ? await checkAccountDeletionBlockers(profile.id)
      : null;

  return (
    <SettingsView
      profile={profile}
      authConfigured={authConfigured}
      deletionStatus={deletionStatus}
      activeSessions={activeSessions}
      rooms={rooms}
      activeRoomId={activeRoomId}
      emailDeliveryConfigured={emailDeliveryConfigured}
      initialSection={initialSection}
    />
  );
}
