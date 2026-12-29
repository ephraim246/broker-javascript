import fs from "node:fs/promises";
import path from "node:path";
export async function clearApplicationCache(req,res,next){try{const dirs=["storage/cache","storage/framework/cache"];for(const relative of dirs){const target=path.resolve(relative);if(!target.startsWith(path.resolve("storage")+path.sep))throw new Error("Invalid cache directory");await fs.rm(target,{recursive:true,force:true});await fs.mkdir(target,{recursive:true})}req.session.flash={success:"Application cache cleared successfully."};res.redirect("back")}catch(e){next(e)}}
