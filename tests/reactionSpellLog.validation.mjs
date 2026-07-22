import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

function moduleUrl(source) {
    return `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
}

function withoutImports(source) {
    return source.replace(/^import .*;\r?\n/gm, '');
}

const toolSource = await readFile(new URL('../src/v2/tools/reactionTool.js', import.meta.url), 'utf8');
const tool = await import(moduleUrl(`
let characterV2 = { preparedReactions: ['Shield', 'Fireball', 'Feather Fall'] };
const spells = {
    Shield: { level: 1, time: [{ unit: 'reaction' }] },
    Fireball: { level: 3, time: [{ unit: 'action' }] },
    'Feather Fall': { level: 1, time: [{ unit: 'reaction' }] },
};
let added = [];
function lookupSpellSync(name) { return spells[name] || null; }
function addManualSpellCast(name, details, options) { added.push({ name, details, options }); }
${withoutImports(toolSource)}
export function testAdded() { return added; }
`));

assert.equal(
    tool.handleReactionAction({ action: 'log', index: 1 }),
    'Reaction logged: [#1] Shield',
);
assert.deepEqual(tool.testAdded(), [
    { name: 'Shield', details: '1st Level', options: { reaction: true } },
]);
assert.equal(tool.handleReactionAction({ action: 'log', index: 3 }), 'Reaction logged: [#3] Feather Fall');
assert.deepEqual(tool.testAdded()[1], {
    name: 'Feather Fall',
    details: '1st Level',
    options: { reaction: true },
});
assert.throws(
    () => tool.handleReactionAction({ action: 'log', index: 2 }),
    /armed reaction not found/,
    'an armed-list entry must still resolve to an actual reaction spell',
);
assert.throws(() => tool.handleReactionAction({ action: 'log', index: 4 }), /armed reaction not found/);
assert.throws(() => tool.handleReactionAction({ action: 'log', index: 0 }), /positive integer/);
assert.throws(() => tool.handleReactionAction({ action: 'remove', index: 1 }), /unknown reaction action/);

assert.equal(
    tool.handleReactionAction({ action: 'log', index: 1 }, { gameActionId: 'batch-1' }),
    'Reaction logged: [#1] Shield',
);
assert.equal(tool.testAdded()[2].options.gameActionId, 'batch-1');

const promptSource = await readFile(new URL('../src/generation/promptBuilder.js', import.meta.url), 'utf8');
assert.ok(promptSource.includes('`- [#${r.index}] ${r.name} [${r.level}]${triggerStr}`'));
assert.ok(promptSource.includes('return { index: index + 1, name, level: lvl, trigger }'));

const instructionsSource = await readFile(new URL('../src/v2/generation/promptBuilder.js', import.meta.url), 'utf8');
assert.ok(instructionsSource.includes('== ARMED REACTION LOG (tool:"reaction") =='));
assert.ok(instructionsSource.includes('{"tool":"reaction","action":"log","index":1}'));
assert.ok(instructionsSource.includes('log only one—the highest-priority applicable [#N]'));
assert.equal(instructionsSource.includes('Optional time override'), false);

const spellbookSource = await readFile(new URL('../src/v2/rendering/spellbook.js', import.meta.url), 'utf8');
assert.ok(spellbookSource.includes('if (e.ctrlKey || e.metaKey)'));
assert.ok(spellbookSource.includes('addManualSpellCast(name, lvl, { reaction: true })'));
assert.ok(spellbookSource.includes('copySpellCast(el, freeCastUsage, metamagicOptions)'));
assert.ok(spellbookSource.includes('characterV2.preparedReactions.push(spellName)'));
assert.ok(spellbookSource.includes('Priority #${reactionIndex}'));

const logRendererSource = await readFile(new URL('../src/rendering/spellLog.js', import.meta.url), 'utf8');
assert.ok(logRendererSource.includes('if (!entry._reaction)'));
assert.ok(logRendererSource.includes('data-reaction-time-idx'));
assert.ok(logRendererSource.includes('if (!entry?._reaction) return;'));

const inlineParserSource = await readFile(new URL('../src/v2/tools/inlineParser.js', import.meta.url), 'utf8');
assert.ok(inlineParserSource.includes("case 'reaction':"));
assert.ok(inlineParserSource.includes('reactionLogEntryIds: []'));
assert.ok(inlineParserSource.includes('only one reaction may be logged per response'));
const inlineParser = await import(moduleUrl(withoutImports(inlineParserSource)));
const laterManualEntry = { spell: 'Absorb Elements', _manual: true, _reaction: true };
assert.deepEqual(
    inlineParser.removeReactionGameActionEntries([
        { spell: 'Shield', _gameActionId: 'old-response' },
        laterManualEntry,
        { spell: 'Feather Fall', _gameActionId: 'new-response' },
    ], ['old-response']),
    [laterManualEntry, { spell: 'Feather Fall', _gameActionId: 'new-response' }],
    'reverting an LLM response must preserve later manual and unrelated reaction entries',
);

console.log('reactionSpellLog validation: all assertions passed');
