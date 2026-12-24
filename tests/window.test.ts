import { randomUUID } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { withWindow } from '../windows/bridge.mjs';
import { checkWindowTarget, windowFrame } from '../src/qa/window';
import { beginSession, endSession, screenshot } from '../src/qa/sessions';

afterEach(() => vi.unstubAllGlobals());

it('routes exactly one JPEG over a session-specific pipe', async () => {
    const token = randomUUID();
    const signal = new AbortController().signal;
    const bytes = Buffer.from([255,216,1,2,255,217]);
    const capture = vi.fn(async () => bytes);
    const result = await withWindow(token, 2, () => windowFrame(token, 2, signal), capture);
    expect(result.content).toEqual([{type:'image', mimeType:'image/jpeg', data:bytes.toString('base64')}]);
    expect(capture).toHaveBeenCalledTimes(1);
    await expect(windowFrame(token, 2, signal)).rejects.toThrow('companion');
});

it('never requests an image when the client ID differs', async () => {
    const token = randomUUID();
    const capture = vi.fn();
    await expect(withWindow(token, 2, () => windowFrame(token, 3, new AbortController().signal), capture))
        .rejects.toThrow();
    expect(capture).not.toHaveBeenCalled();
});

it('does not accept malformed images or oversized frames', async () => {
    for (const data of [Buffer.from('not a JPEG'), Buffer.alloc(2097153)]) {
        const session = randomUUID();
        await expect(withWindow(session, 3, () => windowFrame(session, 3, new AbortController().signal),
            async () => data)).rejects.toThrow();
    }
});

it('forbids other games and never falls back to a game-only screenshot', async () => {
    vi.stubGlobal('getPlayers', () => ['2']);
    vi.stubGlobal('GetConvar', () => 'rdr3');
    vi.stubGlobal('IsPlayerAceAllowed', () => true);
    const {session} = beginSession(2,'win');
    try {
        await expect(screenshot(session, 'window')).rejects.toThrow('Windows');
    } finally { endSession(session); }
});

it.runIf(process.platform === 'win32')('rejects remote and ambiguous targets', () => {
    vi.stubGlobal('GetConvar', () => 'gta5');
    vi.stubGlobal('GetPlayerEndpoint', () => '192.0.2.1');
    vi.stubGlobal('getPlayers', () => ['2']);
    expect(() => checkWindowTarget(2)).toThrow('loopback');
    vi.stubGlobal('GetPlayerEndpoint', () => '127.0.0.1');
    expect(() => checkWindowTarget(2)).not.toThrow();
    vi.stubGlobal('getPlayers', () => ['2','3']);
    expect(() => checkWindowTarget(2)).toThrow('loopback');
});
