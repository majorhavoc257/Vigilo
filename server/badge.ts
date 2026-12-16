// Shields-style flat SVG badge, no external dependency.
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const textWidth = (s: string) => Math.round([...s].reduce((w, ch) => w + (/[ilj.,:;|!'1 ]/.test(ch) ? 3.6 : /[MWmw@%]/.test(ch) ? 9.5 : 6.8), 0)) + 12;

export const BADGE_COLORS = { up: '#1f9d55', down: '#d4403a', pending: '#c98a00', unknown: '#6a6e76', accent: '#2f6fec' };

export function badge(label: string, value: string, color: string): string {
  const lw = textWidth(label);
  const vw = textWidth(value);
  const w = lw + vw;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="20" role="img" aria-label="${esc(label)}: ${esc(value)}">
<title>${esc(label)}: ${esc(value)}</title>
<clipPath id="r"><rect width="${w}" height="20" rx="4" fill="#fff"/></clipPath>
<g clip-path="url(#r)"><rect width="${lw}" height="20" fill="#3a3d44"/><rect x="${lw}" width="${vw}" height="20" fill="${color}"/></g>
<g fill="#fff" text-anchor="middle" font-family="Segoe UI,Verdana,DejaVu Sans,sans-serif" font-size="11">
<text x="${lw / 2}" y="14">${esc(label)}</text><text x="${lw + vw / 2}" y="14">${esc(value)}</text></g></svg>`;
}
