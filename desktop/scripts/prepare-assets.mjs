import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const desktop = join(import.meta.dirname, '..');
const root = join(desktop, '..');
const brand = join(root, 'app', 'static', 'brand');
const assets = join(desktop, 'assets');

await mkdir(assets, { recursive: true });

const iconPng = await readFile(join(brand, 'favicon_origin.png'));
// ICNS container with the existing 1024 × 1024 PNG as its ic10 element.
const header = Buffer.alloc(16);
header.write('icns');
header.writeUInt32BE(header.length + iconPng.length, 4);
header.write('ic10', 8);
header.writeUInt32BE(8 + iconPng.length, 12);

await Promise.all([
  writeFile(join(assets, 'blind-up.png'), iconPng),
  writeFile(join(assets, 'blind-up.icns'), Buffer.concat([header, iconPng])),
  copyFile(join(brand, 'favicon.ico'), join(assets, 'blind-up.ico')),
  copyFile(join(root, 'LICENSE'), join(assets, 'LICENSE.txt')),
]);
