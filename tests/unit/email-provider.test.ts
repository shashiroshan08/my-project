import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { EmailDeliveryUnavailableError, getEmailProvider, isEmailDeliveryConfigured, shouldEnforceEmailVerification } from "@/lib/email/provider";

const sample = { to: "test@example.invalid", subject: "Verify", html: "<p>test</p>", text: "test" };
beforeEach(() => {
  for (const key of ["EMAIL_PROVIDER", "BREVO_API_KEY", "BREVO_FROM_EMAIL", "EMAIL_API_KEY", "EMAIL_FROM", "EMAIL_API_URL", "EMAIL_VERIFICATION_ENFORCED"]) vi.stubEnv(key, "");
  vi.stubEnv("NODE_ENV", "production");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
describe("transactional email and verification", () => {
  it("accepts the Brevo configuration and calls only the Brevo API", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "brevo");
    vi.stubEnv("BREVO_API_KEY", "test-key");
    vi.stubEnv("BREVO_FROM_EMAIL", "sender@example.invalid");
    vi.stubEnv("EMAIL_API_URL", "https://wrong.example.invalid");
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    expect(isEmailDeliveryConfigured()).toBe(true);
    await expect(getEmailProvider().send(sample)).resolves.toEqual({ delivered: true, mode: "remote" });
    const [url, request] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.brevo.com/v3/smtp/email");
    expect(request.redirect).toBe("error");
    expect(request.headers).toEqual({ "Content-Type": "application/json", "api-key": "test-key" });
    expect(JSON.parse(request.body)).toEqual({
      sender: { email: "sender@example.invalid", name: "RoomieFlow" },
      to: [{ email: sample.to }], subject: sample.subject, htmlContent: sample.html, textContent: sample.text,
    });
  });
  it("does not silently fall back to Resend if Brevo is incomplete", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "brevo");
    vi.stubEnv("EMAIL_API_KEY", "old-resend-key");
    vi.stubEnv("EMAIL_FROM", "old@example.invalid");
    expect(isEmailDeliveryConfigured()).toBe(false);
    await expect(getEmailProvider().send(sample)).rejects.toBeInstanceOf(EmailDeliveryUnavailableError);
  });
  it("does not expose provider errors or credentials", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "brevo");
    vi.stubEnv("BREVO_API_KEY", "test-key");
    vi.stubEnv("BREVO_FROM_EMAIL", "sender@example.invalid");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    await expect(getEmailProvider().send(sample)).rejects.toThrow("Could not send email right now");
  });
  it("keeps default Resend backwards compatibility", async () => {
    vi.stubEnv("EMAIL_API_KEY", "old-resend-key");
    vi.stubEnv("EMAIL_FROM", "old@example.invalid");
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    expect(isEmailDeliveryConfigured()).toBe(true);
    await getEmailProvider().send(sample);
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.resend.com/emails");
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer old-resend-key");
  });
  it("fails closed if enforcement is enabled but credentials are missing", () => {
    vi.stubEnv("EMAIL_VERIFICATION_ENFORCED", "true");
    expect(shouldEnforceEmailVerification()).toBe(true);
    expect(isEmailDeliveryConfigured()).toBe(false);
    vi.stubEnv("NODE_ENV", "development");
    expect(shouldEnforceEmailVerification()).toBe(false);
  });
});
