import nodemailer from "nodemailer";
import { getPool } from "../database/pool.js";
import { isEmailEnabled } from "./emailPreference.js";

const smtpTimeouts = { connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000 };
export function mailFailureMessage(error) {
  switch (error?.code) {
    case "EMAIL_DISABLED": return "Outgoing email is disabled. Enable Outgoing email in Settings > Preferences & verification.";
    case "EMAIL_SETTINGS_UNAVAILABLE": return "Email settings could not be loaded. Check the database connection.";
    case "EMAIL_CONFIG": return "Email is not configured. Check the host, port, encryption, sender and credentials.";
    case "EAUTH": return "SMTP authentication failed. Check your mailbox username and password.";
    case "EDNS": case "ENOTFOUND": return "The SMTP hostname could not be resolved.";
    case "ETIMEDOUT": case "ECONNECTION": case "ESOCKET": case "ECONNREFUSED": return "Could not connect to SMTP. Check the host, port, TLS and VPS outbound mail access.";
    case "ETLS": return "SMTP TLS negotiation failed. Check the encryption and port.";
    case "EENVELOPE": case "EMESSAGE": case "EMAIL_REJECTED": return "The mail server rejected the sender, recipient or message.";
    default: return "Email delivery failed. Check the SMTP settings and server logs.";
  }
}

async function createTransporter() {
  let settings = null;

  try {
    const [[row]] = await getPool().query(
      "SELECT email_enabled, mail_server, emailfrom, emailfromname, smtp_host, smtp_port, smtp_encrypt, smtp_user, smtp_password FROM settings WHERE id = 1 LIMIT 1"
    );
    settings = row || null;
  } catch (error) {
    // Never bypass a saved mail-disable preference if the database is unavailable.
    throw Object.assign(new Error("Email settings unavailable."), { code: "EMAIL_SETTINGS_UNAVAILABLE" });
  }
  if (!isEmailEnabled(settings)) {
    throw Object.assign(new Error("Outgoing email is disabled."), { code: "EMAIL_DISABLED" });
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
        ...smtpTimeouts,
        host: settings.smtp_host,
        port,
        secure: encryption === "ssl" || port === 465,
        requireTLS: !(encryption === "ssl" || port === 465),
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
        ...smtpTimeouts,
        host: process.env.SMTP_HOST,
        port,
        secure: String(process.env.SMTP_SECURE || "false") === "true" || port === 465,
        requireTLS: !(String(process.env.SMTP_SECURE || "false") === "true" || port === 465),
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

  throw Object.assign(new Error("Email delivery is not configured."), { code: "EMAIL_CONFIG" });
}

async function deliver(message) {
  const config = await createTransporter();
  try {
    if (!config.from) throw Object.assign(new Error("Sender not configured."), { code: "EMAIL_CONFIG" });
    const info = await config.transporter.sendMail({ from: config.from, ...message });
    if ((Array.isArray(info.accepted) && info.accepted.length === 0) || info.rejected?.length) {
      throw Object.assign(new Error("The mail server did not accept the recipient."), { code: "EMAIL_REJECTED" });
    }
    return info;
  } finally {
    config.transporter.close?.();
  }
}

export async function verifyEmailTransport() {
  const config = await createTransporter();
  try {
    if (!config.from || typeof config.transporter.verify !== "function") {
      throw Object.assign(new Error("SMTP verification requires a configured SMTP transport."), { code: "EMAIL_CONFIG" });
    }
    await config.transporter.verify();
    return true;
  } finally {
    config.transporter.close?.();
  }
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

export async function sendSocialRegistrationEmail(user, password, siteName = "Broker", contactEmail = "") {
  const safeName = escapeHtml(user.name || "there");
  const safeSiteName = escapeHtml(siteName || "Broker");
  const safePassword = escapeHtml(password);
  const safeContactEmail = escapeHtml(contactEmail || "");

  await deliver({
    to: user.email,
    subject: "Welcome to " + (siteName || "Broker"),
    text: "Welcome to " + (siteName || "Broker") + "!\n\nYour registration is successful and we are really excited to welcome you to " + (siteName || "Broker") + " community!\n\nYour system generated password: " + password + "\n\nPlease do well to change this password to your preferred one.\n\nIf you need any help, do not hesitate to reach out to us at " + (contactEmail || "") + "\n\nKind regards,\n" + (siteName || "Broker") + ".",
    html: "<!doctype html><html><body><h1>Welcome to " + safeSiteName + "!</h1><p>Your registration is successful and we are really excited to welcome you to " + safeSiteName + " community!</p><p style=\"font-size:12px\">Your system generated password: <strong>" + safePassword + "</strong></p><p style=\"font-size:12px\">Please do well to change this password to your preferred one.</p><p>If you need any help, do not hesitate to reach out to us at " + safeContactEmail + "</p><p>Kind regards,<br>" + safeSiteName + ".</p></body></html>"
  });

  return { sent: true };
}

export async function sendWelcomeEmail(user, siteName = "Broker") {
  const safeName = escapeHtml(user.name || "there");
  const safeSiteName = escapeHtml(siteName || "Broker");
  const baseUrl = String(process.env.APP_URL || "").replace(/\/$/, "");
  const dashboardUrl = baseUrl ? baseUrl + "/dashboard" : "/dashboard";
  const supportUrl = baseUrl ? baseUrl + "/dashboard/support" : "/dashboard/support";

  await deliver({
    to: user.email,
    subject: "Welcome to " + (siteName || "Broker"),
    text: "Welcome to " + (siteName || "Broker") + ", " + (user.name || "there") + "!\n\nYour account has been created successfully. Complete your profile, explore the platform's available trading and investment features, and contact support if you need help.\n\nDashboard: " + dashboardUrl + "\nSupport: " + supportUrl + "\n\nReview the risks of any investment before participating. If you did not create this account, contact support.",
    html: "<!doctype html><html><body style=\"font-family:Arial,sans-serif;background:#f3f4f6;padding:32px\"><div style=\"max-width:560px;margin:auto;background:#fff;border-radius:12px;padding:32px;color:#1f2937\"><h2>Welcome to " + safeSiteName + ", " + safeName + "!</h2><p>Your account has been created successfully. We are glad to have you with us.</p><h3>Getting started</h3><ol><li>Complete your profile and account verification.</li><li>Explore the available trading and investment features.</li><li>Review the terms, fees, and risks before making a deposit or investment.</li><li>Contact support if you need help using the platform.</li></ol><p style=\"margin:28px 0\"><a href=\""+escapeHtml(dashboardUrl)+"\" style=\"background:#2563eb;color:#fff;text-decoration:none;padding:14px 22px;border-radius:8px;display:inline-block\">Open Your Dashboard</a></p><p><a href=\""+escapeHtml(supportUrl)+"\">Contact support</a></p><p style=\"font-size:12px;color:#6b7280\">All investments involve risk. Review the platform's risk disclosures and make decisions based on your own circumstances. If you did not create this account, contact support.</p></div></body></html>"
  });

  return { sent: true };
}


export async function sendDepositStatusEmail({ to, name, amount, currency, reference, siteName = "Broker", forAdmin = false, status = "Processed" }) {
  if (!to) return { sent: false };
  const safeName = escapeHtml(name || (forAdmin ? "Client" : "there"));
  const safeSiteName = escapeHtml(siteName || "Broker");
  const safeAmount = escapeHtml(String(currency || "") + Number(amount || 0).toFixed(2));
  const safeReference = escapeHtml(reference || "Not available");
  const processed = String(status).toLowerCase() === "processed";
  const subject = forAdmin
    ? (processed ? "Deposit processed for " : "Deposit awaiting review for ") + (name || "client")
    : (processed ? "Your deposit has been confirmed" : "We received your deposit proof");
  const text = forAdmin
    ? "A deposit for " + safeName + " (" + safeAmount + ") " + (processed ? "has been processed." : "has been submitted and requires review.") + " Reference: " + safeReference + "."
    : "Hello " + (name || "there") + ", your deposit of " + safeAmount + (processed ? " has been processed and credited to your account." : " has been received and is awaiting review. Funds have not been credited yet.") + " Reference: " + safeReference + ".";
  const html = "<!doctype html><html><body><h2>" + (processed ? "Deposit confirmed" : "Deposit received") + "</h2><p>Hello " + safeName + ",</p><p>" + (forAdmin ? (processed ? "A client deposit has been successfully processed." : "A client has submitted a deposit proof that requires review.") : (processed ? "Your deposit has been processed and credited to your account." : "Your deposit proof has been received and is awaiting review. Funds have not been credited yet.")) + "</p><p><strong>Amount:</strong> " + safeAmount + "</p><p><strong>Reference:</strong> " + safeReference + "</p><p>Thank you for using " + safeSiteName + ".</p><p>If you did not initiate this transaction, contact support immediately.</p></body></html>";
  await deliver({ to, subject, text, html });
  return { sent: true };
}


export async function sendPasswordResetEmail(user, siteName = "Broker", resetUrl) {
  if (!resetUrl) throw new Error("A password reset URL is required.");
  const safeName = escapeHtml(user.name || "there");
  const safeSiteName = escapeHtml(siteName || "Broker");
  await deliver({
    to: user.email,
    subject: "Reset your " + (siteName || "Broker") + " password",
    text: "Hello " + (user.name || "there") + ",\n\nUse this link to reset your password. It expires in 60 minutes:\n" + resetUrl + "\n\nIf you did not request this, ignore this email.",
    html: "<!doctype html><html><body style=\"font-family:Arial,sans-serif;background:#f3f4f6;padding:32px\"><div style=\"max-width:560px;margin:auto;background:#fff;border-radius:12px;padding:32px\"><h2>Password reset</h2><p>Hello " + safeName + ",</p><p>We received a request to reset your " + safeSiteName + " password.</p><p style=\"margin:28px 0\"><a href=\"" + escapeHtml(resetUrl) + "\" style=\"background:#2563eb;color:#fff;text-decoration:none;padding:14px 22px;border-radius:8px;display:inline-block\">Reset Password</a></p><p>This link expires in 60 minutes. If you did not request a reset, you can ignore this email.</p></div></body></html>"
  });
  return { sent: true };
}


export async function sendAdminPasswordResetCodeEmail(admin, siteName = "Broker", code) {
  if (!/^\d{6}$/.test(String(code || ""))) throw new Error("A valid six-digit admin reset code is required.");
  const fullName = [admin.firstName, admin.lastName].filter(Boolean).join(" ") || "Administrator";
  const safeName = escapeHtml(fullName);
  const safeSiteName = escapeHtml(siteName || "Broker");
  await deliver({
    to: admin.email,
    subject: "Admin password reset code",
    text: "Hello " + fullName + ",\n\nYour " + (siteName || "Broker") + " admin password reset code is " + code + ". It expires in 15 minutes. If you did not request this, ignore this email.",
    html: "<!doctype html><html><body style=\"font-family:Arial,sans-serif;background:#111827;padding:32px\"><div style=\"max-width:560px;margin:auto;background:#1f2937;color:#fff;border-radius:12px;padding:32px\"><h2>Admin password reset</h2><p>Hello " + safeName + ",</p><p>Use this code to reset your " + safeSiteName + " administrator password:</p><p style=\"font-size:32px;font-weight:bold;letter-spacing:8px;text-align:center;padding:18px;background:#111827;border-radius:8px\">" + code + "</p><p>This code expires in 15 minutes. If you did not request this, ignore this email.</p></div></body></html>"
  });
  return { sent: true };
}

export async function sendAdminTwoFactorEmail(admin, siteName = "Broker", code) {
  if (!admin?.email || !/^\d{5}$/.test(String(code || ""))) {
    throw new Error("A valid administrator and five-digit verification code are required.");
  }
  const fullName = [admin.firstName, admin.lastName].filter(Boolean).join(" ") || "Administrator";
  await deliver({
    to: admin.email,
    subject: "Admin two-factor verification code",
    text: "Hello " + fullName + ",\n\nYour " + (siteName || "Broker") + " administrator sign-in verification code is " + code + ". It expires in 10 minutes. Do not share this code."
  });
  return { sent: true };
}

export async function sendUserNotificationEmail({ to, name, subject, message }) {
  if (!to) return { sent: false };
  const safeName = escapeHtml(name || "there");
  const safeSubject = String(subject || "Account notification").replace(/[\r\n]+/g, " ").slice(0, 200);
  const plainMessage = String(message || "");
  const htmlMessage = escapeHtml(plainMessage).replace(/\r?\n/g, "<br>");
  await deliver({
    to,
    subject: safeSubject,
    text: "Hello " + (name || "there") + ", " + String.fromCharCode(10, 10) + plainMessage,
    html: "<!doctype html><html><body style=\"font-family:Arial,sans-serif;background:#f3f4f6;padding:32px\"><div style=\"max-width:560px;margin:auto;background:#fff;border-radius:12px;padding:32px;color:#1f2937\"><h2>" + escapeHtml(safeSubject) + "</h2><p>Hello " + safeName + ",</p><p>" + htmlMessage + "</p><p style=\"font-size:12px;color:#6b7280\">This is an account notification. If you believe it is incorrect, contact support.</p></div></body></html>"
  });
  return { sent: true };
}

export async function sendCustomEmail({ to, subject, message }) {
  if (!to) return { sent: false };
  await deliver({ to, subject: String(subject || "Message"), text: String(message || "") });
  return { sent: true };
}

export async function sendMt4SubscriptionEmail({ to, subject, message }) {
  if (!to) return { sent: false };
  await deliver({ to, subject: String(subject || "MT4 subscription update"), text: String(message || "") });
  return { sent: true };
}
