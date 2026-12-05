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

  const drawable = path.join(root, "drawable");
  fs.mkdirSync(drawable, { recursive: true });
  await sharp(svg).resize(432, 432, { fit: "contain" }).png().toFile(path.join(drawable, "ic_launcher_foreground.png"));

  const adaptive = path.join(root, "mipmap-anydpi-v26");
  fs.mkdirSync(adaptive, { recursive: true });
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@color/ic_launcher_background"/>
  <foreground android:drawable="@drawable/ic_launcher_foreground"/>
</adaptive-icon>`;
  fs.writeFileSync(path.join(adaptive, "ic_launcher.xml"), xml);
  fs.writeFileSync(path.join(adaptive, "ic_launcher_round.xml"), xml);

  const values = path.join(root, "values");
  fs.mkdirSync(values, { recursive: true });
  fs.writeFileSync(path.join(values, "ic_launcher_background.xml"),
    '<?xml version="1.0" encoding="utf-8"?>\\n<resources><color name="ic_launcher_background">#172F50</color></resources>');

  for (const [density] of Object.entries(sizes)) {
    for (const name of ["ic_launcher.png", "ic_launcher_round.png"]) {
      const file = path.join(root, "mipmap-" + density, name);
      if (!fs.existsSync(file) || fs.statSync(file).size < 1000) throw new Error("Invalid launcher icon: " + file);
    }
  }
  console.log("NEXORA launcher icons generated and verified.");
})().catch(err => { console.error(err); process.exit(1); });
