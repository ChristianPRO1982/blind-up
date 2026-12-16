import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';

const desktop = join(import.meta.dirname, '..');
const { version } = JSON.parse(await readFile(join(desktop, 'package.json'), 'utf8'));
const targets = { win32: ['windows', '.exe'], linux: ['linux', '.deb'], darwin: ['macos', '.dmg'] };
const [system, extension] = targets[process.platform];
const make = join(desktop, 'out', 'make');
const entries = await readdir(make, { recursive: true, withFileTypes: true });
const installers = entries.filter((entry) => entry.isFile() && extname(entry.name) === extension);
if (installers.length !== 1) {
  throw new Error(`Expected exactly one ${extension} installer, found ${installers.length}`);
}

const [installer] = installers;
const arch = process.platform === 'linux' && process.arch === 'x64' ? 'amd64' : process.arch;
const filename = `blind-up-desktop-${version}-${system}-${arch}${extension}`;
const output = join(desktop, 'out', 'qualification', `${version}-${system}-${arch}`);
const destination = join(output, filename);
await mkdir(output, { recursive: true });
await copyFile(join(installer.parentPath, installer.name), destination);
const digest = createHash('sha256').update(await readFile(destination)).digest('hex');
await writeFile(join(output, 'SHA256SUMS'), `${digest}  ${basename(destination)}\n`);
console.log(destination);
