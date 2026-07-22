import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const toolSource = await readFile(new URL('../src/v2/tools/combatTool.js', import.meta.url), 'utf8');
const testableToolSource = `
let combatAutomation = { enabled: false, enemyGroups: [], allyGroups: [] };
function setCombatAutomation(value) { combatAutomation = JSON.parse(JSON.stringify(value)); }
function saveCombatAutomation() {}
function clearCurrentCombatSnapshots() {}
${toolSource.replace(/^import .*;\r?\n/gm, '')}
export function testState() { return combatAutomation; }
`;
const toolModuleUrl = `data:text/javascript;base64,${Buffer.from(testableToolSource).toString('base64')}`;
const { handleCombatAction, testState } = await import(toolModuleUrl);

handleCombatAction({
    action: 'start',
    enemies: [
        { name: ' Manticore ', count: 1, attacks: 3 },
        { name: 'Kobold', count: 2, attacks: 2 },
    ],
    allies: [{ name: 'Guard', count: 1 }],
});
assert.deepEqual(testState(), {
    enabled: true,
    enemyGroups: [
        { name: 'Manticore', count: 1, attacks: 3 },
        { name: 'Kobold', count: 2, attacks: 2 },
    ],
    allyGroups: [{ name: 'Guard', count: 1, attacks: 1 }],
});

handleCombatAction({ action: 'modify', side: 'enemy', index: 1, count: 0 });
assert.equal(testState().enemyGroups.length, 1);
assert.equal(testState().enemyGroups[0].name, 'Kobold');

const beforeRejectedModify = JSON.stringify(testState());
assert.throws(
    () => handleCombatAction({ action: 'modify', side: 'enemy', index: 1, count: 16, attacks: 8 }),
    /64-set limit/,
);
assert.equal(JSON.stringify(testState()), beforeRejectedModify);
assert.throws(
    () => handleCombatAction({ action: 'start', enemies: [{ count: 0 }] }),
    /integer from 1 to 16/,
);
assert.throws(
    () => handleCombatAction({ action: 'modify', side: 'enemy', index: 2, count: 1 }),
    /not found/,
);
handleCombatAction({ action: 'add', side: 'enemy', name: 'Warg', count: 2, attacks: 1 });
assert.deepEqual(testState().enemyGroups[1], { name: 'Warg', count: 2, attacks: 1 });
const beforeRejectedAdd = JSON.stringify(testState());
assert.throws(
    () => handleCombatAction({ action: 'add', side: 'enemy', name: 'Dragon Flight', count: 16, attacks: 8 }),
    /64-set limit/,
);
assert.equal(JSON.stringify(testState()), beforeRejectedAdd);

handleCombatAction({ action: 'end' });
assert.deepEqual(testState(), { enabled: false, enemyGroups: [], allyGroups: [] });

const stateSource = await readFile(new URL('../src/core/state.js', import.meta.url), 'utf8');
const stateModuleUrl = `data:text/javascript;base64,${Buffer.from(stateSource).toString('base64')}`;
const { normalizeCombatAutomation } = await import(stateModuleUrl);
assert.deepEqual(normalizeCombatAutomation({
    enabled: true,
    enemyGroups: [{ name: '<Warg>\nPack', count: 99, attacks: 99 }],
}), {
    enabled: true,
    enemyGroups: [{ name: 'Warg Pack', count: 8, attacks: 8 }],
    allyGroups: [],
});
const cappedState = normalizeCombatAutomation({
    enabled: true,
    enemyGroups: Array.from({ length: 100 }, (_, i) => ({ name: `Enemy ${i}`, count: 16, attacks: 8 })),
    allyGroups: Array.from({ length: 100 }, (_, i) => ({ name: `Ally ${i}`, count: 8, attacks: 8 })),
});
assert.ok(cappedState.enemyGroups.length <= 64);
assert.ok(cappedState.allyGroups.length <= 32);
assert.ok(cappedState.enemyGroups.reduce((sum, group) => sum + group.count * group.attacks, 0) <= 64);
assert.ok(cappedState.allyGroups.reduce((sum, group) => sum + group.count * group.attacks, 0) <= 32);
assert.deepEqual(normalizeCombatAutomation({
    enabled: true,
    enemyGroups: [
        { name: 'Defeated', count: 0, attacks: 2 },
        { name: 'Remaining', count: 1, attacks: 1 },
    ],
}).enemyGroups, [{ name: 'Remaining', count: 1, attacks: 1 }]);

const diceSource = await readFile(new URL('../src/features/dice.js', import.meta.url), 'utf8');
const manualGroupStart = diceSource.indexOf('export function validateAutomaticGroups');
const manualGroupEnd = diceSource.indexOf('export function setCombatAutomationEnabled', manualGroupStart);
assert.ok(manualGroupStart >= 0 && manualGroupEnd > manualGroupStart, 'manual group helpers should be present');
const manualGroupModule = await import(`data:text/javascript;base64,${Buffer.from(`
let combatAutomation = { enabled: false, enemyGroups: [], allyGroups: [] };
const extensionSettings = { enemyCount: 1, allyCount: 2, lastDiceRoll: { stale: true } };
function clearCurrentCombatSnapshots() {}
function setPendingDiceRoll() {}
function setCombatAutomation(value) { combatAutomation = JSON.parse(JSON.stringify(value)); }
function saveCombatAutomation() {}
function saveSettings() {}
function updateDiceDisplay() {}
let immediateSnapshot = null;
function buildAutomaticCombatSnapshot(config, turnKey) { return { config: JSON.parse(JSON.stringify(config)), turnKey }; }
function getOrCreateCurrentAutoSnapshot(factory) { immediateSnapshot ||= factory('manual-editor-turn'); return immediateSnapshot; }
${diceSource.slice(manualGroupStart, manualGroupEnd)}
export function testManualState() { return combatAutomation; }
export function testImmediateSnapshot() { return immediateSnapshot; }
`).toString('base64')}`);

assert.deepEqual(
    manualGroupModule.validateAutomaticGroups('enemy', [{ name: ' Troll<> ', count: 2, attacks: 3 }]),
    [{ name: 'Troll', count: 2, attacks: 3 }],
);
assert.throws(
    () => manualGroupModule.validateAutomaticGroups('ally', [{ name: 'Guard', count: 8, attacks: 8 }]),
    /32-set limit/,
);
manualGroupModule.configureAutomaticGroups('enemy', [{ name: 'Troll', count: 2, attacks: 3 }]);
assert.deepEqual(manualGroupModule.testManualState(), {
    enabled: true,
    enemyGroups: [{ name: 'Troll', count: 2, attacks: 3 }],
    allyGroups: [{ name: 'Ally', count: 2, attacks: 1 }],
});
assert.deepEqual(manualGroupModule.testImmediateSnapshot(), {
    turnKey: 'manual-editor-turn',
    config: manualGroupModule.testManualState(),
});

const templateSource = await readFile(new URL('../template.html', import.meta.url), 'utf8');
assert.ok(templateSource.includes('id="dnd-enemy-config"'));
assert.ok(templateSource.includes('id="dnd-ally-config"'));
assert.ok(templateSource.includes('id="dnd-combat-groups-popup"'));
const indexSource = await readFile(new URL('../index.js', import.meta.url), 'utf8');
assert.ok(indexSource.includes("openCombatGroupEditor('enemy')"));
assert.ok(indexSource.includes("openCombatGroupEditor('ally')"));
assert.ok(indexSource.includes('dnd-combat-group-affix'));

const controllerSource = await readFile(new URL('../src/features/combatAutomation.js', import.meta.url), 'utf8');
const testableControllerSource = `
let fakeContext = { chatId: 'chat-a', characterId: 'char-a', chat: [
    { is_user: true }, { is_user: false }
] };
function getContext() { return fakeContext; }
export function setTestContext(next) { fakeContext = next; }
${controllerSource.replace(/^import .*;\r?\n/gm, '')}
`;
const controllerUrl = `data:text/javascript;base64,${Buffer.from(testableControllerSource).toString('base64')}`;
const controller = await import(controllerUrl);
const contextA = {
    chatId: 'chat-a',
    characterId: 'char-a',
    chat: [{ is_user: true }, { is_user: false }],
};
controller.setTestContext(contextA);
controller.setCurrentPlayerSlice({ userRolls: [{ roll1: 7, roll2: 13 }] });
contextA.chat.push({ is_user: true });
const firstAuto = controller.getOrCreateCurrentAutoSnapshot(turnKey => ({ turnKey, config: {}, userRolls: [] }));
controller.claimCurrentPlayerSlice(firstAuto);
assert.deepEqual(controller.mergeCurrentCombatSnapshot(firstAuto).userRolls, [{ roll1: 7, roll2: 13 }]);

contextA.chat.push({ is_user: false });
controller.setCurrentPlayerSlice({ userRolls: [{ roll1: 18, roll2: 4 }] });
controller.claimCurrentPlayerSlice(firstAuto);
assert.deepEqual(controller.mergeCurrentCombatSnapshot(firstAuto).userRolls, [{ roll1: 7, roll2: 13 }]);
assert.deepEqual(controller.mergeCurrentCombatSnapshot(firstAuto, { includePending: true }).userRolls, [{ roll1: 18, roll2: 4 }]);

contextA.chat.push({ is_user: true });
const secondAuto = controller.getOrCreateCurrentAutoSnapshot(turnKey => ({ turnKey, config: {}, userRolls: [] }));
controller.claimCurrentPlayerSlice(secondAuto);
assert.deepEqual(controller.mergeCurrentCombatSnapshot(secondAuto).userRolls, [{ roll1: 18, roll2: 4 }]);
controller.setTestContext({ chatId: 'chat-b', characterId: 'char-a', chat: [{ is_user: true }] });
assert.equal(controller.getCurrentAutoSnapshot(), null);

const promptSource = await readFile(new URL('../src/generation/promptBuilder.js', import.meta.url), 'utf8');
for (const marker of ['Combat tracking: ON', 'allies=', 'enemies=', '<roster>']) {
    assert.ok(promptSource.includes(marker), `missing prompt marker: ${marker}`);
}
const playerIndex = promptSource.indexOf('const users = roll.userRolls');
const poolIndex = promptSource.indexOf('if (poolDice) {', playerIndex);
const rosterIndex = promptSource.indexOf('for (const companion of companionRolls)');
assert.ok(playerIndex >= 0 && poolIndex > playerIndex);
assert.ok(rosterIndex > poolIndex);
const allyIndex = promptSource.indexOf("appendAutomaticGroups(roll.allyGroups, 'ally')", rosterIndex);
const enemyIndex = promptSource.indexOf("appendAutomaticGroups(roll.enemyGroups, 'enemy')", allyIndex);
assert.ok(allyIndex > rosterIndex && enemyIndex > allyIndex);
assert.ok(promptSource.includes("extensionSettings.mode === 'legacy' || extensionSettings.mode === 'v1'"));

const parserSource = await readFile(new URL('../src/v2/tools/inlineParser.js', import.meta.url), 'utf8');
assert.ok(parserSource.includes('updateStripWidgets();'));

const injectorSource = await readFile(new URL('../src/generation/injector.js', import.meta.url), 'utf8');
const rosterSectionIndex = injectorSource.indexOf('const rosterSection = buildRosterSection()');
const characterSectionIndex = injectorSource.indexOf("if (extensionSettings.mode === 'v2')", rosterSectionIndex);
assert.ok(rosterSectionIndex >= 0 && characterSectionIndex > rosterSectionIndex);

const toolPromptSource = await readFile(new URL('../src/v2/generation/promptBuilder.js', import.meta.url), 'utf8');
assert.ok(toolPromptSource.includes('quests, inventory, combat tracking, or an armed reaction spell log'));
assert.ok(toolPromptSource.includes('quest, inventory, combat, reaction'));
assert.ok(toolPromptSource.includes('sidekick_inventory'));

console.log('combatAutomation validation: all assertions passed');
