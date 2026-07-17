/** Compact, turn-stable saving-throw rolls for every creature in active combat. */

import { allocateUniqueCreatureKeys } from './companionDice.js';

function rollEntry(key, rollD20) {
    return { key, roll1: rollD20(20), roll2: rollD20(20) };
}

/**
 * Build one save pair per combatant. Generic group attack counts intentionally
 * do not affect the number of entries: saving throws belong to creatures.
 */
export function buildSavingThrowEntries(config, rosterSpecs, rollD20) {
    const entries = [rollEntry('user', rollD20)];
    for (const spec of rosterSpecs || []) entries.push(rollEntry(spec.key, rollD20));

    const groups = [
        ...((config?.allyGroups || []).map(group => ({ ...group, side: 'ally' }))),
        ...((config?.enemyGroups || []).map(group => ({ ...group, side: 'enemy' }))),
    ];
    for (const group of allocateUniqueCreatureKeys(groups)) {
        const count = Math.max(0, Number(group?.count) || 0);
        for (let index = 1; index <= count; index++) {
            entries.push(rollEntry(`${group.key}${index}`, rollD20));
        }
    }
    return entries;
}

export function buildSavingThrowSection(snapshot) {
    const rolls = (snapshot?.saveEntries || [])
        .map(entry => `${entry.key}=${entry.roll1},${entry.roll2}`)
        .join(' ');
    return rolls ? `<saves>2d20 each; high/low for adv/dis: ${rolls}</saves>` : '';
}
