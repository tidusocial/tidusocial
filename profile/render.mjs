import { readFile, writeFile, mkdir, readdir, unlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../', import.meta.url));
const config = JSON.parse(await readFile(resolve(root, 'profile/config.json'), 'utf8'));
const output = resolve(root, 'profile/cards');
await mkdir(output, { recursive: true });
let data;
try {
  data = JSON.parse(await readFile(resolve(root, 'profile/data/github.json'), 'utf8'));
  if (data.username?.toLowerCase() !== config.username.toLowerCase()) data = null;
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const iso = date => date.toISOString().slice(0, 10);
const dateAt = (date, offset) => new Date(Date.parse(date + 'T00:00:00Z') + offset * 86400000);
const today = iso(new Date());
function sampleData() {
  const days = Array.from({ length: 365 }, (_, i) => {
    const date = iso(dateAt(today, i - 364));
    const seed = createHash('sha256').update(date + ':sample').digest()[0];
    const count = (i >= 270 && i <= 288) || i >= 358 ? 2 + seed % 7 : seed < 115 ? 0 : 1 + seed % 9;
    return { date, contributionCount: count, contributionLevel: ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'][Math.min(4, Math.ceil(count / 2))] };
  });
  return {
    source: 'sample', username: config.username, from: days[0].date, to: today, days,
    totalContributions: days.reduce((n, d) => n + d.contributionCount, 0),
    stats: { commits: 840, prs: 62, issues: 38, stars: 120, repos: 16, followers: 24 },
    languages: [
      { name: 'TypeScript', bytes: 46 }, { name: 'Python', bytes: 27 },
      { name: 'JavaScript', bytes: 16 }, { name: 'CSS', bytes: 8 }, { name: 'Other', bytes: 3 }
    ]
  };
}
data ??= sampleData();
const sample = data.source === 'sample';
const iconMap = new Map(Object.values(simpleIcons).filter(v => v?.title && v?.path)
  .map(v => [v.title.toLowerCase().replace(/[^a-z0-9]/g, ''), v.path]));
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'
}[c]));
const clean = value => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').normalize('NFC');
const hash = value => createHash('sha256').update(value).digest('hex');
const fmt = value => Number(value ?? 0).toLocaleString('en-US');
const nfmt = value => String(Math.round(value * 100) / 100);
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
function brandColor(theme, position) {
  const stops = theme === 'dark' ? config.brand.goldLight : config.brand.gold;
  const t = clamp(position, 0, 1) * (stops.length - 1);
  const index = Math.min(Math.floor(t), stops.length - 2), mix = t - index;
  const channels = hex => hex.slice(1).match(/../g).map(v => parseInt(v, 16));
  const a = channels(stops[index]), b = channels(stops[index + 1]);
  // Darken the site's gold on white to keep the pixel lettering legible.
  const shade = theme === 'light' ? .60 : 1;
  return '#' + a.map((v, i) => Math.round((v + (b[i] - v) * mix) * shade).toString(16).padStart(2, '0')).join('');
}
const iconFallback = {
  email: '<path d="M3 5h18v14H3z M3 6l9 7 9-7"/>',
  website: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18 M12 3c-5 5-5 13 0 18 M12 3c5 5 5 13 0 18"/>',
  linkedin: '<path d="M4 9v11 M4 4v2 M9 20V9h4v2c1-3 7-3 7 3v6 M13 20v-6"/>',
  sql: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 4 16 4 16 0V5 M4 12c0 4 16 4 16 0"/>',
  java: '<path d="M4 12h13v3a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z M17 13h2a2 2 0 0 1 0 4h-2 M2 22h18 M9 9c-3-3 4-4 1-7 M13 9c-2-2 3-3 2-5"/>',
  default: '<path d="M3 5h18v14H3z M7 9l3 3-3 3 M12 15h5"/>'
};
function icon(name, x, y, size, color) {
  const key = clean(name).toLowerCase().replace(/[^a-z0-9]/g, '');
  const path = iconMap.get(key);
  const inner = path
    ? '<path fill="' + color + '" d="' + path + '"/>'
    : '<g fill="none" stroke="' + color + '" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + (iconFallback[key] ?? iconFallback.default) + '</g>';
  return '<g transform="translate(' + x + ' ' + y + ') scale(' + size / 24 + ')">' + inner + '</g>';
}

// JetBrains Mono is distributed as Unicode subsets. Embed only the subsets and
// characters actually used by this card.
const fontCss = await readFile(require.resolve('@fontsource/jetbrains-mono/400.css'), 'utf8');
const fontSources = [];
for (const name of ['latin', 'vietnamese', 'latin-ext', 'greek', 'cyrillic', 'cyrillic-ext']) {
  const block = fontCss.split('}').find(part => part.includes('jetbrains-mono-' + name + '-400-normal.woff2'));
  const range = block?.match(/unicode-range:\s*([^;]+)/)?.[1];
  if (!range) continue;
  const ranges = range.split(',').map(item => {
    const [a, b] = item.trim().replace(/^U\+/i, '').split('-');
    return [parseInt(a, 16), parseInt(b ?? a, 16)];
  });
  const buffer = await readFile(require.resolve('@fontsource/jetbrains-mono/files/jetbrains-mono-' + name + '-400-normal.woff2'));
  fontSources.push({ ranges, buffer });
}
const fontCache = new Map();
async function fontStyle(text) {
  const chars = [...new Set([...text])].sort().join('');
  if (fontCache.has(chars)) return fontCache.get(chars);
  const remaining = new Set([...chars]);
  let css = '';
  for (const source of fontSources) {
    const selected = [...remaining].filter(c => source.ranges.some(([a, b]) => c.codePointAt(0) >= a && c.codePointAt(0) <= b));
    if (!selected.length) continue;
    selected.forEach(c => remaining.delete(c));
    const subset = await subsetFont(source.buffer, selected.join(''), { targetFormat: 'woff2', noHinting: true });
    const range = selected.map(c => 'U+' + c.codePointAt(0).toString(16)).join(',');
    css += '@font-face{font-family:JetBrainsMono;src:url(data:font/woff2;base64,' + subset.toString('base64') + ') format("woff2");font-style:normal;font-weight:400;unicode-range:' + range + '}\n';
  }
  fontCache.set(chars, css);
  return css;
}

const motion = `
  text{font-family:JetBrainsMono,monospace}
  .pop,.flip,.drop,.reveal,.trace,.sweep,.fillbar,.streak{animation-duration:12s;animation-iteration-count:infinite;animation-timing-function:linear;animation-delay:var(--d,0s);animation-fill-mode:both}
  .pop{transform-box:fill-box;transform-origin:center;animation-name:pop}
  .flip{transform-box:fill-box;transform-origin:center;animation-name:flip}
  .drop{animation-name:drop}
  .reveal{animation-name:reveal}
  .trace{stroke-dasharray:1;stroke-dashoffset:0;animation-name:trace}
  .sweep{animation-name:sweep;opacity:0}
  .fillbar{animation-name:reveal}
  .streak{animation-name:streak;transform-box:fill-box;transform-origin:center}
  @keyframes pop{0%{opacity:0;transform:scale(0)}4%{opacity:1;transform:scale(1.15)}6%,88%{opacity:1;transform:scale(1)}93%,100%{opacity:0;transform:scale(0)}}
  @keyframes flip{0%{opacity:0;transform:scaleY(0)}6%,88%{opacity:1;transform:scaleY(1)}93%,100%{opacity:0;transform:scaleY(0)}}
  @keyframes drop{0%{opacity:0;transform:translateY(-60px)}5%{opacity:1;transform:translateY(3px)}7%,88%{opacity:1;transform:translateY(0)}93%,100%{opacity:0;transform:translateY(0)}}
  @keyframes reveal{0%{opacity:0}5%,88%{opacity:1}93%,100%{opacity:0}}
  @keyframes trace{0%{stroke-dashoffset:1}20%,88%{stroke-dashoffset:0}93%,100%{stroke-dashoffset:1}}
  @keyframes sweep{0%,18%{opacity:0}22%{opacity:.65}32%,100%{opacity:0}}
  @keyframes streak{0%{opacity:0;transform:scale(0)}3%{opacity:1;transform:scale(1.5)}6%,70%{opacity:1;transform:scale(1)}76%,100%{opacity:0;transform:scale(1)}}
  @media(prefers-reduced-motion:reduce){.content,.pop,.flip,.drop,.reveal,.trace,.sweep,.fillbar,.streak{animation:none!important;transform:none!important;opacity:1!important;stroke-dashoffset:0!important}.sweep{opacity:0!important}}
`;
const noiseMotion = `
  .noise{opacity:0;animation:noiseCycle 13s linear infinite both}
  @keyframes noiseCycle{0%,14%{opacity:1}26%,92%{opacity:0}100%{opacity:1}}
  .nameSweep{animation:nameSweep 13s linear infinite;opacity:0}
  @keyframes nameSweep{0%,38%{transform:translateX(0);opacity:1}58%{transform:translateX(900px);opacity:1}59%,100%{opacity:0}}
  @media(prefers-reduced-motion:reduce){.noise,.nameSweep{animation:none!important;opacity:0!important}}
`;
const delay = seconds => ' style="--d:' + nfmt(seconds) + 's"';
class Card {
  constructor(w, h, theme, title, duration = 12) {
    this.w = w; this.h = h; this.p = config.colors[theme]; this.title = title; this.duration = duration; this.parts = []; this.chars = '';
  }
  add(s) { this.parts.push(s); }
  rect(x, y, w, h, fill, radius = 0, cls = '', d = 0, extra = '') {
    this.add('<rect x="' + nfmt(x) + '" y="' + nfmt(y) + '" width="' + nfmt(w) + '" height="' + nfmt(h) + '" rx="' + radius + '" fill="' + fill + '"' + (cls ? ' class="' + cls + '"' + delay(d) : '') + ' ' + extra + '/>');
  }
  text(x, y, value, size = 18, color = this.p.text, cls = '', d = 0, anchor = 'start', weight = 400) {
    const s = clean(value); this.chars += s;
    this.add('<text x="' + nfmt(x) + '" y="' + nfmt(y) + '" font-size="' + size + '" font-weight="' + weight + '" fill="' + color + '" text-anchor="' + anchor + '"' + (cls ? ' class="' + cls + '"' + delay(d) : '') + '>' + escape(s) + '</text>');
  }
  wrap(x, y, value, width, size, lineHeight, maxLines = 2, color = this.p.text, anchor = 'start', weight = 400, cls = '') {
    const words = clean(value).split(/\s+/); const limit = Math.max(4, Math.floor(width / (size * .61)));
    let lines = [], line = '';
    for (const word of words) {
      if (line && (line + ' ' + word).length > limit) { lines.push(line); line = ''; }
      line = line ? line + ' ' + word : word;
    }
    if (line) lines.push(line);
    if (lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      lines[maxLines - 1] = lines[maxLines - 1].slice(0, limit - 3) + '...';
    }
    lines.forEach((l, i) => this.text(x, y + i * lineHeight, l.length > limit ? l.slice(0, limit - 3) + '...' : l, size, color, cls, i * .18, anchor, weight));
  }
  frame() {
    const p = this.p;
    this.rect(1, 1, this.w - 2, this.h - 2, p.card, 18, '', 0, 'stroke="' + p.border + '" stroke-width="2"');
    this.frameEnd = this.parts.length;
  }
  heading(label, index) {
    this.text(28, 44, label, 24, this.p.text, '', 0, 'start', 700);
    if (index) this.text(this.w - 28, 44, index, 15, this.p.secondary, '', 0, 'end');
  }
  sampleLabel() {
    if (sample) this.text(this.w - 30, this.h - 22, 'Sample data', 13, this.p.secondary, '', 0, 'end');
  }
  async svg() {
    const css = await fontStyle(this.chars);
    const frame = this.parts.slice(0, this.frameEnd).join('');
    const content = this.parts.slice(this.frameEnd).join('');
    const extraMotion = this.title.startsWith('Profile header for ') ? noiseMotion : '';
    const timing = '.pop,.flip,.drop,.reveal,.trace,.sweep,.fillbar,.streak{animation-duration:' + this.duration + 's}';
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + this.w + '" height="' + this.h + '" viewBox="0 0 ' + this.w + ' ' + this.h + '" role="img" aria-label="' + escape(this.title) + '"><title>' + escape(this.title) + '</title><style>' + css + motion + timing + extraMotion + '</style>' + frame + '<g class="content">' + content + '</g></svg>\n';
  }
}

const glyphs = {
  A:'0e11111f111111', B:'1e11111e11111e', C:'0f10101010100f', D:'1e11111111111e',
  E:'1f10101e10101f', F:'1f10101e101010', G:'0f10101711110f', H:'1111111f111111',
  I:'1f04040404041f', J:'0702020212120c', K:'11121418141211', L:'1010101010101f',
  M:'111b1515111111', N:'11191915131311', O:'0e11111111110e', P:'1e11111e101010',
  Q:'0e11111115120d', R:'1e11111e141211', S:'0f10100e01011e', T:'1f040404040404',
  U:'1111111111110e', V:'11111111110a04', W:'11111115151b11', X:'11110a040a1111',
  Y:'11110a04040404', Z:'1f01020408101f', ' ':'00000000000000',
  '0':'0e11131519110e','1':'040c040404040e','2':'0e11010204081f','3':'1e01010601111e',
  '4':'02060a121f0202','5':'1f10101e01011e','6':'0e10101e11110e','7':'1f010204080808',
  '8':'0e11110e11110e','9':'0e11110f01010e','-':'0000001f000000'
};
const photoPath = resolve(root, config.photo.path);
const metadata = await sharp(photoPath).metadata();
const crop = config.photo.crop;
const size = Math.min(crop.size, metadata.width, metadata.height);
const left = clamp(crop.left, 0, metadata.width - size);
const top = clamp(crop.top, 0, metadata.height - size);
const portrait = await sharp(photoPath).extract({ left, top, width: size, height: size })
  .resize(40, 40, { fit: 'fill' }).greyscale().raw().toBuffer();

// Expand the tones in the face and sharpen the sampled grid. Sharpening after
// sampling preserves features such as glasses at the final 40 × 40 resolution.
const headOutline = [
  [0, 14, 25], [4, 10, 29], [9, 8, 30], [15, 8, 30],
  [19, 6, 32], [24, 6, 31], [29, 8, 29], [34, 11, 26], [38, 15, 22], [39, 17, 20]
];
function faceMask(x, y) {
  const upper = headOutline.findIndex(point => point[0] >= y);
  if (upper <= 0) return x >= headOutline[0][1] && x <= headOutline[0][2];
  const a = headOutline[upper - 1], b = headOutline[upper];
  const t = (y - a[0]) / (b[0] - a[0]);
  return x >= a[1] + t * (b[1] - a[1]) && x <= a[2] + t * (b[2] - a[2]);
}
const faceValues = [];
for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) {
  if (faceMask(x, y)) faceValues.push(portrait[y * 40 + x]);
}
faceValues.sort((a, b) => a - b);
const low = faceValues[Math.floor(faceValues.length * .04)];
const high = faceValues[Math.floor(faceValues.length * .96)];
const tones = new Float32Array(1600);
const kernel = [1, 2, 1, 2, 4, 2, 1, 2, 1];
for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) {
  let average = 0, k = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    average += portrait[clamp(y + dy, 0, 39) * 40 + clamp(x + dx, 0, 39)] * kernel[k++] / 16;
  }
  const value = portrait[y * 40 + x];
  const sharpValue = value + 1.15 * (value - average);
  tones[y * 40 + x] = clamp((sharpValue - low) / Math.max(1, high - low), 0, 1);
}

function header(theme) {
  const c = new Card(1280, 420, theme, 'Profile header for ' + config.name + ', ' + config.role + ', ' + config.location, 13); const p = c.p;
  c.frame();
  for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) {
    const face = faceMask(x, y);
    const tone = tones[y * 40 + x];
    const v = theme === 'dark' ? Math.pow(tone, .78) : tone;
    const shade = clamp(Math.floor(v * 7), 0, 6);
    const fill = face ? p.portrait[shade] : p.squares[0];
    c.rect(36 + x * 9, 30 + y * 9, 7.6, 7.6, fill, 2, face ? 'pop' : '', (x + y) * .012);
  }
  const chars = [...clean(config.name).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/Đ/g, 'D')].slice(0, 14);
  const cols = chars.reduce((n, ch) => n + (ch === ' ' ? 3 : 6), 0) - 1;
  const gridCols = Math.max(2, cols + 2);
  const pitch = Math.min(20, 780 / gridCols);
  const gx = 834 - gridCols * pitch / 2, gy = 70;
  const pixels = [];
  let col = 1;
  for (const ch of chars) {
    if (ch === ' ') { col += 3; continue; }
    const glyph = glyphs[ch] ?? glyphs[' '];
    for (let y = 0; y < 7; y++) {
      const bits = parseInt(glyph.slice(y * 2, y * 2 + 2), 16);
      for (let x = 0; x < 5; x++) if (bits & (1 << (4 - x))) {
        pixels.push([col + x, y + 1]);
      }
    }
    col += 6;
  }
  const lit = new Set(pixels.map(([x, y]) => x + ':' + y));
  // Keep the completed letter shapes free of bright background pixels.
  for (let y = 0; y < 9; y++) for (let x = 0; x < gridCols; x++) {
    if (lit.has(x + ':' + y)) continue;
    const seed = parseInt(hash(x + ':' + y).slice(0, 2), 16);
    const fill = p.squares[seed % 5 === 0 ? 3 : seed % 3 === 0 ? 2 : 1];
    c.rect(gx + x * pitch, gy + y * pitch, pitch - 3, pitch - 3, fill, 3, 'noise');
  }
  for (const [x, y] of pixels) {
    const xx = gx + x * pitch, yy = gy + y * pitch;
    const letterColor = brandColor(theme, (x - 1) / Math.max(1, cols - 1));
    c.rect(xx, yy, pitch - 3, pitch - 3, letterColor, 3, 'pop', x * .035);
  }
  const clip = pixels.map(([x, y]) => '<rect x="' + nfmt(gx + x * pitch) + '" y="' + nfmt(gy + y * pitch) + '" width="' + nfmt(pitch - 3) + '" height="' + nfmt(pitch - 3) + '" rx="3"/>').join('');
  c.add('<defs><clipPath id="nameClip">' + clip + '</clipPath><linearGradient id="nameGlow"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>');
  c.add('<g clip-path="url(#nameClip)"><rect class="nameSweep" x="' + nfmt(gx - 100) + '" y="70" width="90" height="190" fill="url(#nameGlow)"/></g>');
  c.wrap(834, 312, config.role, 740, 25, 34, 2, p.text, 'middle', 700, 'reveal');
  c.text(834, 386, '⌖ ' + config.location, 22, p.secondary, 'reveal', .4, 'middle');
  return c;
}

function about(theme) {
  const entries = config.about.slice(0, 8);
  const message = entry => (entry.kind ? entry.kind + ': ' : '') + entry.message;
  const c = new Card(1280, Math.max(200, 100 + entries.length * 58), theme, 'About: ' + entries.map(e => message(e) + ' (' + e.date + ')').join('; ')); const p = c.p;
  c.frame(); c.heading('$ git log --graph');
  if (entries.length > 1) c.add('<path class="trace"' + delay(.1) + ' pathLength="1" d="M48 92 V' + (92 + (entries.length - 1) * 58) + '" fill="none" stroke="' + p.squares[3] + '" stroke-width="4"/>');
  entries.forEach((entry, i) => {
    const y = 92 + i * 58;
    c.rect(40, y - 8, 16, 16, p.squares[3], 3, 'pop', i * .17);
    c.text(80, y + 7, hash(message(entry)).slice(0, 7), 21, theme === 'light' ? p.squares[4] : p.portrait[6], 'reveal', i * .17);
    if (i === 0) c.text(193, y + 7, '(HEAD -> main) ', 21, theme === 'light' ? p.squares[4] : p.portrait[6], 'reveal', 0);
    const msg = clean(message(entry));
    c.text(i === 0 ? 382 : 193, y + 7, msg.length > 62 ? msg.slice(0, 59) + '...' : msg, 21, p.text, 'reveal', i * .17);
    c.text(1244, y + 7, entry.date, 19, p.secondary, 'reveal', i * .17, 'end');
  });
  return c;
}

function stack(theme) {
  const items = config.stack.slice(0, 16), rows = Math.max(1, Math.ceil(items.length / 8));
  const c = new Card(1280, 76 + rows * 154, theme, 'Stack: ' + items.join(', ')); const p = c.p;
  c.frame(); c.heading('$ ls stack/', config.stackIsDraft ? 'DRAFT STACK' : null);
  items.forEach((item, i) => {
    const x = 30 + (i % 8) * 154, y = 68 + Math.floor(i / 8) * 154;
    c.add('<g class="flip"' + delay(i * .075) + '>');
    c.rect(x, y, 142, 142, p.squares[0], 14);
    c.add(icon(item, x + 45, y + 31, 52, p.squares[3]));
    const label = clean(item); c.text(x + 71, y + 119, label.length > 14 ? label.slice(0, 13) + '…' : label, 19, p.text, '', 0, 'middle');
    c.add('</g>');
  });
  return c;
}

function stats(theme) {
  const c = new Card(630, 360, theme, 'Stats: ' + ['commits', 'prs', 'issues', 'stars', 'repos'].map(k => fmt(data.stats[k]) + ' ' + k).join(', ') + (sample ? ' (sample data)' : ''), 11); const p = c.p;
  c.frame(); c.heading('$ git stats');
  if (sample) c.text(602, 44, 'Sample data', 14, p.secondary, '', 0, 'end');
  const entries = [['commits', data.stats.commits], ['PRs', data.stats.prs], ['issues', data.stats.issues], ['stars', data.stats.stars], ['repos', data.stats.repos]];
  const max = Math.max(1, ...entries.map(([, n]) => n));
  entries.forEach(([label, value], i) => {
    const center = 86 + i * 114;
    const count = value > 0 ? Math.max(1, Math.round(Math.log1p(value) / Math.log1p(max) * 10)) : 0;
    c.text(center, count ? 278 - (count - 1) * 19 : 296, fmt(value), 24, p.text, 'reveal', .5, 'middle', 700);
    for (let j = 0; j < count; j++) for (let k = 0; k < 3; k++) {
      c.rect(center - 38 + k * 26, 290 - j * 19, 23, 16, p.squares[1 + Math.min(2, Math.floor(j / 3))], 3, 'drop', i * .09 + j * .12);
    }
    c.text(center, 336, label, 20, p.secondary, '', 0, 'middle');
  });
  return c;
}

function languages(theme) {
  const c = new Card(630, 360, theme, 'Language sizes' + (sample ? ' (sample data)' : '')); const p = c.p;
  c.frame(); c.heading('$ cloc --languages');
  const list = (data.languages ?? []).map(l => ({ ...l, weight: l.bytes ?? l.share ?? 0 }));
  const total = list.reduce((s, l) => s + l.weight, 0);
  const top = list.slice(0, 5).map(l => ({ ...l }));
  if (list.length > 5) top.push({ name: 'Other', weight: list.slice(5).reduce((s, l) => s + l.weight, 0) });
  const exact = top.map(l => total ? l.weight / total * 100 : 0);
  const counts = exact.map(Math.floor);
  let left = total ? 100 - counts.reduce((a, b) => a + b, 0) : 0;
  const order = exact.map((v, i) => [i, v - counts[i]]).sort((a, b) => b[1] - a[1]);
  for (let i = 0; i < left; i++) counts[order[i % order.length][0]]++;
  c.title = 'Languages: ' + top.map((l, i) => l.name + ' ' + counts[i] + '%').join(', ') + (sample ? ' (sample data)' : '');
  const colors = [p.squares[3], p.squares[2], p.squares[4], p.squares[1], p.portrait[4], p.portrait[2]];
  let index = 0;
  counts.forEach((count, k) => {
    for (let j = 0; j < count; j++, index++) {
      const x = 28 + (index % 10) * 28, y = 66 + Math.floor(index / 10) * 28;
      c.rect(x, y, 24, 24, colors[k], 4, 'pop', index * .009);
    }
  });
  if (!total) c.text(32, 105, 'No language data', 16, p.secondary);
  top.forEach((l, i) => {
    const y = 92 + i * 46;
    c.rect(330, y - 15, 16, 16, colors[i], 3, 'pop', i * .1);
    const name = clean(l.name); c.text(360, y, name.length > 16 ? name.slice(0, 15) + '…' : name, 21);
    c.text(602, y, counts[i] + '%', 21, p.secondary, '', 0, 'end');
  });
  if (sample) c.text(602, 44, 'Sample data', 14, p.secondary, '', 0, 'end');
  return c;
}

function streaks(days, end) {
  const isActive = day => day && (day.contributionCount != null
    ? day.contributionCount > 0 : !!day.contributionLevel && day.contributionLevel !== 'NONE');
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  let longest = [], run = [], previous = null;
  for (const day of sorted) {
    if (isActive(day)) {
      if (previous && iso(dateAt(previous, 1)) !== day.date) run = [];
      run.push(day);
      if (run.length > longest.length) longest = [...run];
    } else run = [];
    previous = day.date;
  }
  let current = 0;
  let cursor = end;
  const lookup = new Map(sorted.map(d => [d.date, isActive(d)]));
  if (!lookup.get(cursor)) cursor = iso(dateAt(cursor, -1));
  const currentEnd = cursor;
  while (lookup.get(cursor)) {
    current++;
    cursor = iso(dateAt(cursor, -1));
  }
  const currentRange = current ? iso(dateAt(cursor, 1)) + ' / ' + currentEnd : 'No active days';
  return { longest, current, currentRange };
}
function streak(theme) {
  const c = new Card(1280, 330, theme, 'Contribution calendar and streaks', 14); const p = c.p;
  c.frame(); c.heading('$ git log --since="1 year ago"');
  const days = [...data.days].sort((a, b) => a.date.localeCompare(b.date));
  const { longest, current, currentRange } = streaks(days, data.to);
  c.title = fmt(data.totalContributions) + ' contributions, current streak ' + current + ' days, longest streak ' + longest.length + ' days' + (sample ? ' (sample data)' : '');
  const marked = new Map(longest.map((d, i) => [d.date, i]));
  const start = days[0]?.date ?? data.from;
  const sunday = iso(dateAt(start, -dateAt(start, 0).getUTCDay()));
  const displayDate = date => new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const displayRange = range => range.includes(' / ') ? range.split(' / ').map(displayDate).join(' – ') : range;
  let lastMonth = '', lastLabelX = -100;
  for (const day of days) {
    const offset = Math.round((Date.parse(day.date) - Date.parse(sunday)) / 86400000);
    const week = Math.floor(offset / 7), weekday = offset % 7;
    const x = 28 + week * 16, y = 114 + weekday * 16;
    const month = day.date.slice(0, 7);
    if (month !== lastMonth) {
      const partialFirstMonth = day.date === start && Number(day.date.slice(8)) > 20;
      if (!partialFirstMonth && week < 51 && x - lastLabelX >= 42) {
        c.text(x, 100, new Date(day.date + 'T00:00:00Z').toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }), 17, p.secondary);
        lastLabelX = x;
      }
      lastMonth = month;
    }
    const level = ({ NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 })[day.contributionLevel] ?? (day.contributionCount ? 2 : 0);
    c.rect(x, y, 13, 13, p.squares[level], 3, 'pop', week * .04 + weekday * .01);
    if (marked.has(day.date)) c.rect(x, y, 13, 13, 'none', 3, 'streak', 1.8 + marked.get(day.date) * .04, 'stroke="' + (theme === 'light' ? p.squares[4] : p.portrait[6]) + '" stroke-width="2"');
  }
  c.text(28, 264, 'outlined squares = longest streak', 17, p.secondary);
  c.text(908, 78, 'total contributions', 17, p.secondary);
  c.text(908, 110, fmt(data.totalContributions), 30, theme === 'light' ? p.squares[4] : p.portrait[6], 'reveal', .5, 'start', 700);
  c.text(908, 132, displayDate(start) + ' – ' + displayDate(data.to), 16, p.secondary);
  c.text(908, 160, 'current streak', 17, p.secondary);
  c.text(908, 192, current + ' days', 30, theme === 'light' ? p.squares[4] : p.portrait[6], 'reveal', .7, 'start', 700);
  c.text(908, 214, displayRange(currentRange), 16, p.secondary);
  c.text(908, 242, 'longest streak', 17, p.secondary);
  c.text(908, 274, longest.length + ' days', 30, theme === 'light' ? p.squares[4] : p.portrait[6], 'reveal', .9, 'start', 700);
  const range = longest.length ? longest[0].date + ' / ' + longest.at(-1).date : 'No active days';
  c.text(908, 296, displayRange(range), 16, p.secondary);
  c.sampleLabel(); return c;
}

function projectsHeading(theme) {
  const c = new Card(1280, 90, theme, 'Projects', 10); const p = c.p;
  c.frame(); c.text(28, 54, '$ ls projects/', 26, p.text, 'reveal', 0, 'start', 700);
  return c;
}
function project(theme, item, i) {
  const c = new Card(630, 250, theme, item.name + ': ' + item.description, 11); const p = c.p;
  c.frame();
  c.rect(28, 30, 16, 16, p.squares[3], 3, 'pop');
  const name = clean(item.name);
  c.text(56, 46, name.length > 32 ? name.slice(0, 29) + '...' : name, 26, p.text, 'reveal', .2, 'start', 700);
  c.wrap(28, 92, item.description, 574, 20, 30, 2, p.secondary, 'start', 400, 'reveal');
  let x = 28;
  for (const tag of (item.tags ?? []).slice(0, 3)) {
    const label = clean(tag).slice(0, 16), w = label.length * 10.2 + 22;
    if (x + w > 598) break;
    c.rect(x, 172, w, 30, p.squares[0], 6, 'pop', .18 + x / 3000);
    c.text(x + 11, 193, label, 17, p.text);
    x += w + 8;
  }
  c.rect(28, 218, 14, 14, p.squares[3], 3, 'pop', 1.9);
  c.text(52, 231, item.language || (item.url ? 'No primary language' : 'Not configured'), 18, p.text, 'reveal', 2);
  return c;
}
function linkCard(theme, name, url, i) {
  const c = new Card(300, 88, theme, name + ' link', 10); const p = c.p;
  c.frame(); c.rect(28, 16, 60, 56, p.squares[0], 12, 'flip', .08 * i);
  c.add(icon(name, 40, 26, 36, p.squares[3]));
  c.text(123, 53, name, 26, p.text, 'reveal', .55 + .08 * i, 'start', 700);
  return c;
}
function footer(theme) {
  const c = new Card(1280, 160, theme, 'git push origin main: Everything up-to-date', 10); const p = c.p;
  c.frame(); c.text(28, 46, '$ git push origin main', 24, p.text, 'reveal', 0, 'start', 700);
  for (let i = 0; i < 60; i++) {
    const x = 28 + i * 20.5;
    c.rect(x, 68, 16, 30, p.squares[0], 3);
    c.rect(x, 68, 16, 30, p.squares[3], 3, 'fillbar', .6 + i * .05);
  }
  c.text(28, 134, 'Everything up-to-date', 22, p.secondary, 'reveal', 4);
  return c;
}

function safeUrl(value, email = false) {
  if (!value) return null;
  const raw = clean(value);
  if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) return 'mailto:' + raw;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || (email && url.protocol === 'mailto:') ? url.href : null;
  } catch { return null; }
}
const projectItems = Array.from({ length: 4 }, (_, i) => config.projects[i] ?? {
  name: 'Project ' + (i + 1), description: 'Add your project description.', tags: []
});
const linkNames = ['Instagram', 'GitHub', 'Website', 'Email'];
const specs = [
  ['header', header], ['about', about], ['stack', stack],
  ['stats', stats], ['languages', languages], ['streak', streak],
  ['projects', projectsHeading],
  ...projectItems.map((item, i) => ['project-' + (i + 1), theme => project(theme, item, i), safeUrl(item.url)]),
  ...linkNames.map((name, i) => {
    const url = safeUrl(config.links[name], name === 'Email');
    return ['link-' + name.toLowerCase(), theme => linkCard(theme, name, url, i), url];
  }),
  ['footer', footer]
];
for (const [id, draw] of specs) {
  for (const theme of ['light', 'dark']) {
    const svg = await draw(theme).svg();
    await writeFile(resolve(output, id + '-' + theme + '.svg'), svg);
  }
}
// Remove obsolete generated SVGs only from this generator's naming convention.
const expected = new Set(specs.flatMap(([id]) => ['light', 'dark'].map(t => id + '-' + t + '.svg')));
for (const file of await readdir(output)) {
  if (/^(header|about|stack|stats|languages|streak|projects|project-\d+|link-[a-z]+|footer)-(light|dark)\.svg$/.test(file) && !expected.has(file)) {
    await unlink(resolve(output, file));
  }
}
const byId = new Map(specs.map(([id, draw, url]) => [id, { title: draw('light').title, url }]));
const full = id => [id, '100'];
const half = id => [id, '49'];
const small = id => [id, '23'];
const rows = [
  [full('header')], [full('about')], [full('stack')],
  [half('stats'), half('languages')], [full('streak')], [full('projects')],
  [half('project-1'), half('project-2')], [half('project-3'), half('project-4')],
  linkNames.map(name => small('link-' + name.toLowerCase())), [full('footer')]
];
function imageHtml(id, width, theme = null) {
  const { title, url } = byId.get(id);
  const base = theme ? 'cards/' : 'profile/cards/';
  const img = theme
    ? '<img src="' + base + id + '-' + theme + '.svg" width="' + width + '%" alt="' + escape(title) + '">'
    : '<picture>\n  <source media="(prefers-color-scheme: dark)" srcset="' + base + id + '-dark.svg">\n  <img src="' + base + id + '-light.svg" width="' + width + '%" alt="' + escape(title) + '">\n</picture>';
  return url ? '<a href="' + escape(url) + '">' + img + '</a>' : img;
}
const readme = '<!-- Generated by profile/render.mjs. Edit profile/config.json. -->\n\n' +
  rows.map(row => '<p align="center">\n' + row.map(([id, width]) => imageHtml(id, width)).join('\n') + '\n</p>').join('\n\n') + '\n';
await writeFile(resolve(root, 'README.md'), readme);
const preview = '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>GitHub profile card preview</title><style>' +
  '*{box-sizing:border-box}body{margin:0;background:#262626;color:#fff;font:15px system-ui,sans-serif}' +
  'header{padding:20px 24px}h1{font-size:22px;margin:0 0 4px}header p{margin:0;color:#ddd}' +
  '.panels{display:flex;flex-wrap:wrap;justify-content:center;align-items:flex-start;gap:20px;padding:0 12px 24px}' +
  '.panel{width:min(896px,100%);border-radius:12px;padding:16px 32px 32px}.light{background:#fff;color:#0a0a0a}.dark{background:#0a0a0a;color:#fafafa}' +
  '.panel h2{font-size:16px;margin:0 0 16px}.row{display:flex;justify-content:center;gap:4px;margin:0 0 16px;align-items:flex-start}' +
  '.row img,.row a{display:block}.row img{height:auto;min-width:0}.row a{width:100%;display:contents}' +
  '@media(max-width:600px){.panel{padding:12px}.row{margin-bottom:8px}}' +
  '</style></head><body><header><h1>GitHub profile preview</h1><p>Light and dark cards at a maximum README width of 896 px.</p></header><main class="panels">' +
  ['light', 'dark'].map(theme => '<section class="panel ' + theme + '"><h2>' + (theme === 'light' ? 'Light' : 'Dark') + '</h2>' +
    rows.map(row => '<div class="row">' + row.map(([id, width]) => imageHtml(id, width, theme)).join('') + '</div>').join('') + '</section>').join('') +
  '</main></body></html>\n';
await writeFile(resolve(root, 'profile/preview.html'), preview);
console.log('Rendered ' + specs.length * 2 + ' SVGs, README.md and profile/preview.html' + (sample ? ' with sample activity.' : '.'));
