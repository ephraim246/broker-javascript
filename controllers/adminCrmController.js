import { getPool } from "../database/pool.js";
import { sendUserNotificationEmail } from "../services/mailer.js";
export async function createTask(req, res, next) {
  try {
    const { tasktitle, note, delegation, start_date, end_date, priority } = req.body;
    if (!tasktitle || !delegation || !start_date || !end_date) {
      req.session.flash = { message: "Complete the required task fields." };
      return res.redirect("back");
    }

    const [[manager]] = await getPool().query(
      "SELECT id, firstName, lastName, email FROM admins WHERE id = ? LIMIT 1",
      [delegation]
    );
    if (!manager) {
      req.session.flash = { message: "The selected manager could not be found." };
      return res.redirect("back");
    }

    await getPool().query(
      "INSERT INTO tasks (title, note, designation, start_date, end_date, priority, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'Pending', NOW(), NOW())",
      [tasktitle, note || "", delegation, start_date, end_date, priority || "Normal"]
    );

    let notificationWarning = "";
    if (manager.email) {
      try {
        await sendUserNotificationEmail({
          to: manager.email,
          name: manager.firstName,
          subject: "New Task: " + tasktitle,
          message: "This is to inform you that a new task has been assigned to you, Task Title: " + tasktitle + ", Start Date: " + start_date + ", End Date: " + end_date + ", please login to your account to see more."
        });
      } catch (mailError) {
        console.error("Task assignment notification failed:", mailError.message);
        notificationWarning = " The task was saved, but its email notification could not be sent.";
      }
    } else {
      notificationWarning = " The task was saved, but the assigned manager has no email address.";
    }

    req.session.flash = { success: "Task Successfully Created and Assigned!" + notificationWarning };
    return res.redirect("back");
  } catch (error) {
    return next(error);
  }
}

export async function updateTask(req,res,next){try{const {id,tasktitle,note,delegation,start_date,end_date,priority}=req.body;await getPool().query("UPDATE tasks SET title=?,note=?,designation=?,start_date=?,end_date=?,priority=?,updated_at=NOW() WHERE id=?",[tasktitle,note,delegation,start_date,end_date,priority,id]);req.session.flash={success:"Action Successful!"};res.redirect("back")}catch(e){next(e)}}
export async function deleteTask(req,res,next){try{await getPool().query("DELETE FROM tasks WHERE id=?",[req.params.id]);req.session.flash={success:"Task has been deleted!"};res.redirect("back")}catch(e){next(e)}}
export async function completeTask(req,res,next){try{await getPool().query("UPDATE tasks SET status='Completed',updated_at=NOW() WHERE id=?",[req.params.id]);req.session.flash={success:"Task has been Completed!"};res.redirect("back")}catch(e){next(e)}}
export async function assignUser(req, res, next) {
  const userId = Number(req.body.user_name);
  const adminId = Number(req.body.admin);
  if (!Number.isSafeInteger(userId) || userId <= 0 || !Number.isSafeInteger(adminId) || adminId <= 0) {
    req.session.flash = { message: "Choose a valid lead and manager." };
    return res.redirect("back");
  }
  try {
    const [[manager]] = await getPool().query("SELECT id, firstName, lastName, email FROM admins WHERE id = ? LIMIT 1", [adminId]);
    const [[user]] = await getPool().query("SELECT id FROM users WHERE id = ? LIMIT 1", [userId]);
    if (!manager || !user) {
      req.session.flash = { message: "The selected lead or manager could not be found." };
      return res.redirect("back");
    }
    await getPool().query("UPDATE users SET assign_to = ?, updated_at = NOW() WHERE id = ?", [String(adminId), userId]);
    if (manager.email) {
      try {
        await sendUserNotificationEmail({
          to: manager.email,
          name: manager.firstName + " " + manager.lastName,
          subject: "New User Assigned",
          message: "This is to inform you that a user have been assigned to you, please login to your account for more info"
        });
      } catch (mailError) { console.error("Lead assignment notification failed:", mailError.message); }
    }
    req.session.flash = { success: "Successfully Assigned User to Admin" };
    return res.redirect("back");
  } catch (error) { return next(error); }
}
export async function convertLead(req,res,next){try{await getPool().query("UPDATE users SET cstatus='Customer' WHERE id=?",[req.params.id]);req.session.flash={success:"User Converted successfully"};res.redirect("back")}catch(e){next(e)}}

export async function newTaskPage(req, res, next) {
  try {
    const [admins] = await getPool().query("SELECT id, firstName, lastName FROM admins ORDER BY firstName, lastName");
    return res.render("admin/task", { title: "Create New Task", admins, admin: { id: req.session.adminId } });
  } catch (error) { return next(error); }
}

export async function listTasks(req, res, next) {
  try {
    const [tasks] = await getPool().query(
      "SELECT t.*, CONCAT(COALESCE(a.firstName,''), ' ', COALESCE(a.lastName,'')) AS assigned_admin_name FROM tasks t LEFT JOIN admins a ON a.id = t.designation ORDER BY t.id DESC"
    );
    const [admins] = await getPool().query("SELECT id, firstName, lastName FROM admins ORDER BY firstName, lastName");
    return res.render("admin/mtask", { title: "Manage All Tasks", tasks, admins });
  } catch (error) { return next(error); }
}

export async function myTasks(req, res, next) {
  try {
    const [tasks] = await getPool().query(
      "SELECT t.*, CONCAT(COALESCE(a.firstName,''), ' ', COALESCE(a.lastName,'')) AS assigned_admin_name FROM tasks t LEFT JOIN admins a ON a.id = t.designation WHERE t.designation = ? ORDER BY t.id DESC",
      [req.session.adminId]
    );
    return res.render("admin/vtask", { title: "My Tasks", tasks });
  } catch (error) { return next(error); }
}


export async function listLeads(req, res, next) {
  try {
    const [users] = await getPool().query(
      "SELECT u.*, CONCAT(COALESCE(a.firstName,''), ' ', COALESCE(a.lastName,'')) AS assigned_admin_name FROM users u LEFT JOIN admins a ON CAST(a.id AS CHAR) = u.assign_to WHERE u.cstatus IS NULL ORDER BY u.id DESC"
    );
    const [admins] = await getPool().query("SELECT id, firstName, lastName FROM admins ORDER BY firstName, lastName");
    return res.render("admin/leads", { title: "Manage Leads", users, admin: admins });
  } catch (error) { return next(error); }
}

export async function listAssignedLeads(req, res, next) {
  try {
    const [users] = await getPool().query(
      "SELECT u.*, p.name AS plan_name, CONCAT(COALESCE(a.firstName,''), ' ', COALESCE(a.lastName,'')) AS assigned_admin_name FROM users u LEFT JOIN admins a ON CAST(a.id AS CHAR) = u.assign_to LEFT JOIN plans p ON p.id = u.plan WHERE u.cstatus IS NULL AND u.assign_to = ? ORDER BY u.id DESC",
      [String(req.session.adminId)]
    );
    return res.render("admin/lead_asgn", { title: "Assigned Leads", users });
  } catch (error) { return next(error); }
}

export async function listCustomers(req, res, next) {
  try {
    const [users] = await getPool().query(
      "SELECT u.*, p.name AS plan_name FROM users u LEFT JOIN plans p ON p.id = u.plan WHERE u.cstatus = 'Customer' ORDER BY u.id DESC"
    );
    return res.render("admin/customer", { title: "Customers", users });
  } catch (error) { return next(error); }
}

export async function listAgents(req, res, next) {
  try {
    const [agents] = await getPool().query(
      "SELECT a.id, a.agent, a.total_refered, a.total_activated, a.earnings, u.name AS agent_name FROM agents a LEFT JOIN users u ON u.id = CAST(a.agent AS UNSIGNED) ORDER BY a.id DESC"
    );
    return res.render("admin/agents", { title: "Agents", agents });
  } catch (error) { return next(error); }
}
