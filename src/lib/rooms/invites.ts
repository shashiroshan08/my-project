import "server-only";
import { createHash, randomBytes } from "node:crypto";

// Unambiguous uppercase alphanumeric alphabet (no 0/O/1/I)
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomSegment(length: number): string {
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return out;
}

/**
 * Generates a cryptographically secure invite code formatted as `RF-XXXX-XXXX`.
 * Plaintext code is shown once on creation and never persisted directly.
 */
export function generateInviteCode(): {
  code: string;
  codeHash: string;
  codeHint: string;
} {
  const partA = randomSegment(4);
  const partB = randomSegment(4);
  const code = `RF-${partA}-${partB}`;
  return {
    code,
    codeHash: hashInviteCode(code),
    codeHint: partB,
  };
}

/**
 * Normalizes user-entered invite codes (trims whitespace, uppercases, preserves hyphen structure).
 */
export function normalizeInviteCode(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (cleaned.startsWith("RF") && cleaned.length === 10) {
    return `RF-${cleaned.slice(2, 6)}-${cleaned.slice(6, 10)}`;
  }
  return raw.trim().toUpperCase();
}

/**
 * Computes deterministic SHA-256 hex hash for safe database lookup & storage.
 */
export function hashInviteCode(rawCode: string): string {
  const normalized = normalizeInviteCode(rawCode);
  return createHash("sha256").update(normalized, "utf8").digest("hex");
}
