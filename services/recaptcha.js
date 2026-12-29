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
