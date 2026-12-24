import { execFileSync, spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

let root: string;
let target: string;
let bundle: string;
const local = 'lavender-mcp.cfg.local';
const dev = 'resources/[dev]';
const core = 'lavender-mcp-server';
const qa = 'lavender-qa';
const license = 'identifier.license:' + 'a'.repeat(40);

async function put(file: string, contents: string) {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, contents);
}

const read = (name: string) => readFile(path.join(target, name), 'utf8');
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
const run = (...args: string[]) => spawnSync(process.execPath, [path.join(bundle, 'setup.mjs'), ...args],
    { cwd: root, encoding: 'utf8' });
function install(...args: string[]) {
    const result = run('--target', target, ...args);
    expect(result.status, result.stderr).toBe(0);
    return result.stdout;
}

beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'lavender-setup-'));
    target = path.join(root, 'My server [local]');
    bundle = path.join(root, 'package');
    await mkdir(path.join(target, 'resources'), { recursive: true });
    await put(path.join(target, 'server.cfg'), '# local\n');
    await mkdir(bundle);
    await copyFile('setup.mjs', path.join(bundle, 'setup.mjs'));
    for (const name of [core, qa]) {
        const files = name === core ? ['EXTENDING.md', 'VALIDACION.md', 'THIRD_PARTY_LICENSES.txt',
            'runtime/luaExecutor.lua', 'dist/server.js', 'dist/client.js', 'lavender-qa/README.md'] : ['server.js'];
        for (const file of ['README.md', 'LICENSE', ...files]) await put(path.join(bundle, name, file), 'bundle');
        await put(path.join(bundle, name, 'fxmanifest.lua'), name + ' server.js');
    }
});
afterEach(async () => {
    if (path.dirname(root) === tmpdir() && path.basename(root).startsWith('lavender-setup-')) {
        await rm(root, { recursive: true, force: true });
    }
});

it('requires an explicit server, accepts relative paths and previews without writing', async () => {
    expect(run('--qa').status).not.toBe(0);
    expect(run('--target', root, '--qa').status).not.toBe(0);
    expect(run('--target', target, '--tester', license).status).not.toBe(0);
    expect(run('--target', target, '--qa', '--tester', 'builtin.everyone').status).not.toBe(0);
    const preview = run('--target', path.relative(root, target), '--qa', '--screencapture', '--dry-run');
    expect(preview.status, preview.stderr).toBe(0);
    expect(preview.stdout).toContain(qa);
    expect((await readdir(target)).sort()).toEqual(['resources', 'server.cfg']);
    expect(await readdir(path.join(target, 'resources'))).toEqual([]);
    expect(run('--target', path.relative(root, target), '--qa').status).toBe(0);
    expect(await read(dev + '/' + qa + '/server.js')).toBe('bundle');
});

it('adds QA to a core install, preserves credentials and does not grant player access by default', async () => {
    install();
    expect(await readdir(path.join(target, dev))).toEqual([core]);
    const initial = await read(local);
    expect(initial).toMatch(/set lavender_mcp_token "[0-9a-f]{64}"/);
    expect(initial).not.toContain('lavender_qa');
    const output = install('--qa');
    const cfg = await read(local);
    expect(cfg.startsWith(initial)).toBe(true);
    expect(cfg).toContain('set lavender_qa_local 1\nadd_ace resource.lavender-qa lavender_mcp.register_tool allow\nensure lavender-qa');
    expect(cfg).not.toContain('lavender_qa.target');
    expect(output).not.toContain(initial.split('"')[1]);
    expect(install('--qa')).toContain('Already up to date');
    expect(await read(local)).toBe(cfg);
    expect(await read('server.cfg')).toBe('# local\nexec ' + local + '\n');
    expect((await readdir(path.join(target, '.lavender'))).filter(s => s.startsWith('backup-'))).toHaveLength(2);
});

it('keeps private paths out of Git and appends only to a loaded private env file', async () => {
    git('init', '-q');
    await put(path.join(target, 'server.cfg'), 'exec "env.cfg"\n');
    await put(path.join(target, 'env.cfg'), '# existing\n');
    git('--literal-pathspecs', 'add', '--', path.relative(root, path.join(target, 'server.cfg')));
    const args = ['--qa', '--tester', license];
    expect(install(...args)).not.toContain(license);
    expect(install(...args)).toContain('Already up to date');
    expect(await read('server.cfg')).toBe('exec "env.cfg"\n');
    expect(await read('env.cfg')).toBe('# existing\nexec ' + local + '\n');
    expect((await read(local)).split('add_ace ' + license + ' lavender_qa.target allow')).toHaveLength(2);
    expect(git('--literal-pathspecs', 'ls-files', '--others', '--exclude-standard', '--', path.basename(target)).trim())
        .toBe(path.basename(target) + '/env.cfg');
}, 20000);

it('preserves tracked startup and refuses to overwrite a tracked installation', async () => {
    git('init', '-q');
    git('--literal-pathspecs', 'add', '--', path.relative(root, path.join(target, 'server.cfg')));
    expect(install('--qa')).toContain('Manual activation');
    expect(await read('server.cfg')).toBe('# local\n');
    git('--literal-pathspecs', 'add', '-f', '--', path.relative(root, path.join(target, dev, qa, 'server.js')));
    expect(run('--target', target, '--qa').stderr).toContain('tracked files');
}, 15000);

it('finds an existing core and provider in other groups and backs up the original with QA data', async () => {
    const previous = 'resources/[old]/[nested]/' + core;
    await put(path.join(target, previous, 'fxmanifest.lua'), "name 'lavender-mcp-server'");
    await put(path.join(target, previous, 'ma-qa-1.json'), '{}');
    await put(path.join(target, 'resources/screencapture/fxmanifest.lua'), 'existing');
    await put(path.join(target, 'server.cfg'), 'exec private/settings.cfg\n');
    const settings = 'set lavender_mcp_port 4001\nset lavender_mcp_token "' + 'x'.repeat(40) + '"\nensure ' + core;
    await put(path.join(target, 'private/settings.cfg'), settings);
    install('--qa', '--screencapture');
    expect(await read('private/settings.cfg')).toBe(settings);
    expect(await read(local)).not.toMatch(/lavender_mcp_(port|token)|ensure lavender-mcp-server/);
    expect(await read(local)).toContain('ensure screencapture');
    expect(await read('resources/screencapture/fxmanifest.lua')).toBe('existing');
    expect(await readdir(path.join(target, dev))).toEqual([qa]);
    expect(await read(previous + '/dist/server.js')).toBe('bundle');
    const [backup] = await readdir(path.join(target, '.lavender'));
    expect(await read('.lavender/' + backup + '/' + previous + '/ma-qa-1.json')).toBe('{}');
});

it('stops before replacement when the package is incomplete or the startup order is unsafe', async () => {
    await put(path.join(target, 'server.cfg'), 'ensure lavender-qa\n');
    expect(run('--target', target, '--qa').stderr).toContain('Move the existing');
    await put(path.join(target, 'server.cfg'), 'setr lavender_mcp_token unsafe\n');
    expect(run('--target', target, '--qa').stderr).toContain('Unsafe token');
    await put(path.join(target, 'server.cfg'), '# local\n');
    await put(path.join(bundle, qa, 'server.js'), '');
    expect(run('--target', target, '--qa').stderr).toContain('Empty package file');
    expect(await readdir(path.join(target, 'resources'))).toEqual([]);
    expect(await read('server.cfg')).toBe('# local\n');
    expect(await readdir(path.join(target, '.lavender'))).toEqual([]);
});

it('rejects linked resource groups before writing outside the target', async () => {
    await symlink(bundle, path.join(target, dev), 'junction');
    expect(run('--target', target, '--qa').stderr).toContain('Link or special file');
    expect(await read('server.cfg')).toBe('# local\n');
});
