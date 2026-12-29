export async function verifyRecaptchaToken({ token, secret, remoteIp, fetchImpl = fetch }) {
  if (!token || !secret) return false;
  const body = new URLSearchParams();
  body.set("secret", String(secret));
  body.set("response", String(token));
  if (remoteIp) body.set("remoteip", String(remoteIp));
  try {
    const response = await fetchImpl("https://www.google.com/recaptcha/api/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) return false;
    const result = await response.json();
    return result.success === true;
  } catch {
    return false;
  }
}

// Never mix one provider's site key with another provider's secret.
function keys(settings) {
  return settings?.capt_sitekey && settings?.capt_secret
    ? [settings.capt_sitekey, settings.capt_secret]
    : [process.env.NOCAPTCHA_SITEKEY, process.env.NOCAPTCHA_SECRET];
}

export function captchaView(settings) {
  const [site, secret] = keys(settings);
  return { captchaRequired: String(settings?.captcha) === "true", captchaSiteKey: secret ? site || "" : "" };
}

export async function passesCaptcha(settings, req, fetchImpl = fetch) {
  const { captchaRequired, captchaSiteKey } = captchaView(settings);
  if (!captchaRequired) return true;
  const token = req.body["g-recaptcha-response"];
  if (!captchaSiteKey || typeof token !== "string" || !token.trim()) return false;
  return verifyRecaptchaToken({ token, secret: keys(settings)[1], remoteIp: req.ip, fetchImpl });
}
