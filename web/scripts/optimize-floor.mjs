import sharp from "sharp"
import { statSync } from "node:fs"

const src = "public/floor-plan.png"

// Main picture: 1600 px wide WebP
await sharp(src).resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 80 }).toFile("public/floor-plan.webp")

// Tiny blurry placeholder (shows instantly while the big one loads)
await sharp(src).resize({ width: 32 }).webp({ quality: 60 }).toFile("public/floor-plan-tiny.webp")

for (const f of ["floor-plan.png", "floor-plan.webp", "floor-plan-tiny.webp"]) {
  console.log(f, Math.round(statSync("public/" + f).size / 1024), "KB")
}