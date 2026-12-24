import { afterEach, describe, expect, it, vi } from 'vitest';
import { runOnClients, runOnServer } from '../../src/server/tools/executeCode';
import { initRpc } from '../../src/server/rpc';
import { LUA_EXECUTOR_EXPORT } from '../../src/shared/luaExecutor';

afterEach(() => {
    delete (globalThis as { source?: unknown }).source;
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('execute_code server language dispatch', () => {
    it('preserves JavaScript execution', async () => {
        const result = await runOnServer('return 6 * 7', 'javascript');

        expect(result).not.toHaveProperty('isError');
        expect(JSON.parse(result.content[0].text.split('\n').slice(1).join('\n'))).toEqual({
            ok: true,
            value: '42',
        });
    });

    it('dispatches Lua to the shared runtime export', async () => {
        const evaluator = vi.fn(async () => ({ ok: true, value: '42', output: ['lua output'] }));
        vi.stubGlobal('GetCurrentResourceName', () => 'lavender-mcp-server');
        vi.stubGlobal('exports', {
            'lavender-mcp-server': { [LUA_EXECUTOR_EXPORT]: evaluator },
        });

        const result = await runOnServer('print("lua output"); return 42', 'lua');

        expect(result).not.toHaveProperty('isError');
        expect(evaluator).toHaveBeenCalledWith('print("lua output"); return 42');
        expect(JSON.parse(result.content[0].text.split('\n').slice(1).join('\n'))).toEqual({
            ok: true,
            value: '42',
            output: ['lua output'],
        });
    });

    it('marks Lua failures as MCP errors', async () => {
        vi.stubGlobal('GetCurrentResourceName', () => 'lavender-mcp-server');
        vi.stubGlobal('exports', {
            'lavender-mcp-server': {
                [LUA_EXECUTOR_EXPORT]: () => ({ ok: false, error: 'compile failed' }),
            },
        });

        const result = await runOnServer('not valid', 'lua');

        expect(result).toMatchObject({ isError: true });
        expect(result.content[0].text).toContain('compile failed');
    });

    it('forwards the selected language through the existing client callback bus', async () => {
        let resultHandler: ((requestId: number, ...args: unknown[]) => void) | undefined;
        const emitNet = vi.fn();
        vi.stubGlobal('getPlayers', () => ['12']);
        vi.stubGlobal('onNet', (_event: string, handler: typeof resultHandler) => {
            resultHandler = handler;
        });
        vi.stubGlobal('emitNet', emitNet);
        vi.stubGlobal('on', vi.fn());
        initRpc();

        const pending = runOnClients([12], 'lua', 'return 42', 1000);
        expect(emitNet).toHaveBeenCalledWith(
            'lavender_mcp:cb:trigger',
            12,
            'execute_code',
            1,
            'return 42',
            'lua',
        );

        (globalThis as { source?: number }).source = 12;
        resultHandler?.(1, { ok: true, value: '42' });
        const result = await pending;
        expect(JSON.parse(result.content[0].text)).toEqual([
            { serverId: 12, ok: true, value: '42' },
        ]);
    });
});

it('does not wait indefinitely for yielding server code or report a cancellation', async () => {
    vi.useFakeTimers();
    let rejectLate!: (error: Error) => void;
    vi.stubGlobal('GetCurrentResourceName', () => 'lavender');
    vi.stubGlobal('exports', { lavender: {
        [LUA_EXECUTOR_EXPORT]: () => new Promise((_, reject) => { rejectLate = reject; }),
    } });
    const pending = runOnServer('Wait(500)', 'lua', 100);
    await vi.advanceTimersByTimeAsync(100);
    const result = await pending;
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('may still be running');
    rejectLate(new Error('late'));
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
    const js = runOnServer('return new Promise(() => {})', 'javascript', 100);
    await vi.advanceTimersByTimeAsync(100);
    expect((await js).isError).toBe(true);
    const timely = runOnServer('return new Promise(r => setTimeout(() => r(42), 99))', 'javascript', 100);
    await vi.advanceTimersByTimeAsync(99);
    expect((await timely).isError).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
});

it('preserves successful rows, validates client results and closes requests on drop', async () => {
    vi.useFakeTimers();
    const emit = vi.fn();
    const events: Record<string, Function> = {};
    const register = (name: string, fn: Function) => { events[name] = fn; };
    vi.stubGlobal('onNet', register);
    vi.stubGlobal('on', register);
    vi.stubGlobal('emitNet', emit);
    vi.stubGlobal('getPlayers', () => ['1','2','3','4']);
    initRpc();
    const batch = runOnClients([1,2,3,4,5], 'lua', 'return 42', 100);
    vi.stubGlobal('source', 1);
    events['lavender_mcp:cb:result'](emit.mock.calls[0][3], { ok: true, serverId: 66, value: '42' });
    vi.stubGlobal('source', 2);
    events['lavender_mcp:cb:result'](emit.mock.calls[1][3], {});
    vi.stubGlobal('source', 3);
    events.playerDropped();
    await vi.advanceTimersByTimeAsync(100);
    const result = await batch;
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0].text)).toEqual([
        { serverId: 1, ok: true, value: '42' },
        { serverId: 2, ok: false, error: 'Invalid client response' },
        { serverId: 3, ok: false, error: expect.stringContaining('disconnected') },
        { serverId: 4, ok: false, error: expect.stringContaining('100ms') },
        { serverId: 5, ok: false, error: 'player not connected' },
    ]);
    expect(vi.getTimerCount()).toBe(0);
});
