export function getSessionMaxAge(remember = false) {
  if (remember) {
    return Math.max(1, Number(process.env.REMEMBER_ME_DAYS || 30)) * 24 * 60 * 60 * 1000;
  }
  return Math.max(1, Number(process.env.SESSION_LIFETIME || 120)) * 60 * 1000;
}
