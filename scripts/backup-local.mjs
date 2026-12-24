import { constants } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const [source, destination] = process.argv.slice(2);
if (!source || !destination) throw Error('Usage: node scripts/backup-local.mjs <resource> <new-backup-dir>');
const root = await realpath(source);
const target = path.join(await realpath(path.dirname(destination)), path.basename(destination));
if (path.basename(root) !== 'lavender-mcp-server' || !path.relative(root, target).startsWith('..' + path.sep)) {
    throw Error('Select the installed lavender-mcp-server and a separate new directory on the same drive');
}
if (!(await readFile(path.join(root, 'fxmanifest.lua'), 'utf8')).includes('lavender-mcp-server')) {
    throw Error('Unexpected manifest');
}
await mkdir(target);
const records = [];
const digest = async file => createHash('sha256').update(await readFile(file)).digest('hex');

async function backup(relative) {
    for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
        const name = path.join(relative, entry.name);
        const evidence = /^(ma-qa-|ma[0-9]+-).*\.json$/i.test(entry.name);
        const file = path.join(root, name);
        const saved = path.join(evidence ? 'evidence' : 'resource', name);
        const copy = path.join(target, saved);
        if (entry.isDirectory()) {
            await backup(name);
        } else if (entry.isFile()) {
            await mkdir(path.dirname(copy), { recursive: true });
            await copyFile(file, copy, constants.COPYFILE_EXCL);
            const sha256 = await digest(file);
            if (sha256 !== await digest(copy)) throw Error('Backup mismatch for ' + name);
            records.push({ name, saved, sha256 });
        } else {
            throw Error('Refusing to follow a link or special file: ' + name);
        }
    }
}
await backup('');
await writeFile(path.join(target, 'manifest.json'), JSON.stringify(records, null, 2), { flag: 'wx' });
console.log('Verified files:', records.length, 'QA files:', records.filter(r => r.saved.startsWith('evidence')).length);
