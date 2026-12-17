import { defineContentScript } from 'wxt/utils/define-content-script';
import { feedback, imageName, parseOutcome, pickTarget, sendFailure } from '../utils/image';
import type { ExtensionMessage, SaveRequest } from '../utils/types';

const SITES = ['pinterest.', 'behance.', 'dribbble.'];
const MIN_IMAGE_PX = 96;

const STYLE = `
:host { all: initial; }
.frame { position: fixed; display: none; border: 2px solid #0052ff; border-radius: 8px; pointer-events: none; box-sizing: border-box; }
.save { position: fixed; display: none; align-items: center; height: 36px; padding: 0 16px; border: 0; border-radius: 999px; background: #0052ff; color: #fff; font: inherit; cursor: pointer; pointer-events: auto; box-shadow: 0 4px 12px rgba(10, 11, 13, 0.18); transition: background-color 120ms cubic-bezier(0.16, 1, 0.3, 1); }
.save:hover { background: #003ecc; }
.save:active { background: #003ecc; transform: scale(0.97); }
.save:focus-visible { outline: 2px solid #fff; outline-offset: 2px; box-shadow: 0 0 0 4px #0052ff; }
.status { position: fixed; right: 16px; bottom: 16px; display: none; max-width: min(360px, calc(100vw - 32px)); padding: 12px 16px; border-radius: 16px; background: #0a0b0d; color: #fff; font-weight: 500; line-height: 1.35; overflow-wrap: anywhere; pointer-events: none; }
.status[data-failed="true"] { background: #fff; color: #cf202f; box-shadow: 0 12px 32px rgba(10, 11, 13, 0.16); }
@media (prefers-reduced-motion: reduce) { .save { transition: none; } .save:active { transform: none; } }
`;

export default defineContentScript({
  matches: ['*://*.pinterest.com/*', '*://*.pinterest.co.uk/*', '*://*.behance.net/*', '*://*.dribbble.com/*'],
  runAt: 'document_idle',
  main() {
    if (!SITES.some(site => location.hostname.includes(site))) return;

    const host = document.createElement('div');
    host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;font:600 13px/1 Inter,-apple-system,"Segoe UI",system-ui,sans-serif';
    const shadow = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = STYLE;
    const frame = document.createElement('div');
    frame.className = 'frame';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'save';
    button.textContent = 'Save';
    const status = document.createElement('div');
    status.className = 'status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    shadow.append(style, frame, button, status);
    document.documentElement.append(host);

    const inflight = new Set<string>();
    let target: { node: HTMLImageElement; source: string } | null = null;
    let statusTimer = 0;
    let frameRequest = 0;

    function hide(): void {
      target = null;
      frame.style.display = 'none';
      button.style.display = 'none';
    }

    function place(): void {
      frameRequest = 0;
      if (!target) return;
      const rect = target.node.getBoundingClientRect();
      const visible = target.node.isConnected && rect.width >= MIN_IMAGE_PX && rect.height >= MIN_IMAGE_PX
        && rect.bottom > 0 && rect.right > 0 && rect.top < innerHeight && rect.left < innerWidth;
      if (!visible) return hide();
      frame.style.cssText = `display:block;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px`;
      button.style.display = 'inline-flex';
      const left = Math.min(Math.max(rect.right - button.offsetWidth - 8, 8), innerWidth - button.offsetWidth - 8);
      const top = Math.min(Math.max(rect.top + 8, 8), innerHeight - button.offsetHeight - 8);
      button.style.left = `${left}px`;
      button.style.top = `${top}px`;
    }

    function schedule(): void {
      frameRequest ||= requestAnimationFrame(place);
    }

    function show(message: string, failed: boolean): void {
      status.textContent = message;
      status.dataset.failed = String(failed);
      status.style.display = 'block';
      clearTimeout(statusTimer);
      statusTimer = window.setTimeout(() => { status.style.display = 'none'; }, failed ? 9000 : 4000);
    }

    document.addEventListener('pointermove', event => {
      if (event.target === host) return;
      const images = document.elementsFromPoint(event.clientX, event.clientY).filter((node): node is HTMLImageElement => node instanceof HTMLImageElement);
      const next = pickTarget(images, node => node.getBoundingClientRect(), location.href, MIN_IMAGE_PX);
      if (!next) return hide();
      if (target?.node !== next.node) {
        target = next;
        button.setAttribute('aria-label', `Save ${imageName(next.source)} to Archiver`);
        button.title = `Save ${imageName(next.source)} to Archiver`;
      }
      schedule();
    }, { passive: true });
    document.documentElement.addEventListener('mouseleave', hide);
    addEventListener('scroll', schedule, { capture: true, passive: true });
    addEventListener('resize', schedule);

    button.addEventListener('click', event => {
      if (!event.isTrusted || !target) return;
      const { source } = target;
      const name = imageName(source);
      if (inflight.has(source)) return show(`Still sending ${name}.`, false);
      inflight.add(source);
      show(`Sending ${name}...`, false);
      const request: SaveRequest = { type: 'queue-save', sourceUrl: source, pageUrl: location.href };
      const message: ExtensionMessage = { type: 'queue-save', request };
      void browser.runtime.sendMessage(message)
        .then(raw => {
          const result = feedback(parseOutcome(raw), name);
          show(result.text, result.failed);
        })
        .catch((error: unknown) => show(`Not saved: ${sendFailure(error)}`, true))
        .finally(() => inflight.delete(source));
    });
  },
});
