// Renders the PWA icons and PNG favicon from public/brand/foundyflow-icon.svg.
// Usage: npm run icons
import { readFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = new URL('../public/', import.meta.url);
const svg = await readFile(new URL('brand/foundyflow-icon.svg', root));
// The glyph alone (no tile) for the maskable icon, which supplies its own field.
const glyph = Buffer.from(
  svg
    .toString()
    .replace(/<rect[^>]*\/>/, '')
    .replace(/role="img" aria-label="FoundyFlow"/, ''),
);
await mkdir(new URL('icons/', root), { recursive: true });

const out = (name) => fileURLToPath(new URL(`icons/${name}`, root));
const render = (input, size) => sharp(input, { density: 512 }).resize(size, size).png();

await render(svg, 192).toFile(out('icon-192.png'));
await render(svg, 512).toFile(out('icon-512.png'));
await render(svg, 32).toFile(out('favicon-32.png'));

// iOS applies its own corner mask, so the touch icon is a full-bleed square.
const square = Buffer.from(svg.toString().replace('rx="11"', 'rx="0"'));
await render(square, 180).toFile(out('apple-touch-icon.png'));

// Maskable: the glyph inside the 80% safe zone on a full-bleed orange field.
const inner = await render(glyph, 340).toBuffer();
await sharp({ create: { width: 512, height: 512, channels: 4, background: '#fb633e' } })
  .composite([{ input: inner, gravity: 'center' }])
  .png()
  .toFile(out('icon-maskable-512.png'));

console.log('Icons written to public/icons/');
