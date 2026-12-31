import { describe, expect, it } from "vitest";
import {
  buildTrustedOrigins,
  EXPO_GO_PREVIEW_ORIGINS,
  MOBILE_APP_SCHEME,
} from "@/lib/auth/trusted-origins";
// @ts-expect-error Better Auth internal module does not ship a .d.mts declaration file
import { matchesOriginPattern } from "../../node_modules/better-auth/dist/auth/trusted-origins.mjs";

const PREVIEW_URL = "https://roomieflow-git-feat-mobile-api-v1-the-innovaters.vercel.app";
const PROD_URL = "https://roomieflow-sigma.vercel.app";

function isAllowed(origin: string, trusted: string[]): boolean {
  return trusted.some((pattern) => matchesOriginPattern(origin, pattern));
}

describe("Better Auth trustedOrigins policy for native & Expo Go", () => {
  it("allows native roomieflow:// and exact baseURL in Production, rejects all exp:// origins", () => {
    const prodOrigins = buildTrustedOrigins({
      baseUrl: PROD_URL,
      nodeEnv: "production",
      vercelEnv: "production",
    });

    expect(prodOrigins).toEqual([PROD_URL, MOBILE_APP_SCHEME]);
    expect(isAllowed(PROD_URL, prodOrigins)).toBe(true);
    expect(isAllowed("roomieflow://", prodOrigins)).toBe(true);
    expect(isAllowed("roomieflow://dashboard", prodOrigins)).toBe(true);

    // Must reject ALL Expo Go & attacker origins in Production
    expect(isAllowed("exp://192.168.1.42:8081", prodOrigins)).toBe(false);
    expect(isAllowed("exp://10.0.0.5:8081", prodOrigins)).toBe(false);
    expect(isAllowed("exp://abc123.anonymous.8081.exp.direct", prodOrigins)).toBe(false);
    expect(isAllowed("exp://evil.example:8081", prodOrigins)).toBe(false);
    expect(isAllowed("https://evil.example", prodOrigins)).toBe(false);
  });

  it("never enables Expo Go origins if VERCEL_ENV=production even with development NODE_ENV", () => {
    const origins = buildTrustedOrigins({
      baseUrl: PROD_URL,
      nodeEnv: "development",
      vercelEnv: "production",
    });
    expect(origins).toEqual([PROD_URL, MOBILE_APP_SCHEME]);
  });

  it("allows restricted Expo Go LAN/tunnel origins in Vercel Preview while blocking spoofed hosts", () => {
    const previewOrigins = buildTrustedOrigins({
      baseUrl: PREVIEW_URL,
      nodeEnv: "production",
      vercelEnv: "preview",
    });

    expect(previewOrigins).toEqual([
      PREVIEW_URL,
      MOBILE_APP_SCHEME,
      ...EXPO_GO_PREVIEW_ORIGINS,
    ]);

    // Legitimate Preview, native app & Expo Go origins
    expect(isAllowed(PREVIEW_URL, previewOrigins)).toBe(true);
    expect(isAllowed("roomieflow://", previewOrigins)).toBe(true);
    expect(isAllowed("exp://192.168.1.42:8081", previewOrigins)).toBe(true);
    expect(isAllowed("exp://192.168.29.104:8081/--/login", previewOrigins)).toBe(true);
    expect(isAllowed("exp://10.45.12.8:8081", previewOrigins)).toBe(true);
    expect(isAllowed("exp://172.20.10.2:8081", previewOrigins)).toBe(true);
    expect(isAllowed("exp://127.0.0.1:8081", previewOrigins)).toBe(true);
    expect(isAllowed("exp://localhost:8081", previewOrigins)).toBe(true);
    expect(isAllowed("exp://abc-def.anonymous.8081.exp.direct", previewOrigins)).toBe(true);
    expect(isAllowed("exp://abc-def.anonymous.8081.exp.direct:443", previewOrigins)).toBe(true);

    // Must reject spoofed / arbitrary origins even in Preview
    expect(isAllowed("exp://192.168.attacker.com:8081", previewOrigins)).toBe(false);
    expect(isAllowed("exp://evil.example:8081", previewOrigins)).toBe(false);
    expect(isAllowed("exp://user@192.168.1.42:8081", previewOrigins)).toBe(false);
    expect(isAllowed("https://evil.example", previewOrigins)).toBe(false);
    expect(isAllowed("https://roomieflow-sigma.vercel.app", previewOrigins)).toBe(false);
  });
  it("trusts only the exact platform deployment hostname in Preview, not in Production", () => {
    const host = "roomieflow-candidate-the-innovaters.vercel.app";
    const exact = `https://${host}`;
    const preview = buildTrustedOrigins({
      baseUrl: PREVIEW_URL, nodeEnv: "production", vercelEnv: "preview",
      vercelDeploymentHost: host,
    });
    expect(isAllowed(exact, preview)).toBe(true);
    expect(isAllowed("https://another.vercel.app", preview)).toBe(false);
    for (const invalid of ["*.vercel.app", "roomieflow.vercel.app.evil.example", "evil.example", "roomieflow.vercel.app/path", "roomieflow.vercel.app:1234", "https://roomieflow.vercel.app"]) {
      expect(buildTrustedOrigins({baseUrl: PREVIEW_URL, vercelEnv: "preview", vercelDeploymentHost: invalid})).toEqual([PREVIEW_URL, MOBILE_APP_SCHEME, ...EXPO_GO_PREVIEW_ORIGINS]);
    }
    expect(buildTrustedOrigins({baseUrl: PROD_URL, vercelEnv: "production", vercelDeploymentHost: host})).toEqual([PROD_URL, MOBILE_APP_SCHEME]);
  });

});
