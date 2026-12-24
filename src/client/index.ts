import { EVENT_RESULT, EVENT_TRIGGER } from '../shared/events';
import { executeJavaScript } from '../shared/javascriptExecutor';
import { executeLuaInCurrentRuntime, type ExecResult } from '../shared/luaExecutor';

type CallbackHandler = (...args: unknown[]) => unknown[] | Promise<unknown[]>;

const handlers = new Map<string, CallbackHandler>();

function registerClientCallback(name: string, handler: CallbackHandler): void {
    handlers.set(name, handler);
}

onNet(EVENT_TRIGGER, async (name: string, requestId: number, ...args: unknown[]) => {
    const handler = handlers.get(name);
    if (!handler) {
        emitNet(EVENT_RESULT, requestId, {
            ok: false,
            error: `Unknown client callback: ${name}`,
        });
        return;
    }
    try {
        const result = await handler(...args);
        emitNet(EVENT_RESULT, requestId, ...result);
    } catch (err) {
        const msg = err instanceof Error ? (err.stack ?? err.message) : String(err);
        emitNet(EVENT_RESULT, requestId, { ok: false, error: msg });
    }
});

registerClientCallback('execute_code', async (code, language) => [
    await executeCodeOnClient(code, language),
]);

export async function executeCodeOnClient(code: unknown, language: unknown): Promise<ExecResult> {
    if (language === 'lua') {
        return executeLuaInCurrentRuntime(String(code));
    }
    if (language !== undefined && language !== 'javascript') {
        return { ok: false, error: `Unsupported code language: ${String(language)}` };
    }
    return executeJavaScript(String(code));
}
