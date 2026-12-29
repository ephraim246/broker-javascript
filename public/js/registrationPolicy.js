// Shared by browser registration, POST /register and API signup.
export function passwordChecks(value) {
  const password = typeof value === "string" ? value : "";
  return {
    length: Array.from(password).length >= 12,
    uppercase: /[A-Z]/.test(password),
    lowercase: /[a-z]/.test(password),
    digit: /[0-9]/.test(password),
    special: /[\p{P}\p{S}]/u.test(password),
    // bcrypt ignores bytes beyond 72. Reject these passwords instead of truncating.
    withinLimit: new TextEncoder().encode(password).length <= 72
  };
}

export function validRegistrationPassword(value, confirmation) {
  return value === confirmation && Object.values(passwordChecks(value)).every(Boolean);
}
