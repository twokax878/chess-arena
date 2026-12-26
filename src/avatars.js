// Генератор SVG-аватаров для ботов (простые плоские портреты).

function hairShape(style, color) {
  switch (style) {
    case 'short':
      return `<path d="M26 44c0-16 10-25 24-25s24 9 24 25c-4-6-10-10-24-10s-20 4-24 10z" fill="${color}"/>`;
    case 'spiky':
      return `<path d="M25 46c-2-12 2-22 10-26l2-8 6 6 7-9 5 9 7-6 1 9c8 5 11 14 9 25-5-7-12-11-25-11s-19 4-22 11z" fill="${color}"/>`;
    case 'bob':
      return `<path d="M22 60c-4-26 8-42 28-42s32 16 28 42c-3-12-6-18-8-22-6 4-16 6-30 4-6 5-10 10-12 18z" fill="${color}"/>`;
    case 'long':
      return `<path d="M20 80c-4-34 4-62 30-62s34 28 30 62H70c2-16 2-28-2-36-8 4-20 4-34-2-4 10-4 22-2 38z" fill="${color}"/>`;
    case 'bun':
      return `<circle cx="50" cy="14" r="9" fill="${color}"/><path d="M25 46c0-17 10-26 25-26s25 9 25 26c-5-7-12-11-25-11s-20 4-25 11z" fill="${color}"/>`;
    case 'bald':
      return `<path d="M25 50c-1-6 0-10 2-12 1 6 2 10 2 14zM75 50c1-6 0-10-2-12-1 6-2 10-2 14z" fill="${color}"/>`;
    case 'side':
      return `<path d="M25 46c0-17 10-26 26-26 12 0 22 6 24 18-10-6-22-8-38-2-6 2-9 5-12 10z" fill="${color}"/>`;
    default:
      return '';
  }
}

export function avatarSvg(a) {
  const {
    bg = '#3d6b5a', skin = '#f1c9a5', hair = '#3b2a1e', hairStyle = 'short',
    glasses = false, beard = null, cap = null, shirt = '#2f4858', mouth = 'smile',
    brows = false, crown = false, headband = null,
  } = a;
  const glassesSvg = glasses
    ? `<g fill="none" stroke="#1d1d1d" stroke-width="2.4"><circle cx="40" cy="50" r="7.5" fill="rgba(255,255,255,.25)"/><circle cx="60" cy="50" r="7.5" fill="rgba(255,255,255,.25)"/><path d="M47.5 50h5M32.5 49l-6-2M67.5 49l6-2"/></g>`
    : '';
  const beardSvg = beard
    ? `<path d="M31 56c2 16 9 24 19 24s17-8 19-24c-4 6-10 8-19 8s-15-2-19-8z" fill="${beard}"/>`
    : '';
  const mouthSvg = {
    smile: `<path d="M43 64c4 4 10 4 14 0" fill="none" stroke="#5a2e22" stroke-width="2.4" stroke-linecap="round"/>`,
    grin: `<path d="M41 62c3 7 15 7 18 0z" fill="#fff" stroke="#5a2e22" stroke-width="2" stroke-linejoin="round"/>`,
    flat: `<path d="M44 65h12" stroke="#5a2e22" stroke-width="2.4" stroke-linecap="round"/>`,
    smirk: `<path d="M44 65c4 1 9 0 13-3" fill="none" stroke="#5a2e22" stroke-width="2.4" stroke-linecap="round"/>`,
  }[mouth];
  const browsSvg = brows
    ? `<path d="M34 41l11 2M66 41l-11 2" stroke="#2a1d14" stroke-width="2.6" stroke-linecap="round"/>`
    : '';
  const capSvg = cap
    ? `<path d="M24 42c0-15 11-24 26-24s26 9 26 24z" fill="${cap}"/><path d="M50 42h34c0 3-2 5-6 5H50z" fill="${cap}" opacity=".85"/>`
    : '';
  const crownSvg = crown
    ? `<path d="M32 26l-2-16 10 8 10-12 10 12 10-8-2 16z" fill="#f2c14e" stroke="#9a6b12" stroke-width="2" stroke-linejoin="round"/><circle cx="50" cy="17" r="2.5" fill="#d8434e"/>`
    : '';
  const headbandSvg = headband
    ? `<path d="M26 38c8-4 16-6 24-6s16 2 24 6v5c-8-4-16-6-24-6s-16 2-24 6z" fill="${headband}"/>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<rect width="100" height="100" rx="22" fill="${bg}"/>
<circle cx="80" cy="18" r="26" fill="rgba(255,255,255,.07)"/>
${hairStyle === 'long' ? hairShape('long', hair) : ''}
<path d="M18 100c2-16 14-24 32-24s30 8 32 24z" fill="${shirt}"/>
<rect x="44" y="66" width="12" height="12" rx="4" fill="${skin}"/>
<ellipse cx="25.5" cy="52" rx="4" ry="6" fill="${skin}"/><ellipse cx="74.5" cy="52" rx="4" ry="6" fill="${skin}"/>
<ellipse cx="50" cy="50" rx="24" ry="27" fill="${skin}"/>
${beardSvg}
${hairStyle !== 'long' ? hairShape(hairStyle, hair) : ''}
${headbandSvg}
${capSvg}
${browsSvg}
<circle cx="40" cy="50" r="2.8" fill="#24170f"/><circle cx="60" cy="50" r="2.8" fill="#24170f"/>
<circle cx="35" cy="59" r="3.5" fill="#e88b7a" opacity=".35"/><circle cx="65" cy="59" r="3.5" fill="#e88b7a" opacity=".35"/>
${glassesSvg}
${mouthSvg}
${crownSvg}
</svg>`;
}

export function trophySvg(tier, won = true) {
  const tiers = {
    bronze: ['#f0b27a', '#a0582a', '#6e3614'],
    silver: ['#f4f6f8', '#a9b2bc', '#5d6670'],
    gold: ['#ffe58a', '#e0a626', '#8a5a08'],
    diamond: ['#d9fbff', '#5fc9e6', '#1f6f8f'],
  };
  const [a, b, s] = won ? tiers[tier] : ['#5a524a', '#3a342e', '#2a2520'];
  const id = `t${tier}${won ? 1 : 0}`;
  const gem = tier === 'diamond' && won
    ? `<path d="M50 24l7 8-7 10-7-10z" fill="#fff" opacity=".9"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
<g stroke="${s}" stroke-width="3" stroke-linejoin="round" fill="url(#${id})">
<path d="M30 18h40v6h12c0 14-6 22-16 24-3 7-8 11-12 13v9h8l4 10H34l4-10h8v-9c-4-2-9-6-12-13-10-2-16-10-16-24h12z"/>
<path d="M30 30h-6c1 6 4 10 8 11M70 30h6c-1 6-4 10-8 11" fill="none"/>
<path d="M28 80h44v8H28z"/>
</g>
${gem}
${won ? `<path d="M38 24c0 10 2 18 6 24" stroke="rgba(255,255,255,.55)" stroke-width="4" fill="none" stroke-linecap="round"/>` : ''}
</svg>`;
}

export function svgUrl(svg) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// Аватар живого игрока: детерминированно из ника.
const avaCache = {};
export function playerAvatarUrl(name = '') {
  if (avaCache[name]) return avaCache[name];
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  const pick = (arr, salt) => arr[((h >>> salt) ^ (h * (salt + 7))) % arr.length >>> 0];
  const svg = avatarSvg({
    bg: pick(['#4f8a6e', '#8a5fb0', '#3f7d9c', '#a0493f', '#2f6f5f', '#b0712f', '#4d4a7a', '#7a6a4f'], 1),
    skin: pick(['#f3cba7', '#e9bf9a', '#d9a77f', '#c68e65', '#f6d3b4'], 3),
    hair: pick(['#2b1d14', '#4a2f1d', '#c8743a', '#1c1510', '#7a3b1e', '#d9d4cc'], 5),
    hairStyle: pick(['short', 'spiky', 'bob', 'side', 'bun', 'long'], 7),
    glasses: (h >>> 9) % 4 === 0,
    shirt: pick(['#2e6ea6', '#e2683c', '#2c3e50', '#9c2f3a', '#c9a44a', '#1f4e5f'], 11),
    mouth: pick(['smile', 'grin', 'smirk'], 13),
  });
  return (avaCache[name] = svgUrl(svg));
}
