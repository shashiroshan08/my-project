/**
 * Pure helpers for Settings section navigation, dirty-state detection,
 * and safe human-readable device/browser labels for active sessions.
 */

export const SETTINGS_SECTIONS = [
  "profile",
  "security",
  "notifications",
  "appearance",
  "room",
  "privacy",
] as const;

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number];

export function parseSettingsSection(
  raw: string | null | undefined
): SettingsSectionId {
  if (raw && (SETTINGS_SECTIONS as readonly string[]).includes(raw)) {
    return raw as SettingsSectionId;
  }
  return "profile";
}

export interface ProfileFormValues {
  name: string;
  phone: string;
  occupation: string;
  city: string;
  upiId: string;
}

export function hasProfileChanges(
  initial: ProfileFormValues,
  current: ProfileFormValues
): boolean {
  return (
    initial.name.trim() !== current.name.trim() ||
    initial.phone.trim() !== current.phone.trim() ||
    initial.occupation.trim() !== current.occupation.trim() ||
    initial.city.trim() !== current.city.trim() ||
    initial.upiId.trim().toLowerCase() !== current.upiId.trim().toLowerCase()
  );
}

/**
 * Converts a raw HTTP User-Agent header into a concise, readable device label
 * without exposing raw strings unnecessarily.
 */
export function describeSessionDevice(userAgent: string | null | undefined): string {
  const ua = (userAgent ?? "").trim();
  if (!ua) return "Unknown browser or device";

  const browser = /Edg\//i.test(ua)
    ? "Edge"
    : /OPR\//i.test(ua)
      ? "Opera"
      : /Chrome\//i.test(ua) && !/Chromium\//i.test(ua)
        ? "Chrome"
        : /Firefox\//i.test(ua)
          ? "Firefox"
          : /Safari\//i.test(ua) && !/Chrome\//i.test(ua)
            ? "Safari"
            : "Browser";

  const os = /iPhone/i.test(ua)
    ? "iPhone"
    : /iPad/i.test(ua)
      ? "iPad"
      : /Android/i.test(ua)
        ? "Android"
        : /Windows/i.test(ua)
          ? "Windows"
          : /Macintosh|Mac OS X/i.test(ua)
            ? "macOS"
            : /Linux/i.test(ua)
              ? "Linux"
              : "Device";

  return `${browser} on ${os}`;
}
