import { describe, expect, it } from "vitest";
import { betterAuth } from "better-auth";
import { DISABLED_PASSWORD_OTP_PATHS, passwordRecoveryPlugin, passwordRecoveryRateLimitPlugin } from "@/lib/auth/password-recovery";
import { buildPasswordResetOtpEmail } from "@/lib/email/templates";

const secret = "roomieflow-test-secret-at-least-32-chars";
const baseURL = "http://localhost:3000";
const oldPassword = "original-password-123";
const newPassword = "updated-password-123";
const email = "qa@example.invalid";

function fixture() {
  const codes: string[] = [];
  const auth = betterAuth({
    baseURL, secret, disabledPaths: DISABLED_PASSWORD_OTP_PATHS,
    emailAndPassword: { enabled: true, minPasswordLength: 8, maxPasswordLength: 128, revokeSessionsOnPasswordReset: true },
    plugins: [passwordRecoveryPlugin(secret, async ({ otp }) => { codes.push(otp); })],
    rateLimit: { enabled: false },
  });
  function post(path: string, body: Record<string, string>, cookie?: string) {
    return auth.handler(new Request(`${baseURL}/api/auth/${path}`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: baseURL, ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body),
    }));
  }
  const request = (address=email) => post("email-otp/request-password-reset", { email: address });
  const reset = (otp: string, password = newPassword, address=email) => post("email-otp/reset-password", { email: address, otp, password });
  const signup = () => post("sign-up/email", { name: "Recovery QA", email, password: oldPassword });
  const signin = (password: string) => post("sign-in/email", { email, password });
  return { auth, codes, post, request, reset, signup, signin };
}

describe("password OTP recovery", () => {
  it("sends only recovery codes, preserves unknown-email response, stores a keyed digest, invalidates old password/session, consumes code", async () => {
    const f = fixture();
    const signup = await f.signup(); expect(signup.status).toBe(200);
    const oldCookie = signup.headers.get("set-cookie")?.split(";")[0] ?? "";
    expect(oldCookie).not.toBe("");
    const before = await f.auth.handler(new Request(`${baseURL}/api/auth/get-session`, { headers: { Cookie: oldCookie } }));
    expect((await before.json()).user.email).toBe(email);
    const known = await f.request(), unknown = await f.request("not-registered@example.invalid");
    expect(known.status).toBe(200); expect(unknown.status).toBe(200);
    expect(await known.json()).toEqual(await unknown.json()); expect(f.codes).toHaveLength(1);
    expect(f.codes[0]).toMatch(/^\d{6}$/);
    const ctx = await f.auth.$context;
    const record = await ctx.internalAdapter.findVerificationValue(`forget-password-otp-${email}`);
    expect(record?.value).toMatch(/^[a-f0-9]{64}:0$/);
    expect(record?.value).not.toBe(`${f.codes[0]}:0`);
    expect((await f.reset(f.codes[0])).status).toBe(200);
    expect((await f.reset(f.codes[0])).status).not.toBe(200);
    expect((await f.signin(oldPassword)).status).toBe(401);
    expect((await f.signin(newPassword)).status).toBe(200);
    const session = await f.auth.handler(new Request(`${baseURL}/api/auth/get-session`, { headers: { Cookie: oldCookie } }));
    expect(await session.json()).toBeNull();
  });
  it("rejects expired, replaced and exhausted codes and blocks unused OTP APIs", async () => {
    const f = fixture(); await f.signup(); await f.request();
    const first = f.codes[0]; await f.request();
    const current = f.codes[1];
    // Tiny chance of same random code; the following assertion is conditional on rotation differing.
    if (first !== current) expect((await f.reset(first)).status).not.toBe(200);
    const wrong = current === "000000" ? "111111" : "000000";
    for (let i=0;i<3;i++) expect((await f.reset(wrong)).status).not.toBe(200);
    expect((await f.reset(current)).status).not.toBe(200);
    await f.request(); const ctx = await f.auth.$context;
    await ctx.internalAdapter.updateVerificationByIdentifier(`forget-password-otp-${email}`, { expiresAt: new Date(Date.now()-1000) });
    expect((await f.reset(f.codes[2])).status).not.toBe(200);
    for (const path of DISABLED_PASSWORD_OTP_PATHS) expect((await f.post(path.slice(1), { email, otp: current, type: "forget-password" })).status).toBe(404);
    expect((await f.signin(oldPassword)).status).toBe(200);
  });
  it("has a single-use code even with simultaneous resets", async () => {
    const f = fixture(); await f.signup(); await f.request();
    const result = await Promise.all([f.reset(f.codes[0]), f.reset(f.codes[0], "another-password-456")]);
    expect(result.filter(r=>r.status===200)).toHaveLength(1);
  });
  it("limits OTP sends and guesses per normalized email, fails closed on limiter failure", async () => {
    const counts = new Map<string, number>(); let unavailable = false; const sent: string[] = [];
    const auth = betterAuth({baseURL, secret, disabledPaths: DISABLED_PASSWORD_OTP_PATHS,
      emailAndPassword:{enabled:true}, rateLimit:{enabled:false}, plugins:[
        passwordRecoveryRateLimitPlugin(async ({namespace, identifier, rule}) => {
          if (unavailable) throw new Error("storage unavailable");
          const key = `${namespace}:${identifier}`; const count=(counts.get(key)??0)+1; counts.set(key,count);
          return {allowed:count<=rule.max,retryAfterSeconds:rule.windowSeconds};
        }), passwordRecoveryPlugin(secret, async ({otp})=>{sent.push(otp);})]});
    const post=(path:string,body:Record<string,string>)=>auth.handler(new Request(`${baseURL}/api/auth/${path}`,{method:"POST",headers:{"Content-Type":"application/json",Origin:baseURL},body:JSON.stringify(body)}));
    await post("sign-up/email",{name:"Recovery QA",email,password:oldPassword});
    expect((await post("email-otp/request-password-reset",{email})).status).toBe(200);
    const limited=await post("email-otp/request-password-reset",{email:email.toUpperCase()});
    expect(limited.status).toBe(429); expect(limited.headers.get("retry-after")).toBe("60"); expect(sent).toHaveLength(1);
    const unknown="unknown@example.invalid";
    expect((await post("email-otp/request-password-reset",{email:unknown})).status).toBe(200);
    expect((await post("email-otp/request-password-reset",{email:unknown})).status).toBe(429); expect(sent).toHaveLength(1);
    unavailable=true;
    expect((await post("email-otp/reset-password",{email,otp:sent[0],password:newPassword})).status).toBe(503);
    expect((await post("sign-in/email",{email,password:oldPassword})).status).toBe(200);
  });
  it("renders the code without URL or unsafe HTML", () => {
    const out = buildPasswordResetOtpEmail({ otp: "001234" });
    expect(out.subject).not.toContain("001234"); expect(out.text).toContain("001234"); expect(out.html).toContain("001234");
    expect(out.html).not.toContain("href="); expect(out.text).toContain("5 minutes");
    expect(()=>buildPasswordResetOtpEmail({ otp: "<html>" })).toThrow();
  });
});
