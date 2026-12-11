export function flashLocals(req, res, next) {
  res.locals.flash = req.session?.flash || {};
  if (req.session) delete req.session.flash;
  next();
}
