/*
Generates WebP thumbnails for images in glitter_images/ into glitter_images/thumbs/.
- Input: .jpg, .jpeg, .png, .webp
- Output: .webp thumbnails ~480px width, quality 70
- Skips if output exists and is newer than input
*/

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const IMAGES_DIR = path.join(__dirname, 'glitter_images');
const THUMBS_DIR = path.join(IMAGES_DIR, 'thumbs');
const MAX_WIDTH = 480;
const QUALITY = 70;

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function isImage(file) {
  const ext = path.extname(file).toLowerCase();
  return ['.jpg', '.jpeg', '.png', '.webp'].includes(ext);
}

async function generateThumb(inputPath, outputPath) {
  try {
    await sharp(inputPath)
      .rotate() // respect EXIF orientation
      .resize({ width: MAX_WIDTH, withoutEnlargement: true })
      .webp({ quality: QUALITY })
      .toFile(outputPath);
    return true;
  } catch (err) {
    console.error('Failed to generate thumb for', inputPath, '-', err.message);
    return false;
  }
}

(async function run() {
  ensureDir(THUMBS_DIR);
  const entries = fs.readdirSync(IMAGES_DIR);
  let processed = 0;
  let skipped = 0;

  for (const file of entries) {
    const inputPath = path.join(IMAGES_DIR, file);
    const stat = fs.statSync(inputPath);
    if (!stat.isFile()) continue;
    if (!isImage(file)) continue;

    const base = path.basename(file, path.extname(file));
    const outputPath = path.join(THUMBS_DIR, base + '.webp');

    // Skip if up-to-date
    if (fs.existsSync(outputPath)) {
      const outStat = fs.statSync(outputPath);
      if (outStat.mtimeMs >= stat.mtimeMs) {
        skipped++;
        continue;
      }
    }

    const ok = await generateThumb(inputPath, outputPath);
    if (ok) {
      processed++;
      console.log('Thumb:', path.relative(__dirname, outputPath));
    }
  }

  console.log(`Done. Processed: ${processed}, Skipped up-to-date: ${skipped}`);
})();
