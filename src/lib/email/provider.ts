import "server-only";

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailProvider {
  send(input: SendEmailInput): Promise<{ delivered: boolean; mode: "remote" | "dev-sink" }>;
}

export class EmailDeliveryUnavailableError extends Error {
  constructor(message = "Email delivery is currently unavailable.") {
    super(message);
    this.name = "EmailDeliveryUnavailableError";
  }
}

const DEFAULT_EMAIL_ENDPOINT = "https://api.resend.com/emails";
const BREVO_EMAIL_ENDPOINT = "https://api.brevo.com/v3/smtp/email";

function providerName(): "resend" | "brevo" | null {
  const value = process.env.EMAIL_PROVIDER?.trim().toLowerCase() || "resend";
  return value === "resend" || value === "brevo" ? value : null;
}

function getBrevoConfig() {
  const apiKey = process.env.BREVO_API_KEY?.trim() ?? "";
  const from = process.env.BREVO_FROM_EMAIL?.trim() ?? "";
  return { apiKey, from };
}

function isBrevoConfigured(): boolean {
  const { apiKey, from } = getBrevoConfig();
  return Boolean(apiKey && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(from));
}

function getEmailConfig() {
  const apiKey = process.env.EMAIL_API_KEY?.trim() ?? "";
  const from = process.env.EMAIL_FROM?.trim() ?? "";
  const endpoint = process.env.EMAIL_API_URL?.trim() || DEFAULT_EMAIL_ENDPOINT;
  return { apiKey, from, endpoint };
}

export function isEmailDeliveryConfigured(): boolean {
  if (providerName() === "brevo") return isBrevoConfigured();
  if (providerName() !== "resend") return false;
  const { apiKey, from, endpoint } = getEmailConfig();
  return Boolean(
    apiKey.length > 0 &&
      from.length > 0 &&
      /^https:\/\//i.test(endpoint)
  );
}

/**
 * Email verification is only enabled in hosted builds by an explicit flag.
 * Once enabled, a missing provider configuration must not silently allow unverified login.
 */
export function shouldEnforceEmailVerification(): boolean {
  return (
    process.env.NODE_ENV === "production" &&
    process.env.EMAIL_VERIFICATION_ENFORCED === "true"
  );
}

class RemoteHttpEmailAdapter implements EmailProvider {
  constructor(
    private readonly endpoint: string,
    private readonly apiKey: string,
    private readonly from: string
  ) {}

  async send(input: SendEmailInput) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);

    try {
      const response = await fetch(this.endpoint, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          from: this.from,
          to: [input.to],
          subject: input.subject,
          html: input.html,
          text: input.text,
        }),
      });

      if (!response.ok) {
        throw new EmailDeliveryUnavailableError(
          "Could not send email right now. Please try again later."
        );
      }

      return { delivered: true, mode: "remote" as const };
    } catch (error) {
      if (error instanceof EmailDeliveryUnavailableError) throw error;
      throw new EmailDeliveryUnavailableError(
        "Could not reach the email delivery service. Please try again later."
      );
    } finally {
      clearTimeout(timer);
    }
  }
}

class BrevoEmailAdapter implements EmailProvider {
  constructor(private readonly apiKey: string, private readonly from: string) {}

  async send(input: SendEmailInput) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      // Pin the provider endpoint. Never forward the API key or verification token on a redirect.
      const response = await fetch(BREVO_EMAIL_ENDPOINT, {
        method: "POST",
        signal: controller.signal,
        redirect: "error",
        headers: { "Content-Type": "application/json", "api-key": this.apiKey },
        body: JSON.stringify({
          sender: { email: this.from, name: "RoomieFlow" },
          to: [{ email: input.to }],
          subject: input.subject,
          htmlContent: input.html,
          textContent: input.text,
        }),
      });
      if (!response.ok) {
        throw new EmailDeliveryUnavailableError("Could not send email right now. Please try again later.");
      }
      // A successful response means Brevo accepted the message, not that the inbox received it.
      return { delivered: true, mode: "remote" as const };
    } catch (error) {
      if (error instanceof EmailDeliveryUnavailableError) throw error;
      throw new EmailDeliveryUnavailableError("Could not reach the email delivery service. Please try again later.");
    } finally {
      clearTimeout(timer);
    }
  }
}

class DevSinkEmailAdapter implements EmailProvider {
  async send(input: SendEmailInput) {
    // In production without email credentials, refuse to silently pretend delivery succeeded.
    if (process.env.NODE_ENV === "production") {
      throw new EmailDeliveryUnavailableError(
        "Email delivery is not configured for this environment."
      );
    }

    // Store minimally in dev/test console without exposing any credentials or provider names.
    if (process.env.ROOMIEFLOW_TEST_EMAIL_LOG === "1" || process.env.NODE_ENV === "development") {
      const maskedTo = input.to.replace(/^(.).+(@.+)$/, "$1***$2");
      console.info(`[RoomieFlow Email Dev Sink] subject="${input.subject}" to="${maskedTo}"`);
    }

    return { delivered: false, mode: "dev-sink" as const };
  }
}

/**
 * Returns the configured provider-agnostic email adapter.
 * Credentials remain strictly server-side and provider names are never exposed to the UI.
 */
export function getEmailProvider(): EmailProvider {
  if (providerName() === "brevo") {
    const { apiKey, from } = getBrevoConfig();
    if (isBrevoConfigured()) return new BrevoEmailAdapter(apiKey, from);
    return new DevSinkEmailAdapter();
  }
  if (providerName() !== "resend") return new DevSinkEmailAdapter();
  const { apiKey, from, endpoint } = getEmailConfig();
  if (apiKey && from && /^https:\/\//i.test(endpoint)) {
    return new RemoteHttpEmailAdapter(endpoint, apiKey, from);
  }
  return new DevSinkEmailAdapter();
}
