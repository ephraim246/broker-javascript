import { constants } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";

const WIDTH = 600;
const MAX_LOGO_BYTES = 1024 * 1024;
const LOGO_CID = "website-logo@transactional.local";

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function webUrl(value, base) {
  try {
    const url = base ? new URL(value, base) : new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function getBrand(settings, env) {
  const website = webUrl(settings.site_address) || webUrl(env.APP_URL);
  const name = String(settings.site_name || env.SITE_NAME || "Website").trim() || "Website";
  const support = String(settings.contact_email || settings.emailfrom || env.SMTP_FROM || "").trim();
  return {
    name,
    website,
    support: /^[^\s@<>"'?:&]+@[^\s@<>"'?:&]+\.[^\s@<>"'?:&]+$/.test(support) ? support : ""
  };
}

// Only use local, public, uploaded raster images. Never fetch an administrator-
// supplied URL, read arbitrary files, or send an image tracking URL.
function logoFilename(value, website) {
  if (typeof value !== "string") return null;
  let candidate = value.trim();
  if (/^https?:\/\//i.test(candidate)) {
    const url = webUrl(candidate);
    if (!url || !website || url.origin !== website.origin || url.search || url.hash) return null;
    candidate = url.pathname;
  }
  const match = candidate.match(/^(?:\/?uploads\/)?photos\/([A-Za-z0-9_-]+\.(?:png|jpe?g|gif))$/i);
  return match?.[1] || null;
}

function imageType(buffer) {
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) return "image/jpeg";
  if (["GIF87a", "GIF89a"].includes(buffer.toString("ascii", 0, 6))) return "image/gif";
  return null;
}

async function loadLogo(settings, brand, directory) {
  const file = logoFilename(settings.logo, brand.website);
  if (!file) return null;
  let handle;
  try {
    handle = await open(path.join(directory, file), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size === 0 || stat.size > MAX_LOGO_BYTES) return null;
    // Bounded read protects against a file growing after stat().
    const content = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < content.length) {
      const { bytesRead } = await handle.read(content, offset, content.length - offset, offset);
      if (!bytesRead) return null;
      offset += bytesRead;
    }
    const contentType = imageType(content);
    if (!contentType) return null;
    return { filename: file, content, contentType, cid: LOGO_CID, contentDisposition: "inline" };
  } catch {
    // A missing or unreadable logo must not block delivery of a security email.
    return null;
  } finally {
    await handle?.close().catch(() => {});
  }
}

function button(action, brand) {
  const url = webUrl(action.url, brand.website?.href);
  if (!url || !action.label) return "";
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:20px 0"><tr><td align="center" bgcolor="#2563eb" style="border-radius:8px"><a href="${escapeHtml(url.href)}" style="display:block;padding:15px 20px;border:1px solid #2563eb;border-radius:8px;font-family:Arial,sans-serif;font-size:16px;font-weight:bold;line-height:22px;color:#ffffff;text-decoration:none">${escapeHtml(action.label)}</a></td></tr></table>`;
}

function formatBody(text, actions, brand) {
  return String(text ?? "").replace(/\r\n?/g, "\n").split(/\n{2,}/).map(paragraph => {
    const parts = [];
    let lines = [];
    const flush = () => {
      if (lines.length) parts.push(`<p style="margin:0 0 16px;font-size:15px;line-height:24px;color:#475569;overflow-wrap:anywhere;word-break:break-word">${lines.map(escapeHtml).join("<br>")}</p>`);
      lines = [];
    };
    for (const line of paragraph.split("\n")) {
      const action = actions.find(item => line.trim() === item.url || (item.line && line.trim() === item.line));
      const rendered = action && button(action, brand);
      if (rendered) {
        flush();
        parts.push(rendered);
      } else {
        lines.push(line);
      }
    }
    flush();
    return parts.join("");
  }).join("");
}

export async function renderEmailTemplate(message, settings = {}, {
  env = process.env,
  logoDirectory = path.resolve("public/uploads/photos"),
  actions = [],
  year = new Date().getFullYear()
} = {}) {
  const brand = getBrand(settings, env);
  const logo = await loadLogo(settings, brand, logoDirectory);
  const name = escapeHtml(brand.name);
  const title = escapeHtml(message.subject || "Message");
  const header = logo
    ? `<img src="cid:${LOGO_CID}" width="${WIDTH}" alt="${name}" style="display:block;width:100%;max-width:${WIDTH}px;height:auto;border:0;margin:0;padding:0;color:#141e2f;font-size:24px;font-weight:bold">`
    : `<div style="padding:30px 18px;text-align:center;font-size:26px;line-height:34px;color:#141e2f;font-weight:bold">${name}</div>`;
  const support = brand.support
    ? `<p style="margin:0 0 10px"><a href="mailto:${escapeHtml(brand.support)}" style="color:#93c5fd;text-decoration:underline">${escapeHtml(brand.support)}</a></p>` : "";
  const body = formatBody(message.text, actions, brand);
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head>
<body bgcolor="#eef2f7" style="margin:0;padding:0;background:#eef2f7;font-family:Arial,Helvetica,sans-serif;color:#141e2f;-webkit-text-size-adjust:100%">
<table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" bgcolor="#eef2f7"><tr><td align="center" style="padding:24px 12px">
<!--[if mso]><table role="presentation" width="${WIDTH}" align="center"><tr><td><![endif]-->
<table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" bgcolor="#ffffff" style="width:100%;max-width:${WIDTH}px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px">
<tr><td bgcolor="#ffffff" style="padding:0;margin:0;line-height:0">${header}</td></tr>
<tr><td bgcolor="#2563eb" height="4" style="height:4px;font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td style="padding:30px 26px"><h1 style="margin:0 0 22px;font-size:25px;line-height:32px;color:#141e2f;font-weight:bold">${title}</h1>${body}<p style="margin:24px 0 0;font-size:15px;line-height:24px;color:#141e2f">Kind regards,<br><strong>${name} Support Team</strong></p></td></tr>
<tr><td align="center" bgcolor="#141e2f" style="padding:24px 18px;color:#94a3b8;font-size:13px;line-height:20px">${support}<p style="margin:0">&copy; ${Number(year)} ${name}. All rights reserved.</p></td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
  return { html, attachments: logo ? [logo] : [] };
}
