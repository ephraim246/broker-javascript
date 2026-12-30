import test from "node:test";
import assert from "node:assert/strict";
import nodemailer from "nodemailer";
import { getPool } from "../database/pool.js";
import { sendCustomEmail, verifyEmailTransport, mailFailureMessage } from "../services/mailer.js";
import { testEmailSettings } from "../controllers/adminMailTestController.js";
import { readFileSync } from "node:fs";

function setup(t, enabled = "true", port = 587) {
  const original = process.env.EMAIL_ENABLED;
  process.env.EMAIL_ENABLED = enabled;
  t.after(() => {
    if (original === undefined) delete process.env.EMAIL_ENABLED;
    else process.env.EMAIL_ENABLED = original;
  });
  t.mock.method(getPool(), "query", async () => [[{
    mail_server: "smtp", emailfrom: "sender@example.com", emailfromname: "Test",
    smtp_host: "smtp.example.com", smtp_port: port, smtp_encrypt: port === 465 ? "ssl" : "tls",
    smtp_user: "sender@example.com", smtp_password: "test-only-password"
  }]]);
}
const message = { to: "recipient@example.com", subject: "Test", message: "Test message" };

test("disabled email cannot create a transport or indicate success", async t => {
  setup(t, "false");
  const mock = t.mock.method(nodemailer, "createTransport", () => {
    throw new Error("must not connect");
  });
  await assert.rejects(sendCustomEmail(message), { code: "EMAIL_DISABLED" });
  await assert.rejects(verifyEmailTransport(), { code: "EMAIL_DISABLED" });
  assert.equal(mock.mock.callCount(), 0);
});

test("saved SMTP credentials use authenticated STARTTLS and report accepted mail", async t => {
  setup(t);
  let closed = false;
  t.mock.method(nodemailer, "createTransport", options => {
    assert.equal(options.host, "smtp.example.com");
    assert.equal(options.port, 587);
    assert.equal(options.secure, false);
    assert.equal(options.requireTLS, true);
    assert.equal(options.auth.user, "sender@example.com");
    assert.ok(options.connectionTimeout > 0);
    return {
      sendMail: async mail => {
        assert.equal(mail.from.address, "sender@example.com");
        assert.equal(mail.to, message.to);
        return { accepted: [mail.to], rejected: [] };
      },
      close: () => { closed = true; }
    };
  });
  assert.deepEqual(await sendCustomEmail(message), { sent: true });
  assert.equal(closed, true);
});

test("rejected or unaccepted recipients cannot produce a successful send", async t => {
  setup(t);
  for (const info of [{ accepted: [], rejected: [] }, { accepted: [], rejected: [message.to] }]) {
    const mock = t.mock.method(nodemailer, "createTransport", () => ({sendMail: async () => info}));
    await assert.rejects(sendCustomEmail(message), { code: "EMAIL_REJECTED" });
    mock.mock.restore();
  }
});

test("SMTP verify checks implicit TLS without sending any message", async t => {
  setup(t, "true", 465);
  let verified = false;
  t.mock.method(nodemailer, "createTransport", options => {
    assert.equal(options.secure, true);
    assert.equal(options.requireTLS, false);
    return {verify: async () => { verified = true; }, sendMail: () => assert.fail("verify cannot send")};
  });
  assert.equal(await verifyEmailTransport(), true);
  assert.equal(verified, true);
});

test("admin test reports disabled email, rejects multiple recipients and redacts failures", async t => {
  setup(t, "false");
  const res = {redirect(code,url) {
    assert.equal(code, 303);
    assert.equal(url, "/admin/settings/app?tab=email");
  }};
  const req = {body:{mode:"send",recipient:"alice@example.com,bob@example.com"},session:{}};
  await testEmailSettings(req,res);
  assert.match(req.session.flash.error,/one valid/);
  req.body.recipient = message.to;
  await testEmailSettings(req,res);
  assert.match(req.session.flash.error,/disabled/);
  assert.doesNotMatch(mailFailureMessage({code:"EAUTH",message:"secret-password"}), /secret-password/);
});

test("admin test endpoint is an authenticated POST and settings include both test controls", () => {
  const routes = readFileSync("routes/admin.js","utf8");
  const post = 'router.post("/admin/settings/email/test", testEmailSettings)';
  assert.ok(routes.includes(post));
  assert.ok(routes.indexOf(post) > routes.indexOf('router.use("/admin", requireAdmin)'));
  const view = readFileSync("views/admin/Settings/AppSettings/email.ejs","utf8");
  assert.match(view,/action="\/admin\/settings\/email\/test" method="post"/);
  assert.match(view,/name="mode" value="verify"/);
  assert.match(view,/name="mode" value="send"/);
});
