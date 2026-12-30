// Keep admin "back" redirects inside the admin area, even when the browser omits Referer.
export function preserveAdminReturnPath(req, res, next) {
  const originalRedirect = res.redirect.bind(res);

  res.redirect = function (statusOrUrl, maybeUrl) {
    const hasStatus = typeof statusOrUrl === "number";
    const destination = hasStatus ? maybeUrl : statusOrUrl;

    if (destination === "back") {
      const target = String(req.body?.return_user_id || "");
      if (req.method === "POST" && /^[1-9]\d{0,14}$/.test(target)) {
        return originalRedirect(303, "/admin/dashboard/viewuser/" + target);
      }
      let safeDestination = "";
      const referer = req.get("referer");

      if (referer) {
        try {
          const parsed = new URL(referer);
          if (parsed.host.toLowerCase() === String(req.get("host") || "").toLowerCase() &&
              parsed.pathname.startsWith("/admin/")) {
            safeDestination = parsed.pathname + parsed.search + parsed.hash;
          }
        } catch {}
      }

      if (!safeDestination && String(req.session?.adminLastPage || "").startsWith("/admin")) {
        safeDestination = req.session.adminLastPage;
      }

      if (!safeDestination) safeDestination = "/admin/dashboard";

      return hasStatus
        ? originalRedirect(statusOrUrl, safeDestination)
        : originalRedirect(safeDestination);
    }

    return hasStatus
      ? originalRedirect(statusOrUrl, maybeUrl)
      : originalRedirect(statusOrUrl);
  };

  // Remember only pages that actually render HTML successfully. This avoids
  // remembering admin POST actions or legacy GET endpoints that perform actions.
  if (String(req.method || "").toUpperCase() === "GET" &&
      String(req.originalUrl || "").split("?")[0].startsWith("/admin")) {
    const originalEnd = res.end;
    res.end = function (...args) {
      const contentType = String(res.getHeader("content-type") || "").toLowerCase();
      if (res.statusCode === 200 && contentType.includes("text/html") && req.session) {
        req.session.adminLastPage = req.originalUrl;
      }
      return originalEnd.apply(this, args);
    };
  }

  next();
}
