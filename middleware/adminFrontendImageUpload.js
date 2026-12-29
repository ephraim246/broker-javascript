import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import { randomBytes } from "node:crypto";

const uploadDir = path.resolve("public/uploads/photos");
fs.mkdirSync(uploadDir, { recursive: true });

const extensions = {
  "image/jpeg": ".jpg",
  "image/png": ".png"
};

const storage = multer.diskStorage({
  destination: function (_req, _file, callback) {
    callback(null, uploadDir);
  },
  filename: function (_req, file, callback) {
    callback(null, randomBytes(16).toString("hex") + extensions[file.mimetype]);
  }
});

export const uploadFrontendImage = multer({
  storage,
  fileFilter: function (_req, file, callback) {
    const accepted = Object.prototype.hasOwnProperty.call(extensions, file.mimetype);
    if (!accepted) return callback(new Error("Images must be JPG or PNG files."));
    return callback(null, true);
  }
}).single("image");
