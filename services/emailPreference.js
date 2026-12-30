// A saved preference is authoritative. Until one is saved, retain the
// installation's existing EMAIL_ENABLED behavior for backwards compatibility.
export function isEmailEnabled(settings, env = process.env) {
  const saved = settings?.email_enabled;
  if (saved !== null && saved !== undefined) {
    return saved === true || saved === 1 || saved === "1" || saved === "true";
  }
  return String(env.EMAIL_ENABLED || "true").trim().toLowerCase() !== "false";
}
