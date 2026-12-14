import sharp from "sharp"
import { statSync } from "node:fs"

for (const name of ["free", "occupied", "reserved"]) {
  await sharp(`assets-src/tables/${name}.png`)
    .resize({ width: 256, withoutEnlargement: true })
    .webp({ quality: 85 })
    .toFile(`public/tables/table-${name}.webp`)
  console.log(name, Math.round(statSync(`public/tables/table-${name}.webp`).size / 1024), "KB")
}