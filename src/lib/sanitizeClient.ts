import DOMPurify from 'dompurify';

const ALLOWED_IFRAME_HOSTNAMES = new Set([
  'www.youtube.com',
  'youtube.com',
  'www.youtube-nocookie.com',
  'open.spotify.com',
]);

const ALLOWED_TAGS = [
  'h1', 'h2', 'h3', 'h4', 'p', 'br', 'hr',
  'strong', 'b', 'em', 'i', 'u', 's', 'del', 'sub', 'sup', 'mark', 'code', 'pre',
  'ul', 'ol', 'li', 'blockquote',
  'a', 'img', 'figure', 'figcaption',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'div', 'span', 'iframe',
];

const ALLOWED_ATTR = [
  'href', 'name', 'target', 'rel', 'title',
  'src', 'alt', 'width', 'height', 'loading', 'class', 'id',
  'frameborder', 'allow', 'allowfullscreen',
  'colspan', 'rowspan',
  'data-block-type', 'data-gallery', 'data-columns', 'data-spotify',
  'style',
];

const ALLOWED_STYLE_PROPS = new Map<string, RegExp>([
  ['text-align', /^(left|right|center|justify)$/],
  ['border-radius', /^\d+px$/],
]);

let hooksRegistered = false;

function registerHooks() {
  if (hooksRegistered || typeof window === 'undefined') return;
  hooksRegistered = true;

  // Enforce strict iframe host allowlist (https only)
  DOMPurify.addHook('uponSanitizeElement', (node, data) => {
    if (data.tagName !== 'iframe') return;
    const el = node as Element;
    const src = (el.getAttribute('src') || '').trim();
    try {
      const parsed = new URL(src);
      if (parsed.protocol !== 'https:' || !ALLOWED_IFRAME_HOSTNAMES.has(parsed.hostname)) {
        el.remove();
      }
    } catch {
      el.remove();
    }
  });

  // Enforce safe link attributes, lazy image loading, and strict style allowlist
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    const tag = node.nodeName.toLowerCase();

    if (tag === 'a') {
      const href = (node.getAttribute('href') || '').trim();
      const isProtocolRelative = href.startsWith('//');
      const isExternal = href.startsWith('http://') || href.startsWith('https://');
      if (isProtocolRelative) {
        node.removeAttribute('href');
      } else if (isExternal) {
        node.setAttribute('target', '_blank');
        node.setAttribute('rel', 'noopener noreferrer');
      }
    }

    if (tag === 'img') {
      const src = (node.getAttribute('src') || '').trim();
      if (src.startsWith('//') || src.toLowerCase().startsWith('data:')) {
        node.removeAttribute('src');
      }
      node.setAttribute('loading', 'lazy');
    }

    const rawStyle = node.getAttribute('style');
    if (rawStyle) {
      const safeDecls: string[] = [];
      for (const decl of rawStyle.split(';')) {
        const idx = decl.indexOf(':');
        if (idx === -1) continue;
        const prop = decl.slice(0, idx).trim().toLowerCase();
        const val = decl.slice(idx + 1).trim().toLowerCase();
        const matcher = ALLOWED_STYLE_PROPS.get(prop);
        if (matcher && matcher.test(val)) {
          safeDecls.push(`${prop}: ${val}`);
        }
      }
      if (safeDecls.length > 0) {
        node.setAttribute('style', safeDecls.join('; '));
      } else {
        node.removeAttribute('style');
      }
    }
  });
}

/**
 * Browser allowlist HTML sanitizer powered by DOMPurify, aligned with the
 * server-side editorial policy in src/lib/sanitize.ts.
 */
export function sanitizePreviewHtml(dirty: string): string {
  if (!dirty || typeof window === 'undefined') return '';
  registerHooks();

  return DOMPurify.sanitize(dirty, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto):|\/(?!\/))/i,
    ALLOW_DATA_ATTR: false,
    ALLOW_UNKNOWN_PROTOCOLS: false,
    KEEP_CONTENT: true,
    FORCE_BODY: false,
    RETURN_TRUSTED_TYPE: false,
  }) as string;
}
