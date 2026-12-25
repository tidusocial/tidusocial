import { readFile, readdir, access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOMParser } from '@xmldom/xmldom';

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = resolve(root, 'profile/cards');
const files = (await readdir(dir)).filter(f => f.endsWith('.svg')).sort();
const ids = ['header', 'about', 'stack', 'stats', 'languages', 'streak', 'projects',
  'project-1', 'project-2', 'project-3', 'project-4',
  'link-instagram', 'link-github', 'link-linkedin', 'link-email', 'footer'];
const expected = ids.flatMap(id => ['light', 'dark'].map(theme => id + '-' + theme + '.svg')).sort();
if (JSON.stringify(files) !== JSON.stringify(expected)) throw new Error('SVG file set differs from the expected cards.');
for (const file of files) {
  const source = await readFile(resolve(dir, file), 'utf8');
  const problems = [];
  const doc = new DOMParser({ onError: (level, message) => problems.push(level + ': ' + message) })
    .parseFromString(source, 'image/svg+xml');
  const svg = doc.documentElement;
  if (problems.length || svg.localName !== 'svg' || svg.namespaceURI !== 'http://www.w3.org/2000/svg') {
    throw new Error(file + ': invalid SVG ' + problems.join(' | '));
  }
  if (!svg.getAttribute('viewBox') || !doc.getElementsByTagName('title').length ||
      !source.includes('data:font/woff2;base64,') || !source.includes('prefers-reduced-motion')) {
    throw new Error(file + ': missing accessibility, embedded font, or reduced-motion support.');
  }
  if (doc.getElementsByTagName('script').length || /(?:href|src)=["']https?:/i.test(source)) {
    throw new Error(file + ': external dependency or script found.');
  }
}
const readme = await readFile(resolve(root, 'README.md'), 'utf8');
for (const file of expected) {
  if (!readme.includes('profile/cards/' + file)) throw new Error('README missing ' + file);
}
await access(resolve(root, 'profile/preview.html'));
console.log('Validated ' + files.length + ' SVGs, embedded fonts, reduced motion, and README references.');
