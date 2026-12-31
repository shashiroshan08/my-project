export const MOBILE_APP_SCHEME = "roomieflow://";

/**
 * Restricted Expo Go origins allowed ONLY in local development and Vercel Preview
 * (`VERCEL_ENV === "preview"`).
 *
 * Why this is needed:
 * - In Expo Go (`ExecutionEnvironment.StoreClient`), `expo-linking` ignores custom
 *   app schemes (`roomieflow`) and returns `exp://<hostUri>` (e.g. `exp://192.168.1.10:8081`
 *   or `exp://<id>.exp.direct` when using `--tunnel`).
 * - `@better-auth/expo` only auto-trusts `exp://` when `NODE_ENV === "development"`.
 * - On Vercel Preview, `NODE_ENV` is `"production"` even though `VERCEL_ENV` is `"preview"`.
 *
 * Security notes:
 * - Better Auth 1.7.x enforces IPv4-only matching for numeric wildcard patterns
 *   (`isAllowedIPv4Host`), so `exp://192.168.attacker.com:8081` is REJECTED.
 * - Arbitrary `exp://evil.com` is NOT trusted.
 * - NONE of these entries are ever added in Production (`VERCEL_ENV === "production"`).
 */
export const EXPO_GO_PREVIEW_ORIGINS = [
  "exp://127.0.0.1:*",
  "exp://localhost:*",
  "exp://192.168.*.*:*",
  "exp://10.*.*.*:*",
  "exp://172.*.*.*:*",
  "exp://*.exp.direct",
  "exp://*.exp.direct:*",
] as const;

export function isExpoGoPreviewEnvironment(envVars?: {
  NODE_ENV?: string;
  VERCEL_ENV?: string;
}): boolean {
  const nodeEnv = envVars?.NODE_ENV ?? process.env.NODE_ENV;
  const vercelEnv = envVars?.VERCEL_ENV ?? process.env.VERCEL_ENV;

  if (vercelEnv === "production") {
    return false;
  }

  return vercelEnv === "preview" || nodeEnv === "development";
}

/**
 * Builds the exact `trustedOrigins` list for Better Auth.
 * - Always trusts the app's own `BETTER_AUTH_URL` and native `roomieflow://` scheme.
 * - Adds restricted Expo Go origins ONLY in local dev or Vercel Preview.
 * - Never disables origin/CSRF validation.
 */
export function buildTrustedOrigins(params: {
  baseUrl: string;
  nodeEnv?: string;
  vercelEnv?: string;
  vercelDeploymentHost?: string;
}): string[] {
  const origins = [params.baseUrl, MOBILE_APP_SCHEME];

  if (
    isExpoGoPreviewEnvironment({
      NODE_ENV: params.nodeEnv,
      VERCEL_ENV: params.vercelEnv,
    })
  ) {
    origins.push(...EXPO_GO_PREVIEW_ORIGINS);
  }

  // Vercel creates a unique hostname for each deployment. Trust only the
  // exact platform-provided preview hostname, never a caller-provided origin
  // or wildcard, so preview browser QA can use the actual candidate URL.
  if (params.vercelEnv === "preview" && params.vercelDeploymentHost &&
      /^[a-z0-9][a-z0-9-]*\.vercel\.app$/i.test(params.vercelDeploymentHost)) {
    const deploymentOrigin = `https://${params.vercelDeploymentHost.toLowerCase()}`;
    if (!origins.includes(deploymentOrigin)) origins.push(deploymentOrigin);
  }

  return origins;
}
