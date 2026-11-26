/**
 * Generates crisp offline SVG garment thumbnail data URLs for demo products.
 * Embedded inline so they work offline, in Firestore, Lightbox, and PDF/Print with zero external network errors.
 */

type GarmentIconKind = 'shirt' | 'pants' | 'jean' | 'workwear' | 'dress' | 'polo' | 'blouse';

function renderGarmentPath(kind: GarmentIconKind, fill: string, stroke: string): string {
  switch (kind) {
    case 'shirt':
    case 'blouse':
      return `
        <path d="M52 30 L74 22 L84 26 L94 22 L116 30 L132 58 L116 68 L108 54 L108 118 L60 118 L60 54 L52 68 L36 58 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/>
        <path d="M74 22 L84 36 L94 22" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linejoin="round"/>
        <line x1="84" y1="36" x2="84" y2="116" stroke="${stroke}" stroke-width="1.8" stroke-dasharray="3 4"/>
        <rect x="90" y="54" width="12" height="14" rx="2" fill="none" stroke="${stroke}" stroke-width="1.6"/>
      `;
    case 'polo':
      return `
        <path d="M50 32 L72 22 L84 28 L96 22 L118 32 L134 52 L118 62 L109 50 L109 118 L59 118 L59 50 L50 62 L34 52 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/>
        <path d="M71 22 L84 34 L97 22" fill="${stroke}" fill-opacity="0.18" stroke="${stroke}" stroke-width="2.2" stroke-linejoin="round"/>
        <line x1="84" y1="34" x2="84" y2="54" stroke="${stroke}" stroke-width="2.4"/>
      `;
    case 'pants':
      return `
        <path d="M58 24 L110 24 L118 122 L92 122 L84 62 L76 122 L50 122 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/>
        <line x1="58" y1="32" x2="110" y2="32" stroke="${stroke}" stroke-width="2"/>
        <line x1="84" y1="24" x2="84" y2="48" stroke="${stroke}" stroke-width="2"/>
        <line x1="68" y1="42" x2="65" y2="114" stroke="${stroke}" stroke-width="1.4" stroke-opacity="0.45"/>
        <line x1="100" y1="42" x2="103" y2="114" stroke="${stroke}" stroke-width="1.4" stroke-opacity="0.45"/>
      `;
    case 'jean':
      return `
        <path d="M56 24 L112 24 L120 122 L92 122 L84 62 L76 122 L48 122 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/>
        <line x1="56" y1="32" x2="112" y2="32" stroke="#f59e0b" stroke-width="2"/>
        <path d="M58 44 Q68 46 72 34" fill="none" stroke="#f59e0b" stroke-width="1.8"/>
        <path d="M110 44 Q100 46 96 34" fill="none" stroke="#f59e0b" stroke-width="1.8"/>
        <line x1="84" y1="24" x2="84" y2="52" stroke="#f59e0b" stroke-width="2"/>
      `;
    case 'workwear':
      return `
        <path d="M48 30 L72 22 L84 30 L96 22 L120 30 L134 62 L116 70 L108 54 L108 118 L60 118 L60 54 L52 70 L34 62 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/>
        <rect x="60" y="76" width="48" height="8" fill="#fde047" stroke="${stroke}" stroke-width="1"/>
        <rect x="64" y="48" width="14" height="14" rx="2" fill="${stroke}" fill-opacity="0.15" stroke="${stroke}" stroke-width="1.5"/>
        <rect x="90" y="48" width="14" height="14" rx="2" fill="${stroke}" fill-opacity="0.15" stroke="${stroke}" stroke-width="1.5"/>
      `;
    case 'dress':
      return `
        <path d="M68 24 L84 36 L100 24 L108 32 L104 60 L124 120 L44 120 L64 60 L60 32 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/>
        <line x1="64" y1="60" x2="104" y2="60" stroke="${stroke}" stroke-width="2"/>
        <path d="M68 24 Q84 42 100 24" fill="none" stroke="${stroke}" stroke-width="2"/>
      `;
  }
}

export function createSampleGarmentThumbnail(
  code: string,
  subtitle: string,
  kind: GarmentIconKind,
  bgHex: string,
  garmentFill: string,
  garmentStroke: string
): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 168 168">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bgHex}"/>
        <stop offset="100%" stop-color="#f8fafc"/>
      </linearGradient>
    </defs>
    <rect width="168" height="168" rx="14" fill="url(#g)"/>
    <rect x="6" y="6" width="156" height="156" rx="10" fill="none" stroke="#e2e8f0" stroke-width="1.5"/>
    ${renderGarmentPath(kind, garmentFill, garmentStroke)}
    <rect x="12" y="130" width="144" height="26" rx="6" fill="#0f172a" fill-opacity="0.88"/>
    <text x="84" y="142" text-anchor="middle" font-family="monospace, sans-serif" font-size="9.5" font-weight="bold" fill="#93c5fd">${code}</text>
    <text x="84" y="152" text-anchor="middle" font-family="sans-serif" font-size="8" font-weight="600" fill="#ffffff">${subtitle}</text>
  </svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
