import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, it } from 'vitest';

it('backs up a fake installation without mixing QA files or replacing previous copies', async () => {
    const root = await mkdtemp(path.resolve('.backup-test-'));
    const source = path.join(root, 'lavender-mcp-server');
    const dest = path.join(root, 'copy');
    const backup = (dir: string) => execFileSync(process.execPath,
        ['scripts/backup-local.mjs', source, dir], { stdio: 'pipe' });
    try {
        await mkdir(source);
        await mkdir(path.join(source, 'dist'));
        await writeFile(path.join(source, 'fxmanifest.lua'), "name 'lavender-mcp-server'");
        await writeFile(path.join(source, 'dist', 'server.js'), 'test');
        await writeFile(path.join(source, 'ma-qa-1.json'), '{}');
        await writeFile(path.join(source, 'ma23-2.json'), '[]');
        await writeFile(path.join(source, 'ma34-3.json'), '[]');
        expect(() => backup(path.join(source, 'nested'))).toThrow();
        expect(backup(dest).toString()).toContain('QA files: 3');
        expect(await readFile(path.join(dest, 'resource', 'dist', 'server.js'), 'utf8')).toBe('test');
        expect(await readFile(path.join(dest, 'evidence', 'ma23-2.json'), 'utf8')).toBe('[]');
        expect(await readFile(path.join(source, 'ma-qa-1.json'), 'utf8')).toBe('{}');
        const manifest = JSON.parse(await readFile(path.join(dest, 'manifest.json'), 'utf8'));
        expect(manifest).toHaveLength(5);
        expect(manifest.every((item: any) => /^[0-9a-f]{64}$/.test(item.sha256))).toBe(true);
        expect(() => backup(dest)).toThrow();
    } finally {
        if (path.dirname(root) === process.cwd() && path.basename(root).startsWith('.backup-test-')) {
            await rm(root, { recursive: true, force: true });
        }
    }
});
