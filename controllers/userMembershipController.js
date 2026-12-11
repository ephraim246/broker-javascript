import { getPool } from "../database/pool.js";

async function callCourseApi(path,data={},method="GET"){
 const [[settings]]=await getPool().query("SELECT merchant_key FROM settings WHERE id=1 LIMIT 1");
 if(!settings?.merchant_key)throw new Error("Membership course provider is not configured (settings.merchant_key).");
 const url=new URL("https://app.getonlinetrader.pro/api/v1"+path);
 if(method==="GET")for(const [key,value] of Object.entries(data))if(value!==undefined&&value!==null)url.searchParams.set(key,String(value));
 const response=await fetch(url,{method,headers:{token:settings.merchant_key,accept:"application/json","content-type":"application/json"},...(method==="GET"?{}:{body:JSON.stringify(data)}),signal:AbortSignal.timeout(15000)});
 const body=await response.json().catch(()=>({}));
 if(!response.ok||body.error)throw new Error(body.message||"Membership course service request failed.");
 return body;
}
function flash(req,res,type,message){req.session.flash={[type]:message};return res.redirect("back")}
export async function listCourses(req,res,next){try{const [info,settings]=await Promise.all([callCourseApi("/courses"),getPool().query("SELECT * FROM settings WHERE id=1 LIMIT 1")]);return res.render("user/membership/courses",{title:"Courses",courses:info.data?.courses||[],categories:info.data?.categories||[],settings:settings[0][0]||{}})}catch(e){next(e)}}
export async function courseDetails(req,res,next){try{const [info,settings]=await Promise.all([callCourseApi("/course",{courseId:req.params.id}),getPool().query("SELECT * FROM settings WHERE id=1 LIMIT 1")]);if(!info.data?.course)return res.status(404).send("Course not found.");return res.render("user/membership/courseDetails",{title:"Course details",course:info.data.course,lessons:info.data.lessons||[],settings:settings[0][0]||{}})}catch(e){next(e)}}
export async function myCourses(req,res,next){try{const info=await callCourseApi("/user-courses",{userId:req.user.id});return res.render("user/membership/my-course",{title:"My courses",courses:info.data?.courses||[]})}catch(e){next(e)}}
export async function myCourseDetails(req,res,next){try{const info=await callCourseApi("/user-course",{courseId:req.params.id,clientId:req.user.id});if(!info.data)return res.status(404).send("Purchased course not found.");return res.render("user/membership/mycourse-details",{title:"My course",course:info.data,lessons:info.data.lessons||[]})}catch(e){next(e)}}
export async function watchLesson(req,res,next){try{const [courseInfo,lessonInfo]=await Promise.all([callCourseApi("/course",{userId:req.user.id,courseId:req.params.courseId||null}),callCourseApi("/lesson",{lessonId:req.params.lessonId})]);const lesson=lessonInfo.data?.lesson;if(!lesson)return res.status(404).send("Lesson not found.");return res.render("user/membership/watchlesson",{title:"Watch lesson",course:courseInfo.data?.course||null,lesson,next:lessonInfo.data?.nextlesson||null,previous:lessonInfo.data?.previousLesson||null})}catch(e){next(e)}}
export async function buyCourse(req,res,next){
 const courseId=String(req.body.course||"").trim();if(!courseId)return flash(req,res,"message","Choose a course first.");
 const connection=await getPool().getConnection();let transactionOpen=false;
 try{
  const info=await callCourseApi("/course",{courseId});
  const course=info.data?.course;if(!course)throw new Error("Course could not be found.");
  const amount=Number(course.amount||0);if(!Number.isFinite(amount)||amount<0)throw new Error("Course price is invalid.");
  const already=await callCourseApi("/user-course",{courseId,clientId:req.user.id});
  if(already.data?.course)return flash(req,res,"message","You already purchased this course. Find it under My Courses.");
  await connection.beginTransaction();transactionOpen=true;
  const [[user]]=await connection.query("SELECT id,account_bal FROM users WHERE id=? FOR UPDATE",[req.user.id]);
  if(!user||Number(user.account_bal)<amount)throw new Error("Insufficient account balance to purchase this course.");
  const providerResult=await callCourseApi("/buy-course",{courseId,clientId:req.user.id},"POST");
  await connection.query("UPDATE users SET account_bal=COALESCE(account_bal,0)-?,updated_at=NOW() WHERE id=?",[amount,user.id]);
  await connection.query("INSERT INTO tp__transactions (user,plan,amount,type,created_at,updated_at) VALUES (?, 'Purchase Course', ?, 'Education', NOW(), NOW())",[user.id,amount]);
  await connection.commit();transactionOpen=false;
  return flash(req,res,"success",providerResult.message||"Course purchased successfully. Open My Courses to start learning.");
 }catch(e){if(transactionOpen)await connection.rollback();next(e)}finally{connection.release()}
}
