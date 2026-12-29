import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import helmet from "helmet";
import engine from "ejs-mate";
import session from "express-session";
import MySQLSessionStore from "./services/mysqlSessionStore.js";
import methodOverride from "method-override";
import publicRoutes from "./routes/public.js";
import authRoutes from "./routes/auth.js";
import userRoutes from "./routes/user.js";
import adminRoutes from "./routes/admin.js";
import cronRoutes from "./routes/cron.js";
import apiRoutes from "./routes/api.js";
import { flashLocals } from "./middleware/flash.js";
import { attachSettings } from "./middleware/settings.js";
import { getPool } from "./database/pool.js";
import { protectCrossOriginRequests } from "./middleware/originProtection.js";
import { blockBlacklistedIp } from "./middleware/blockBlacklistedIp.js";
import { validateSessionSecret } from "./config/security.js";

dotenv.config();
validateSessionSecret();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
// Trust the single HTTPS reverse proxy used by common production hosts so secure
// session cookies are issued correctly when TLS terminates before Node.js.
if (process.env.NODE_ENV === "production") app.set("trust proxy", 1);
app.engine("ejs", function (filePath, options, callback) {
  const renderOptions = Object.assign({}, options, { settings: Object.assign({}, app.settings, options.settings || {}) });
  return engine(filePath, renderOptions, callback);
});
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.urlencoded({ extended: true, verify: function (req, res, buffer) { if (req.originalUrl.split("?")[0] === "/coinpayments/ipn") req.rawBody = Buffer.from(buffer); } }));
app.use(express.json({ verify: function (req, res, buffer) { if (req.originalUrl.split("?")[0] === "/stripe/webhook") req.rawBody = Buffer.from(buffer); } }));
app.use(methodOverride("_method"));
// Older KYC submissions may still reference files in public/uploads. Block
// direct static access to those identity documents; admins use the protected route.
app.use("/uploads", async (req, res, next) => {
  try {
    const storedPath = "uploads/" + path.basename(req.path);
    const [[kycDocument]] = await getPool().query(
      "SELECT id FROM kycs WHERE frontimg = ? OR backimg = ? UNION ALL SELECT id FROM deposits WHERE proof = ? LIMIT 1",
      [storedPath, storedPath, storedPath]
    );
    if (kycDocument) return res.status(404).end();
    return next();
  } catch (error) {
    return next(error);
  }
});
app.use(express.static(path.join(__dirname, "public")));
// Use a persistent cookie so refreshing the page does not lose the login. "auto" keeps
// HTTPS cookies secure in production while allowing local HTTP testing on localhost.
app.use(session({ store: new MySQLSessionStore(), secret: process.env.SESSION_SECRET || "replace-before-deployment", resave: false, saveUninitialized: false, rolling: true, cookie: { httpOnly: true, sameSite: "lax", secure: "auto", maxAge: 30 * 24 * 60 * 60 * 1000 } }));
app.use(blockBlacklistedIp);
app.use((req, res, next) => {
  if (req.session?.userId) {
    req.session._clientIp = req.ip;
    req.session._userAgent = req.get("user-agent") || "";
  }
  next();
});
app.use(attachSettings);
app.use(flashLocals);
app.use(protectCrossOriginRequests);
app.use(async (req, res, next) => {
  res.locals.user = req.user || null;
  res.locals.session = req.session || {};
  res.locals.currentPath = req.path;
  // Legacy EJS forms may include an optional token field; originProtection enforces same-origin writes.
  res.locals.csrfToken = "";
  res.locals.currentLocale = req.session?.locale || "en";
  res.locals.admin = null;
  if (req.session.adminId) {
    try {
      const [[admin]] = await getPool().query("SELECT id, firstName, lastName, type, dashboard_style FROM admins WHERE id = ? LIMIT 1", [req.session.adminId]);
      res.locals.admin = admin || null;
    } catch (error) { return next(error); }
  }
  res.locals.asset = function (filePath) { return "/" + String(filePath || "").replace(/^\/+/, ""); };
  res.locals.round = function (value, decimals) {
    const precision = Number.isInteger(Number(decimals)) ? Math.min(12, Math.max(0, Number(decimals))) : 0;
    const amount = Number(value);
    return Number.isFinite(amount) ? Number(amount.toFixed(precision)) : 0;
  };
  res.locals.number_format = function (value, decimals) {
    const digits = Number.isInteger(Number(decimals)) ? Number(decimals) : 0;
    return Number(value || 0).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  };
  res.locals.strtoupper = function (value) { return String(value ?? "").toUpperCase(); };
  res.locals.strtolower = function (value) { return String(value ?? "").toLowerCase(); };
  res.locals.ucfirst = function (value) {
    const text = String(value || "");
    return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
  };
  res.locals.route = function (name, params) {
    const routes = {
      dashboard: "/dashboard",
      "user.bots.index": "/dashboard/bot-trading",
      "user.bots.dashboard": "/dashboard/bot-trading/dashboard",
      withdrawalsdeposits: "/withdrawalsdeposits",
      deposits: "/deposits",
      support: "/support",
      plans: "/admin/dashboard/plans",
      newplan: "/admin/dashboard/new-plan",
      addplan: "/admin/dashboard/addplan",
      updateplan: "/admin/dashboard/updateplan",
      signals: "/admin/dashboard/signals",
      newsignal: "/admin/dashboard/new-signal",
      addsignal: "/admin/dashboard/addsignal",
      updatesignal: "/admin/dashboard/updatesignal",
      addhistory: "/admin/dashboard/addhistory",
      addsignalhistory: "/admin/dashboard/addsignalhistory",
      addplanhistory: "/admin/dashboard/addplanhistory",
      manageusers: "/admin/dashboard/manageusers",
      edituser: "/admin/dashboard/edituser",
      numberoftrades: "/admin/dashboard/numberoftrades",
      usertax: "/admin/dashboard/usertax",
      withdrawalcode: "/admin/dashboard/withdrawalcode",
      notifyuser: "/admin/dashboard/notifyuser",
      sendmailtooneuser: "/admin/dashboard/sendmailtooneuser",
      tradingprogress: "/admin/dashboard/tradingprogress",
      upgradeplanstatus: "/admin/dashboard/upgradeplanstatus",
      upgradesignalstatus: "/admin/dashboard/upgradesignalstatus",
      topup: "/admin/topup",
      loan: "/dashboard/loan",
      mem_deposit: "/dashboard/mem_deposit",
      addtask: "/admin/dashboard/addtask",
      updatetask: "/admin/dashboard/updatetask"
    };
    const id = params && typeof params === "object" ? params.id : params;
    if (name === "editplan" && id != null) return "/admin/dashboard/edit-plan/" + encodeURIComponent(id);
    if (name === "editsignal" && id != null) return "/admin/dashboard/edit-signal/" + encodeURIComponent(id);
    if (name === "user.bots.history" && id != null) return "/dashboard/bot-trading/investments/" + encodeURIComponent(id) + "/history";
    return routes[name] || "/";
  };
  next();
});
app.use("/api", apiRoutes);
app.use("/", authRoutes);
app.use("/", publicRoutes);
app.use("/", userRoutes);
app.use("/", adminRoutes);
app.use("/", cronRoutes);
app.use((req, res) => res.status(404).render("errors/404", { title: "Page not found" }));
app.use((error, req, res, next) => {
  console.error(error);
  const requestedStatus = Number(error.statusCode || error.status || 500);
  const statusCode = Number.isInteger(requestedStatus) && requestedStatus >= 400 && requestedStatus <= 599 ? requestedStatus : 500;
  const titles = { 401: "Authentication required", 403: "Access denied", 419: "Page expired", 429: "Too many requests", 503: "Service unavailable" };
  const title = titles[statusCode] || (statusCode === 404 ? "Page not found" : "Server error");
  if (statusCode === 404) return res.status(404).render("errors/404", { title });
  if (statusCode === 500) return res.status(500).render("errors/500", { title });
  return res.status(statusCode).render("errors/status", { title, statusCode });
});
const port = Number(process.env.PORT || 3000);
app.listen(port, "0.0.0.0", () => console.log("Broker JavaScript server running on port " + port));
