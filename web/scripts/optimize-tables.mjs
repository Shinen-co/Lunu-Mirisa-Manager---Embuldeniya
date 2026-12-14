import sharp from "sharp"
import { statSync } from "node:fs"

// Same crop box for all three, so the chairs line up and the sizes match
const crop = { left: 216, top: 0, width: 1104, height: 1012 }

for (const name of ["free", "occupied", "reserved"]) {
  await sharp(`assets-src/tables/${name}.png`)
    .extract(crop)
    .resize({ width: 360 })
    .webp({ quality: 85, alphaQuality: 90 })
    .toFile(`public/tables/table-${name}.webp`)
  console.log(name, Math.round(statSync(`public/tables/table-${name}.webp`).size / 1024), "KB")
}