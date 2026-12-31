import test from "node:test";
import assert from "node:assert/strict";
import nodemailer from "nodemailer";
import { getPool } from "../database/pool.js";
import {
  sendVerificationEmail, sendSocialRegistrationEmail, sendWelcomeEmail,
  sendDepositStatusEmail, sendPasswordResetEmail, sendAdminPasswordResetCodeEmail,
  sendAdminTwoFactorEmail, sendUserNotificationEmail, sendCustomEmail,
  sendMt4SubscriptionEmail, verifyEmailTransport
} from "../services/mailer.js";

test("all email helpers use the same branded HTML and plain text, without real SMTP", async t => {
  const received = [];
  let brand = "Mail test";
  t.mock.method(getPool(), "query", async () => [[{
    email_enabled: 1, mail_server: "smtp", emailfrom: "sender@example.com", emailfromname: "Test sender",
    smtp_host: "smtp.example.com", smtp_port: 465, smtp_encrypt: "SSL",
    smtp_user: "sender@example.com", smtp_password: "fake-only",
    site_name: brand, site_address: "https://example.com", contact_email: "support@example.com"
  }]]);
  t.mock.method(nodemailer, "createTransport", () => ({
    sendMail: async message => { received.push(message); return { accepted: [message.to], rejected: [] }; },
    verify: async () => true,
    close() {}
  }));

  const user = { email: "recipient@example.com", name: "Test <user>" };
  const admin = { email: "admin@example.com", firstName: "Test", lastName: "Admin" };
  const verifyUrl = "https://example.com/verify?token=abc&expiry=1";
  const resetUrl = "https://example.com/reset?token=xyz&expiry=2";
  await sendVerificationEmail(user, brand, verifyUrl);
  await sendSocialRegistrationEmail(user, "not-for-email", brand, "support@example.com");
  await sendWelcomeEmail(user, brand);
  await sendDepositStatusEmail({ to: user.email, name: user.name, amount: 10, currency: "$", reference: "TEST", siteName: brand, status: "Pending" });
  await sendPasswordResetEmail(user, brand, resetUrl);
  await sendAdminPasswordResetCodeEmail(admin, brand, "123456");
  await sendAdminTwoFactorEmail(admin, brand, "12345");
  await sendUserNotificationEmail({ to: user.email, name: user.name, subject: "OTP test", message: "Your test verification code is 123456." });
  await sendCustomEmail({ to: user.email, subject: "Custom", message: "<script>alert(1)</script>" });
  await sendMt4SubscriptionEmail({ to: user.email, subject: "Subscription test", message: "Test only." });

  assert.equal(received.length, 10);
  for (const mail of received) {
    assert.equal(typeof mail.text, "string");
    assert.ok(mail.text.length);
    assert.match(mail.html, /#141e2f/);
    assert.match(mail.html, /#2563eb/);
    assert.match(mail.html, /Mail test Support Team/);
    assert.match(mail.html, /mailto:support@example.com/);
    assert.equal(mail.from.address, "sender@example.com");
  }
  assert.ok(received[0].text.includes(verifyUrl));
  assert.match(received[0].html, /token=abc&amp;expiry=1/);
  assert.doesNotMatch(received[1].text, /not-for-email/);
  assert.doesNotMatch(received[1].html, /not-for-email/);
  assert.match(received[3].text, /Funds have not been credited yet/);
  assert.match(received[4].html, /token=xyz&amp;expiry=2/);
  assert.match(received[5].html, /123456/);
  assert.match(received[6].html, /12345/);
  assert.match(received[7].html, /123456/);
  assert.match(received[8].html, /&lt;script&gt;/);
  assert.doesNotMatch(received[8].html, /<script>/);

  brand = "Changed branding";
  await sendCustomEmail({ to: user.email, subject: "Refresh", message: "Test" });
  assert.match(received.at(-1).html, /Changed branding/);
  assert.equal(await verifyEmailTransport(), true);
  assert.equal(received.length, 11, "Verify must not send a message");
});
