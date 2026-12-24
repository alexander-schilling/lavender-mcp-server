#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

const core = 'lavender-mcp-server';
const qa = 'lavender-qa';
const provider = 'screencapture';
const config = 'lavender-mcp.cfg.local';
const local = '.lavender';
const archiveUrl = 'https://github.com/itschip/screencapture/releases/download/v0.18.1/screencapture.zip';
const archiveHash = 'fbc8acfe953cfab7bf5f35c808079eddc195800eeb86dc4a0247d3fe0a9b22df';
const help = [
    'node setup.mjs --target <server-data> --qa [--tester identifier.license:<hex>]',
    '  --target          Existing local directory containing server.cfg and resources/',
    '  --qa              Install and enable lavender-qa alongside the core',
    '  --tester          Authorize one test license. Without it, keep existing permissions',
    '  --screencapture   Install ScreenCapture 0.18.1 for FiveM if absent (requires --qa)',
    '  --window          Install the Windows companion outside resources (requires --qa)',
    '  --dry-run         Preview without writing, building or downloading anything',
    'Stop FXServer first. Only use on a trusted local development machine.',
].join('\n');

async function stat(file) {
    try {
        const entry = await lstat(file);
        if (!entry.isFile() && !entry.isDirectory()) throw Error('Link or special file refused: ' + file);
        return entry;
    } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
    }
}

async function contents(file) {
    if (!(await stat(file))) return '';
    return readFile(file, 'utf8');
}

async function requireDir(dir) {
    if (!(await stat(dir))?.isDirectory()) throw Error('Expected directory: ' + dir);
}

async function inventory(dir, prefix = '') {
    const result = [];
    for (const name of await readdir(path.join(dir, prefix))) {
        const relative = path.join(prefix, name);
        if (name === '.git') throw Error('Refusing to replace a Git checkout: ' + dir);
        if ((await stat(path.join(dir, relative))).isDirectory()) {
            result.push(...await inventory(dir, relative));
        } else result.push(relative);
    }
    return result;
}

// FiveM allows nested resource groups. Avoid installing a second copy under [dev].
async function locate(resources, wanted) {
    const found = new Map();
    async function scan(dir) {
        for (const name of await readdir(dir)) {
            const file = path.join(dir, name);
            if (wanted.includes(name.toLowerCase())) {
                await requireDir(file);
                if (found.has(name) || name !== name.toLowerCase()) throw Error('Ambiguous resource: ' + name);
                found.set(name, file);
            } else if (/^\[.+\]$/.test(name)) {
                await requireDir(file);
                await scan(file);
            }
        }
    }
    await scan(resources);
    return found;
}

async function gitSettings(root, destinations) {
    for (let dir = root; ; dir = path.dirname(dir)) {
        if (await stat(path.join(dir, '.git'))) break;
        if (dir === path.dirname(dir)) return { tracked: () => false };
    }
    const git = (...args) => execFileSync('git', ['--literal-pathspecs', ...args], {
        cwd: root, encoding: 'utf8', windowsHide: true,
    }).trim();
    const tracked = file => !!git('ls-files', '--', path.relative(root, file));
    const top = git('rev-parse', '--show-toplevel');
    const exclude = path.resolve(root, git('rev-parse', '--git-path', 'info/exclude'));
    const previous = await contents(exclude);
    const rules = [];
    for (const file of destinations) {
        if (tracked(file)) throw Error('Refusing to modify tracked files: ' + file);
        const relative = path.relative(top, file).split(path.sep).join('/');
        if (/[\r\n]/.test(relative)) throw Error('Invalid Git path');
        const rule = '/' + relative.replace(/[\\*?[\]]/g, '\\$&');
        if (!previous.split(/\r?\n/).includes(rule)) rules.push(rule);
    }
    return {
        tracked,
        async protect() {
            if (rules.length) {
                await mkdir(path.dirname(exclude), { recursive: true });
                await writeFile(exclude, '\n' + rules.join('\n') + '\n', { flag: 'a' });
            }
            for (const file of destinations) {
                // check-ignore does not support global --literal-pathspecs.
                execFileSync('git', ['check-ignore', '-q', '--', path.relative(root, file)], { cwd: root });
            }
        },
    };
}

const active = text => text.split(/\r?\n/).map(line => line.trim().replace(/\s+[#;].*$/, '')
    .replace(/"/g, '').replace(/\s+/g, ' ')).filter(line => line && !/^[#;]/.test(line));
const append = (text, lines) => lines.length ? text + (text && !text.endsWith('\n') ? '\n' : '') +
    lines.join('\n') + '\n' : text;

// Resolve local exec files in startup order. Never follow an include outside server-data.
async function startup(root, changes) {
    const visited = new Set();
    const lines = [];
    async function visit(file) {
        if (visited.has(file)) return;
        if (visited.size >= 128) throw Error('Too many configuration includes');
        visited.add(file);
        for (const line of active(changes.get(file) ?? await contents(file))) {
            if (!/^exec /i.test(line)) {
                lines.push(line);
                continue;
            }
            const name = line.slice(5);
            if (name.startsWith('@') || !/\.cfg(?:\.local)?$/i.test(name)) continue;
            const included = path.resolve(root, name);
            const relative = path.relative(root, included);
            if (path.isAbsolute(relative) || relative.startsWith('..' + path.sep)) continue;
            let current = root;
            for (const part of relative.split(path.sep)) {
                current = path.join(current, part);
                await stat(current);
            }
            await visit(included);
        }
    }
    await visit(path.join(root, 'server.cfg'));
    const hooked = visited.has(path.join(root, config));
    if (!hooked) await visit(path.join(root, config));
    return { lines, hooked, visited };
}

async function settings(root, options, git) {
    const server = path.join(root, 'server.cfg');
    const env = path.join(root, 'env.cfg');
    const cfg = path.join(root, config);
    const previous = await contents(cfg);
    const changes = new Map();
    const { lines, hooked, visited } = await startup(root, changes);
    if (lines.some(line => /^set[rs] lavender_mcp_token\b/i.test(line))) {
        throw Error('Unsafe token configuration. Use server-only set.');
    }
    const tokens = lines.filter(line => /^set lavender_mcp_token\b/i.test(line));
    const token = tokens[0]?.split(' ')[2];
    if (tokens.length && (tokens.length !== 1 || !token || token.length < 32 ||
        /^(REPLACE_|PASTE_THE_GENERATED_TOKEN_HERE)/i.test(token))) {
        throw Error('Invalid or duplicate Lavender token. Resolve the private configuration first.');
    }
    const ports = lines.filter(line => /^set lavender_mcp_port\b/i.test(line));
    const port = Number(ports[0]?.split(' ')[2]);
    if (ports.length && (ports.length > 1 || !Number.isInteger(port) || port < 1 || port > 65535)) {
        throw Error('Invalid or duplicate Lavender port.');
    }
    if (options.window && ((token && !active(previous).includes(tokens[0])) ||
        (ports.length && !active(previous).includes(ports[0])))) {
        console.warn('Window CLI requires a private cfg with the existing token and port. External settings were preserved.');
    }
    const additions = [];
    const add = command => { if (!lines.includes(command)) additions.push(command); };
    const started = name => lines.includes('ensure ' + name) || lines.includes('start ' + name);
    if (!token && started(core)) throw Error('Existing startup is missing its token. Check your cfg files.');
    if (!token) additions.push('set lavender_mcp_token "' + randomBytes(32).toString('hex') + '"');
    if (!ports.length) additions.push('set lavender_mcp_port 3414');
    for (const command of ['restart', 'refresh']) add('add_ace resource.' + core + ' command.' + command + ' allow');
    if (!started(core)) add('ensure ' + core);
    if (options.qa) {
        if (lines.some(line => /^set lavender_qa_local\b/.test(line) && line !== 'set lavender_qa_local 1')) {
            throw Error('QA disabled in existing configuration. Review lavender_qa_local first.');
        }
        add('set lavender_qa_local 1');
        add('add_ace resource.lavender-qa lavender_mcp.register_tool allow');
        if (options.tester) add('add_ace ' + options.tester + ' lavender_qa.target allow');
        if (options.screencapture && !started(provider)) add('ensure ' + provider);
        if (!started(qa)) add('ensure ' + qa);
    }
    if (additions.length) changes.set(cfg, append(previous, additions));
    const hook = 'exec ' + config;
    if (!hooked && (changes.has(cfg) || previous)) {
        if (visited.has(env) && (await stat(env))?.isFile() && !git.tracked(env)) {
            changes.set(env, append(await contents(env), [hook]));
        } else if (!git.tracked(server)) changes.set(server, append(await contents(server), [hook]));
        else console.log('Manual activation in private startup required: ' + hook);
    }
    const ordered = (await startup(root, changes)).lines;
    const first = name => ordered.findIndex(line => ['ensure ' + name, 'start ' + name].includes(line));
    if (!ordered.slice(0, first(core)).some(line => /^set lavender_mcp_token /i.test(line))) {
        throw Error('Configure the token before starting Lavender.');
    }
    if (options.qa) {
        const before = ordered.slice(0, first(qa));
        if (first(core) >= first(qa) || !before.includes('set lavender_qa_local 1') ||
            !before.includes('add_ace resource.lavender-qa lavender_mcp.register_tool allow')) {
            throw Error('Move the existing ensure lavender-qa after the core, QA switch and registration ACE.');
        }
    }
    return changes;
}

async function stageProvider(stage, work) {
    const response = await fetch(archiveUrl, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw Error('ScreenCapture download failed: HTTP ' + response.status);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (createHash('sha256').update(bytes).digest('hex') !== archiveHash) {
        throw Error('ScreenCapture checksum mismatch');
    }
    const zip = path.join(work, 'provider.zip');
    await writeFile(zip, bytes, { flag: 'wx' });
    if (process.platform === 'win32') {
        execFileSync('tar.exe', ['-xf', zip, '-C', work], { windowsHide: true });
    } else {
        execFileSync('unzip', ['-q', zip, '-d', work]);
    }
    await rename(path.join(work, provider), stage);
    for (const file of ['fxmanifest.lua', 'game/dist/client.js', 'game/dist/server.js', 'game/nui/dist/index.html']) {
        if (!(await stat(path.join(stage, file)))?.isFile()) throw Error('Incomplete ScreenCapture package');
    }
}

async function stageWindow(source, stage) {
    const files = ['bridge.mjs', 'capture.mjs', 'README.md', 'LICENSE'];
    for (const file of files) await writeFile(path.join(stage, file), await readFile(path.join(source, file)));
    const binary = 'bin/lavender-window.exe';
    if (!(await stat(path.join(source, binary)))) {
        execFileSync('cmd.exe', ['/d', '/c', 'build.cmd'], { cwd: source, windowsHide: true, stdio: 'inherit' });
    }
    await mkdir(path.join(stage, 'bin'));
    await writeFile(path.join(stage, binary), await readFile(path.join(source, binary)));
}

async function install() {
    const { values: options } = parseArgs({ options: {
        target: { type: 'string' }, qa: { type: 'boolean' }, tester: { type: 'string' },
        window: { type: 'boolean' }, screencapture: { type: 'boolean' },
        'dry-run': { type: 'boolean' }, help: { type: 'boolean' },
    } });
    if (options.help) return console.log(help);
    if (!options.target?.trim()) throw Error(help);
    if ((options.tester || options.screencapture || options.window) && !options.qa) throw Error('Use --qa first.');
    if (options.tester !== undefined) options.tester = options.tester.toLowerCase();
    if (options.tester !== undefined && !/^identifier\.license:[a-f0-9]{40}$/.test(options.tester)) {
        throw Error('Expected one identifier.license with 40 hexadecimal characters.');
    }
    if (options.window && (process.platform !== 'win32' || process.arch !== 'x64')) {
        throw Error('The FiveM window companion requires Windows x64.');
    }

    const root = await realpath(options.target);
    const resources = path.join(root, 'resources');
    await requireDir(resources);
    if (!(await stat(path.join(root, 'server.cfg')))?.isFile()) throw Error('Missing server.cfg in --target');
    const home = path.join(root, local);
    if (await stat(home)) await requireDir(home);
    if (await stat(path.join(home, 'setup.lock'))) throw Error('Setup already in progress. Check .lavender/setup.lock.');
    const bundle = await stat(path.join(import.meta.dirname, core, 'dist/server.js'))
        ? import.meta.dirname : path.join(import.meta.dirname, '.release');
    if (!(await stat(path.join(bundle, core, 'dist/server.js')))) {
        throw Error('Missing packaged resources. Run npm ci and npm run package in the fork first.');
    }

    const names = [core];
    if (options.qa) names.push(qa);
    if (options.screencapture) names.push(provider);
    const found = await locate(resources, names);
    const destinations = new Map();
    for (const name of names) {
        if (found.has(name)) {
            const manifest = await contents(path.join(found.get(name), 'fxmanifest.lua'));
            if (!manifest || (name === core && !manifest.includes(core)) ||
                (name === qa && !manifest.includes('server.js'))) throw Error('Unexpected manifest: ' + name);
            if (name === provider) {
                console.log('Keeping existing ' + name + ' at ' + found.get(name));
                continue;
            }
        }
        destinations.set(name, found.get(name) ?? path.join(resources, '[dev]', name));
    }
    if (options.window) destinations.set('windows', path.join(home, 'windows'));
    const git = await gitSettings(root, [home, path.join(root, config), ...destinations.values()]);
    const changes = await settings(root, options, git);
    console.log('Target:', root);
    for (const [name, dest] of destinations) console.log(name, '->', dest);
    for (const file of changes.keys()) console.log('Configure:', file);
    if (options.qa && !options.tester) console.log('No new player permissions. A tester needs lavender_qa.target.');
    if (options['dry-run']) return console.log('Preview only. No changes made.');

    await git.protect?.();
    await mkdir(home, { recursive: true, mode: 0o700 });
    const lock = path.join(home, 'setup.lock');
    await mkdir(lock);
    const work = path.join(home, 'stage-' + randomUUID());
    const backup = path.join(home, 'backup-' + randomUUID());
    const pending = [];
    const undo = [];
    try {
        await mkdir(work, { mode: 0o700 });
        for (const [name, dest] of destinations) {
            const stage = path.join(work, 'new-' + name);
            const source = path.join(bundle, name);
            const existing = await stat(dest);
            if (existing) {
                await requireDir(dest);
                await inventory(dest);
            }
            if (name === provider) {
                await stageProvider(stage, work);
            } else {
                await mkdir(stage);
                if (name === 'windows') await stageWindow(source, stage);
                else {
                    const files = name === core ? [
                        'fxmanifest.lua', 'README.md', 'LICENSE', 'EXTENDING.md', 'VALIDACION.md',
                        'THIRD_PARTY_LICENSES.txt', 'runtime/luaExecutor.lua', 'dist/server.js', 'dist/client.js',
                        'lavender-qa/README.md',
                    ] : ['fxmanifest.lua', 'README.md', 'LICENSE', 'server.js'];
                    for (const file of files) {
                        const output = path.join(stage, file);
                        await mkdir(path.dirname(output), { recursive: true });
                        const bytes = await readFile(path.join(source, file));
                        if (!bytes.length) throw Error('Empty package file: ' + file);
                        await writeFile(output, bytes);
                    }
                }
            }
            if (existing) {
                let unchanged = true;
                for (const relative of await inventory(stage)) {
                    const installed = path.join(dest, relative);
                    if (!(await stat(installed)) ||
                        !(await readFile(installed)).equals(await readFile(path.join(stage, relative)))) {
                        unchanged = false;
                        break;
                    }
                }
                if (unchanged) continue;
            }
            pending.push({ dest, stage, existing });
        }
        for (const [dest, value] of changes) {
            const stage = path.join(work, path.basename(dest));
            const existing = await stat(dest);
            const mode = existing && path.basename(dest) !== config ? existing.mode & 0o777 : 0o600;
            await writeFile(stage, value, { mode, flag: 'wx' });
            pending.push({ dest, stage, existing });
        }
        // Keep old directories intact, including local QA evidence. Install startup hooks last.
        for (const { dest, stage, existing } of pending) {
            await mkdir(path.dirname(dest), { recursive: true });
            if (existing) {
                const saved = path.join(backup, path.relative(root, dest));
                await mkdir(path.dirname(saved), { recursive: true, mode: 0o700 });
                await rename(dest, saved);
                undo.push(() => rename(saved, dest));
            }
            await rename(stage, dest);
            undo.push(() => rename(dest, stage));
        }
        if (await stat(backup)) console.log('Private backup:', backup);
        console.log(pending.length ? 'Installed. Start FXServer and check lavender_mcp_status.' : 'Already up to date.');
    } catch (error) {
        for (const restore of undo.reverse()) {
            try { await restore(); }
            catch { console.error('Rollback incomplete. Inspect private backup:', backup); }
        }
        throw error;
    } finally {
        await rm(work, { recursive: true, force: true });
        await rm(lock, { recursive: true });
    }
}

install().catch(error => {
    console.error('Setup failed:', error.message);
    process.exitCode = 1;
});
