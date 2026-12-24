import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    executeLuaInCurrentRuntime,
    LUA_EXECUTOR_EXPORT,
} from '../../src/shared/luaExecutor';

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('Lua runtime bridge', () => {
    it('invokes the current resource Lua export and normalises its result', async () => {
        const evaluator = vi.fn(() => ({
            ok: true,
            value: '{["answer"] = 42}',
            output: ['hello', 123],
        }));
        vi.stubGlobal('GetCurrentResourceName', () => 'lavender-mcp-server');
        vi.stubGlobal('exports', {
            'lavender-mcp-server': { [LUA_EXECUTOR_EXPORT]: evaluator },
        });

        expect(await executeLuaInCurrentRuntime('return { answer = 42 }')).toEqual({
            ok: true,
            value: '{["answer"] = 42}',
            output: ['hello'],
        });
        expect(evaluator).toHaveBeenCalledWith('return { answer = 42 }');
    });

    it('returns a useful error when the Lua evaluator is unavailable', async () => {
        vi.stubGlobal('GetCurrentResourceName', () => 'lavender-mcp-server');
        vi.stubGlobal('exports', { 'lavender-mcp-server': {} });

        expect(await executeLuaInCurrentRuntime('return 1')).toMatchObject({
            ok: false,
            error: expect.stringContaining('Lua evaluator is unavailable'),
        });
    });

    it('rejects malformed evaluator results and thrown bridge errors', async () => {
        vi.stubGlobal('GetCurrentResourceName', () => 'lavender-mcp-server');
        vi.stubGlobal('exports', {
            'lavender-mcp-server': {
                [LUA_EXECUTOR_EXPORT]: vi
                    .fn()
                    .mockReturnValueOnce('bad')
                    .mockImplementationOnce(() => {
                        throw new Error('bridge failed');
                    }),
            },
        });

        expect(await executeLuaInCurrentRuntime('return 1')).toEqual({
            ok: false,
            error: 'Lua evaluator returned an invalid result.',
        });
        expect(await executeLuaInCurrentRuntime('return 2')).toMatchObject({
            ok: false,
            error: expect.stringContaining('bridge failed'),
        });
    });

    it('awaits both resolution and rejection of yielded exports', async () => {
        vi.stubGlobal('GetCurrentResourceName', () => 'lavender');
        vi.stubGlobal('exports', { lavender: {
            [LUA_EXECUTOR_EXPORT]: vi.fn()
                .mockResolvedValueOnce({ ok: true, value: '42', output: ['a', 'b'] })
                .mockRejectedValueOnce(new Error('async failed')),
        } });
        await expect(executeLuaInCurrentRuntime('Wait(1) return 42')).resolves.toEqual({
            ok: true, value: '42', output: ['a', 'b'],
        });
        await expect(executeLuaInCurrentRuntime('Wait(1) error()')).resolves.toMatchObject({
            ok: false, error: expect.stringContaining('async failed'),
        });
    });
});
