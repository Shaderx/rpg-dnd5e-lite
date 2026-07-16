/** Compact, turn-stable initiative readiness for combat that may start spontaneously. */

import { resolveActiveCompanionRollSpecs, secureRoll } from './dice.js';

function rollEntry(key) {
    return { key, roll1: secureRoll(20), roll2: secureRoll(20) };
}

export function buildInitiativeSnapshot(turnKey = '') {
    const roster = resolveActiveCompanionRollSpecs()
        .filter(spec => spec.source === 'sidekick');
    return {
        turnKey,
        entries: [
            rollEntry('user'),
            ...roster.map(spec => rollEntry(spec.key)),
            rollEntry('ally'),
            rollEntry('enemy'),
        ],
    };
}

export function buildInitiativeSection(snapshot) {
    const rolls = (snapshot?.entries || [])
        .map(entry => `${entry.key}=${entry.roll1},${entry.roll2}`)
        .join(' ');
    if (!rolls) return '';
    return `<initiative>2d20 each; high/low for adv/dis: ${rolls} | pets use owner init; combat starts: call combat start; else ignore</initiative>`;
}
