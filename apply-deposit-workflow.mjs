const fs = await import("node:fs");

function replaceOnce(source, oldText, newText, description) {
    const first = source.indexOf(oldText);
    if (first < 0 || source.indexOf(oldText, first + oldText.length) >= 0) {
        throw new Error("Could not uniquely locate: " + description);
    }
    return source.slice(0, first) + newText + source.slice(first + oldText.length);
}

const controllerPath = "./controllers/adminFinanceController.js";
const routesPath = "./routes/admin.js";
const viewPath = "./views/admin/Deposits/mdeposits.ejs";

let controller = fs.readFileSync(controllerPath, "utf8");
let routes = fs.readFileSync(routesPath, "utf8");
let view = fs.readFileSync(viewPath, "utf8");

// 1. Protect financial records from deletion.
controller = replaceOnce(
    controller,
    'if (deposit && String(deposit.status || "").toLowerCase() === "processed") {',
    'if (deposit && ["processing", "approved", "processed"].includes(String(deposit.status || "").toLowerCase())) {',
    "deposit deletion protection"
);

controller = replaceOnce(
    controller,
    '"Processed deposits are financial records and cannot be deleted."',
    '"Processing, approved, and previously processed deposits are financial records and cannot be deleted."',
    "deposit deletion message"
);

// 2. Add the separate Processing operation.
const processingFunction = `
export async function markDepositProcessing(req, res, next) {
  const id = Number(req.params.id);
  const connection = await getPool().getConnection();

  try {
    await connection.beginTransaction();

    const [[deposit]] = await connection.query(
      "SELECT * FROM deposits WHERE id = ? FOR UPDATE",
      [id]
    );

    if (!deposit) {
      await connection.rollback();
      flash(req, "message", "Deposit not found.");
      return res.redirect("/admin/dashboard/mdeposits");
    }

    if (String(deposit.payment_mode || "").toLowerCase() === "stripe" &&
        String(deposit.proof || "") === "Credit Card") {
      await connection.rollback();
      flash(req, "message", "Stripe card deposits are verified automatically. Manual processing is disabled.");
      return res.redirect("/admin/dashboard/mdeposits");
    }

    if (String(deposit.status || "").toLowerCase() !== "pending") {
      await connection.rollback();
      flash(req, "message", "Only pending deposits can be moved to Processing.");
      return res.redirect("/admin/dashboard/mdeposits");
    }

    await connection.query(
      "UPDATE deposits SET status = 'Processing', updated_at = NOW() WHERE id = ?",
      [id]
    );

    await connection.commit();
    flash(req, "success", "Deposit marked as Processing. No client balance was credited.");
    return res.redirect("/admin/dashboard/mdeposits");

  } catch (error) {
    try { await connection.rollback(); } catch {}
    next(error);
  } finally {
    connection.release();
  }
}

`;

controller = replaceOnce(
    controller,
    "export async function processDeposit(req,res,next){",
    processingFunction + "export async function processDeposit(req,res,next){",
    "approval function insertion point"
);

// 3. Allow approval from Pending or Processing, but not twice.
controller = replaceOnce(
    controller,
    'if(!["pending","Pending"].includes(String(deposit.status)))',
    'if(!["pending","processing"].includes(String(deposit.status || "").toLowerCase()))',
    "initial approval status check"
);

controller = replaceOnce(
    controller,
    'if(!locked||!["pending","Pending"].includes(String(locked.status)))',
    'if(!locked||!["pending","processing"].includes(String(locked.status || "").toLowerCase()))',
    "locked approval status check"
);

controller = replaceOnce(
    controller,
    "UPDATE deposits SET status='Processed',updated_at=NOW() WHERE id=?",
    "UPDATE deposits SET status='Approved',updated_at=NOW() WHERE id=?",
    "approved status update"
);

controller = replaceOnce(
    controller,
    'req.session.flash={success:"Deposit processed and account updated."};',
    'req.session.flash={success:"Deposit approved and account credited successfully."};',
    "approval success message"
);

// 4. Register the new route and separate the two actions.
routes = replaceOnce(
    routes,
    "deleteDeposit, processDeposit, viewDepositImage",
    "deleteDeposit, markDepositProcessing, processDeposit, viewDepositImage",
    "finance controller imports"
);

routes = replaceOnce(
    routes,
    'router.post("/admin/dashboard/pdeposit/:id", processDeposit);',
    'router.post("/admin/dashboard/pdeposit/:id", markDepositProcessing);\nrouter.post("/admin/dashboard/adeposit/:id", processDeposit);',
    "deposit routes"
);

// 5. Update both desktop and mobile status badges.
const oldBadge = 'String(deposit.status || "").toLowerCase() === "processed" ? "success" : String(deposit.status || "").toLowerCase() === "rejected" ? "danger" : "warning"';
const newBadge = '["processed", "approved"].includes(String(deposit.status || "").toLowerCase()) ? "success" : String(deposit.status || "").toLowerCase() === "processing" ? "info" : String(deposit.status || "").toLowerCase() === "rejected" ? "danger" : "warning"';

if (!view.includes(oldBadge) || view.split(oldBadge).length - 1 !== 2) {
    throw new Error("Expected exactly two deposit status badges in the view.");
}
view = view.split(oldBadge).join(newBadge);

// 6. Protect Processing, Approved, and Processed deposits in both layouts.
const oldDelete = 'String(deposit.status || "").toLowerCase() !== "processed"';
const newDelete = '!["processing", "approved", "processed"].includes(String(deposit.status || "").toLowerCase())';

if (!view.includes(oldDelete) || view.split(oldDelete).length - 1 !== 2) {
    throw new Error("Expected exactly two deposit deletion conditions.");
}
view = view.split(oldDelete).join(newDelete);

// 7. Replace the desktop and mobile action buttons.
const oldDesktop = `<% if (deposit.status !== "Processed" && !(String(deposit.payment_mode || "").toLowerCase() === "stripe" && deposit.proof === "Credit Card")) { %>
                        <form method="post" action="/admin/dashboard/pdeposit/<%= deposit.id %>" class="d-inline">
                          <button type="submit" class="btn btn-primary btn-sm">Approve Payment</button>
                        </form>
                      <% } %>`;

const newDesktop = `<% if (String(deposit.status || "").toLowerCase() === "pending") { %>
                        <form method="post" action="/admin/dashboard/pdeposit/<%= deposit.id %>" class="d-inline">
                          <button type="submit" class="btn btn-warning btn-sm">Processing</button>
                        </form>
                      <% } %>
                      <% if (["pending", "processing"].includes(String(deposit.status || "").toLowerCase()) && !(String(deposit.payment_mode || "").toLowerCase() === "stripe" && deposit.proof === "Credit Card")) { %>
                        <form method="post" action="/admin/dashboard/adeposit/<%= deposit.id %>" class="d-inline" onsubmit="return confirm('Approve this deposit and credit the client account?')">
                          <button type="submit" class="btn btn-primary btn-sm">Approve</button>
                        </form>
                      <% } %>`;

view = replaceOnce(view, oldDesktop, newDesktop, "desktop deposit action buttons");

const oldMobile = `<% if (deposit.status !== "Processed" && !(String(deposit.payment_mode || "").toLowerCase() === "stripe" && deposit.proof === "Credit Card")) { %>
                <form method="post" action="/admin/dashboard/pdeposit/<%= deposit.id %>">
                  <button type="submit" class="btn btn-primary btn-sm">Approve Payment</button>
                </form>
              <% } %>`;

const newMobile = `<% if (String(deposit.status || "").toLowerCase() === "pending") { %>
                <form method="post" action="/admin/dashboard/pdeposit/<%= deposit.id %>">
                  <button type="submit" class="btn btn-warning btn-sm">Processing</button>
                </form>
              <% } %>
              <% if (["pending", "processing"].includes(String(deposit.status || "").toLowerCase()) && !(String(deposit.payment_mode || "").toLowerCase() === "stripe" && deposit.proof === "Credit Card")) { %>
                <form method="post" action="/admin/dashboard/adeposit/<%= deposit.id %>" onsubmit="return confirm('Approve this deposit and credit the client account?')">
                  <button type="submit" class="btn btn-primary btn-sm">Approve</button>
                </form>
              <% } %>`;

view = replaceOnce(view, oldMobile, newMobile, "mobile deposit action buttons");

// 8. Write only after all checks and replacements have succeeded.
fs.writeFileSync(controllerPath, controller, "utf8");
fs.writeFileSync(routesPath, routes, "utf8");
fs.writeFileSync(viewPath, view, "utf8");

console.log("Deposit workflow changes applied to the three local files.");
