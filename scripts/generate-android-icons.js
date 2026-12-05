const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

(async () => {
  const svg = fs.readFileSync(path.join(__dirname, "../icons/app-icon.svg"));
  const root = path.join(__dirname, "../android/app/src/main/res");
  const sizes = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
  for (const [density, size] of Object.entries(sizes)) {
    const dir = path.join(root, "mipmap-" + density);
    fs.mkdirSync(dir, { recursive: true });
    await sharp(svg).resize(size, size).png().toFile(path.join(dir, "ic_launcher.png"));
    await sharp(svg).resize(size, size).png().toFile(path.join(dir, "ic_launcher_round.png"));
  }
  console.log("NEXORA launcher icons generated.");
})().catch(err => { console.error(err); process.exit(1); });
