/* =========================================================
   WISH WAVE — builder
   Runs automatically on GitHub every time you upload pictures.
   It turns every folder inside "wishes" into a category,
   makes small preview pictures, and puts the finished app
   into the "_site" folder. You never need to edit this file.
   ========================================================= */
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

const ROOT = __dirname;
const WISHES = path.join(ROOT, "wishes");
const APP = path.join(ROOT, "app");
const OUT = path.join(ROOT, "_site");
const CACHE = path.join(ROOT, ".cache", "thumbs");

const IMAGE_EXT = [".jpg", ".jpeg", ".png", ".webp", ".gif"];
const VIDEO_EXT = [".mp4", ".webm", ".mov", ".m4v"];
const THUMB_WIDTH = 480;

let sharp = null, ffmpeg = null;
try { sharp = require("sharp"); } catch (e) { console.log("· sharp not installed: previews will use the full pictures"); }
try { ffmpeg = require("ffmpeg-static"); } catch (e) { console.log("· ffmpeg not installed: videos will show without a cover picture"); }

/* ---------- settings.txt ---------- */
function readSettings() {
  const out = {};
  const file = path.join(ROOT, "settings.txt");
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z][A-Za-z ]+?)\s*:\s*(.*)$/);
    if (m) out[m[1].toLowerCase()] = m[2].trim();
  }
  return {
    appName: out["app name"] || "Wish Wave",
    tagline: out["tagline"] || "",
    website: out["website link"] || "",
    shareMessage: out["share message"] || "",
    email: out["contact email"] || "",
    androidPackage: out["android package name"] || "",
    androidFingerprints: (out["android fingerprints"] || "").split(/[\s,]+/).filter(Boolean),
  };
}

/* ---------- helpers ---------- */
function slugify(s, i) {
  const slug = s.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-");
  return slug || "category-" + (i + 1);
}
function parseFolderName(name) {
  // "01 Good Morning" -> order 1, name "Good Morning"
  const m = name.match(/^(\d+)[\s._-]+(.+)$/);
  return m ? { order: Number(m[1]), name: m[2].trim() } : { order: 9999, name: name.trim() };
}
function urlFor(...parts) {
  return parts.map((p) => p.split("/").map(encodeURIComponent).join("/")).join("/");
}
function hashFile(file) {
  return crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex").slice(0, 16);
}
function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d); else fs.copyFileSync(s, d);
  }
}

/* ---------- when was each file added? (from GitHub history) ---------- */
function gitDates() {
  const dates = new Map();
  try {
    const log = execFileSync("git", ["-c", "core.quotepath=off", "log", "--format=@%ct", "--name-only", "--", "wishes"], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28 });
    let ts = 0;
    for (const line of log.split("\n")) {
      if (line.startsWith("@")) ts = Number(line.slice(1)) * 1000;
      else if (line.trim() && !dates.has(line.trim())) dates.set(line.trim(), ts);
    }
  } catch (e) { /* not a git folder: use file dates instead */ }
  return dates;
}

/* ---------- previews ---------- */
async function makeThumb(file, type) {
  const h = hashFile(file);
  const ext = type === "video" ? ".jpg" : ".webp";
  const cached = path.join(CACHE, h + ext);
  const meta = path.join(CACHE, h + ".json");
  if (fs.existsSync(cached) && fs.existsSync(meta)) return { name: h + ext, file: cached, ...JSON.parse(fs.readFileSync(meta, "utf8")) };
  fs.mkdirSync(CACHE, { recursive: true });
  let w = 0, hgt = 0;
  try {
    if (type === "image") {
      if (!sharp) return null;
      const img = sharp(file, { animated: true });
      const md = await img.metadata();
      w = md.width; hgt = md.pageHeight || md.height;
      await img.resize({ width: THUMB_WIDTH, withoutEnlargement: true }).webp({ quality: 72 }).toFile(cached);
    } else {
      if (!ffmpeg) return null;
      execFileSync(ffmpeg, ["-y", "-loglevel", "error", "-ss", "0.5", "-i", file, "-frames:v", "1", "-vf", `scale=${THUMB_WIDTH}:-2`, "-q:v", "4", cached]);
      if (sharp) { const md = await sharp(cached).metadata(); w = md.width; hgt = md.height; }
    }
  } catch (e) {
    console.log("  ! could not make a preview for", path.relative(ROOT, file), "-", e.message.split("\n")[0]);
    return null;
  }
  fs.writeFileSync(meta, JSON.stringify({ w, h: hgt }));
  return { name: h + ext, file: cached, w, h: hgt };
}

/* ---------- main ---------- */
async function main() {
  const settings = readSettings();
  fs.rmSync(OUT, { recursive: true, force: true });
  copyDir(APP, OUT);
  fs.mkdirSync(path.join(OUT, "thumbs"), { recursive: true });
  fs.mkdirSync(WISHES, { recursive: true });

  const dates = gitDates();
  const folders = fs.readdirSync(WISHES, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith(".") && !d.name.startsWith("_"))
    .map((d) => ({ dir: d.name, ...parseFolderName(d.name) }))
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));

  const usedSlugs = new Set();
  const categories = [];
  let total = 0;

  for (const [i, f] of folders.entries()) {
    let slug = slugify(f.name, i);
    while (usedSlugs.has(slug)) slug += "-2";
    usedSlugs.add(slug);

    const files = fs.readdirSync(path.join(WISHES, f.dir), { withFileTypes: true })
      .filter((e) => e.isFile() && !e.name.startsWith("."))
      .map((e) => e.name);

    const items = [];
    let cover = null;
    for (const name of files) {
      const ext = path.extname(name).toLowerCase();
      const type = IMAGE_EXT.includes(ext) ? "image" : VIDEO_EXT.includes(ext) ? "video" : null;
      if (!type) continue;
      const full = path.join(WISHES, f.dir, name);
      const rel = "wishes/" + f.dir + "/" + name;
      const size = fs.statSync(full).size;
      if (size > 95 * 1024 * 1024) { console.log("  ! skipped (too big, over 95 MB):", rel); continue; }

      fs.mkdirSync(path.join(OUT, "wishes", f.dir), { recursive: true });
      fs.copyFileSync(full, path.join(OUT, rel));

      const item = { id: slug + "/" + name, type, src: urlFor("wishes", f.dir, name), added: dates.get(rel) || Math.round(fs.statSync(full).mtimeMs) };
      const t = await makeThumb(full, type);
      if (t) {
        fs.copyFileSync(t.file, path.join(OUT, "thumbs", t.name));
        item.thumb = "thumbs/" + t.name;
        if (t.w && t.h) { item.w = t.w; item.h = t.h; }
      }
      if (path.basename(name, ext).toLowerCase() === "cover") { cover = item; continue; }
      items.push(item);
    }
    items.sort((a, b) => b.added - a.added || a.src.localeCompare(b.src));
    total += items.length;
    categories.push({ slug, name: f.name, cover: cover || items[0] || null, items });
    console.log(`✓ ${f.name}: ${items.length} designs`);
  }

  const content = {
    settings: { appName: settings.appName, tagline: settings.tagline, website: settings.website, shareMessage: settings.shareMessage },
    generated: Date.now(),
    categories,
  };
  const json = JSON.stringify(content);
  fs.writeFileSync(path.join(OUT, "content.json"), json);

  // Fill in app name etc.
  const buildId = crypto.createHash("sha1").update(json + fs.readFileSync(path.join(APP, "app.js")) + fs.readFileSync(path.join(APP, "style.css"))).digest("hex").slice(0, 10);
  const fill = (file, map) => {
    const p = path.join(OUT, file);
    let s = fs.readFileSync(p, "utf8");
    for (const [k, v] of Object.entries(map)) s = s.split(k).join(v);
    fs.writeFileSync(p, s);
  };
  const jsonSafe = (s) => JSON.stringify(s).slice(1, -1);
  const htmlSafe = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  fill("manifest.webmanifest", { "__APP_NAME__": jsonSafe(settings.appName), "__TAGLINE__": jsonSafe(settings.tagline) });
  fill("sw.js", { "__BUILD_ID__": buildId });
  fill("index.html", { "Wish Wave": htmlSafe(settings.appName), "Rewind. Wish. Repeat.": htmlSafe(settings.tagline) });
  fill("privacy.html", { "__APP_NAME__": htmlSafe(settings.appName), "__EMAIL__": htmlSafe(settings.email), "__DATE__": new Date().toISOString().slice(0, 10) });

  // Link the website to the Google Play app (only once you have these details)
  if (settings.androidPackage && settings.androidFingerprints.length) {
    fs.mkdirSync(path.join(OUT, ".well-known"), { recursive: true });
    fs.writeFileSync(path.join(OUT, ".well-known", "assetlinks.json"), JSON.stringify([{
      relation: ["delegate_permission/common.handle_all_urls"],
      target: { namespace: "android_app", package_name: settings.androidPackage, sha256_cert_fingerprints: settings.androidFingerprints },
    }], null, 2));
    console.log("✓ Google Play link file created");
  }

  console.log(`\nDone! ${categories.length} categories, ${total} designs.`);
}

main().catch((e) => { console.error(e); process.exit(1); });
