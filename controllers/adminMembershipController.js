import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import { getPool } from "../database/pool.js";

const API="https://app.getonlinetrader.pro/api/v1";
const uploadDir=path.resolve("public/uploads");
fs.mkdirSync(uploadDir,{recursive:true});
const storage=multer.diskStorage({destination:(_req,_file,cb)=>cb(null,uploadDir),filename:(_req,file,cb)=>cb(null,randomBytes(16).toString("hex")+path.extname(file.originalname).toLowerCase())});
export const uploadCourseImage=multer({storage,limits:{fileSize:1_000_000},fileFilter:(_req,file,cb)=>{const ok=["image/jpeg","image/png"].includes(file.mimetype);cb(ok?null:new Error("Course images must be JPG, JPEG or PNG."),ok)}}).single("image");

async function provider(path,method="GET",data){
 const [[settings]]=await getPool().query("SELECT merchant_key FROM settings WHERE id=1 LIMIT 1");
 if(!settings?.merchant_key)throw new Error("The membership course provider is not configured.");
 const httpMethod=method==="DEL"?"DELETE":method;
 const response=await fetch(API+path,{method:httpMethod,headers:{accept:"application/json",token:settings.merchant_key,...(data?{"content-type":"application/json"}:{})},...(data?{body:JSON.stringify(data)}:{}),signal:AbortSignal.timeout(15000)});
 const body=await response.json().catch(()=>({message:"Invalid response from course provider."}));
 if(!response.ok||body.error)throw new Error(body.message||"Course provider request failed.");
 return body;
}
function flash(req,res,type,message){req.session.flash={[type]:message};return res.redirect("back")}
function imagePath(req){return req.file?"uploads/"+req.file.filename:String(req.body.image_url||"").trim()}
function resultFlash(req,res,body){return flash(req,res,"success",body.message||"Course provider updated successfully.")}

export async function showCourses(req,res,next){try{const info=await provider("/courses?value="+encodeURIComponent(req.query.searchValue||""));res.render("admin/memebership/courses",{title:"Courses",courses:info.data?.courses||[],categories:info.data?.categories||[]})}catch(e){if(!/provider is not configured|provider request failed|fetch failed|timed out/i.test(String(e.message||"")))return next(e);req.session.flash={message:e.message||"Course provider is temporarily unavailable."};return res.render("admin/memebership/courses",{title:"Courses",courses:[],categories:[]})}}
export async function addCourse(req,res,next){try{const image=imagePath(req);if(!image)return flash(req,res,"message","Please choose a course image.");const body=await provider("/add-course","POST",{title:req.body.title,amount:req.body.amount||"",image_url:image,paidCourses:Boolean(req.body.amount),category:req.body.category,desc:req.body.desc});return resultFlash(req,res,body)}catch(e){next(e)}}
export async function updateCourse(req,res,next){try{const image=imagePath(req);if(!image)return flash(req,res,"message","Please choose a course image.");const body=await provider("/update-course","POST",{course_id:req.body.course_id,title:req.body.title,amount:req.body.amount||"",image_url:image,paidCourses:Boolean(req.body.amount),category:req.body.category,desc:req.body.desc});return resultFlash(req,res,body)}catch(e){next(e)}}
export async function deleteCourse(req,res,next){try{const body=await provider("/delete-course/"+encodeURIComponent(req.params.id),"DEL");return resultFlash(req,res,body)}catch(e){next(e)}}
export async function showLessons(req,res,next){try{const info=await provider("/courses-lessons/"+encodeURIComponent(req.params.id));res.render("admin/memebership/lessons",{title:"Lessons",lessons:info.data?.lessons?.data||[],course:info.data?.course||{}})}catch(e){if(!/provider is not configured|provider request failed|fetch failed|timed out/i.test(String(e.message||"")))return next(e);req.session.flash={message:e.message||"Course provider is temporarily unavailable."};return res.render("admin/memebership/lessons",{title:"Lessons",lessons:[],course:{}})}}
export async function addLesson(req,res,next){try{const image=imagePath(req);if(!image)return flash(req,res,"message","Please choose a lesson thumbnail.");const body=await provider("/add-lesson","POST",{title:req.body.title,length:req.body.length,videolink:req.body.videolink,preview:req.body.preview,course_id:req.body.course_id,desc:req.body.desc,cat:req.body.category||null,thumbnail:image});return resultFlash(req,res,body)}catch(e){next(e)}}
export async function updateLesson(req,res,next){try{const image=imagePath(req);if(!image)return flash(req,res,"message","Please choose a lesson thumbnail.");const body=await provider("/update-lesson","POST",{lesson_id:req.body.lesson_id,title:req.body.title,length:req.body.length,videolink:req.body.videolink,preview:req.body.preview,course_id:req.body.course_id,desc:req.body.desc,cat:req.body.category||null,course_category_id:req.body.category||null,thumbnail:image});return resultFlash(req,res,body)}catch(e){next(e)}}
export async function deleteLesson(req,res,next){try{const body=await provider("/delete-lesson/"+encodeURIComponent(req.params.id),"DEL");return resultFlash(req,res,body)}catch(e){next(e)}}
export async function showCategories(req,res,next){try{const info=await provider("/categories");res.render("admin/memebership/category",{title:"Course Category",categories:info.data?.categories||[]})}catch(e){if(!/provider is not configured|provider request failed|fetch failed|timed out/i.test(String(e.message||"")))return next(e);req.session.flash={message:e.message||"Course provider is temporarily unavailable."};return res.render("admin/memebership/category",{title:"Course Category",categories:[]})}}
export async function addCategory(req,res,next){try{if(!String(req.body.category||"").trim())return flash(req,res,"message","Enter a category name.");const body=await provider("/add-category","POST",{category:req.body.category.trim()});return resultFlash(req,res,body)}catch(e){next(e)}}
export async function deleteCategory(req,res,next){try{const body=await provider("/delete-cat/"+encodeURIComponent(req.params.id),"DEL");return resultFlash(req,res,body)}catch(e){next(e)}}
export async function lessonsWithoutCourse(req,res,next){try{const info=await provider("/lessons-without-course");res.render("admin/memebership/lessons-without",{title:"Lessons without courses",lessons:info.data?.lessons||[],categories:info.data?.categories||[]})}catch(e){if(!/provider is not configured|provider request failed|fetch failed|timed out/i.test(String(e.message||"")))return next(e);req.session.flash={message:e.message||"Course provider is temporarily unavailable."};return res.render("admin/memebership/lessons-without",{title:"Lessons without courses",lessons:[],categories:[]})}}
