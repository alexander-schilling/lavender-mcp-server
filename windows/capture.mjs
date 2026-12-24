// Single local operation: reserve, request, release. No background server.
import { readFile, writeFile } from 'node:fs/promises';
import { withWindow } from './bridge.mjs';

async function main() {
    const [configPath, player, destination] = process.argv.slice(2);
    const serverId = Number(player);
    if (process.platform !== 'win32' || !configPath || !Number.isSafeInteger(serverId) ||
        serverId <= 0 || !destination?.toLowerCase().endsWith('.jpg')) {
        throw new Error('Usage: node windows/capture.mjs <local-lavender.cfg> <server-id> <new.jpg>');
    }
    const config = await readFile(configPath, 'utf8');
    function setting(name) {
        return config.match(new RegExp('^\\s*set\\s+' + name + '\\s+"?([^"\\s]+)', 'm'))?.[1];
    }
    const token = setting('lavender_mcp_token');
    const port = Number(setting('lavender_mcp_port') ?? 3414);
    if (!token || token.length < 32 || !Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error('Missing local MCP settings');
    }
    let id = 0;
    async function call(tool, args) {
        const response = await fetch('http://127.0.0.1:' + port + '/mcp', {
            method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
            headers: { Authorization: 'Bearer ' + token, Accept: 'application/json, text/event-stream',
                'Content-Type': 'application/json', 'MCP-Protocol-Version': '2025-11-25' },
            body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call',
                params: { name: 'lavender-qa.' + tool, arguments: args } }),
        });
        if (!response.ok) throw new Error('MCP returned HTTP ' + response.status);
        const raw = await response.text();
        const {result} = JSON.parse(raw.split('\n').find(s => s.startsWith('data: '))?.slice(6) ?? raw);
        if (!result) throw new Error('QA tool unavailable. Check the local Lavender version.');
        const first = result.content[0];
        if (result.isError) throw new Error(first.text.slice(0, 220));
        return first;
    }

    const caps = JSON.parse((await call('get_capabilities', {})).text);
    if (caps.windowMode !== 'companion-required') throw new Error('This server does not support window mode.');
    const {session} = JSON.parse((await call('begin_session', { serverId, alias: 'window-' + serverId })).text);
    try {
        const frame = await withWindow(session, serverId,
            () => call('capture_screenshot', { session, mode: 'window' }));
        if (frame?.type !== 'image' || frame.mimeType !== 'image/jpeg') throw new Error('Expected JPEG');
        await writeFile(destination, Buffer.from(frame.data, 'base64'), { flag: 'wx' });
        console.log('FiveM window JPEG saved via Lavender MCP.');
    } finally {
        await call('end_session', { session });
    }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
