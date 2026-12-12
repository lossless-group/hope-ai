// The hope.ai mark for browser tabs: the board's sunrise in miniature. A
// gold-to-rose half sun on the horizon, ringed by a few rising dots (gold on
// time, blue catch-ups), on the night-sky navy.

export const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
<defs>
<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f5b83d"/><stop offset="1" stop-color="#e8708a"/></linearGradient>
<radialGradient id="g" cx="32" cy="44" r="30" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#f5b83d" stop-opacity=".45"/><stop offset="1" stop-color="#f5b83d" stop-opacity="0"/></radialGradient>
</defs>
<rect width="64" height="64" rx="14" fill="#0c0f24"/>
<circle cx="32" cy="44" r="30" fill="url(#g)"/>
<path d="M13 44a19 19 0 0 1 38 0z" fill="url(#s)"/>
<g>
<circle cx="8.5" cy="35.5" r="3.4" fill="#f5b83d"/>
<circle cx="17.7" cy="23.5" r="3.4" fill="#6cb6e6"/>
<circle cx="32" cy="18.5" r="3.4" fill="#f5b83d"/>
<circle cx="46.3" cy="23.5" r="3.4" fill="#6cb6e6"/>
<circle cx="55.5" cy="35.5" r="3.4" fill="#f5b83d"/>
</g>
<rect x="6" y="43" width="52" height="3.4" rx="1.7" fill="#fffaf2"/>
</svg>`;

export const ICON_LINKS = `<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">`;

export function faviconResponse(): Response {
  return new Response(FAVICON_SVG, { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" } });
}
