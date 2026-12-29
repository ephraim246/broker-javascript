import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function encryptionKey() {
  const configured = String(process.env.MT4_CREDENTIALS_ENCRYPTION_KEY || "").trim();
  let key;
  if (/^[a-f0-9]{64}$/i.test(configured)) key = Buffer.from(configured, "hex");
  else key = Buffer.from(configured, "base64");
  if (key.length !== 32) {
    throw new Error("MT4_CREDENTIALS_ENCRYPTION_KEY must be a 32-byte key encoded as 64 hex characters or base64.");
  }
  return key;
}

export function isEncryptedMt4Credential(value) {
  return String(value || "").startsWith("enc:v1:");
}

export function encryptMt4Password(password) {
  const value = String(password || "");
  if (!value || value.length > 255) throw new Error("Enter an investor password of 1 to 255 characters.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return "enc:v1:" + iv.toString("base64url") + ":" + tag.toString("base64url") + ":" + ciphertext.toString("base64url");
}

export function decryptMt4Password(storedValue) {
  const value = String(storedValue || "");
  if (!isEncryptedMt4Credential(value)) return value;
  const parts = value.split(":");
  if (parts.length !== 5 || parts[0] !== "enc" || parts[1] !== "v1") {
    throw new Error("The stored MT4 credential has an unsupported encryption format.");
  }
  const iv = Buffer.from(parts[2], "base64url");
  const tag = Buffer.from(parts[3], "base64url");
  const ciphertext = Buffer.from(parts[4], "base64url");
  if (iv.length !== 12 || tag.length !== 16) throw new Error("The stored MT4 credential is damaged.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
