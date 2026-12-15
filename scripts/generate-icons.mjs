// Renders the PWA icons from public/mark.svg (unmodified DevFoundy mark).
// Usage: npm run icons
import { readFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = new URL('../public/', import.meta.url);
const svg = await readFile(new URL('mark.svg', root));
await mkdir(new URL('icons/', root), { recursive: true });

const out = (name) => fileURLToPath(new URL(`icons/${name}`, root));
const render = (size) => sharp(svg, { density: 512 }).resize(size, size).png();

await render(192).toFile(out('icon-192.png'));
await render(512).toFile(out('icon-512.png'));
await render(180).toFile(out('apple-touch-icon.png'));

// Maskable: the mark inside the 80% safe zone on its own orange field.
const inner = await render(410).toBuffer();
await sharp({ create: { width: 512, height: 512, channels: 4, background: '#fb633e' } })
  .composite([{ input: inner, gravity: 'center' }])
  .png()
  .toFile(out('icon-maskable-512.png'));

console.log('Icons written to public/icons/');
