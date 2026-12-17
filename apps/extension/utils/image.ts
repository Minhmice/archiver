import type { SaveOutcome } from './types';
import { errorMessage, fileName, webUrl } from './vault';

export interface ImageSource {
  currentSrc?: string;
  src?: string;
  srcset?: string;
  dataset?: { src?: string };
}

export interface Feedback {
  label: string;
  text: string;
  failed: boolean;
}

function largestCandidate(srcset: string): string | undefined {
  let best: { url: string; weight: number } | undefined;
  for (const entry of srcset.split(/,\s+/)) {
    const match = /^\s*(\S+?)(?:\s+(\d+(?:\.\d+)?)[wx])?\s*,?\s*$/.exec(entry);
    if (!match) continue;
    const weight = match[2] ? Number(match[2]) : 1;
    if (!best || weight > best.weight) best = { url: match[1], weight };
  }
  return best?.url;
}

export function imageSource(image: ImageSource, base: string): string | null {
  return webUrl(image.currentSrc, base) ?? webUrl(image.src, base) ?? webUrl(image.dataset?.src, base)
    ?? (image.srcset ? webUrl(largestCandidate(image.srcset), base) : null);
}

export function pickTarget<T extends ImageSource>(
  images: readonly T[],
  measure: (node: T) => { width: number; height: number },
  base: string,
  minSize = 96,
): { node: T; source: string } | null {
  for (const node of images) {
    const { width, height } = measure(node);
    if (width < minSize || height < minSize) continue;
    const source = imageSource(node, base);
    if (source) return { node, source };
  }
  return null;
}

export function imageName(sourceUrl: string): string {
  const name = fileName(sourceUrl) || new URL(sourceUrl).hostname;
  return name.length > 36 ? `${name.slice(0, 33)}...` : name;
}

export function parseOutcome(raw: unknown): SaveOutcome {
  const data = raw as { ok?: unknown; id?: unknown; status?: unknown; error?: unknown; projectName?: unknown } | null | undefined;
  if (data?.ok === true && typeof data.id === 'string' && (data.status === 'sent' || data.status === 'queued')) {
    return { ok: true, id: data.id, status: data.status, error: typeof data.error === 'string' ? data.error : null, projectName: typeof data.projectName === 'string' ? data.projectName : '' };
  }
  if (data?.ok === false && typeof data.error === 'string') return { ok: false, error: data.error };
  return { ok: false, error: 'Archiver did not respond. Reload this page and try again.' };
}

export function sendFailure(error: unknown): string {
  const message = errorMessage(error);
  if (/context invalidated/i.test(message)) return 'Archiver was updated or reloaded. Reload this page to save images.';
  if (/receiving end does not exist/i.test(message)) return 'Archiver is not running. Reload the extension and try again.';
  return message;
}

export function feedback(outcome: SaveOutcome, name: string): Feedback {
  if (!outcome.ok) return { label: 'Try again', text: `Not saved: ${outcome.error}`, failed: true };
  const destination = outcome.projectName ? ` to ${outcome.projectName}` : '';
  if (outcome.status === 'sent') return { label: 'Sent', text: `Sent ${name}${destination}.`, failed: false };
  return {
    label: 'Queued',
    text: `Queued ${name}${destination}${outcome.error ? ` (${outcome.error})` : ''}. Archiver will retry.`,
    failed: Boolean(outcome.error),
  };
}
