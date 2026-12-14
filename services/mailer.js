import nodemailer from "nodemailer";
import { getPool } from "../database/pool.js";

async function createTransporter() {
  let settings = null;

  try {
    const [[row]] = await getPool().query(
      "SELECT mail_server, emailfrom, emailfromname, smtp_host, smtp_port, smtp_encrypt, smtp_user, smtp_password FROM settings WHERE id = 1 LIMIT 1"
    );
    settings = row || null;
  } catch (error) {
    if (!process.env.SMTP_HOST) throw error;
  }

  const fromAddress = settings?.emailfrom || process.env.SMTP_FROM || process.env.SMTP_USER;
  const fromName = settings?.emailfromname || process.env.SMTP_FROM_NAME || "";
  const from = fromAddress ? (fromName ? { name: fromName, address: fromAddress } : fromAddress) : undefined;

  if (settings?.mail_server === "sendmail") {
    return {
      transporter: nodemailer.createTransport({
        sendmail: true,
        newline: "unix",
        path: process.env.SENDMAIL_PATH || "/usr/sbin/sendmail"
      }),
      from
    };
  }

  if (settings?.mail_server === "smtp" && settings.smtp_host && settings.smtp_user && settings.smtp_password) {
    const port = Number(settings.smtp_port || 587);
    const encryption = String(settings.smtp_encrypt || "tls").toLowerCase();
    return {
      transporter: nodemailer.createTransport({
        host: settings.smtp_host,
        port,
        secure: encryption === "ssl" || port === 465,
        requireTLS: encryption === "tls",
        auth: {
          user: settings.smtp_user,
          pass: settings.smtp_password
        }
      }),
      from
    };
  }

  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    const port = Number(process.env.SMTP_PORT || 587);
    return {
      transporter: nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure: String(process.env.SMTP_SECURE || "false") === "true" || port === 465,
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS
        }
      }),
      from: process.env.SMTP_FROM
        ? (process.env.SMTP_FROM_NAME ? { name: process.env.SMTP_FROM_NAME, address: process.env.SMTP_FROM } : process.env.SMTP_FROM)
        : process.env.SMTP_USER
    };
  }

  throw new Error("Email delivery is not configured. Configure SMTP in Admin > Email Settings or set SMTP environment variables.");
}

async function deliver(message) {
  const config = await createTransporter();
  return config.transporter.sendMail({ from: config.from, ...message });
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, function (character) {
    const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return entities[character];
  });
}

export async function sendVerificationEmail(user, siteName = "Broker", verificationUrl) {
  if (!verificationUrl) throw new Error("A signed verification URL is required.");
  const safeName = escapeHtml(user.name || "there");
  const safeSiteName = escapeHtml(siteName || "Broker");

  await deliver({
    to: user.email,
    subject: "Verify your email address for " + (siteName || "Broker"),
    text: "Hello " + (user.name || "there") + ",\n\nPlease verify your email address by opening this secure link. It expires in 60 minutes:\n" + verificationUrl + "\n\nIf you did not create this account, you can ignore this email.",
    html: "<!doctype html><html><body style=\"font-family:Arial,sans-serif;background:#f3f4f6;padding:32px\"><div style=\"max-width:560px;margin:auto;background:#fff;border-radius:12px;padding:32px\"><h2>Verify your email</h2><p>Hello " + safeName + ",</p><p>Confirm your email address to secure your " + safeSiteName + " account.</p><p style=\"margin:28px 0\"><a href=\"" + escapeHtml(verificationUrl) + "\" style=\"background:#2563eb;color:#fff;text-decoration:none;padding:14px 22px;border-radius:8px;display:inline-block\">Verify Email Address</a></p><p>This secure link expires in 60 minutes. If you did not create this account, ignore this email.</p></div></body></html>"
  });

  return { sent: true };
}

export async function sendWelcomeEmail(user, siteName = "Broker") {
  const safeName = String(user.name || "there").replace(/[<>]/g, "");
  const safeSiteName = String(siteName || "Broker").replace(/[<>]/g, "");

  await deliver({
    to: user.email,
    subject: "Welcome to " + safeSiteName,
    text: "Hello " + safeName + ",\n\nWelcome to " + safeSiteName + ". Your account has been created successfully.\n\nIf you did not create this account, please contact support."
  });

  return { sent: true };
}


export async function sendPasswordResetEmail(user, siteName = "Broker", resetUrl) {
  if (!resetUrl) throw new Error("A password reset URL is required.");
  const safeName = escapeHtml(user.name || "there");
  const safeSiteName = escapeHtml(siteName || "Broker");
  await deliver({
    to: user.email,
    subject: "Reset your " + (siteName || "Broker") + " password",
    text: "Hello " + (user.name || "there") + ",\\n\\nUse this link to reset your password. It expires in 60 minutes:\\n" + resetUrl + "\\n\\nIf you did not request this, ignore this email.",
    html: "<!doctype html><html><body style=\\"font-family:Arial,sans-serif;background:#f3f4f6;padding:32px\\"><div style=\\"max-width:560px;margin:auto;background:#fff;border-radius:12px;padding:32px\\"><h2>Password reset</h2><p>Hello " + safeName + ",</p><p>We received a request to reset your " + safeSiteName + " password.</p><p style=\\"margin:28px 0\\"><a href=\\"" + escapeHtml(resetUrl) + "\\" style=\\"background:#2563eb;color:#fff;text-decoration:none;padding:14px 22px;border-radius:8px;display:inline-block\\">Reset Password</a></p><p>This link expires in 60 minutes. If you did not request a reset, you can ignore this email.</p></div></body></html>"
  });
  return { sent: true };
}
