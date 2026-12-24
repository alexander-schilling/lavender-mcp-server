import { z } from 'zod';
import { BUILTIN_RESOURCE, registerTool } from '../registry';
import { triggerClientCallback } from '../rpc';
import { playerExists } from '../util/players';
import { executeJavaScript } from '../../shared/javascriptExecutor';
import { withTimeout } from '../util/timeout';
import { executeLuaInCurrentRuntime, type ExecResult } from '../../shared/luaExecutor';

type CodeLanguage = 'javascript' | 'lua';

export function registerExecuteCode(): void {
    registerTool({
        name: 'execute_code',
        config: {
            description:
                "Execute JavaScript or Lua in Lavender's server runtime or on selected connected clients. Returns the value and direct console output. Code runs in Lavender's runtime, not another resource's private environment. This is arbitrary code execution for local development only.",
            inputSchema: z.object({
                target: z
                    .union([z.literal('server'), z.array(z.number().int().nonnegative()).min(1)])
                    .describe(
                        'Where to run: the string "server", or an array of client server IDs.',
                    ),
                language: z
                    .enum(['javascript', 'lua'])
                    .optional()
                    .describe('Source language. Defaults to "javascript" for compatibility.'),
                code: z
                    .string()
                    .describe(
                        'Source code. Use `return <expr>` to capture a value. Lua may yield with Wait. Detached threads are not awaited.',
                    ),
                timeoutMs: z
                    .number()
                    .min(100)
                    .max(60000)
                    .optional()
                    .describe('Response deadline per target in ms (default 10000). Timed out code may still run.'),
            }),
        },
        handler: async ({ target, language, code, timeoutMs }) => {
            const selectedLanguage: CodeLanguage = language ?? 'javascript';
            if (target === 'server') {
                return runOnServer(code, selectedLanguage, timeoutMs);
            }
            return runOnClients(target, selectedLanguage, code, timeoutMs ?? 10000);
        },
        registeredBy: BUILTIN_RESOURCE,
    });
}

export async function runOnServer(code: string, language: CodeLanguage, timeoutMs = 10000) {
    const result = language === 'lua' ? executeLuaInCurrentRuntime(code) : executeJavaScript(code);
    try {
        return formatServerResult(await withTimeout(result, timeoutMs, 'Server execution'));
    } catch (err) {
        return formatServerResult({
            ok: false,
            error: String(err) + '. Execution may still be running. Check state before retrying.',
        });
    }
}

const clientResult = z.object({
    ok: z.boolean(),
    value: z.string().optional(),
    error: z.string().optional(),
    output: z.array(z.string()).optional(),
});

function formatServerResult(result: ExecResult) {
    return {
        ...(result.ok ? {} : { isError: true }),
        content: [
            {
                type: 'text' as const,
                text: `[server]\n${JSON.stringify(result, null, 2)}`,
            },
        ],
    };
}

export async function runOnClients(
    serverIds: number[],
    language: CodeLanguage,
    code: string,
    timeoutMs: number,
) {
    const results = await Promise.all(
        serverIds.map(async (serverId) => {
            if (!playerExists(serverId)) {
                return { serverId, ok: false, error: 'player not connected' };
            }
            try {
                const args = await triggerClientCallback(
                    serverId,
                    'execute_code',
                    [code, language],
                    { timeoutMs },
                );
                const parsed = clientResult.safeParse(args[0]);
                if (!parsed.success) return { serverId, ok: false, error: 'Invalid client response' };
                return { serverId, ...parsed.data };
            } catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                return { serverId, ok: false, error: msg };
            }
        }),
    );
    return {
        ...(results.some((result) => !result.ok) ? { isError: true } : {}),
        content: [{ type: 'text' as const, text: JSON.stringify(results, null, 2) }],
    };
}
