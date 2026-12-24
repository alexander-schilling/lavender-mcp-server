import { EventEmitter, once } from 'node:events';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { registerExports } from '../src/server/exports';
import { listToolSummaries, unregisterByResource } from '../src/server/registry';
import { createHttpApp } from '../src/server/http';
import { beginSession, endSession, inspectEntity, releaseSessions, screenshot } from '../src/qa/sessions';
import { captureProvider, currentGame } from '../src/qa/capture';

const core = 'lavender-mcp-server';
const qa = 'lavender-qa';
const data = Buffer.from([0xff, 0xd8, 1, 2, 0xff, 0xd9]).toString('base64');
const uri = 'data:image/jpeg;base64,' + data;
let game: string;
let events: EventEmitter;
let api: any;

beforeEach(() => {
    game = 'gta5';
    events = new EventEmitter();
    api = Object.assign((name: string, fn: Function) => { api[core][name] = fn; }, {
        [core]: {},
        screencapture: { serverCapture: vi.fn((_id, _opts, cb) => cb(uri)) },
        'screenshot-basic': { requestClientScreenshot: vi.fn((_id, _opts, cb) => cb(false, uri)) },
    });
    vi.stubGlobal('exports', api);
    vi.stubGlobal('on', events.on.bind(events));
    vi.stubGlobal('GetResourceState', () => 'started');
    vi.stubGlobal('GetConvar', (name: string) => name === 'gamename' ? game : '1');
    vi.stubGlobal('getPlayers', () => ['1', '2']);
    vi.stubGlobal('IsPlayerAceAllowed', (id: string) => id === '1');
});

afterEach(() => {
    releaseSessions();
    unregisterByResource(qa);
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

it('rejects unavailable, unauthorized and already reserved clients, and expires aliases', () => {
    vi.useFakeTimers();
    expect(() => beginSession(2, 'B')).toThrow('authorized');
    expect(() => beginSession(99, 'missing')).toThrow('disconnected');
    const { session } = beginSession(1, 'A');
    expect(() => beginSession(1, 'other')).toThrow('in use');
    vi.advanceTimersByTime(300000);
    expect(endSession(session)).toEqual({ released: false });
    expect(beginSession(1, 'A').session).not.toBe(session);
});

it('only inspects network entities near the session ped in its bucket', () => {
    const { session } = beginSession(1, 'A');
    vi.stubGlobal('GetPlayerPed', () => 10);
    vi.stubGlobal('NetworkGetEntityFromNetworkId', () => 11);
    vi.stubGlobal('DoesEntityExist', () => true);
    vi.stubGlobal('GetEntityRoutingBucket', () => 0);
    vi.stubGlobal('GetPlayerRoutingBucket', () => 0);
    vi.stubGlobal('GetEntityCoords', (e: number) => [e === 10 ? 0 : 51, 0, 0]);
    for (const name of ['GetEntityType','GetEntityModel','GetEntityHeading',
        'NetworkGetNetworkIdFromEntity','NetworkGetEntityOwner']) vi.stubGlobal(name, () => 1);
    expect(inspectEntity(session)).toMatchObject({ serverId: 1, alias: 'A', coords: [0,0,0] });
    expect(() => inspectEntity(session, 11)).toThrow('50 m');
    vi.stubGlobal('GetPlayerRoutingBucket', () => 2);
    expect(() => inspectEntity(session, 11)).toThrow('bucket');
});

it('selects the RedM adapter, rejects malformed and oversized results and rechecks ACE', async () => {
    game = 'rdr3';
    const { session } = beginSession(1, 'B');
    expect(captureProvider()).toBe('screenshot-basic');
    expect((await screenshot(session)).content[0].data).toBe(data);
    expect(api['screenshot-basic'].requestClientScreenshot).toHaveBeenCalledWith(
        1, { encoding:'jpg', quality:0.8 }, expect.any(Function));
    for (const value of ['bad', 'A'.repeat(3000000)]) {
        api['screenshot-basic'].requestClientScreenshot.mockImplementationOnce((_: any, __: any, cb: Function) => cb(false, value));
        await expect(screenshot(session)).rejects.toThrow();
    }
    const pending = screenshot(session);
    vi.stubGlobal('IsPlayerAceAllowed', () => false);
    await expect(pending).rejects.toThrow('authorized');
    vi.stubGlobal('GetResourceState', () => 'missing');
    expect(captureProvider()).toBeNull();
});

it('bounds pending captures and discards late callbacks after disconnect', async () => {
    vi.useFakeTimers();
    let late!: Function;
    api.screencapture.serverCapture.mockImplementation((_: any, __: any, cb: Function) => { late = cb; });
    const { session } = beginSession(1, 'A');
    const timeout = expect(screenshot(session)).rejects.toThrow('timed out');
    await expect(screenshot(session)).rejects.toThrow('pending');
    await vi.advanceTimersByTimeAsync(10000);
    await timeout;
    late(uri);
    const pending = screenshot(session);
    releaseSessions(1);
    await expect(pending).rejects.toThrow('ended');
    late(uri);
    expect(vi.getTimerCount()).toBe(0);
    await expect(screenshot(session)).rejects.toThrow('expired');
});

it('passes image content through real tool registration and loopback MCP with simulated Cfx', async () => {
    let resource = core;
    vi.stubGlobal('GetCurrentResourceName', () => resource);
    vi.stubGlobal('GetInvokingResource', () => qa);
    vi.stubGlobal('IsPrincipalAceAllowed', () => false);
    registerExports();
    resource = qa;
    await import('../src/qa/index');
    api[core].isAvailable = () => true;
    events.emit('lavender_mcp:requestToolRegistration');
    expect(listToolSummaries()).toHaveLength(0);
    vi.stubGlobal('IsPrincipalAceAllowed', () => true);
    events.emit('onResourceStart', qa);
    await new Promise<void>(resolve => setImmediate(resolve));
    events.emit('lavender_mcp:requestToolRegistration');
    expect(listToolSummaries()).toHaveLength(5);
    const token = 'x'.repeat(32);
    const server = createHttpApp(token).listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
        const address = server.address();
        if (!address || typeof address === 'string') throw Error('missing port');
        const request = async (method: string, params: object) => {
            const response = await fetch('http://127.0.0.1:' + address.port + '/mcp', {
                method: 'POST',
                headers: { Authorization: 'Bearer ' + token, Accept: 'application/json, text/event-stream',
                    'Content-Type': 'application/json', 'MCP-Protocol-Version': '2025-11-25' },
                body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
            });
            const body = await response.text();
            const json = JSON.parse(body.split('\n').find(s => s.startsWith('data: '))?.slice(6) ?? body);
            expect(json.error).toBeUndefined();
            return json.result;
        };
        const call = (name: string, args: object) =>
            request('tools/call', { name: qa + '.' + name, arguments: args });
        const { tools } = await request('tools/list', {});
        const capture = tools.find((tool: { name: string }) => tool.name === qa + '.capture_screenshot');
        expect(capture.inputSchema.properties.mode.description).toMatch(/game.*default.*window.*NUI/i);
        const capabilities = async () => JSON.parse((await call('get_capabilities', {})).content[0].text);
        const caps = await capabilities();
        expect(caps.detectedProvider).toBe('screencapture');
        expect(caps.captureGuide.game).toMatch(/3D.*omit HTML/);
        expect(caps.captureGuide.window).toMatch(/NUI.*Windows companion/);
        for (const guide of Object.values(caps.captureGuide)) expect(capture.description).toContain(guide);
        game = 'rdr3';
        expect(await capabilities()).toMatchObject({ windowMode: 'unsupported', detectedProvider: 'screenshot-basic' });
        game = 'gta5';
        const started = await call('begin_session', { serverId: 1, alias: 'A' });
        const { session } = JSON.parse(started.content[0].text);
        expect(await call('capture_screenshot', { session })).toMatchObject({
            content: [{ type: 'image', mimeType: 'image/jpeg', data }],
        });
        vi.stubGlobal('source', 1);
        events.emit('playerDropped');
        expect((await call('capture_screenshot', { session })).isError).toBe(true);
        events.emit('onResourceStop', core);
        unregisterByResource(qa);
        events.emit('lavender_mcp:requestToolRegistration');
        expect(listToolSummaries()).toHaveLength(5);
        resource = core;
        events.emit('onResourceStop', qa);
        expect(listToolSummaries()).toHaveLength(0);
    } finally {
        server.close();
    }
});

it('treats the implicit FiveM gamename like the main MCP', () => {
    game = '';
    expect(currentGame()).toBe('gta5');
    expect(captureProvider()).toBe('screencapture');
});

it('requests the CEF JPEG subtype and rejects a PNG labelled as JPEG', async () => {
    const { session } = beginSession(1, 'mime');
    api.screencapture.serverCapture.mockImplementationOnce((_: any, __: any, cb: Function) =>
        cb('data:image/jpeg;base64,iVBORw0KGgo='));
    await expect(screenshot(session)).rejects.toThrow('Invalid JPEG');
    expect(api.screencapture.serverCapture).toHaveBeenCalledWith(1,
        { encoding: 'jpeg', maxWidth: 1280, maxHeight: 720 }, expect.any(Function), 'base64');
    expect((await screenshot(session)).content[0].mimeType).toBe('image/jpeg');
});
