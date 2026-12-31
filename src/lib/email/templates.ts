export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

/**
 * Escapes untrusted text before inserting into HTML email templates.
 */
export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function safeFirstName(name: string): string {
  const first = name.trim().split(/\s+/)[0] || "there";
  return first.slice(0, 60);
}

function wrapLayout(heading: string, bodyHtml: string): string {
  return [
    '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8" /></head>',
    '<body style="margin:0;padding:24px;background:#F4F7FC;font-family:Arial,Helvetica,sans-serif;color:#0F172A;">',
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;overflow:hidden;">',
    '<tr><td style="background:#0B1530;padding:20px 28px;">',
    '<span style="font-size:18px;font-weight:800;color:#FFFFFF;letter-spacing:-0.02em;">Roomie<span style="color:#93C5FD;">Flow</span></span>',
    "</td></tr>",
    `<tr><td style="padding:28px;">`,
    `<h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;color:#0B1530;">${escapeHtml(heading)}</h1>`,
    bodyHtml,
    '<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #E2E8F0;font-size:12px;line-height:1.5;color:#64748B;">',
    "If you didn't request this email, you can safely ignore it. No changes have been made to your RoomieFlow account.",
    "</p></td></tr></table></body></html>",
  ].join("");
}

export function buildVerificationEmail(params: {
  name: string;
  url: string;
}): RenderedEmail {
  const firstName = safeFirstName(params.name);
  const safeUrl = escapeHtml(params.url);

  const html = wrapLayout(
    "Verify your email address",
    [
      `<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">Hi ${escapeHtml(firstName)},</p>`,
      '<p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#334155;">Please confirm your email address to secure your RoomieFlow account and receive shared flat updates.</p>',
      `<p style="margin:0 0 20px;"><a href="${safeUrl}" style="display:inline-block;background:#1D4ED8;color:#FFFFFF;text-decoration:none;font-size:14px;font-weight:700;padding:12px 22px;border-radius:10px;">Verify Email</a></p>`,
      '<p style="margin:0 0 6px;font-size:12px;color:#64748B;">This link expires in 1 hour. If the button doesn\'t work, copy this URL into your browser:</p>',
      `<p style="margin:0;font-size:12px;word-break:break-all;color:#1E40AF;">${safeUrl}</p>`,
    ].join("")
  );

  const text = [
    `Hi ${firstName},`,
    "",
    "Verify your email address to secure your RoomieFlow account:",
    params.url,
    "",
    "This link expires in 1 hour.",
    "If you didn't create a RoomieFlow account, you can safely ignore this email.",
  ].join("\n");

  return {
    subject: "Verify your RoomieFlow email address",
    html,
    text,
  };
}

export function buildPasswordResetEmail(params: {
  name: string;
  url: string;
}): RenderedEmail {
  const firstName = safeFirstName(params.name);
  const safeUrl = escapeHtml(params.url);

  const html = wrapLayout(
    "Reset your password",
    [
      `<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">Hi ${escapeHtml(firstName)},</p>`,
      '<p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#334155;">We received a request to reset your RoomieFlow password. Click the button below to choose a new password. All existing sessions will be signed out once changed.</p>',
      `<p style="margin:0 0 20px;"><a href="${safeUrl}" style="display:inline-block;background:#1D4ED8;color:#FFFFFF;text-decoration:none;font-size:14px;font-weight:700;padding:12px 22px;border-radius:10px;">Reset Password</a></p>`,
      '<p style="margin:0 0 6px;font-size:12px;color:#64748B;">This link expires in 30 minutes. If the button doesn\'t work, copy this URL into your browser:</p>',
      `<p style="margin:0;font-size:12px;word-break:break-all;color:#1E40AF;">${safeUrl}</p>`,
    ].join("")
  );

  const text = [
    `Hi ${firstName},`,
    "",
    "Reset your RoomieFlow password using the link below (expires in 30 minutes):",
    params.url,
    "",
    "All existing sessions will be signed out once your password is updated.",
    "If you didn't request a password reset, you can safely ignore this email.",
  ].join("\n");

  return {
    subject: "Reset your RoomieFlow password",
    html,
    text,
  };
}

/** Password recovery code email. The OTP is never logged or included in a URL. */
export function buildPasswordResetOtpEmail({ otp }: { otp: string }): RenderedEmail {
  if (!/^\d{6}$/.test(otp)) throw new Error("Invalid password recovery code");
  const html = wrapLayout("Your password reset code", [
    '<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">Enter this code on RoomieFlow to choose a new password. It expires in 5 minutes.</p>',
    `<p style="margin:0 0 16px;background:#F4F7FC;padding:16px;border-radius:10px;text-align:center;font-size:28px;font-weight:800;letter-spacing:6px;color:#0B1530;">${escapeHtml(otp)}</p>`,
    '<p style="font-size:13px;color:#64748B;">Never share this code. Changing your password signs out existing sessions.</p>',
  ].join(""));
  return {
    subject: "Your RoomieFlow password reset code",
    html,
    text: `Your RoomieFlow password reset code is ${otp}. It expires in 5 minutes. Never share this code. If you did not request a password reset, ignore this email.`,
  };
}

export function buildAccountDeletedEmail(params: { name: string }): RenderedEmail {
  const firstName = safeFirstName(params.name);

  const html = wrapLayout(
    "Your RoomieFlow account was deleted",
    [
      `<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">Hi ${escapeHtml(firstName)},</p>`,
      '<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">This confirms that your RoomieFlow account has been deleted and your personal profile, sessions, notifications, and assistant conversations have been removed.</p>',
      '<p style="margin:0;font-size:13px;line-height:1.6;color:#64748B;">Any past shared flat expense totals remain anonymized as &ldquo;Deleted Member&rdquo; so your former roommates&apos; settled balances stay accurate.</p>',
    ].join("")
  );

  const text = [
    `Hi ${firstName},`,
    "",
    "Your RoomieFlow account has been deleted and your personal profile, sessions, notifications, and assistant conversations have been removed.",
    'Any past shared flat expense totals remain anonymized as "Deleted Member" so settled balances stay accurate.',
  ].join("\n");

  return {
    subject: "Your RoomieFlow account has been deleted",
    html,
    text,
  };
}
