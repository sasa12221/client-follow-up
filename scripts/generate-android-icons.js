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
    for (const name of ["ic_launcher.png", "ic_launcher_round.png"]) {
      await sharp(svg).resize(size, size, { fit: "contain" }).png().toFile(path.join(dir, name));
    }
  }

  // Use the full Khotwa branded PNG launcher icons directly.
  const adaptive = path.join(root, "mipmap-anydpi-v26");
  for (const name of ["ic_launcher.xml", "ic_launcher_round.xml"]) {
    const file = path.join(adaptive, name);
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
  const drawableForeground = path.join(root, "drawable", "ic_launcher_foreground.png");
  if (fs.existsSync(drawableForeground)) fs.unlinkSync(drawableForeground);

  const values = path.join(root, "values");
  fs.mkdirSync(values, { recursive: true });
  fs.writeFileSync(path.join(values, "ic_launcher_background.xml"),
    '<?xml version="1.0" encoding="utf-8"?>\n<resources><color name="ic_launcher_background">#12355B</color></resources>');

  for (const [density, size] of Object.entries(sizes)) {
    for (const name of ["ic_launcher.png", "ic_launcher_round.png"]) {
      const file = path.join(root, "mipmap-" + density, name);
      if (!fs.existsSync(file)) throw new Error("Missing launcher icon: " + file);
      const metadata = await sharp(file).metadata();
      if (metadata.format !== "png" || metadata.width !== size || metadata.height !== size) {
        throw new Error("Invalid launcher icon dimensions or format: " + file);
      }
    }
  }
  console.log("Khotwa launcher icons generated and verified.");
})().catch(err => { console.error(err); process.exit(1); });
