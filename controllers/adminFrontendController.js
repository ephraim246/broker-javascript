import { randomBytes } from "node:crypto";
import { getPool } from "../database/pool.js";
import { unlink } from "node:fs/promises";
import path from "node:path";
function key(){return randomBytes(5).toString("hex").slice(0,6);}
export async function createFaq(req,res,next){try{const {question,answer}=req.body;if(!question||!answer){req.session.flash={message:"Question and answer are required."};return res.redirect("back")}await getPool().query("INSERT INTO faqs (ref_key,question,answer,created_at,updated_at) VALUES (?,?,?,NOW(),NOW())",[key(),question,answer]);req.session.flash={success:"FAQ added."};res.redirect("back")}catch(e){next(e)}}
export async function updateFaq(req,res,next){try{await getPool().query("UPDATE faqs SET question=?,answer=?,updated_at=NOW() WHERE id=?",[req.body.question,req.body.answer,req.body.id]);req.session.flash={success:"FAQ updated."};res.redirect("back")}catch(e){next(e)}}
export async function deleteFaq(req,res,next){try{await getPool().query("DELETE FROM faqs WHERE id=?",[req.params.id]);req.session.flash={success:"FAQ deleted."};res.redirect("back")}catch(e){next(e)}}
export async function createTestimony(req,res,next){try{const {testifier,position,said,picture}=req.body;await getPool().query("INSERT INTO testimonies (name,ref_key,position,what_is_said,picture,created_at,updated_at) VALUES (?,?,?,?,?,NOW(),NOW())",[testifier,key(),position,said,picture]);req.session.flash={success:"Testimonial added."};res.redirect("back")}catch(e){next(e)}}
export async function updateTestimony(req,res,next){try{await getPool().query("UPDATE testimonies SET name=?,position=?,what_is_said=?,picture=?,updated_at=NOW() WHERE id=?",[req.body.testifier,req.body.position,req.body.said,req.body.picture,req.body.id]);req.session.flash={success:"Testimonial updated."};res.redirect("back")}catch(e){next(e)}}
export async function deleteTestimony(req,res,next){try{await getPool().query("DELETE FROM testimonies WHERE id=?",[req.params.id]);req.session.flash={success:"Testimonial deleted."};res.redirect("back")}catch(e){next(e)}}
export async function saveContent(req,res,next){try{await getPool().query("INSERT INTO contents (title,ref_key,description,created_at,updated_at) VALUES (?,?,?,NOW(),NOW())",[req.body.title,key(),req.body.content]);req.session.flash={success:"Content saved."};res.redirect("back")}catch(e){next(e)}}
export async function updateContent(req,res,next){try{await getPool().query("UPDATE contents SET title=?,description=?,updated_at=NOW() WHERE id=?",[req.body.title,req.body.content,req.body.id]);req.session.flash={success:"Content updated."};res.redirect("back")}catch(e){next(e)}}

export async function showFrontpageEditor(req,res,next){
  try{
    const [faqs]=await getPool().query("SELECT * FROM faqs ORDER BY id DESC");
    const [testimonies]=await getPool().query("SELECT * FROM testimonies ORDER BY id DESC");
    const [contents]=await getPool().query("SELECT * FROM contents ORDER BY id DESC");
    const [images]=await getPool().query("SELECT * FROM images ORDER BY id DESC");
    return res.render("admin/Settings/FrontendSettings/frontpage",{title:"Website front page editor",faqs,testimonies,contents,images});
  }catch(error){next(error)}
}

export async function saveImage(req, res, next) {
  try {
    if (!req.file) {
      req.session.flash = { message: "Choose a JPG or PNG image to upload." };
      return res.redirect("back");
    }
    const title = String(req.body.img_title || "").trim();
    const description = String(req.body.img_desc || "");
    const imagePath = "uploads/photos/" + req.file.filename;
    await getPool().query(
      "INSERT INTO images (ref_key, title, description, img_path, created_at, updated_at) VALUES (?, ?, ?, ?, NOW(), NOW())",
      [key(), title, description, imagePath]
    );
    req.session.flash = { success: "Image added successfully." };
    return res.redirect("back");
  } catch (error) {
    return next(error);
  }
}

export async function updateImage(req, res, next) {
  try {
    const id = Number(req.body.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      req.session.flash = { message: "Choose a valid image record." };
      return res.redirect("back");
    }
    const [[current]] = await getPool().query("SELECT * FROM images WHERE id = ? LIMIT 1", [id]);
    if (!current) return res.status(404).send("Image not found.");

    const imagePath = req.file
      ? "uploads/photos/" + req.file.filename
      : current.img_path;
    await getPool().query(
      "UPDATE images SET title = ?, description = ?, img_path = ?, updated_at = NOW() WHERE id = ?",
      [String(req.body.img_title || "").trim(), String(req.body.img_desc || ""), imagePath, id]
    );

    if (req.file && String(current.img_path || "").startsWith("uploads/photos/")) {
      const uploadRoot = path.resolve("public/uploads/photos");
      const oldPath = path.resolve("public", current.img_path);
      if (oldPath.startsWith(uploadRoot + path.sep)) {
        try { await unlink(oldPath); } catch (fileError) {
          if (fileError.code !== "ENOENT") console.error("Could not remove replaced front-page image:", fileError.message);
        }
      }
    }
    req.session.flash = { success: "Image updated successfully." };
    return res.redirect("back");
  } catch (error) {
    return next(error);
  }
}
