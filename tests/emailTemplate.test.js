import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { renderEmailTemplate } from "../services/emailTemplate.js";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aCrkAAAAASUVORK5CYII=", "base64");
const branding = { site_name: "Example & Co", site_address: "https://example.com", contact_email: "support@example.com", logo: "photos/site-logo.png" };

async function fixture(t) {
  const logoDirectory = await mkdtemp(path.join(tmpdir(), "mail-logo-"));
  t.after(() => rm(logoDirectory, { recursive: true, force: true }));
  await writeFile(path.join(logoDirectory, "site-logo.png"), png);
  return { logoDirectory, env: {}, year: 2026 };
}

test("full-width inline logo, dynamic footer, and HTML-escaped content", async t => {
  const options = await fixture(t);
  const result = await renderEmailTemplate({ subject: "<Test>", text: "Hello <script>evil()</script>\nNext line" }, branding, options);
  assert.match(result.html, /src="cid:website-logo@transactional.local" width="600"/);
  assert.match(result.html, /width:100%;max-width:600px;height:auto/);
  assert.match(result.html, /#141e2f/);
  assert.match(result.html, /#2563eb/);
  assert.match(result.html, /Example &amp; Co/);
  assert.match(result.html, /mailto:support@example.com/);
  assert.match(result.html, /&copy; 2026/);
  assert.match(result.html, /Hello &lt;script&gt;evil\(\)&lt;\/script&gt;<br>Next line/);
  assert.doesNotMatch(result.html, /<script>/);
  assert.equal(result.attachments.length, 1);
  assert.equal(result.attachments[0].contentType, "image/png");
  assert.deepEqual(result.attachments[0].content, png);
});

test("verification and password reset buttons preserve signed URLs and reject unsafe schemes", async t => {
  const options = await fixture(t);
  const url = "https://example.com/verify?token=ABC%2B123&expires=123";
  const result = await renderEmailTemplate({
    subject: "Verify", text: "Hello\n\n" + url + "\n\nIf not requested, ignore."
  }, branding, { ...options, actions: [{ url, label: "Verify email address" }] });
  assert.match(result.html, /href="https:\/\/example\.com\/verify\?token=ABC%2B123&amp;expires=123"/);
  assert.match(result.html, /Verify email address<\/a>/);
  assert.match(result.html, /If not requested, ignore/);
  const unsafe = await renderEmailTemplate({ subject: "Reset", text: "javascript:alert(1)" }, branding, {
    ...options, actions: [{ url: "javascript:alert(1)", label: "Reset" }]
  });
  assert.doesNotMatch(unsafe.html, /href="javascript:/);
});

test("supports same-origin uploaded logos and rejects traversal, external URLs, and symlinks", async t => {
  const options = await fixture(t);
  await symlink(path.join(options.logoDirectory, "site-logo.png"), path.join(options.logoDirectory, "symlink.png"));
  for (const logo of ["photos/../site-logo.png", "https://elsewhere.example/uploads/photos/site-logo.png", "photos/symlink.png", "photos/missing.png", "photos/site-logo.svg"]) {
    const result = await renderEmailTemplate({ subject: "Test", text: "Body" }, { ...branding, logo }, options);
    assert.equal(result.attachments.length, 0, logo);
    assert.match(result.html, /Example &amp; Co/);
    assert.doesNotMatch(result.html, /<img /);
  }
  const result = await renderEmailTemplate({ subject: "Test", text: "Body" }, { ...branding, logo: "https://example.com/uploads/photos/site-logo.png" }, options);
  assert.equal(result.attachments.length, 1);
});

test("plain text custom notifications never become raw HTML, and fallback branding is available", async () => {
  const result = await renderEmailTemplate({ subject: "Account notification", text: "<a href='https://bad.example'>click</a>\n\nCode: 123456" }, {}, { env: { SITE_NAME: "Example site" }, year: 2026 });
  assert.match(result.html, /Example site/);
  assert.match(result.html, /&lt;a href=&#39;https:/);
  assert.match(result.html, /Code: 123456/);
  assert.doesNotMatch(result.html, /href="https:\/\/bad.example"/);
  assert.equal(result.attachments.length, 0);
});

test("reading branding on each render reflects a changed logo and name", async t => {
  const options = await fixture(t);
  const first = await renderEmailTemplate({ subject: "Test", text: "Body" }, branding, options);
  await writeFile(path.join(options.logoDirectory, "new-logo.png"), png);
  const second = await renderEmailTemplate({ subject: "Test", text: "Body" }, { ...branding, site_name: "New name", logo: "photos/new-logo.png" }, options);
  assert.equal(first.attachments[0].filename, "site-logo.png");
  assert.equal(second.attachments[0].filename, "new-logo.png");
  assert.match(second.html, /New name/);
  assert.doesNotMatch(second.html, /Example &amp; Co/);
});
