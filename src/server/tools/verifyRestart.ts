import { consoleCursor, consolePage, maxBufferSize } from '../util/consoleCapture';

const pending = new Set<string>();
const SETTLE_MS = 250;

export function restartInProgress(name: string) {
    return pending.has(name);
}

export async function verifyRestart(name: string, timeoutMs = 10000) {
    if (restartInProgress(name)) throw new Error('Restart already in progress for ' + name);
    if (GetResourceState(name) !== 'started') throw new Error('Verified restart requires a started resource');

    const before = consoleCursor();
    const began = Date.now();
    let stopped = false;
    let started = false;
    let settle: ReturnType<typeof setTimeout> | undefined;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    let finish: (observed: boolean) => void;
    const cycle = new Promise<boolean>((resolve) => { finish = resolve; });
    const otherStops = new Set<string>();
    const onStop = (resource: string) => {
        if (resource !== name) {
            otherStops.add(resource);
            return;
        }
        stopped = true;
        started = false;
        clearTimeout(settle);
    };
    const onStart = (resource: string) => {
        if (!stopped || resource !== name || started) return;
        started = true;
        settle = setTimeout(() => finish(true), SETTLE_MS);
    };

    pending.add(name);
    try {
        on('onResourceStop', onStop);
        on('onResourceStart', onStart);
        deadline = setTimeout(() => finish(false), timeoutMs);
        ExecuteCommand('restart ' + name);
        const observed = await cycle;
        const state = GetResourceState(name);
        const page = consolePage(maxBufferSize, before);
        const channel = 'script:' + name.toLowerCase();
        const errors = page.entries.filter((line) => {
            const source = line.channel.toLowerCase();
            return (source === channel || source.startsWith(channel + ':')) &&
                (line.level === 'error' || /\bSCRIPT ERROR\b/i.test(line.message));
        });
        const confirmed = observed && started && state === 'started';
        const report = {
            name, issued: true, state, restartObserved: confirmed, durationMs: Date.now() - began,
            ...(confirmed ? {} : { reason: 'No stable stop/start confirmed before deadline. Check command.restart ACE and server logs.' }),
            otherStopsObserved: Array.from(otherStops),
            logCoverage: page.gap ? 'incomplete' : 'complete',
            cursor: page.cursor, errorCount: errors.length,
            newErrors: errors.slice(0, 50).map((line) => ({ ...line, message: line.message.slice(0, 2048) })),
        };
        return {
            ...(!confirmed || errors.length || page.gap ? { isError: true } : {}),
            content: [{ type: 'text' as const, text: JSON.stringify(report, null, 2) }],
        };
    } finally {
        clearTimeout(deadline);
        clearTimeout(settle);
        pending.delete(name);
        removeEventListener('onResourceStop', onStop);
        removeEventListener('onResourceStart', onStart);
    }
}
