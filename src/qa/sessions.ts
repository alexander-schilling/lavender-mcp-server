import { checkWindowTarget, windowFrame } from './window';
import { randomUUID } from 'node:crypto';
import { capture } from './capture';

const TTL = 5 * 60 * 1000;

function checkPlayer(id: number) {
    if (!getPlayers().includes(String(id)) || !IsPlayerAceAllowed(String(id), 'lavender_qa.target')) {
        throw new Error('QA target is disconnected or not authorized');
    }
}

interface Session {
    id: number;
    alias: string;
    expiresAt: number;
    timer: ReturnType<typeof setTimeout>;
    controller: AbortController;
    capturing: boolean;
}

const sessions = new Map<string, Session>();

export function beginSession(id: number, alias: string) {
    checkPlayer(id);
    if (!/^[a-zA-Z0-9_-]{1,32}$/.test(alias)) throw new Error('Invalid QA alias');
    for (const current of sessions.values()) {
        if (current.id === id || current.alias === alias) throw new Error('Client or alias already in use');
    }
    const session = randomUUID();
    const expiresAt = Date.now() + TTL;
    const timer = setTimeout(() => endSession(session), TTL);
    sessions.set(session, { id, alias, expiresAt, timer, controller: new AbortController(), capturing: false });
    return { session, alias, serverId: id, expiresAt: new Date(expiresAt).toISOString() };
}

export function endSession(session: string) {
    const current = sessions.get(session);
    if (!current) return { released: false };
    sessions.delete(session);
    clearTimeout(current.timer);
    current.controller.abort();
    return { released: true };
}

export function releaseSessions(id?: number) {
    for (const [session, current] of sessions) {
        if (id === undefined || current.id === id) endSession(session);
    }
}

function selected(session: string) {
    const current = sessions.get(session);
    if (!current || current.expiresAt <= Date.now()) throw new Error('Invalid or expired QA session');
    checkPlayer(current.id);
    return current;
}

export async function screenshot(session: string, mode: 'game' | 'window' = 'game') {
    const current = selected(session);
    if (current.capturing) throw new Error('Capture already pending');
    current.capturing = true;
    try {
        if (mode === 'window') checkWindowTarget(current.id);
        const image = mode === 'window'
            ? await windowFrame(session, current.id, current.controller.signal)
            : await capture(current.id, current.controller.signal);
        // Network callbacks in Cfx Node can run outside the native thread.
        await new Promise<void>((resolve) => setImmediate(resolve));
        selected(session);
        if (mode === 'window') checkWindowTarget(current.id);
        return image;
    } finally {
        current.capturing = false;
    }
}

export function inspectEntity(session: string, netId?: number) {
    const { id, alias } = selected(session);
    const player = String(id);
    const ped = GetPlayerPed(player);
    const entity = netId === undefined ? ped : NetworkGetEntityFromNetworkId(netId);
    if (!ped || !entity || !DoesEntityExist(ped) || !DoesEntityExist(entity) ||
        GetEntityRoutingBucket(entity) !== GetPlayerRoutingBucket(player)) {
        throw new Error('Entity unavailable in this routing bucket');
    }
    const coords = GetEntityCoords(entity);
    const origin = GetEntityCoords(ped);
    if (Math.hypot(...coords.map((v, i) => v - origin[i])) > 50) {
        throw new Error('Entity outside 50 m QA radius');
    }
    return {
        alias, serverId: id, netId: NetworkGetNetworkIdFromEntity(entity),
        model: GetEntityModel(entity), type: GetEntityType(entity), coords,
        heading: GetEntityHeading(entity), owner: NetworkGetEntityOwner(entity),
        bucket: GetEntityRoutingBucket(entity),
    };
}
