import { cp, mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const fxmanifest = await readFile(path.join(root, 'fxmanifest.lua'), 'utf8');
const declaredVersion = /\bversion\s+['"]([^'"]+)['"]/.exec(fxmanifest)?.[1];

if (declaredVersion !== manifest.version) {
    throw new Error(
        `Version mismatch: package.json=${manifest.version}, fxmanifest.lua=${declaredVersion ?? 'missing'}`,
    );
}

const releaseRoot = path.join(root, '.release');
const resourceRoot = path.join(releaseRoot, 'lavender-mcp-server');
// Leave independent archives and local backups alone.
for (const directory of ['lavender-mcp-server', 'lavender-qa', 'windows']) {
    await rm(path.join(releaseRoot, directory), { recursive: true, force: true });
}
await mkdir(resourceRoot, { recursive: true });

for (const directory of ['dist', 'runtime']) {
    await cp(path.join(root, directory), path.join(resourceRoot, directory), {
        recursive: true,
        filter: (source) => source !== path.join(root, 'dist', 'qa'),
    });
}

for (const filename of [
    'fxmanifest.lua',
    'README.md',
    'VALIDACION.md',
    'EXTENDING.md',
    'LICENSE',
    'THIRD_PARTY_LICENSES.txt',
]) {
    await cp(path.join(root, filename), path.join(resourceRoot, filename));
}

const qaRoot = path.join(releaseRoot, 'lavender-qa');
await cp(path.join(root, 'lavender-qa', 'README.md'), path.join(resourceRoot, 'lavender-qa', 'README.md'));
await mkdir(qaRoot);
for (const file of ['fxmanifest.lua', 'README.md']) {
    await cp(path.join(root, 'lavender-qa', file), path.join(qaRoot, file));
}
await cp(path.join(root, 'dist', 'qa', 'server.js'), path.join(qaRoot, 'server.js'));
await cp(path.join(root, 'LICENSE'), path.join(qaRoot, 'LICENSE'));

await cp(path.join(root, 'setup.mjs'), path.join(releaseRoot, 'setup.mjs'));
const windows = path.join(releaseRoot, 'windows');
await mkdir(windows);
for (const file of ['README.md', 'build.cmd', 'capture.cpp', 'bridge.mjs', 'capture.mjs']) {
    await cp(path.join(root, 'windows', file), path.join(windows, file));
}
await cp(path.join(root, 'LICENSE'), path.join(windows, 'LICENSE'));

console.log(`Prepared .release/lavender-mcp-server ${manifest.version}.`);
