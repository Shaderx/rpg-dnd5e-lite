/** V2 game_actions handler for logging an armed reaction spell cast by the LLM. */

import { characterV2 } from '../core/characterState.js';
import { lookupSpellSync } from '../features/spells.js';
import { addManualSpellCast } from '../../features/spellTracker.js';

function requireReactionIndex(value) {
    if (!Number.isInteger(value) || value < 1) {
        throw new Error('reaction index must be a positive integer from the Prepared Reactions list');
    }
    return value;
}

function resolveArmedReaction(index) {
    const armed = characterV2?.preparedReactions;
    if (!Array.isArray(armed)) return null;
    const name = armed[index - 1];
    if (!name) return null;

    const lookupName = name.replace(/\s*\(No Conc\)\s*$/i, '');
    const spell = lookupSpellSync(lookupName);
    if (spell?.time?.[0]?.unit !== 'reaction') return null;
    return { name, spell };
}

function formatLevel(level) {
    if (level === 0) return 'Cantrip';
    const suffix = level === 1 ? 'st' : level === 2 ? 'nd' : level === 3 ? 'rd' : 'th';
    return `${level}${suffix} Level`;
}

export function handleReactionAction(args, internal = {}) {
    if (args.action !== 'log') throw new Error(`unknown reaction action: ${args.action}`);

    const index = requireReactionIndex(args.index);
    const resolved = resolveArmedReaction(index);
    if (!resolved) {
        throw new Error(`armed reaction not found at index ${index}`);
    }

    const options = { reaction: true };
    if (internal.gameActionId) options.gameActionId = internal.gameActionId;
    addManualSpellCast(resolved.name, formatLevel(resolved.spell.level), options);
    return `Reaction logged: [#${index}] ${resolved.name}`;
}

export const reactionValidation = { requireReactionIndex, resolveArmedReaction };
