import sharp from "sharp";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

export type VariantRecord = { variant: "original" | "optimized" | "thumbnail"; path: string; byteSize: number; width: number; height: number };

export async function createVariants(inputPath: string, outputRoot: string, hash: string): Promise<VariantRecord[]> {
  const dir = join(outputRoot, hash.slice(0, 2));
  await mkdir(dir, { recursive: true });
  const metadata = await sharp(inputPath).metadata();
  const base = join(dir, hash.slice(2));
  const results: VariantRecord[] = [];
  const optimizedPath = `${base}.webp`;
  const thumbPath = `${base}.thumb.webp`;
  await sharp(inputPath).webp({ quality: 82 }).toFile(optimizedPath);
  await sharp(inputPath).resize({ width: 320, withoutEnlargement: true }).webp({ quality: 72 }).toFile(thumbPath);
  results.push({ variant: "optimized", path: optimizedPath, byteSize: 0, width: metadata.width ?? 0, height: metadata.height ?? 0 });
  results.push({ variant: "thumbnail", path: thumbPath, byteSize: 0, width: Math.min(metadata.width ?? 320, 320), height: Math.min(metadata.height ?? 320, 320) });
  return results;
}
