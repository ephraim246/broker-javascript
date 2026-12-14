import { getPool } from "../database/pool.js";
export async function createTask(req,res,next){try{const {tasktitle,note,delegation,start_date,end_date,priority}=req.body;if(!tasktitle||!delegation||!start_date||!end_date){req.session.flash={message:"Complete the required task fields."};return res.redirect("back")}await getPool().query("INSERT INTO tasks (title,note,designation,start_date,end_date,priority,status,created_at,updated_at) VALUES (?,?,?,?,?,?, 'Pending',NOW(),NOW())",[tasktitle,note||"",delegation,start_date,end_date,priority||"Normal"]);req.session.flash={success:"Task created and assigned."};res.redirect("back")}catch(e){next(e)}}
export async function updateTask(req,res,next){try{const {id,tasktitle,note,delegation,start_date,end_date,priority}=req.body;await getPool().query("UPDATE tasks SET title=?,note=?,designation=?,start_date=?,end_date=?,priority=?,updated_at=NOW() WHERE id=?",[tasktitle,note,delegation,start_date,end_date,priority,id]);req.session.flash={success:"Task updated."};res.redirect("back")}catch(e){next(e)}}
export async function deleteTask(req,res,next){try{await getPool().query("DELETE FROM tasks WHERE id=?",[req.params.id]);req.session.flash={success:"Task deleted."};res.redirect("back")}catch(e){next(e)}}
export async function completeTask(req,res,next){try{await getPool().query("UPDATE tasks SET status='Completed',updated_at=NOW() WHERE id=?",[req.params.id]);req.session.flash={success:"Task completed."};res.redirect("back")}catch(e){next(e)}}
export async function assignUser(req,res,next){try{const {user_name,admin}=req.body;await getPool().query("UPDATE users SET assign_to=? WHERE id=?",[admin,user_name]);req.session.flash={success:"User assigned to admin."};res.redirect("back")}catch(e){next(e)}}
export async function convertLead(req,res,next){try{await getPool().query("UPDATE users SET cstatus='Customer' WHERE id=?",[req.params.id]);req.session.flash={success:"User converted to customer."};res.redirect("back")}catch(e){next(e)}}

export async function newTaskPage(req, res, next) {
  try {
    const [admins] = await getPool().query("SELECT id, firstName, lastName FROM admins ORDER BY firstName, lastName");
    return res.render("admin/task", { title: "Create New Task", admins });
  } catch (error) { return next(error); }
}

export async function listTasks(req, res, next) {
  try {
    const [tasks] = await getPool().query(
      "SELECT t.*, CONCAT(COALESCE(a.firstName,''), ' ', COALESCE(a.lastName,'')) AS assigned_admin_name FROM tasks t LEFT JOIN admins a ON a.id = t.designation ORDER BY t.id DESC"
    );
    return res.render("admin/mtask", { title: "Manage All Tasks", tasks });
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
