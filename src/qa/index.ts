import type { ExternalToolDefinition } from '../server/exports';
import { captureProvider, currentGame } from './capture';
import { beginSession, endSession, inspectEntity, releaseSessions, screenshot } from './sessions';

const core = 'lavender-mcp-server';
const self = GetCurrentResourceName();
const session = { type: 'string', description: 'Short-lived ID from begin_session.' } as const;
const registered = new Set<string>();
const captureGuide = {
    game: 'Use game (default) for the 3D world, props, animations and camera framing. ' +
        'The game texture can omit HTML overlays even when visible. Never use it to verify NUI.',
    window: 'Use window for visible NUI such as inventory, phone, HUD or menus. ' +
        'Requires the Windows companion for this session, one loopback FiveM player and an unminimized game window. ' +
        'Keep the UI open. If unavailable, report NUI as unverified.',
};

function register(definition: ExternalToolDefinition, handler: (args: any) => unknown) {
    if (registered.has(definition.name)) return;
    const result = globalThis.exports[core].registerTool(definition, handler);
    if (!result?.ok) throw new Error(result?.error ?? 'Tool registration failed');
    registered.add(definition.name);
}

function install() {
    if (GetConvar('lavender_qa_local', '0') !== '1') return;
    try {
        if (GetResourceState(core) !== 'started' || !globalThis.exports[core].isAvailable()) return;
        register({
            name: 'get_capabilities',
            description: 'Choose a capture mode for QA and check provider detection. Detection alone does not verify capture.',
        }, () => ({ game: currentGame(), detectedProvider: captureProvider(),
            windowMode: process.platform === 'win32' && currentGame() === 'gta5' ? 'companion-required' : 'unsupported',
            captureGuide, ttlSeconds: 300 }));
        register({
            name: 'begin_session',
            description: 'Reserve one authorized QA connection for five minutes. Use a unique alias per client.',
            inputSchema: { serverId: { type: 'number', integer: true, min: 1 }, alias: { type: 'string' } },
        }, ({ serverId, alias }) => beginSession(serverId, alias));
        register({
            name: 'end_session',
            description: 'Release this QA reservation and discard pending captures.',
            inputSchema: { session },
        }, ({ session }) => endSession(session));
        register({
            name: 'inspect_entity',
            description: 'Inspect server-side OneSync state for the QA ped or a network entity within 50 m.',
            inputSchema: { session, netId: { type: 'number', integer: true, min: 1, optional: true } },
        }, ({ session, netId }) => inspectEntity(session, netId));
        register({
            name: 'capture_screenshot',
            description: `Capture one JPEG. ${captureGuide.game} ${captureGuide.window}`,
            inputSchema: {
                session,
                mode: {
                    type: 'enum', values: ['game', 'window'], optional: true,
                    description: 'game (default) for 3D scenes, window for visible NUI. No automatic fallback between modes.',
                },
            },
            timeoutMs: 12000,
        }, ({ session, mode }) => screenshot(session, mode));
    } catch (err) {
        console.warn('[lavender-qa] registration failed:', String(err));
    }
}

on('playerDropped', () => releaseSessions(Number(globalThis.source)));
on('onResourceStop', (name: string) => {
    if (name === core || name === self) {
        registered.clear();
        releaseSessions();
    }
});
on('lavender_mcp:requestToolRegistration', install);
on('onResourceStart', (name: string) => {
    if (name === self || name === core) setImmediate(install);
});
