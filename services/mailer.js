import nodemailer from "nodemailer";

export async function sendWelcomeEmail(user, siteName = "Broker") {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
    return { sent: false, reason: "SMTP is not configured" };
  }

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE || "false") === "true",
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    }
  });

  const safeName = String(user.name || "there").replace(/[<>]/g, "");
  const safeSiteName = String(siteName || "Broker").replace(/[<>]/g, "");

  await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: user.email,
    subject: "Welcome to " + safeSiteName,
    text: "Hello " + safeName + ",\n\nWelcome to " + safeSiteName + ". Your account has been created successfully.\n\nIf you did not create this account, please contact support."
  });

  return { sent: true };
}
