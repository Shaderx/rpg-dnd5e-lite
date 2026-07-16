/** V2 game_actions handler for automatic combat roll configuration. */

import { combatAutomation, setCombatAutomation } from '../../core/state.js';
import { saveCombatAutomation } from '../../core/persistence.js';
import { clearCurrentCombatSnapshots } from '../../features/combatAutomation.js';

const MAX_NAME_LENGTH = 40;

function requireInteger(value, label, min, max) {
    if (!Number.isInteger(value) || value < min || value > max) {
        throw new Error(`${label} must be an integer from ${min} to ${max}`);
    }
    return value;
}

function normalizeName(value, fallback) {
    if (value === undefined) return fallback;
    if (typeof value !== 'string') throw new Error('group name must be a string');
    return value.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH) || fallback;
}

function validateGroup(group, side, allowZero) {
    if (!group || typeof group !== 'object' || Array.isArray(group)) {
        throw new Error(`${side} group must be an object`);
    }
    const maxCount = side === 'enemy' ? 16 : 8;
    return {
        name: normalizeName(group.name, side === 'enemy' ? 'Enemy' : 'Ally'),
        count: requireInteger(group.count, `${side} count`, allowZero ? 0 : 1, maxCount),
        attacks: group.attacks === undefined
            ? 1
            : requireInteger(group.attacks, `${side} attacks`, 1, 8),
    };
}

function validateAggregate(groups, side) {
    const sets = groups.reduce((sum, group) => sum + group.count * group.attacks, 0);
    const max = side === 'enemy' ? 64 : 32;
    if (sets > max) throw new Error(`${side} groups exceed the ${max}-set limit`);
}

function validateStartGroups(value, side, required) {
    if (value === undefined && !required) return [];
    if (!Array.isArray(value)) throw new Error(`${side} groups must be an array`);
    const groups = value.map(group => validateGroup(group, side, false));
    validateAggregate(groups, side);
    return groups;
}

function persist(config) {
    setCombatAutomation(config);
    saveCombatAutomation(config);
}

function handleStart(args) {
    const enemyGroups = validateStartGroups(args.enemies, 'enemy', true);
    const allyGroups = validateStartGroups(args.allies, 'ally', false);
    clearCurrentCombatSnapshots();
    persist({ enabled: true, enemyGroups, allyGroups });
    return `Combat auto-roll started (${enemyGroups.length} enemy groups, ${allyGroups.length} ally groups)`;
}

function handleModify(args) {
    if (!combatAutomation.enabled) throw new Error('combat auto-roll is not active');
    if (args.side !== 'enemy' && args.side !== 'ally') {
        throw new Error('side must be "enemy" or "ally"');
    }
    requireInteger(args.index, 'index', 1, Number.MAX_SAFE_INTEGER);
    const field = args.side === 'enemy' ? 'enemyGroups' : 'allyGroups';
    const groups = combatAutomation[field].map(group => ({ ...group }));
    const index = args.index - 1;
    if (!groups[index]) throw new Error(`${args.side} group not found at index ${args.index}`);
    if (args.name === undefined && args.count === undefined && args.attacks === undefined) {
        throw new Error('modify requires name, count, or attacks');
    }
    const current = groups[index];
    const maxCount = args.side === 'enemy' ? 16 : 8;
    const updated = {
        name: args.name === undefined ? current.name : normalizeName(args.name, args.side === 'enemy' ? 'Enemy' : 'Ally'),
        count: args.count === undefined ? current.count : requireInteger(args.count, `${args.side} count`, 0, maxCount),
        attacks: args.attacks === undefined ? current.attacks : requireInteger(args.attacks, `${args.side} attacks`, 1, 8),
    };
    if (updated.count === 0) groups.splice(index, 1);
    else groups[index] = updated;
    validateAggregate(groups, args.side);
    persist({ ...combatAutomation, [field]: groups });
    return updated.count === 0
        ? `Combat ${args.side} group [#${args.index}] removed`
        : `Combat ${args.side} group [#${args.index}] updated`;
}

function handleAdd(args) {
    if (!combatAutomation.enabled) throw new Error('combat auto-roll is not active');
    if (args.side !== 'enemy' && args.side !== 'ally') {
        throw new Error('side must be "enemy" or "ally"');
    }
    const field = args.side === 'enemy' ? 'enemyGroups' : 'allyGroups';
    const groups = combatAutomation[field].map(group => ({ ...group }));
    groups.push(validateGroup(args, args.side, false));
    validateAggregate(groups, args.side);
    persist({ ...combatAutomation, [field]: groups });
    return `Combat ${args.side} group added at [#${groups.length}]`;
}

function handleEnd() {
    clearCurrentCombatSnapshots();
    persist({ enabled: false, enemyGroups: [], allyGroups: [] });
    return 'Combat auto-roll ended';
}

export function handleCombatAction(args) {
    switch (args.action) {
        case 'start': return handleStart(args);
        case 'add': return handleAdd(args);
        case 'modify': return handleModify(args);
        case 'end': return handleEnd();
        default: throw new Error(`unknown combat action: ${args.action}`);
    }
}

export const combatValidation = { validateGroup, validateAggregate };
