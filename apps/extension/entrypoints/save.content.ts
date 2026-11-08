import { defineContentScript } from 'wxt/utils/define-content-script';
import type { SaveRequest } from '../utils/types';

const SITES = ['pinterest.', 'behance.', 'dribbble.'];

export default defineContentScript({
  matches: ['*://*.pinterest.com/*', '*://*.pinterest.co.uk/*', '*://*.behance.net/*', '*://*.dribbble.com/*'],
  runAt: 'document_idle',
  main() {
    if (!SITES.some(site => location.hostname.includes(site))) return;
    const host = document.createElement('div');
    host.style.position = 'fixed'; host.style.zIndex = '2147483647'; host.style.inset = 'auto 16px 16px auto';
    const shadow = host.attachShadow({ mode: 'closed' });
    const button = document.createElement('button');
    button.type = 'button'; button.textContent = 'Save'; button.title = 'Save to Design Vault';
    button.style.cssText = 'border:0;border-radius:999px;background:#111827;color:white;cursor:pointer;font:600 14px system-ui;padding:10px 16px;box-shadow:0 4px 14px #0005';
    button.addEventListener('click', () => {
      const image = document.querySelector<HTMLImageElement>('img[src], img[data-src]');
      const sourceUrl = image?.currentSrc || image?.src || image?.dataset.src;
      if (!sourceUrl) { button.textContent = 'No image'; return; }
      button.disabled = true;
      const request: SaveRequest = { type: 'queue-save', sourceUrl, pageUrl: location.href };
      void browser.runtime.sendMessage({ type: 'queue-save', request })
        .then(() => { button.textContent = 'Queued'; })
        .catch(() => { button.textContent = 'Retry'; button.disabled = false; });
    });
    shadow.append(button); document.documentElement.append(host);
  },
});
