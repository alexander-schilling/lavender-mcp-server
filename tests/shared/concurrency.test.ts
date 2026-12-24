import { afterEach, expect, it, vi } from 'vitest';
import { runOnServer } from '../../src/server/tools/executeCode';

afterEach(() => vi.unstubAllGlobals());

it.each(['server', 'client'])('isolates overlapping JS calls on %s', async (runtime) => {
    vi.stubGlobal('onNet', vi.fn());
    const { executeCodeOnClient } = await import('../../src/client/index');
    const run = async (code: string) => {
        if (runtime === 'client') return executeCodeOnClient(code, 'javascript');
        const response = await runOnServer(code, 'javascript');
        return JSON.parse(response.content[0].text.slice('[server]\n'.length));
    };
    const log = vi.fn(), warn = vi.fn(), error = vi.fn();
    vi.stubGlobal('console', { log, warn, error });
    for (const first of [true, false]) {
        const releases: Function[] = [];
        vi.stubGlobal('hold', () => new Promise(resolve => releases.push(resolve)));
        const a = run('console.log("A"); return hold().then(() => console.warn("a"))');
        const b = run('console.log("B"); return hold().then(() => {console.error("b");throw Error("B")})');
        expect(console.log).toBe(log);
        releases[first ? 0 : 1]();
        await (first ? a : b);
        releases[first ? 1 : 0]();
        expect(await a).toMatchObject({ ok: true, output: ['A', '[WARN] a'] });
        expect(await b).toMatchObject({ ok: false, output: ['B', '[ERROR] b'] });
        expect(console).toEqual({ log, warn, error });
    }
    expect(log).toHaveBeenCalledTimes(4);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(error).toHaveBeenCalledTimes(2);
    expect(await run('const a = {n: 2n}; a.a = a; console.log(a); return 7')).toMatchObject({ ok: true });
});
