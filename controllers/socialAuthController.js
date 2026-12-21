import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { getPool } from "../database/pool.js";
import { sendSocialRegistrationEmail } from "../services/mailer.js";

const allowedProviders = ["google", "facebook", "github", "linkedin"];

function providerConfig(provider) {
  if (provider === "google") {
    return {
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth",
      tokenUrl: "https://oauth2.googleapis.com/token",
      profileUrl: "https://openidconnect.googleapis.com/v1/userinfo",
      scope: "openid email profile"
    };
  }
  if (provider === "facebook") {
    const version = String(process.env.FACEBOOK_GRAPH_VERSION || "").trim();
    if (!/^v\d+\.\d+$/.test(version)) {
      throw new Error("Set FACEBOOK_GRAPH_VERSION to a supported Facebook Graph API version.");
    }
    return {
      clientId: process.env.FACEBOOK_CLIENT_ID,
      clientSecret: process.env.FACEBOOK_CLIENT_SECRET,
      authorizationUrl: "https://www.facebook.com/" + version + "/dialog/oauth",
      tokenUrl: "https://graph.facebook.com/" + version + "/oauth/access_token",
      profileUrl: "https://graph.facebook.com/" + version + "/me?fields=id,name,email",
      scope: "email,public_profile"
    };
  }
  if (provider === "github") {
    return {
      clientId: process.env.GITHUB_CLIENT_ID,
      clientSecret: process.env.GITHUB_CLIENT_SECRET,
      authorizationUrl: "https://github.com/login/oauth/authorize",
      tokenUrl: "https://github.com/login/oauth/access_token",
      profileUrl: "https://api.github.com/user",
      emailUrl: "https://api.github.com/user/emails",
      scope: "read:user user:email"
    };
  }
  if (provider === "linkedin") {
    return {
      clientId: process.env.LINKEDIN_CLIENT_ID,
      clientSecret: process.env.LINKEDIN_CLIENT_SECRET,
      authorizationUrl: "https://www.linkedin.com/oauth/v2/authorization",
      tokenUrl: "https://www.linkedin.com/oauth/v2/accessToken",
      profileUrl: "https://api.linkedin.com/v2/userinfo",
      scope: "openid profile email"
    };
  }
  throw new Error("Unsupported social login provider.");
}

function getRedirectUri(provider) {
  const configured = process.env[provider.toUpperCase() + "_REDIRECT_URI"];
  if (configured) return configured;
  const baseUrl = String(process.env.APP_URL || "").replace(/\/$/, "");
  if (!baseUrl) throw new Error("APP_URL or the provider redirect URI must be configured.");
  return baseUrl + "/auth/" + provider + "/callback";
}

function describeClient(userAgent) {
  const ua = String(userAgent || "");
  let browser = "Unknown";
  if (/Edg\\//i.test(ua)) browser = "Edge";
  else if (/OPR\\//i.test(ua)) browser = "Opera";
  else if (/Chrome\\//i.test(ua)) browser = "Chrome";
  else if (/Firefox\\//i.test(ua)) browser = "Firefox";
  else if (/Safari\\//i.test(ua)) browser = "Safari";

  let os = "Unknown";
  if (/Windows/i.test(ua)) os = "Windows";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  let device = "Desktop";
  if (/iPad|Tablet/i.test(ua)) device = "Tablet";
  else if (/Mobile|Android|iPhone|iPod/i.test(ua)) device = "Mobile";

  return { browser, os, device };
}

function safeStateEqual(expected, received) {
  const a = Buffer.from(String(expected || ""));
  const b = Buffer.from(String(received || ""));
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

async function fetchJson(url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(15000) });
  const data = await response.json().catch(function () { return {}; });
  if (!response.ok) {
    const message = data.error_description || data.error?.message || data.error || "The identity provider rejected the request.";
    throw new Error(String(message));
  }
  return data;
}

async function getProviderProfile(provider, config, code, redirectUri) {
  const body = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    code,
    redirect_uri: redirectUri,
    grant_type: "authorization_code"
  });
  let tokenData;
  if (provider === "facebook") {
    const tokenUrl = new URL(config.tokenUrl);
    body.forEach(function (value, key) { tokenUrl.searchParams.set(key, value); });
    tokenData = await fetchJson(tokenUrl.toString(), {});
  } else {
    tokenData = await fetchJson(config.tokenUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        ...(provider === "github" ? { Accept: "application/json" } : {})
      },
      body
    });
  }
  if (!tokenData.access_token) throw new Error("The identity provider did not return an access token.");

  const profile = await fetchJson(config.profileUrl, {
    headers: {
      Authorization: "Bearer " + tokenData.access_token,
      Accept: provider === "github" ? "application/vnd.github+json" : "application/json",
      "X-GitHub-Api-Version": "2022-11-28"
    }
  });
  let providerEmail = profile.email;
  if (provider === "github" && !providerEmail && config.emailUrl) {
    const emails = await fetchJson(config.emailUrl, {
      headers: {
        Authorization: "Bearer " + tokenData.access_token,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28"
      }
    });
    const primary = Array.isArray(emails)
      ? emails.find(function (item) { return item.primary && item.verified; })
      : null;
    providerEmail = primary?.email || null;
  }
  const email = String(providerEmail || "").trim().toLowerCase();
  const name = String(profile.name || profile.given_name || profile.login || "").trim();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !name) {
    throw new Error("The identity provider did not provide a usable name and email address.");
  }
  if ((provider === "google" || provider === "linkedin") &&
      profile.email_verified !== true && profile.email_verified !== "true") {
    throw new Error("The identity provider has not verified this email address.");
  }
  return { email, name };
}

async function createUniqueUsername(connection, name) {
  const base = String(name || "member").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 18) || "member";
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const username = base + randomBytes(3).toString("hex");
    const [rows] = await connection.query("SELECT id FROM users WHERE username = ? LIMIT 1", [username]);
    if (!rows.length) return username;
  }
  throw new Error("Could not create a unique username for this account.");
}

export async function socialRedirect(req, res, next) {
  try {
    const provider = String(req.params.social || "").toLowerCase();
    if (!allowedProviders.includes(provider)) return res.status(404).send("Social login provider not supported.");
    const config = providerConfig(provider);
    if (!config.clientId || !config.clientSecret) {
      req.session.flash = { message: provider + " sign-in is not configured yet. Please use your email and password." };
      return res.redirect("/login");
    }
    const state = randomBytes(32).toString("hex");
    req.session.socialOAuth = { provider, state, createdAt: Date.now() };
    const redirectUri = getRedirectUri(provider);
    const authorization = new URL(config.authorizationUrl);
    authorization.searchParams.set("client_id", config.clientId);
    authorization.searchParams.set("redirect_uri", redirectUri);
    authorization.searchParams.set("response_type", "code");
    authorization.searchParams.set("scope", config.scope);
    authorization.searchParams.set("state", state);
    if (provider === "google") authorization.searchParams.set("prompt", "select_account");
    if (provider === "github") authorization.searchParams.set("allow_signup", "true");
    return res.redirect(authorization.toString());
  } catch (error) {
    req.session.flash = { message: "Social sign-in could not be started. Check the provider configuration." };
    return res.redirect("/login");
  }
}

export async function socialCallback(req, res, next) {
  let connection;
  let createdUser = null;
  try {
    const provider = String(req.params.social || "").toLowerCase();
    const pending = req.session?.socialOAuth;
    delete req.session.socialOAuth;
    if (!allowedProviders.includes(provider) || !pending || pending.provider !== provider ||
        Date.now() - Number(pending.createdAt || 0) > 10 * 60 * 1000 ||
        !safeStateEqual(pending.state, req.query.state) || !req.query.code) {
      req.session.flash = { message: "The social sign-in request expired or could not be verified. Please try again." };
      return res.redirect("/login");
    }
    if (req.query.error) {
      req.session.flash = { message: "Social sign-in was cancelled or declined." };
      return res.redirect("/login");
    }

    const config = providerConfig(provider);
    if (!config.clientId || !config.clientSecret) throw new Error("The social login provider is not configured.");
    const redirectUri = getRedirectUri(provider);
    const profile = await getProviderProfile(provider, config, String(req.query.code), redirectUri);

    connection = await getPool().getConnection();
    await connection.beginTransaction();
    const [[existing]] = await connection.query(
      "SELECT id, name, email, status FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1 FOR UPDATE",
      [profile.email]
    );

    let userId;
    if (existing) {
      userId = existing.id;
      const client = describeClient(req.get("user-agent"));
      await connection.query(
        "INSERT INTO activities (user, ip_address, device, browser, os, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NOW(), NOW())",
        [userId, req.ip || null, client.device, client.browser, client.os]
      );
    } else {
      let referrerId = null;
      if (req.session.refBy) {
        const [[referrer]] = await connection.query(
          "SELECT id FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1",
          [String(req.session.refBy)]
        );
        referrerId = referrer?.id || null;
      }
      const username = String(profile.name || "").replace(/\s/g, "") + Math.floor(Date.now() / 1000);
      const randomAlphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890";
      let randomPassword = "";
      for (let index = 0; index < 8; index += 1) {
        randomPassword += randomAlphabet[Math.floor(Math.random() * randomAlphabet.length)];
      }
      const passwordHash = await bcrypt.hash(randomPassword, 12);
      const [inserted] = await connection.query(
        "INSERT INTO users (name, email, username, status, ref_by, password, email_verified_at, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?, NOW(), NOW(), NOW())",
        [profile.name, profile.email, username, referrerId, passwordHash]
      );
      userId = inserted.insertId;
      await connection.query(
        "INSERT INTO crypto_accounts (user_id, created_at, updated_at) VALUES (?, NOW(), NOW())",
        [userId]
      );
      createdUser = { id: userId, name: profile.name, email: profile.email, password: randomPassword };
    }
    await connection.commit();
    connection.release();
    connection = null;

    delete req.session.refBy;
    if (createdUser) {
      try {
        const [[settings]] = await getPool().query("SELECT site_name, contact_email FROM settings WHERE id = 1 LIMIT 1");
        await sendSocialRegistrationEmail(
          createdUser,
          createdUser.password,
          settings?.site_name || "Broker",
          settings?.contact_email || ""
        );
      } catch (mailError) {
        console.error("Social registration welcome email failed:", mailError.message);
      }
    }

    req.session.regenerate(function (error) {
      if (error) return next(error);
      req.session.userId = userId;
      req.session.flash = { success: "You are now signed in." };
      return res.redirect("/dashboard");
    });
  } catch (error) {
    if (connection) {
      try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
      connection.release();
    }
    console.error("Social sign-in failed:", error.message);
    req.session.flash = { message: "Social sign-in failed. Please try again or use your email and password." };
    return res.redirect("/login");
  }
}
