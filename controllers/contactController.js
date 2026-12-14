import { getPool } from "../database/pool.js";

export async function sendContactMessage(req, res, next) {
  try {
    const name = String(req.body.name || "").trim();
    const email = String(req.body.email || "").trim();
    const message = String(req.body.message || "").trim();

    if (!name || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email) || !message || message.length > 10000) {
      req.session.flash = { message: "Enter your name, a valid email address, and a message under 10,000 characters." };
      return res.redirect("back");
    }

    const [[settings]] = await getPool().query(
      "SELECT contact_email, site_name FROM settings WHERE id = 1 LIMIT 1"
    );
    const recipient = settings?.contact_email;
    if (!recipient || !process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
      req.session.flash = { message: "The contact form is temporarily unavailable. Please contact support through the listed contact details." };
      return res.redirect("back");
    }

    const nodemailer = (await import("nodemailer")).default;
    const mailer = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_SECURE || "false") === "true",
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
    });

    await mailer.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: recipient,
      replyTo: email,
      subject: "Inquiry from " + name + " (" + email + ")",
      text: message
    });

    req.session.flash = { success: "Your message was sent successfully!" };
    return res.redirect("back");
  } catch (error) {
    next(error);
  }
}
