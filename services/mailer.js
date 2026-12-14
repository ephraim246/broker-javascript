import nodemailer from "nodemailer";

function createTransporter() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
    throw new Error("SMTP is not configured. Set SMTP_HOST, SMTP_USER and SMTP_PASS.");
  }

  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE || "false") === "true",
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    }
  });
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

  await createTransporter().sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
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

  await createTransporter().sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: user.email,
    subject: "Welcome to " + safeSiteName,
    text: "Hello " + safeName + ",\n\nWelcome to " + safeSiteName + ". Your account has been created successfully.\n\nIf you did not create this account, please contact support."
  });

  return { sent: true };
}
