import { safeStringify } from './stringify';
import type { ExecResult } from './luaExecutor';

export async function executeJavaScript(code: string): Promise<ExecResult> {
    const output: string[] = [];
    const localConsole = Object.create(console);
    let active = true;
    for (const method of ['log', 'warn', 'error'] as const) {
        const forward = console[method].bind(console);
        const prefix = method === 'log' ? '' : '[' + method.toUpperCase() + '] ';
        localConsole[method] = (...args: unknown[]) => {
            if (active && output.length < 500) {
                const line = args.map((v) =>
                    typeof v === 'object' ? safeStringify(v) : String(v)
                ).join(' ');
                output.push((prefix + line).slice(0, 8192));
            }
            forward(...args);
        };
    }

    try {
        const value = await new Function('console', code)(localConsole);
        return { ok: true, value: safeStringify(value), output: output.length ? output : undefined };
    } catch (err) {
        const error = err instanceof Error ? (err.stack ?? err.message) : String(err);
        return { ok: false, error, output: output.length ? output : undefined };
    } finally {
        active = false;
    }
}
