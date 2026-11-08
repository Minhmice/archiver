import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { join } from "node:path";
import { once } from "node:events";
import type { IngestMode } from "@archiver/contracts";

export type MediaRecord = { hash: string; path: string; byteSize: number; mode: IngestMode };

export async function putMedia(input: AsyncIterable<Uint8Array>, mode: IngestMode, root: string): Promise<MediaRecord> {
  const tempRoot = join(root, ".tmp");
  await mkdir(tempRoot, { recursive: true });
  const tempPath = join(tempRoot, `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const output = createWriteStream(tempPath, { flags: "wx" });
  const hash = createHash("sha256");
  let byteSize = 0;
  try {
    for await (const chunk of input) { hash.update(chunk); byteSize += chunk.byteLength; if (!output.write(chunk)) await once(output, "drain"); }
    output.end();
    await once(output, "close");
    const digest = hash.digest("hex");
    const relativePath = join(digest.slice(0, 2), digest.slice(2));
    const target = join(root, relativePath);
    await mkdir(join(root, digest.slice(0, 2)), { recursive: true });
    try {
      await rename(tempPath, target);
    } catch (error) {
      if (!(error && typeof error === "object" && "code" in error && error.code === "EEXIST")) throw error;
      await rm(tempPath, { force: true });
    }
    return { hash: digest, path: relativePath, byteSize, mode };
  } catch (error) {
    output.destroy();
    await once(output, "close").catch(() => undefined);
    await rm(tempPath, { force: true });
    throw error;
  }
}

export function openMedia(root: string, relativePath: string) { return createReadStream(join(root, relativePath)); }
