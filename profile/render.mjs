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
const iconFallback = {
  email: '<path d="M3 5h18v14H3z M3 6l9 7 9-7"/>',
  linkedin: '<path d="M4 9v11 M4 4v2 M9 20V9h4v2c1-3 7-3 7 3v6 M13 20v-6"/>',
  sql: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 4 16 4 16 0V5 M4 12c0 4 16 4 16 0"/>',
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
  text{font-family:JetBrainsMono,monospace;font-weight:400}
  .pop,.flip,.drop,.reveal,.trace,.sweep,.fillbar,.streak{animation-duration:12s;animation-iteration-count:infinite;animation-timing-function:linear;animation-delay:var(--d,0s);animation-fill-mode:both}
  .pop{transform-box:fill-box;transform-origin:center;animation-name:pop}
  .flip{transform-box:fill-box;transform-origin:center;animation-name:flip}
  .drop{animation-name:drop}
  .reveal{animation-name:reveal}
  .trace{stroke-dasharray:1;stroke-dashoffset:0;animation-name:trace}
  .sweep{animation-name:sweep;opacity:0}
  .fillbar{animation-name:reveal}
  .streak{animation-name:streak}
  .content{animation:cardCycle 12s linear infinite both}
  @keyframes cardCycle{0%{opacity:0}10%,85%{opacity:1}91%,100%{opacity:0}}
  @keyframes pop{0%{opacity:0;transform:scale(.15)}7%,84%{opacity:1;transform:scale(1)}90%,100%{opacity:0;transform:scale(.15)}}
  @keyframes flip{0%{opacity:0;transform:scaleY(.08)}8%,84%{opacity:1;transform:scaleY(1)}90%,100%{opacity:0;transform:scaleY(.08)}}
  @keyframes drop{0%{opacity:0;transform:translateY(-16px)}7%,84%{opacity:1;transform:translateY(0)}90%,100%{opacity:0;transform:translateY(-8px)}}
  @keyframes reveal{0%{opacity:0}7%,84%{opacity:1}90%,100%{opacity:0}}
  @keyframes trace{0%{stroke-dashoffset:1}12%,84%{stroke-dashoffset:0}90%,100%{stroke-dashoffset:1}}
  @keyframes sweep{0%,18%{opacity:0}22%{opacity:.65}32%,100%{opacity:0}}
  @keyframes streak{0%{opacity:0}5%,84%{opacity:1}90%,100%{opacity:0}}
  @media(prefers-reduced-motion:reduce){.content,.pop,.flip,.drop,.reveal,.trace,.sweep,.fillbar,.streak{animation:none!important;transform:none!important;opacity:1!important;stroke-dashoffset:0!important}.sweep{opacity:0!important}}
`;
const delay = seconds => ' style="--d:' + nfmt(seconds) + 's"';
class Card {
  constructor(w, h, theme, title) {
    this.w = w; this.h = h; this.p = config.colors[theme]; this.title = title; this.parts = []; this.chars = '';
  }
  add(s) { this.parts.push(s); }
  rect(x, y, w, h, fill, radius = 0, cls = '', d = 0, extra = '') {
    this.add('<rect x="' + nfmt(x) + '" y="' + nfmt(y) + '" width="' + nfmt(w) + '" height="' + nfmt(h) + '" rx="' + radius + '" fill="' + fill + '"' + (cls ? ' class="' + cls + '"' + delay(d) : '') + ' ' + extra + '/>');
  }
  text(x, y, value, size = 18, color = this.p.text, cls = '', d = 0, anchor = 'start') {
    const s = clean(value); this.chars += s;
    this.add('<text x="' + nfmt(x) + '" y="' + nfmt(y) + '" font-size="' + size + '" fill="' + color + '" text-anchor="' + anchor + '"' + (cls ? ' class="' + cls + '"' + delay(d) : '') + '>' + escape(s) + '</text>');
  }
  wrap(x, y, value, width, size, lineHeight, maxLines = 2, color = this.p.text) {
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
    lines.forEach((l, i) => this.text(x, y + i * lineHeight, l.length > limit ? l.slice(0, limit - 3) + '...' : l, size, color));
  }
  frame() {
    const p = this.p;
    this.rect(1, 1, this.w - 2, this.h - 2, p.card, 20, '', 0, 'stroke="' + p.border + '" stroke-width="2"');
    this.add('<defs><pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse"><rect x="2" y="2" width="3" height="3" rx="1" fill="' + p.border + '"/></pattern></defs>');
    this.rect(20, 20, this.w - 40, this.h - 40, 'url(#grid)', 10);
    this.frameEnd = this.parts.length;
  }
  heading(label, index) {
    this.rect(30, 29, 12, 12, this.p.squares[3], 3);
    this.text(52, 41, label, 19);
    this.text(this.w - 30, 41, index, 15, this.p.secondary, '', 0, 'end');
  }
  sampleLabel() {
    if (sample) this.text(this.w - 30, this.h - 22, 'Sample data', 13, this.p.secondary, '', 0, 'end');
  }
  async svg() {
    const css = await fontStyle(this.chars);
    const frame = this.parts.slice(0, this.frameEnd).join('');
    const content = this.parts.slice(this.frameEnd).join('');
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + this.w + '" height="' + this.h + '" viewBox="0 0 ' + this.w + ' ' + this.h + '" role="img" aria-label="' + escape(this.title) + '"><title>' + escape(this.title) + '</title><style>' + css + motion + '</style>' + frame + '<g class="content">' + content + '</g></svg>\n';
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

function header(theme) {
  const c = new Card(1280, 420, theme, 'Profile header for ' + config.name); const p = c.p;
  c.frame();
  c.rect(33, 33, 350, 350, p.border, 12);
  for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) {
    const face = ((x - 19) / 15.5) ** 2 + ((y - 20) / 21) ** 2 < 1;
    const v = portrait[y * 40 + x];
    const shade = clamp(Math.floor((v - 10) / 210 * 7), 0, 6);
    const fill = face ? p.portrait[shade] : p.squares[0];
    c.rect(40 + x * 8.4, 40 + y * 8.4, 7.15, 7.15, fill, 1.7, face ? 'pop' : '', (x + y) * .012);
  }
  c.text(40, 401, 'PORTRAIT / 40 × 40', 13, p.secondary);
  c.text(424, 50, 'PROFILE / @' + config.username, 17, p.secondary);
  const chars = [...clean(config.name).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/Đ/g, 'D')].slice(0, 14);
  const cols = chars.reduce((n, ch) => n + (ch === ' ' ? 3 : 6), 0) - 1;
  const pitch = Math.min(22, 805 / Math.max(1, cols));
  const gx = 424, gy = 75, rows = 9, gridCols = Math.floor(810 / pitch);
  for (let y = 0; y < rows; y++) for (let x = 0; x < gridCols; x++) {
    const seed = parseInt(hash(x + ':' + y).slice(0, 2), 16);
    c.rect(gx + x * pitch, gy + y * pitch, pitch - 3, pitch - 3, p.squares[seed % 5 === 0 ? 2 : seed % 3 === 0 ? 1 : 0], 3);
  }
  let col = 0;
  for (const ch of chars) {
    if (ch === ' ') { col += 3; continue; }
    const glyph = glyphs[ch] ?? glyphs[' '];
    for (let y = 0; y < 7; y++) {
      const bits = parseInt(glyph.slice(y * 2, y * 2 + 2), 16);
      for (let x = 0; x < 5; x++) if (bits & (1 << (4 - x))) {
        const xx = gx + (col + x) * pitch, yy = gy + (y + 1) * pitch;
        c.rect(xx, yy, pitch - 3, pitch - 3, p.squares[3], 3, 'pop', (col + x) * .035);
        c.rect(xx + 2, yy + 2, Math.max(1, pitch - 7), Math.max(1, pitch - 7), p.portrait[6], 2, 'sweep', (col + x) * .035);
      }
    }
    col += 6;
  }
  c.wrap(424, 315, config.role, 805, 23, 29, 2);
  c.rect(425, 365, 10, 10, p.squares[3], 2);
  c.text(447, 376, config.location, 17, p.secondary);
  return c;
}

function about(theme) {
  const entries = config.about.slice(0, 8);
  const c = new Card(1280, Math.max(200, 100 + entries.length * 49), theme, 'About as a git log'); const p = c.p;
  c.frame(); c.heading('git log --graph', '01 / ABOUT');
  if (entries.length > 1) c.add('<path class="trace"' + delay(.1) + ' pathLength="1" d="M51 82 V' + (82 + (entries.length - 1) * 49) + '" fill="none" stroke="' + p.squares[3] + '" stroke-width="3"/>');
  entries.forEach((entry, i) => {
    const y = 82 + i * 49;
    c.rect(44, y - 7, 14, 14, p.squares[3], 3, 'pop', i * .17);
    c.text(80, y + 6, hash(entry.message).slice(0, 7), 18, p.squares[3]);
    const prefix = i === 0 ? '(HEAD -> main) ' : '';
    const msg = prefix + clean(entry.message);
    c.text(205, y + 6, msg.length > 82 ? msg.slice(0, 79) + '...' : msg, 18, p.text, 'reveal', i * .17);
    c.text(1245, y + 6, entry.date, 16, p.secondary, '', 0, 'end');
  });
  return c;
}

function stack(theme) {
  const items = config.stack.slice(0, 16), rows = Math.max(1, Math.ceil(items.length / 8));
  const c = new Card(1280, 76 + rows * 150 + 18, theme, 'Technology stack'); const p = c.p;
  c.frame(); c.heading('Stack', config.stackIsDraft ? '02 / DRAFT STACK' : '02 / TECHNOLOGY');
  items.forEach((item, i) => {
    const x = 36 + (i % 8) * 151, y = 65 + Math.floor(i / 8) * 150;
    c.add('<g class="flip"' + delay(i * .075) + '>');
    c.rect(x, y, 138, 138, p.squares[0], 12, '', 0, 'stroke="' + p.border + '"');
    c.add(icon(item, x + 48, y + 23, 42, p.squares[3]));
    const label = clean(item); c.text(x + 69, y + 105, label.length > 12 ? label.slice(0, 11) + '…' : label, 16, p.text, '', 0, 'middle');
    c.add('</g>');
  });
  return c;
}

function stats(theme) {
  const c = new Card(630, 350, theme, 'GitHub activity statistics'); const p = c.p;
  c.frame(); c.heading('Activity', '03 / STATS');
  c.text(30, 69, 'Yearly activity / public repos', 14, p.secondary);
  if (sample) c.text(600, 69, 'Sample data', 13, p.secondary, '', 0, 'end');
  const entries = [['Commits', data.stats.commits], ['PRs', data.stats.prs], ['Issues', data.stats.issues], ['Stars', data.stats.stars], ['Repos', data.stats.repos]];
  const max = Math.max(1, ...entries.map(([, n]) => n));
  entries.forEach(([label, value], i) => {
    const x = 40 + i * 118;
    const count = value > 0 ? Math.max(1, Math.round(Math.log1p(value) / Math.log1p(max) * 9)) : 0;
    c.text(x + 40, 105, fmt(value), 19, p.text, '', 0, 'middle');
    for (let j = 0; j < count; j++) c.rect(x + 9, 283 - j * 17, 62, 13, p.squares[1 + Math.min(2, Math.floor(j / 3))], 3, 'drop', i * .09 + j * .035);
    c.text(x + 40, 316, label, 15, p.secondary, '', 0, 'middle');
  });
  return c;
}

function languages(theme) {
  const c = new Card(630, 350, theme, 'Language sizes'); const p = c.p;
  c.frame(); c.heading('Languages', '04 / CODE');
  const list = data.languages ?? [], total = list.reduce((s, l) => s + l.bytes, 0);
  const top = list.slice(0, 5).map(l => ({ ...l }));
  if (list.length > 5) top.push({ name: 'Other', bytes: list.slice(5).reduce((s, l) => s + l.bytes, 0) });
  const exact = top.map(l => total ? l.bytes / total * 100 : 0);
  const counts = exact.map(Math.floor);
  let left = total ? 100 - counts.reduce((a, b) => a + b, 0) : 0;
  const order = exact.map((v, i) => [i, v - counts[i]]).sort((a, b) => b[1] - a[1]);
  for (let i = 0; i < left; i++) counts[order[i % order.length][0]]++;
  const colors = [p.squares[3], p.squares[2], p.squares[4], p.squares[1], p.portrait[4], p.portrait[2]];
  let index = 0;
  counts.forEach((count, k) => {
    for (let j = 0; j < count; j++, index++) {
      const x = 32 + (index % 10) * 22, y = 87 + Math.floor(index / 10) * 23;
      c.rect(x, y, 18, 18, colors[k], 4, 'pop', index * .009);
    }
  });
  if (!total) c.text(32, 105, 'No language data', 16, p.secondary);
  top.forEach((l, i) => {
    const y = 105 + i * 35;
    c.rect(282, y - 13, 13, 13, colors[i], 3);
    const name = clean(l.name); c.text(306, y, name.length > 17 ? name.slice(0, 16) + '…' : name, 15);
    c.text(594, y, counts[i] + '%', 15, p.secondary, '', 0, 'end');
  });
  c.sampleLabel(); return c;
}

function streaks(days, end) {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  let longest = [], run = [], previous = null;
  for (const day of sorted) {
    if (day.contributionCount > 0) {
      if (previous && iso(dateAt(previous, 1)) !== day.date) run = [];
      run.push(day);
      if (run.length > longest.length) longest = [...run];
    } else run = [];
    previous = day.date;
  }
  let current = 0;
  let cursor = end;
  const lookup = new Map(sorted.map(d => [d.date, d.contributionCount]));
  if (!lookup.get(cursor)) cursor = iso(dateAt(cursor, -1));
  const currentEnd = cursor;
  while (lookup.get(cursor) > 0) {
    current++;
    cursor = iso(dateAt(cursor, -1));
  }
  const currentRange = current ? iso(dateAt(cursor, 1)) + ' / ' + currentEnd : 'No active days';
  return { longest, current, currentRange };
}
function streak(theme) {
  const c = new Card(1280, 280, theme, 'Contribution calendar and streaks'); const p = c.p;
  c.frame(); c.heading('Contribution calendar', '05 / STREAK');
  const days = [...data.days].sort((a, b) => a.date.localeCompare(b.date));
  const { longest, current, currentRange } = streaks(days, data.to);
  const marked = new Map(longest.map((d, i) => [d.date, i]));
  const start = days[0]?.date ?? data.from;
  const sunday = iso(dateAt(start, -dateAt(start, 0).getUTCDay()));
  let lastMonth = '', lastLabelX = -100;
  for (const day of days) {
    const offset = Math.round((Date.parse(day.date) - Date.parse(sunday)) / 86400000);
    const week = Math.floor(offset / 7), weekday = offset % 7;
    const x = 32 + week * 14, y = 102 + weekday * 15;
    const month = day.date.slice(0, 7);
    if (month !== lastMonth) {
      const partialFirstMonth = day.date === start && Number(day.date.slice(8)) > 20;
      if (!partialFirstMonth && week < 51 && x - lastLabelX >= 42) {
        c.text(x, 91, new Date(day.date + 'T00:00:00Z').toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }), 12, p.secondary);
        lastLabelX = x;
      }
      lastMonth = month;
    }
    const level = ({ NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 })[day.contributionLevel] ?? (day.contributionCount ? 2 : 0);
    c.rect(x, y, 11, 11, p.squares[level], 2);
    if (marked.has(day.date)) c.rect(x, y, 11, 11, p.squares[3], 2, 'streak', .16 + marked.get(day.date) * .035, 'stroke="' + p.portrait[6] + '" stroke-width="1.2"');
  }
  c.text(32, 240, start + '  /  ' + data.to, 14, p.secondary);
  c.rect(811, 70, 2, 151, p.border, 1);
  c.text(844, 91, 'Total contributions', 16, p.secondary);
  c.text(1240, 91, fmt(data.totalContributions), 20, p.text, '', 0, 'end');
  c.text(844, 131, 'Current streak', 16, p.secondary);
  c.text(1240, 131, current + ' days', 20, p.text, '', 0, 'end');
  c.text(844, 150, currentRange, 14, p.secondary);
  c.text(844, 183, 'Longest streak', 16, p.secondary);
  c.text(1240, 183, longest.length + ' days', 20, p.text, '', 0, 'end');
  const range = longest.length ? longest[0].date + ' / ' + longest.at(-1).date : 'No active days';
  c.text(844, 202, range, 14, p.secondary);
  c.sampleLabel(); return c;
}

function projectsHeading(theme) {
  const c = new Card(1280, 78, theme, 'Selected projects'); const p = c.p;
  c.frame(); c.rect(30, 30, 14, 14, p.squares[3], 3, 'pop');
  c.text(57, 44, 'Selected projects', 22);
  c.text(1248, 43, '06 / REPOSITORIES', 15, p.secondary, '', 0, 'end');
  return c;
}
function project(theme, item, i) {
  const c = new Card(630, 220, theme, item.name + ' project'); const p = c.p;
  c.frame();
  c.rect(30, 28, 30, 30, p.squares[1], 7, 'pop');
  c.add(icon('GitHub', 37, 35, 16, p.squares[3]));
  const name = clean(item.name);
  c.text(72, 50, name.length > 29 ? name.slice(0, 26) + '...' : name, 21, p.text, 'reveal', .1);
  c.text(596, 48, '0' + (i + 1), 15, p.secondary, '', 0, 'end');
  c.wrap(32, 93, item.description, 562, 17, 23, 2, p.secondary);
  c.rect(32, 148, 12, 12, p.squares[3], 6, 'pop', .2);
  c.text(53, 159, item.language || (item.url ? 'No primary language' : 'Not configured'), 14, p.secondary);
  let x = 32;
  for (const tag of (item.tags ?? []).slice(0, 3)) {
    const label = clean(tag).slice(0, 16), w = label.length * 9 + 20;
    if (x + w > 598) break;
    c.rect(x, 178, w, 25, p.squares[0], 5, 'pop', .18 + x / 3000);
    c.text(x + 10, 195, label, 14, p.text);
    x += w + 8;
  }
  return c;
}
function linkCard(theme, name, url, i) {
  const c = new Card(300, 90, theme, name + ' link'); const p = c.p;
  c.frame(); c.rect(18, 21, 48, 48, p.squares[0], 10, 'flip', .08 * i);
  c.add(icon(name, 29, 32, 26, p.squares[3]));
  c.text(79, 43, name, 19, p.text, 'reveal', .08 * i);
  c.text(79, 63, url ? 'Open link' : 'Add link', 13, p.secondary);
  return c;
}
function footer(theme) {
  const c = new Card(1280, 112, theme, 'End of profile'); const p = c.p;
  c.frame(); c.text(32, 48, 'git push origin main', 20);
  for (let i = 0; i < 34; i++) c.rect(33 + i * 23, 68, 18, 13, p.squares[3], 3, 'fillbar', i * .025);
  c.rect(907, 43, 13, 13, p.squares[3], 3, 'pop', .8);
  c.text(935, 56, 'Everything up-to-date', 19, p.secondary);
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
const linkNames = ['Instagram', 'GitHub', 'LinkedIn', 'Email'];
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
  '*{box-sizing:border-box}body{margin:0;background:#393335;color:#fff;font:15px system-ui,sans-serif}' +
  'header{padding:20px 24px}h1{font-size:22px;margin:0 0 4px}header p{margin:0;color:#ddd}' +
  '.panels{display:flex;flex-wrap:wrap;justify-content:center;align-items:flex-start;gap:20px;padding:0 12px 24px}' +
  '.panel{width:min(896px,100%);border-radius:12px;padding:16px 32px 32px}.light{background:#fff;color:#1e0b0c}.dark{background:#0d1117;color:#fbf3ec}' +
  '.panel h2{font-size:16px;margin:0 0 16px}.row{display:flex;justify-content:center;gap:4px;margin:0 0 16px;align-items:flex-start}' +
  '.row img,.row a{display:block}.row img{height:auto;min-width:0}.row a{width:100%;display:contents}' +
  '@media(max-width:600px){.panel{padding:12px}.row{margin-bottom:8px}}' +
  '</style></head><body><header><h1>GitHub profile preview</h1><p>Light and dark cards at a maximum README width of 896 px.</p></header><main class="panels">' +
  ['light', 'dark'].map(theme => '<section class="panel ' + theme + '"><h2>' + (theme === 'light' ? 'Light' : 'Dark') + '</h2>' +
    rows.map(row => '<div class="row">' + row.map(([id, width]) => imageHtml(id, width, theme)).join('') + '</div>').join('') + '</section>').join('') +
  '</main></body></html>\n';
await writeFile(resolve(root, 'profile/preview.html'), preview);
console.log('Rendered ' + specs.length * 2 + ' SVGs, README.md and profile/preview.html' + (sample ? ' with sample activity.' : '.'));
