export function currentGame() {
    return GetConvar('gamename', 'gta5') || 'gta5';
}

export function captureProvider() {
    const game = currentGame();
    if (game === 'gta5' && GetResourceState('screencapture') === 'started') {
        return 'screencapture';
    }
    if ((game === 'gta5' || game === 'rdr3') && GetResourceState('screenshot-basic') === 'started') {
        return 'screenshot-basic';
    }
    return null;
}

export const MAX_BYTES = 2 * 1024 * 1024;

export function jpeg(raw: unknown) {
    if (typeof raw !== 'string' || raw.length > 4 * Math.ceil(MAX_BYTES / 3) + 32) {
        throw new Error('Missing or oversized capture (maximum 2 MiB)');
    }
    const data = raw.replace(/^data:image\/jpe?g;base64,/i, '');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length % 4 !== 0) {
        throw new Error('Invalid JPEG payload');
    }
    const bytes = Buffer.from(data, 'base64');
    if (bytes.length > MAX_BYTES || bytes.length < 4 ||
        bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) {
        throw new Error('Invalid JPEG envelope');
    }
    return { content: [{ type: 'image' as const, mimeType: 'image/jpeg', data }] };
}

export function capture(serverId: number, signal: AbortSignal) {
    const provider = captureProvider();
    if (!provider) throw new Error('No supported local screenshot provider started');
    return new Promise<ReturnType<typeof jpeg>>((resolve, reject) => {
        let done = false;
        const abort = () => finish('QA session ended');
        const timer = setTimeout(() => finish('Capture timed out'), 10000);
        function finish(error?: string, data?: unknown) {
            if (done) return;
            done = true;
            clearTimeout(timer);
            signal.removeEventListener('abort', abort);
            if (error) return reject(new Error(error));
            try {
                resolve(jpeg(data));
            } catch (err) {
                reject(err);
            }
        }
        if (signal.aborted) return abort();
        signal.addEventListener('abort', abort);
        try {
            const api = globalThis.exports[provider];
            if (provider === 'screencapture') {
                // ScreenCapture passes the subtype to canvas. image/jpg falls back to PNG in CEF.
                api.serverCapture(serverId, { encoding: 'jpeg', maxWidth: 1280, maxHeight: 720 },
                    (data: unknown) => finish(undefined, data), 'base64');
            } else {
                api.requestClientScreenshot(serverId, { encoding: 'jpg', quality: 0.8 },
                    (err: unknown, data: unknown) => finish(err ? 'Capture failed' : undefined, data));
            }
        } catch {
            finish('Capture provider unavailable');
        }
    });
}
