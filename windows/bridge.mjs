// No listener is left running. No access to an FXServer token is required here.
import { createServer } from 'node:net';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

function grabFrame(signal) {
    const exe = fileURLToPath(new URL('./bin/lavender-window.exe', import.meta.url));
    return new Promise((resolve, reject) => {
        execFile(exe, [], { encoding: 'buffer', maxBuffer: 2097152, timeout: 6500, signal },
            (err, stdout, stderr) => {
                if (err) reject(new Error(stderr.toString().trim() || 'Failed to capture the FiveM window'));
                else resolve(stdout);
            });
    });
}

export async function withWindow(session, id, request, capture = grabFrame) {
    if (!/^[a-f0-9-]{36}$/.test(session) || !Number.isSafeInteger(id) || id < 1) {
        throw new Error('Invalid session or server ID');
    }
    const label = createHash('sha256').update(session).digest('hex');
    const pipe = process.platform === 'win32' ? '\\\\.\\pipe\\lavender-fivem-' + label
        : '/tmp/lavender-fivem-' + label;
    const controller = new AbortController();
    let peer;
    let failure;
    const server = createServer(socket => {
        if (peer) return socket.destroy();
        peer = socket;
        socket.on('error', () => socket.destroy());
        socket.once('close', () => controller.abort());
        const challenge = randomBytes(32);
        const expected = createHmac('sha256', session).update(String(id)).update(challenge).digest();
        let proof = Buffer.alloc(0);
        function authenticate(chunk) {
            if (proof.length + chunk.length > expected.length) return socket.destroy();
            proof = Buffer.concat([proof, chunk]);
            if (proof.length < expected.length) return;
            socket.off('data', authenticate);
            if (!timingSafeEqual(expected, proof)) return socket.destroy();
            capture(controller.signal).then(bytes => socket.end(bytes)).catch(error => {
                failure = error;
                socket.destroy();
            });
        }
        socket.on('data', authenticate);
        socket.write(challenge);
    });
    server.listen(pipe);
    await once(server, 'listening');
    const timeout = setTimeout(() => {
        controller.abort();
        peer?.destroy();
        server.close();
    }, 10500);
    try {
        const result = await request();
        if (failure) throw failure;
        return result;
    } finally {
        clearTimeout(timeout);
        controller.abort();
        peer?.destroy();
        if (server.listening) server.close();
    }
}
