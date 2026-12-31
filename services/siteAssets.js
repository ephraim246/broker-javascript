import fs from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";

const MAX_BYTES = 500 * 1024;
const MAX_PIXELS = 4_000_000;
const PNG_HEADER = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function imageFormat(buffer) {
  if (buffer.subarray(0, 8).equals(PNG_HEADER)) return "png";
  if (buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) return "jpeg";
  if (buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") return "webp";
  return "";
}

export async function sanitizeSiteImage(buffer, kind) {
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > MAX_BYTES || !["logo", "favicon"].includes(kind)) {
    throw new Error("Upload a PNG, JPEG or WebP image no larger than 500 KB.");
  }
  const format = imageFormat(buffer);
  if (!format) throw new Error("Upload a valid PNG, JPEG or WebP image. SVG and ICO files are not accepted.");
  let sharp;
  try {
    ({ default: sharp } = await import("sharp"));
  } catch {
    throw new Error("Image processing is temporarily unavailable on this server.");
  }
  try {
    const image = sharp(buffer, { limitInputPixels: MAX_PIXELS, failOn: "warning", sequentialRead: true });
    const metadata = await image.metadata();
    if (metadata.format !== format || !metadata.width || !metadata.height ||
        metadata.width * metadata.height > MAX_PIXELS || (metadata.pages || 1) !== 1) throw new Error("Invalid image");
    const resized = kind === "logo"
      ? image.rotate().resize(600, 300, { fit: "inside", withoutEnlargement: true })
      : image.rotate().resize(64, 64, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } });
    // Decode and re-encode to a fresh PNG; never preserve the original bytes,
    // filename, executable extension, EXIF data or other ancillary metadata.
    const result = await resized.png({ compressionLevel: 8 }).toBuffer();
    if (result.length > 1024 * 1024) throw new Error("Image is too complex");
    return result;
  } catch {
    throw new Error("The image could not be processed. Use a valid, non-animated PNG, JPEG or WebP under 4 megapixels.");
  }
}

export async function storeSiteImage(buffer, kind, directory = path.resolve("public/uploads/photos")) {
  if (!["logo", "favicon"].includes(kind)) throw new Error("Invalid image kind");
  await fs.mkdir(directory, { recursive: true, mode: 0o750 });
  const filename = kind + "-" + randomBytes(16).toString("hex") + ".png";
  const fullPath = path.join(directory, filename);
  await fs.writeFile(fullPath, buffer, { flag: "wx", mode: 0o644 });
  return { stored: "photos/" + filename, fullPath };
}
