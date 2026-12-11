export async function home(req, res, next) {
  try {
    // Original home page data queries are being ported from HomePageController.
    res.render("home/index", { title: "Home" });
  } catch (error) { next(error); }
}
export function staticPage(view, title) {
  return function (req, res) { res.render("home/" + view, { title }); };
}
