import { createHash, createHmac } from 'node:crypto';
import { createConnection } from 'node:net';
import { currentGame, jpeg, MAX_BYTES } from './capture';

export function checkWindowTarget(id: number) {
    if (process.platform !== 'win32' || currentGame() !== 'gta5') {
        throw new Error('Window capture requires local FiveM on Windows');
    }
    const players = getPlayers();
    if (players.length !== 1 || players[0] !== String(id) ||
        !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(GetPlayerEndpoint(String(id)))) {
        throw new Error('Window capture requires exactly one loopback player');
    }
}

// The companion owns a single-use local pipe for this short-lived session.
// No executable paths, window handles, hostnames or ports come from MCP input.
export async function windowFrame(session: string, id: number, signal: AbortSignal) {
    const label = createHash('sha256').update(session).digest('hex');
    const path = process.platform === 'win32' ? '\\\\.\\pipe\\lavender-fivem-' + label
        : '/tmp/lavender-fivem-' + label;
    const socket = createConnection({ path, signal });
    const timer = setTimeout(() => socket.destroy(new Error('Window capture timed out')), 8500);
    try {
        const chunks: Buffer[] = [];
        let length = 0;
        let challenge = Buffer.alloc(0);
        for await (let chunk of socket) {
            if (challenge.length < 32) {
                const n = Math.min(32 - challenge.length, chunk.length);
                challenge = Buffer.concat([challenge, chunk.subarray(0, n)]);
                chunk = chunk.subarray(n);
                if (challenge.length === 32) {
                    socket.write(createHmac('sha256', session).update(String(id)).update(challenge).digest());
                }
            }
            if (chunk.length) {
                length += chunk.length;
                if (length > MAX_BYTES) throw new Error('Window frame exceeds 2 MiB');
                chunks.push(chunk);
            }
        }
        if (!length) throw new Error('No window frame. Check the local FiveM companion.');
        return jpeg(Buffer.concat(chunks).toString('base64'));
    } catch (err) {
        if (signal.aborted) throw new Error('QA session ended');
        if ((err as NodeJS.ErrnoException).code) throw new Error('Start the local Windows companion for this QA session.');
        throw err;
    } finally {
        clearTimeout(timer);
        socket.destroy();
    }
}
