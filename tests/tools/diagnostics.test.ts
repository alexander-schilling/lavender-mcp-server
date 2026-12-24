import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { captureConsoleChunk, consolePage, consoleCursor, resetConsoleCaptureForTests } from '../../src/server/util/consoleCapture';
import { registerResourceTools } from '../../src/server/tools/resources';
import { registerListClients } from '../../src/server/tools/listClients';
import { registerGetConsoleLogs } from '../../src/server/tools/getConsoleLogs';
import { applyToolsTo, unregisterByResource, BUILTIN_RESOURCE } from '../../src/server/registry';

let events: EventEmitter;
const tools: Record<string, Function> = {};
const target = { name: 'foo', verify: true, timeoutMs: 500 };
const read = (result: any) => JSON.parse(result.content[0].text);

beforeEach(() => {
    vi.useFakeTimers();
    resetConsoleCaptureForTests();
    events = new EventEmitter();
    vi.stubGlobal('on', events.on.bind(events));
    vi.stubGlobal('removeEventListener', events.off.bind(events));
    vi.stubGlobal('GetResourceState', () => 'started');
    vi.stubGlobal('GetCurrentResourceName', () => 'lavender-mcp-server');
    vi.stubGlobal('ExecuteCommand', vi.fn());
    registerResourceTools();
    registerListClients();
    registerGetConsoleLogs();
    applyToolsTo({ registerTool: (name: string, _: unknown, fn: Function) => { tools[name] = fn; } } as any);
});

afterEach(() => {
    expect(events.eventNames()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    unregisterByResource(BUILTIN_RESOURCE);
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

it('pages same-time entries, respects filters and advances across nonmatches', () => {
    const cursor = read(tools.get_console_logs({})).cursor;
    captureConsoleChunk('foo', 'a\nb\nc\n', 1);
    captureConsoleChunk('bar', 'd\n', 1);
    const page = read(tools.get_console_logs({ lines: 2, cursor, channel: 'FOO' }));
    expect(page.entries.map((e: any) => e.message)).toEqual(['a', 'b']);
    expect(page.hasMore).toBe(true);
    const tail = consolePage(2, page.cursor, undefined, 'foo');
    expect(tail.entries.map(e => e.message)).toEqual(['c']);
    expect(tail.cursor).toBe(consoleCursor());
    expect(consolePage(1, cursor, 'error').cursor).toBe(consoleCursor());
    expect(consolePage(1).entries[0].message).toBe('d');
});

it('reports buffer overflow and resource reset', () => {
    const cursor = consoleCursor();
    captureConsoleChunk('test', 'entry\n'.repeat(1001));
    expect(consolePage(1, cursor)).toMatchObject({ gap: true, hasMore: true });
    resetConsoleCaptureForTests();
    expect(consolePage(1, cursor).gap).toBe(true);
});

it('requires an actual cycle and rejects a second command while verifying', async () => {
    const pending = tools.restart_resource(target);
    events.emit('onResourceStart', 'foo');
    await expect(tools.restart_resource({name:'foo'})).rejects.toThrow('already');
    await vi.advanceTimersByTimeAsync(500);
    const result = await pending;
    expect(result.isError).toBe(true);
    expect(read(result)).toMatchObject({ restartObserved: false, state: 'started' });
    expect(read(await tools.restart_resource({name:'foo'})).issued).toBe(true);
});

it('subscribes before issuing the command and reports only new errors for this resource', async () => {
    captureConsoleChunk('script:foo', '^1old\n');
    vi.stubGlobal('ExecuteCommand', () => {
        events.emit('onResourceStop', 'foo');
        events.emit('onResourceStop', 'other');
        events.emit('onResourceStart', 'foo');
    });
    const pending = tools.restart_resource(target);
    captureConsoleChunk('script:foobar', '^1other\n');
    captureConsoleChunk('script:foo', 'SCRIPT ERROR fresh\n');
    await vi.advanceTimersByTimeAsync(250);
    const result = await pending;
    expect(result.isError).toBe(true);
    expect(read(result)).toMatchObject({
        restartObserved: true, otherStopsObserved: ['other'], errorCount: 1,
        newErrors: [{ message: 'SCRIPT ERROR fresh' }],
    });
});

it('cleans up after a thrown command and verifies a subsequent clean restart', async () => {
    vi.stubGlobal('ExecuteCommand', () => { throw Error('denied'); });
    await expect(tools.restart_resource(target)).rejects.toThrow('denied');
    vi.stubGlobal('ExecuteCommand', vi.fn());
    const pending = tools.restart_resource(target);
    events.emit('onResourceStop', 'foo');
    events.emit('onResourceStart', 'foo');
    await vi.advanceTimersByTimeAsync(250);
    expect((await pending).isError).toBeUndefined();
});

it('avoids looking up names and identifiers in summary mode', async () => {
    vi.stubGlobal('GetNumPlayerIndices', () => 1);
    vi.stubGlobal('GetPlayerFromIndex', () => '12');
    vi.stubGlobal('GetPlayerPing', () => 20);
    expect(read(await tools.list_clients({summary:true})).players).toEqual([{serverId:12, ping:20}]);
    vi.stubGlobal('GetPlayerName', () => 'dev');
    vi.stubGlobal('GetNumPlayerIdentifiers', () => 0);
    expect(read(await tools.list_clients({})).players[0]).toMatchObject({name:'dev',identifiers:{}});
});
