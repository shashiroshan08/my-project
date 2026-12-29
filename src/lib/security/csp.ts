export type CspMode = "report-only" | "enforce";

/**
 * Builds RoomieFlow's Content Security Policy.
 * Kept pure (no `server-only` or Next imports) so Vitest can assert directives directly.
 *
 * Security notes:
 * - `script-src` is strictly nonce-based (`'strict-dynamic'`); NEVER `'unsafe-inline'`.
 * - `'unsafe-eval'` is included ONLY in development (React dev error stacks).
 * - `style-src` allows `'unsafe-inline'` strictly for React/Recharts runtime inline style attributes.
 * - `upgrade-insecure-requests` is emitted ONLY when serving over HTTPS so local `next start` over HTTP works cleanly.
 */
export function buildContentSecurityPolicy(params: {
  nonce: string;
  isDev: boolean;
  isHttps: boolean;
}): string {
  const { nonce, isDev, isHttps } = params;
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data: https://lh3.googleusercontent.com",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://accounts.google.com",
    "frame-ancestors 'none'",
  ];

  if (isHttps) {
    directives.push("upgrade-insecure-requests");
  }

  return directives.join("; ");
}

export function getCspHeaderName(mode: CspMode): string {
  return mode === "report-only"
    ? "Content-Security-Policy-Report-Only"
    : "Content-Security-Policy";
}
