/**
 * Local compact spell data loader for prompt injection.
 * Provides synchronous name-based lookup from spells.compact.json.
 */

import compactData from './spells.compact.json' with { type: 'json' };

const _lookup = new Map();
for (const spell of compactData.spells) {
    _lookup.set(spell.name.toLowerCase(), spell);
}

/**
 * Look up a compact spell by name (case-insensitive).
 * @param {string} name
 * @returns {object|null} The compact spell object or null
 */
export function lookupCompactSpell(name) {
    if (!name) return null;
    return _lookup.get(name.toLowerCase()) || null;
}
