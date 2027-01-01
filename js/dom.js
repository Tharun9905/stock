/**
 * Safe DOM helpers and SVG icon factory.
 * Avoids innerHTML, outerHTML, insertAdjacentHTML, and document.write completely
 * to prevent DOM-based XSS and keep CSP strict.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

export const ICON_PATHS = Object.freeze({
  calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2Zm2-3v5m10-5v5M3 10h18m-13 4h.2m3.8 0h.2m3.8 0h.2M8 17h.2m3.8 0h.2',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  note: 'M7 3h12q2 0 2 2v14q0 2-2 2H7a2 2 0 01-2-2V5a2 2 0 012-2ZM3 7h4M3 12h4M3 17h4M11 8h6m-6 4h4',
  bookmark: 'M6 3h12q1 0 1 1v17l-7-4-7 4V4q0-1 1-1Z',
  search: 'M18 10.5a7.5 7.5 0 11-15 0 7.5 7.5 0 0115 0ZM16 16l5 5',
  down: 'm6 9 6 6 6-6',
  left: 'm15 18-6-6 6-6',
  right: 'm9 18 6-6-6-6',
  clock: 'M22 12a10 10 0 11-20 0 10 10 0 0120 0ZM12 6v6l4 2',
  check: 'm5 12 4 4 10-10',
  checked: 'M22 12a10 10 0 11-20 0 10 10 0 0120 0ZM8 12l3 3 5-6',
  write: 'M12 4H5q-2 0-2 2v13q0 2 2 2h13q2 0 2-2v-7M10 14l.6-3L19 2.6a1.5 1.5 0 012.4 2.4L13 13.4Z',
  clapper: 'M3 10h18v9q0 2-2 2H5q-2 0-2-2ZM3 10 2 6q0-1 1-1l15-3q2-.5 2 1l1 3ZM7 5l3 3m3-5 3 3m-6 8 4 1.6-4 1.8Z',
  video: 'M3 7q0-2 2-2h10q2 0 2 2v10q0 2-2 2H5q-2-2-2-2ZM17 10l5-3v10l-5-3',
  bulb: 'M9 17c0-4-4-4-4-9a7 7 0 0114 0c0 5-4 5-4 9Zm1 3h4m-3 2h2M9 8a3 3 0 013-3',
  terms: 'M4 5a2 2 0 012-2h14v18H6a2 2 0 01-2-2ZM4 19a2 2 0 012-2h14M9 8h6m-6 4h4',
  math: 'M4 4q0-2 2-2h12q2 0 2 2v16q0 2-2 2H6q-2 0-2-2ZM8 7h8M8 12h.1m3.9 0h.1m3.9 0h.1M8 16h.1m3.9 0h.1m3.9 0h.1',
  quiz: 'M22 12a10 10 0 11-20 0 10 10 0 0120 0ZM9 9a3 3 0 116 0c0 2-3 2-3 5m0 3h.01',
  cup: 'M3 8h14v6a6 6 0 01-6 6H9a6 6 0 01-6-6Zm14 1h2a3 3 0 010 6h-2M6 2v2m4-2v2m4-2v2',
  x: 'M6 6l12 12M6 18 18 6',
  copy: 'M10 9h9q2 0 2 2v8q0 2-2 2h-9q-2 0-2-2v-8q0-2 2-2ZM15 5q0-2-2-2H5q-2 0-2 2v9q0 2 2 2',
  redo: 'M3 5v6h6M4 10a8.5 8.5 0 11.7 6',
  quote: 'M10 5C5 5 3 8 3 13v5h7v-7H7q0-3 3-3ZM21 5c-5 0-7 3-7 8v5h7v-7h-3q0-3 3-3Z',
  layers: 'm12 3 10 5-10 5L2 8ZM2 12l10 5 10-5M2 16l10 5 10-5',
  chart: 'M3 3v18h18M8 16v-5m5 5V5m5 11V8',
  trending: 'm2 17 7-7 4 4 8-9m-7 0h7v7',
  bank: 'm2 9 10-6 10 6ZM5 11v7m5-7v7m4-7v7m5-7v7M2 21h20',
  shield: 'M12 2 3 6c0 9 2 12 9 16 7-4 9-7 9-16ZM8 12l3 3 5-6',
  wallet: 'M20 8h-3V3L4 6q-1 0-1 2v10q0 2 2 2h15V8H4m16 4h-4a2 2 0 000 4h4',
  pie: 'M10 3a9 9 0 109.7 11H10Zm4-1v8h8q-1-7-8-8Z',
  rupee: 'M6 4h12M6 9h12M8 4c8 0 8 10 0 10H6l8 7',
  list: 'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',
  share: 'M18 8a3 3 0 100-6 3 3 0 000 6ZM6 15a3 3 0 100-6 3 3 0 000 6ZM18 22a3 3 0 100-6 3 3 0 000 6ZM8.6 13.5l6.8 4M15.4 6.5l-6.8 4',
  download: 'M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2',
  upload: 'M12 15V3m0 0l-4 4m4-4l4 4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2',
  sun: 'M12 4V2m0 20v-2M4.9 4.9 3.5 3.5m17 17-1.4-1.4M2 12h2m16 0h2M4.9 19.1l-1.4 1.4m17-17-1.4 1.4M16 12a4 4 0 11-8 0 4 4 0 018 0Z',
  moon: 'M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8Z',
  sparkle: 'm12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9ZM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8Z',
  shuffle: 'M16 3h5v5M4 20 21 3m0 13v5h-5m-1-6 6 6M4 4l5 5',
  external: 'M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6m4-3h6v6m-11 5L21 3',
  trash: 'M3 6h18M8 6V4h8v2m-1 0v14a2 2 0 01-2 2H9a2 2 0 01-2-2V6',
  keyboard: 'M3 6h18a2 2 0 012 2v8a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2Zm3 4h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M6 14h12',
  trophy: 'M6 9H4a2 2 0 01-2-2V5h4m12 4h2a2 2 0 002-2V5h-4M6 4h12v5a6 6 0 01-12 0ZM12 15v5m-4 0h8',
  info: 'M22 12a10 10 0 11-20 0 10 10 0 0120 0ZM12 16v-4m0-4h.01',
  user: 'M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2M12 11a4 4 0 100-8 4 4 0 000 8Z',
  cloud: 'M18 10h-1.26A8 8 0 109 20h9a5 5 0 000-10Z',
  logout: 'M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4m7 14 5-5-5-5m5 5H9',
  globe: 'M12 2a10 10 0 100 20 10 10 0 000-20ZM2 12h20M12 2a15.3 15.3 0 014 10 15.3 15.3 0 01-4 10 15.3 15.3 0 01-4-10 15.3 15.3 0 014-10Z',
});

export function qs(sel, root = document) {
  return root.querySelector(sel);
}

export function qsa(sel, root = document) {
  return Array.from(root.querySelectorAll(sel));
}

/**
 * Append mixed child types (Node, string, number, arrays, false/null/undefined) safely.
 */
function appendChildren(parent, children) {
  for (const child of children) {
    if (child == null || child === false) continue;
    if (Array.isArray(child)) {
      appendChildren(parent, child);
    } else if (child instanceof Node) {
      parent.appendChild(child);
    } else {
      parent.appendChild(document.createTextNode(String(child)));
    }
  }
}

/**
 * Safe element builder using document.createElement + setAttribute.
 */
export function h(tag, attrs = null, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value == null || value === false) continue;
      if (key === 'className' || key === 'class') {
        el.setAttribute('class', String(value));
      } else if (key === 'dataset' && typeof value === 'object') {
        for (const [dk, dv] of Object.entries(value)) {
          if (dv != null && dv !== false) el.dataset[dk] = String(dv);
        }
      } else if (key === 'checked' || key === 'disabled' || key === 'hidden' || key === 'open' || key === 'required' || key === 'readOnly' || key === 'selected') {
        el[key] = Boolean(value);
      } else if (key === 'value') {
        el.value = String(value);
      } else if (key === 'text') {
        el.textContent = String(value);
      } else if (value === true) {
        el.setAttribute(key, '');
      } else {
        el.setAttribute(key, String(value));
      }
    }
  }
  appendChildren(el, children);
  return el;
}

function svgEl(tag, attrs = null, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v != null && v !== false) el.setAttribute(k, String(v));
    }
  }
  for (const c of children) {
    if (c instanceof Node) el.appendChild(c);
  }
  return el;
}

export function icon(name, size = 20, filled = false) {
  const d = ICON_PATHS[name] || ICON_PATHS.info;
  return svgEl(
    'svg',
    {
      class: 'icon',
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: filled ? 'currentColor' : 'none',
      stroke: 'currentColor',
      'stroke-width': 1.9,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    svgEl('path', { d })
  );
}

export function googleLogoIcon(size = 18) {
  return svgEl(
    'svg',
    { class: 'icon', width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true' },
    svgEl('path', {
      fill: '#4285F4',
      d: 'M23.5 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.46a5.52 5.52 0 01-2.4 3.62v3h3.88c2.27-2.09 3.56-5.17 3.56-8.83Z',
    }),
    svgEl('path', {
      fill: '#34A853',
      d: 'M12 24c3.24 0 5.95-1.07 7.94-2.9l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.1A12 12 0 0012 24Z',
    }),
    svgEl('path', {
      fill: '#FBBC05',
      d: 'M5.29 14.3a7.2 7.2 0 010-4.6V6.6H1.28a12 12 0 000 10.8l4.01-3.1Z',
    }),
    svgEl('path', {
      fill: '#EA4335',
      d: 'M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 001.28 6.6l4.01 3.1C6.23 6.86 8.88 4.75 12 4.75Z',
    })
  );
}

export function flameIcon(size = 19) {
  return svgEl(
    'svg',
    {
      class: 'icon flameIcon',
      width: size,
      height: Math.round((size * 26) / 24),
      viewBox: '0 0 24 26',
      'aria-hidden': 'true',
    },
    svgEl('path', {
      d: 'M11 1C14 8 4 10 6 15c-2-1-2-4-2-4-6 14 12 19 17 8 2-5-1-10-3-11 1 4-2 5-2 5 2-6-2-10-5-12Z',
      fill: '#FF832D',
    }),
    svgEl('path', {
      d: 'M12 12c1 4-4 5-4 8 0 5 8 5 8 0 0-3-2-5-4-8Z',
      fill: '#FFD15D',
    })
  );
}

/**
 * Circular SVG progress ring using presentation attributes (CSP style-src 'self' safe).
 */
export function progressRing(percent, size = 38, stroke = 3.2) {
  const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - clamped / 100);
  const c = size / 2;
  return svgEl(
    'svg',
    {
      class: 'ringSvg',
      width: size,
      height: size,
      viewBox: `0 0 ${size} ${size}`,
      'aria-hidden': 'true',
    },
    svgEl('circle', {
      class: 'ringTrack',
      cx: c,
      cy: c,
      r: r.toFixed(2),
      fill: 'none',
      'stroke-width': stroke,
    }),
    svgEl('circle', {
      class: 'ringFill',
      cx: c,
      cy: c,
      r: r.toFixed(2),
      fill: 'none',
      'stroke-width': stroke,
      'stroke-linecap': 'round',
      'stroke-dasharray': circ.toFixed(2),
      'stroke-dashoffset': offset.toFixed(2),
      transform: `rotate(-90 ${c} ${c})`,
    })
  );
}

/**
 * Converts simple **bold** markup into safe DocumentFragment of text & <strong> nodes.
 */
export function richText(str) {
  const frag = document.createDocumentFragment();
  const input = String(str ?? '');
  const re = /\*\*(.+?)\*\*/g;
  let last = 0;
  let match;
  while ((match = re.exec(input)) !== null) {
    if (match.index > last) {
      frag.appendChild(document.createTextNode(input.slice(last, match.index)));
    }
    frag.appendChild(h('strong', null, match[1]));
    last = re.lastIndex;
  }
  if (last < input.length) {
    frag.appendChild(document.createTextNode(input.slice(last)));
  }
  return frag;
}

/**
 * Strictly validates external reference URLs against an HTTPS allow-list.
 */
export function safeExternalUrl(raw) {
  try {
    const parsed = new URL(String(raw));
    return parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

export function hydrateIcons(root = document) {
  qsa('[data-icon]', root).forEach((el) => {
    const name = el.dataset.icon;
    const size = Number(el.dataset.size) || 20;
    const svg = icon(name, size, false);
    el.replaceWith(svg);
  });
}

export function actionBtn(act, label, { ico = '', cls = 'secondary', size = 18, extra = null, filled = false } = {}) {
  const attrs = Object.assign({ type: 'button', class: cls, dataset: { act } }, extra || {});
  if (extra && extra.dataset) {
    attrs.dataset = Object.assign({ act }, extra.dataset);
  }
  return h('button', attrs, ico ? icon(ico, size, filled) : null, label ? h('span', null, label) : null);
}

export function twoDigit(n) {
  return String(n).padStart(2, '0');
}
