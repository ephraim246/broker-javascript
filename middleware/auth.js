export async function requireUser(req, res, next) {
  try {
    const userId = req.session?.userId;
    if (!userId) return res.redirect("/login");
    const { getPool } = await import("../database/pool.js");
    const [rows] = await getPool().query("SELECT * FROM users WHERE id = ? LIMIT 1", [userId]);
    const user = rows[0];
    if (!user || user.status !== "active") {
      req.session.destroy(() => {});
      return res.redirect("/login");
    }
    req.user = user;
    res.locals.user = user;
    next();
  } catch (error) {
    next(error);
  }
}
