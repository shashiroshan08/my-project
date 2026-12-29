/**
 * Validates that a redirect target is strictly a relative internal path.
 * Blocks protocol-relative URLs (//evil.com), backslashes (/\evil.com), and control characters.
 */
export function getSafeRedirectPath(
  nextPath: string | null | undefined,
  fallback = "/dashboard"
): string {
  if (!nextPath) return fallback;
  const candidate = nextPath.trim();

  if (
    !candidate.startsWith("/") ||
    candidate.startsWith("//") ||
    candidate.includes("\\") ||
    /[\u0000-\u001F\u007F]/.test(candidate)
  ) {
    return fallback;
  }

  return candidate;
}
