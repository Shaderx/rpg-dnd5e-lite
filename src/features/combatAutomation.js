/**
 * Per-chat, in-memory automatic combat snapshots.
 * Persistent configuration lives in core/state; rolled values intentionally do not.
 */

import { getContext } from '../../../../../extensions.js';

const autoSnapshots = new Map();
const playerSlices = new Map();
const initiativeSnapshots = new Map();

function clone(value) {
    return value == null ? value : JSON.parse(JSON.stringify(value));
}

export function getCombatChatKey() {
    const context = getContext();
    const chatId = context.chatId ?? context.chat_id ?? context.groupId ?? context.characterId ?? 'unknown';
    const groupPart = context.groupId != null ? `group:${context.groupId}` : `character:${context.characterId ?? ''}`;
    return `${groupPart}|chat:${chatId}`;
}

export function getLatestUserMessageIndex() {
    const chat = getContext().chat || [];
    for (let index = chat.length - 1; index >= 0; index--) {
        if (chat[index]?.is_user) return index;
    }
    return -1;
}

export function getCurrentCombatTurnKey() {
    return `${getCombatChatKey()}|user:${getLatestUserMessageIndex()}`;
}

export function getCurrentAutoSnapshot() {
    const entry = autoSnapshots.get(getCombatChatKey());
    return entry?.turnKey === getCurrentCombatTurnKey() ? entry.snapshot : null;
}

export function getOrCreateCurrentAutoSnapshot(factory) {
    const chatKey = getCombatChatKey();
    const turnKey = getCurrentCombatTurnKey();
    const existing = autoSnapshots.get(chatKey);
    if (existing?.turnKey === turnKey) return existing.snapshot;
    const snapshot = factory(turnKey);
    autoSnapshots.set(chatKey, { turnKey, snapshot });
    return snapshot;
}

export function getOrCreateCurrentInitiativeSnapshot(factory) {
    const chatKey = getCombatChatKey();
    const turnKey = getCurrentCombatTurnKey();
    const existing = initiativeSnapshots.get(chatKey);
    if (existing?.turnKey === turnKey) return existing.snapshot;
    const snapshot = factory(turnKey);
    initiativeSnapshots.set(chatKey, { turnKey, snapshot });
    return snapshot;
}

export function clearCurrentCombatSnapshots() {
    const chatKey = getCombatChatKey();
    autoSnapshots.delete(chatKey);
    playerSlices.delete(chatKey);
}

export function getCurrentPlayerSlice() {
    return playerSlices.get(getCombatChatKey())?.slice || null;
}

export function setCurrentPlayerSlice(slice) {
    const chatKey = getCombatChatKey();
    if (!slice) {
        playerSlices.delete(chatKey);
        return;
    }
    const chat = getContext().chat || [];
    const lastMessage = chat[chat.length - 1];
    const targetTurnKey = lastMessage?.is_user
        ? getCurrentCombatTurnKey()
        : `${chatKey}|user:${chat.length}`;
    playerSlices.set(chatKey, { turnKey: targetTurnKey, slice: clone(slice) });
}

export function claimCurrentPlayerSlice(autoSnapshot) {
    if (!autoSnapshot) return null;
    const chatKey = getCombatChatKey();
    const entry = playerSlices.get(chatKey);
    if (entry?.turnKey === getCurrentCombatTurnKey()) {
        autoSnapshot.userRolls = clone(entry.slice?.userRolls || []);
        playerSlices.delete(chatKey);
    }
    return autoSnapshot;
}

export function clearCurrentSnapshotPlayerSlice() {
    const snapshot = getCurrentAutoSnapshot();
    if (!snapshot) return false;
    snapshot.userRolls = [];
    return true;
}

export function mergeCurrentCombatSnapshot(autoSnapshot = getCurrentAutoSnapshot(), { includePending = false } = {}) {
    const pending = includePending ? getCurrentPlayerSlice() : null;
    const userRolls = pending?.userRolls || autoSnapshot?.userRolls || [];
    if (!autoSnapshot && !pending) return null;
    return {
        ...(autoSnapshot || {}),
        userRolls,
        roll1: userRolls[0]?.roll1 ?? null,
        roll2: userRolls[0]?.roll2 ?? null,
        isAutomaticCombat: !!autoSnapshot,
    };
}

export function captureCombatControllerState() {
    const chatKey = getCombatChatKey();
    return clone({
        autoEntry: autoSnapshots.get(chatKey) || null,
        playerEntry: playerSlices.get(chatKey) || null,
    });
}

export function restoreCombatControllerState(state) {
    const chatKey = getCombatChatKey();
    if (state?.autoEntry) autoSnapshots.set(chatKey, clone(state.autoEntry));
    else autoSnapshots.delete(chatKey);
    if (state?.playerEntry) playerSlices.set(chatKey, clone(state.playerEntry));
    else playerSlices.delete(chatKey);
}
