import { parentPort } from 'node:worker_threads';
import sharp from 'sharp';

const pixelLimit = 40_000_000;
export type ImageVariantKind = 'display' | 'thumbnail' | 'thumbnail_64' | 'thumbnail_128' | 'thumbnail_320';
export type ImageResult = {
  width: number;
  height: number;
  colors: string[];
  variants: Array<{ kind: ImageVariantKind; data: Uint8Array; width: number; height: number }>;
};
export type ImageRequest = {
  action: 'validate' | 'process';
  bytes?: Uint8Array;
  thumbnail?: Uint8Array;
  required?: ImageVariantKind[];
  known?: { width: number; height: number; colors: string[] };
  preview?: boolean;
  threads: number;
  cacheMB: number;
};
export type ImageReply = { preview: { data: Uint8Array; width: number; height: number } } | { ok: true; result: ImageResult | null } | { ok: false; message: string; status?: number; stack?: string };

class InvalidImage extends Error {
  status = 415;
}

function validateSvg(bytes: Buffer) {
  const source = bytes.toString('utf8');
  if (source.includes('\0')) throw new InvalidImage('SVG chứa nội dung hoạt động hoặc tài nguyên ngoài.');
  const text = source.replace(/&#(?:x([\da-f]+)|(\d+));|&(amp|lt|gt|quot|apos);/gi, (_, hex: string | undefined, decimal: string | undefined, name: string | undefined) => {
    if (hex || decimal) {
      const value = Number.parseInt(hex ?? decimal!, hex ? 16 : 10);
      return value <= 0x10ffff ? String.fromCodePoint(value) : '';
    }
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[name!.toLowerCase()];
  }).replace(/\\(?:([\da-f]{1,6})\s?|(.))/gi, (_, hex: string | undefined, char: string | undefined) => {
    if (!hex) return char ?? '';
    const value = Number.parseInt(hex, 16);
    return value <= 0x10ffff ? String.fromCodePoint(value) : '';
  });
  if (/<!\s*(?:doctype|entity)|<\?xml-stylesheet|<\s*(?:[\w.-]+:)?(?:script|foreignObject|iframe|object|embed|audio|video|animate(?:motion|transform)?|set)\b|\bon\w+\s*=|\bxml:base\s*=|@import/i.test(text)) {
    throw new InvalidImage('SVG chứa nội dung hoạt động hoặc tài nguyên ngoài.');
  }
  const safeReference = (value: string) => /^#[\w.:-]+$/.test(value) || /^data:image\/(?:png|jpeg|webp);base64,[a-z\d+/=\s]+$/i.test(value);
  for (const match of text.matchAll(/\b(?:xlink:)?href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    if (!safeReference((match[1] ?? match[2] ?? match[3]).trim())) throw new InvalidImage('SVG chứa nội dung hoạt động hoặc tài nguyên ngoài.');
  }
  for (const match of text.matchAll(/url\s*\(\s*(['"]?)(.*?)\1\s*\)/gi)) {
    if (!safeReference(match[2].trim())) throw new InvalidImage('SVG chứa nội dung hoạt động hoặc tài nguyên ngoài.');
  }
  if (/@(?:import|namespace|font-face)/i.test(text)) throw new InvalidImage('SVG chứa nội dung hoạt động hoặc tài nguyên ngoài.');
}

async function inspect(bytes: Buffer) {
  const prefix = bytes.toString('utf8', 0, Math.min(bytes.length, 4096)).replace(/^\uFEFF/, '').trimStart();
  const isWideText = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)
    || (bytes[0] === 0 && (bytes[1] === 0x3c || (bytes[1] === 0 && bytes[2] === 0 && bytes[3] === 0x3c)))
    || (bytes[0] === 0x3c && bytes[1] === 0);
  if (prefix.startsWith('<') || isWideText) validateSvg(bytes);
  const metadata = await sharp(bytes, { limitInputPixels: pixelLimit, animated: true }).metadata();
  if (!metadata.width || !metadata.height || !metadata.format || !['jpeg', 'png', 'webp', 'avif', 'heif', 'gif', 'svg'].includes(metadata.format)) {
    throw new InvalidImage('Định dạng ảnh không được hỗ trợ.');
  }
  if (metadata.width * metadata.height > pixelLimit) throw new InvalidImage('Ảnh vượt giới hạn kích thước pixel.');
  if (metadata.format === 'svg' && !prefix.startsWith('<')) validateSvg(bytes);
  return metadata;
}

const dimensions = (size: number) => ({ width: size, height: size, fit: 'inside' as const, withoutEnlargement: true });

async function run(request: ImageRequest): Promise<ImageResult | null> {
  sharp.concurrency(request.threads);
  sharp.cache({ memory: request.cacheMB, files: 0 });
  const bytes = request.bytes && Buffer.from(request.bytes.buffer, request.bytes.byteOffset, request.bytes.byteLength);
  if (request.action === 'validate') {
    if (!bytes) throw new InvalidImage('Định dạng ảnh không được hỗ trợ.');
    try {
      const metadata = await inspect(bytes);
      const animated = (metadata.pages ?? 1) > 1;
      const check = sharp(bytes, { limitInputPixels: pixelLimit, animated }).rotate().resize(dimensions(64));
      await (animated ? check.webp() : check.raw()).toBuffer();
    } catch (error) {
      if (error instanceof InvalidImage) throw error;
      throw new InvalidImage('Định dạng ảnh không được hỗ trợ hoặc dữ liệu ảnh bị hỏng.');
    }
    return null;
  }
  const required = new Set(request.required);
  const known = request.known;
  const metadata = known ? null : await inspect(bytes!);
  const width = known?.width ?? metadata!.width!;
  const height = known?.height ?? metadata!.height!;
  const variants: ImageResult['variants'] = [];
  let thumbnail = request.thumbnail;
  if (required.has('thumbnail')) {
    const output = await sharp(bytes!, { limitInputPixels: pixelLimit }).rotate().resize(dimensions(640)).webp({ quality: 80 }).toUint8Array();
    thumbnail = output.data;
    const preview = { data: output.data, width: output.info.width, height: output.info.height };
    if (request.preview) parentPort!.postMessage({ preview });
    else variants.push({ kind: 'thumbnail', ...preview });
  }
  if (required.has('display')) {
    const animated = (metadata?.pages ?? (await inspect(bytes!)).pages ?? 1) > 1;
    const output = await sharp(bytes!, { limitInputPixels: pixelLimit, animated })
      .rotate().resize(dimensions(1920)).webp({ quality: 82, effort: animated ? 4 : 2 }).toUint8Array();
    variants.push({ kind: 'display', data: output.data, width, height });
  }
  let colors = known?.colors;
  if (colors && !request.required?.some(kind => kind.startsWith('thumbnail_'))) return { width, height, colors, variants };
  // Bound the shared pixel buffer to the 640px preview, never the original.
  const { data, info } = await sharp(thumbnail!, { limitInputPixels: 640 * 640 }).raw().toBuffer({ resolveWithObject: true });
  const pixels = () => sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } });
  for (const size of [64, 128, 320] as const) {
    const kind = `thumbnail_${size}` as const;
    if (!required.has(kind)) continue;
    const output = await pixels().resize(dimensions(size)).webp({ quality: 80 }).toUint8Array();
    variants.push({ kind, data: output.data, width: output.info.width, height: output.info.height });
  }
  if (!colors) {
    const pixel = await pixels().resize(32, 32, { fit: 'inside' }).removeAlpha().toColourspace('srgb').raw().toBuffer();
    const bins = new Map<string, number>();
    for (let i = 0; i + 2 < pixel.length; i += 3) {
      const channel = (value: number) => Math.min(255, Math.round(value / 32) * 32).toString(16).padStart(2, '0');
      const color = `#${channel(pixel[i])}${channel(pixel[i + 1])}${channel(pixel[i + 2])}`;
      bins.set(color, (bins.get(color) ?? 0) + 1);
    }
    colors = [...bins].sort((a, b) => b[1] - a[1]).slice(0, 5).map(entry => entry[0]);
  }
  return { width, height, colors, variants };
}

if (!parentPort) throw new Error('Image worker requires a parent port');
const port = parentPort;
port.on('message', (request: ImageRequest) => {
  void run(request).then(result => {
    const reply: ImageReply = { ok: true, result };
    const transfers = result?.variants.map(variant => variant.data.buffer as ArrayBuffer) ?? [];
    port.postMessage(reply, transfers);
  }, (error: unknown) => {
    const reply: ImageReply = error instanceof Error
      ? { ok: false, message: error.message, stack: error.stack, ...(error instanceof InvalidImage ? { status: error.status } : {}) }
      : { ok: false, message: String(error) };
    port.postMessage(reply);
  });
});
