import bcrypt from "bcryptjs";
import { getPool } from "../database/pool.js";

export function describeBrowser(userAgent = "") {
  const agent = String(userAgent || "");
  let browser = "Unknown browser";
  if (/Edg\//i.test(agent)) browser = "Microsoft Edge";
  else if (/OPR\//i.test(agent)) browser = "Opera";
  else if (/Chrome\//i.test(agent)) browser = "Google Chrome";
  else if (/Firefox\//i.test(agent)) browser = "Mozilla Firefox";
  else if (/Safari\//i.test(agent) && !/Chrome\//i.test(agent)) browser = "Safari";

  let platform = "Unknown device";
  if (/Windows/i.test(agent)) platform = "Windows";
  else if (/iPhone|iPad|iPod/i.test(agent)) platform = "iPhone/iPad";
  else if (/Android/i.test(agent)) platform = "Android";
  else if (/Macintosh|Mac OS/i.test(agent)) platform = "macOS";
  else if (/Linux/i.test(agent)) platform = "Linux";

  const desktop = !/Android|iPhone|iPad|iPod|Mobile/i.test(agent);
  return { browser, platform, deviceType: desktop ? "Desktop" : "Mobile" };
}

export async function listBrowserSessions(userId, currentSessionId) {
  const [rows] = await getPool().query(
    "SELECT sid, ip_address, user_agent, last_activity FROM javascript_sessions WHERE user_id = ? AND expires > ? ORDER BY last_activity DESC LIMIT 20",
    [userId, Date.now()]
  );
  return rows.map(row => ({
    ...describeBrowser(row.user_agent),
    ipAddress: row.ip_address || "Unknown IP address",
    lastActive: new Date(Number(row.last_activity) * 1000).toLocaleString(),
    isCurrentDevice: row.sid === currentSessionId
  }));
}

export async function logoutOtherBrowserSessions(req, res, next) {
  try {
    const password = String(req.body.current_password || "");
    if (!password) {
      req.session.flash = { message: "Enter your current password to log out other browser sessions." };
      return res.redirect("/dashboard/account-settings");
    }

    const [[user]] = await getPool().query(
      "SELECT password FROM users WHERE id = ? LIMIT 1",
      [req.user.id]
    );
    if (!user || !(await bcrypt.compare(password, user.password))) {
      req.session.flash = { message: "The password you entered is incorrect. Other sessions were not changed." };
      return res.redirect("/dashboard/account-settings");
    }

    const [result] = await getPool().query(
      "DELETE FROM javascript_sessions WHERE user_id = ? AND sid <> ?",
      [req.user.id, req.sessionID]
    );
    req.session.flash = {
      success: result.affectedRows
        ? "You have been logged out of " + result.affectedRows + " other browser session(s)."
        : "No other active browser sessions were found."
    };
    return res.redirect("/dashboard/account-settings");
  } catch (error) { next(error); }
}
