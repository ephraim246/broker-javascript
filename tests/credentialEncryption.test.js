import test from "node:test";
import assert from "node:assert/strict";
import { encryptMt4Password, decryptMt4Password, isEncryptedMt4Credential } from "../services/credentialEncryption.js";

test("MT4 investor passwords are encrypted and can be decrypted", function () {
  const previous = process.env.MT4_CREDENTIALS_ENCRYPTION_KEY;
  process.env.MT4_CREDENTIALS_ENCRYPTION_KEY = "11".repeat(32);
  try {
    const encrypted = encryptMt4Password("Investor-Only-Password!");
    assert.notEqual(encrypted, "Investor-Only-Password!");
    assert.equal(isEncryptedMt4Credential(encrypted), true);
    assert.equal(decryptMt4Password(encrypted), "Investor-Only-Password!");
  } finally {
    if (previous === undefined) delete process.env.MT4_CREDENTIALS_ENCRYPTION_KEY;
    else process.env.MT4_CREDENTIALS_ENCRYPTION_KEY = previous;
  }
});

test("MT4 credential encryption rejects missing keys and invalid ciphertext", function () {
  const previous = process.env.MT4_CREDENTIALS_ENCRYPTION_KEY;
  delete process.env.MT4_CREDENTIALS_ENCRYPTION_KEY;
  try {
    assert.throws(function () { encryptMt4Password("password"); }, /must be a 32-byte key/);
    assert.equal(decryptMt4Password("legacy-plaintext"), "legacy-plaintext");
  } finally {
    if (previous !== undefined) process.env.MT4_CREDENTIALS_ENCRYPTION_KEY = previous;
  }
  process.env.MT4_CREDENTIALS_ENCRYPTION_KEY = "22".repeat(32);
  try {
    assert.throws(function () { decryptMt4Password("enc:v1:bad:bad:bad"); });
  } finally {
    if (previous === undefined) delete process.env.MT4_CREDENTIALS_ENCRYPTION_KEY;
    else process.env.MT4_CREDENTIALS_ENCRYPTION_KEY = previous;
  }
});
