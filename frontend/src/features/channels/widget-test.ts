// The page an owner tries a widget on: a small document of its own that holds a website and the real embed code.
import {widgetSnippet} from './embed';

export const WEBSITE_ERROR = 'Enter a website address that starts with https://.';

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/** The address to show behind the widget, or null. A browser blocks HTTP inside an HTTPS page, except on this computer. */
export function testWebsite(value: string): string | null {
  const text = value.trim();
  const host = text.split(/[/:?#]/, 1)[0]!.toLowerCase();
  const address = /^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `${LOCAL_HOSTS.includes(host) ? 'http' : 'https'}://${text}`;
  if (!text || /[\s\\]/.test(text) || !URL.canParse(address)) return null;
  const url = new URL(address);
  if (url.username || url.password) return null;
  const local = LOCAL_HOSTS.includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
  return local || url.hostname.includes('.') ? url.href : null;
}

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** The website may run and open its own tabs, but it cannot navigate AskBase or read its address. */
export function testDocument(channelId: string, website: string | null, origin = window.location.origin): string {
  const frame = website
    ? `<iframe title="Website" src="${escape(website)}" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"></iframe>`
    : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Widget test</title>`
    + `<style>html,body{margin:0;height:100%;background:#fff}body>iframe{display:block;width:100%;height:100%;border:0}</style></head>`
    + `<body>${frame}${widgetSnippet(encodeURIComponent(channelId), origin)}</body></html>`;
}
