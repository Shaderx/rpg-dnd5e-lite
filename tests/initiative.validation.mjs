import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const initiativeSource = await readFile(new URL('../src/features/initiative.js', import.meta.url), 'utf8');
const testableInitiativeSource = `
let nextRoll = 1;
function secureRoll(sides) {
    if (sides !== 20) throw new Error('initiative must use d20s');
    return nextRoll++;
}
function resolveActiveCompanionRollSpecs() {
    return [
        { name: 'Rax', key: 'rax', source: 'sidekick' },
        { name: 'Lyra Ashwood', key: 'lyra', source: 'sidekick' },
        { name: 'Echo', key: 'echo', source: 'v2-companion' },
        { name: 'Fang', key: 'fang', source: 'character-companion' },
    ];
}
${initiativeSource.replace(/^import .*;\r?\n/gm, '')}
`;
const initiativeUrl = `data:text/javascript;base64,${Buffer.from(testableInitiativeSource).toString('base64')}`;
const { buildInitiativeSnapshot, buildInitiativeSection } = await import(initiativeUrl);
const snapshot = buildInitiativeSnapshot('chat|user:4');
assert.deepEqual(snapshot, {
    turnKey: 'chat|user:4',
    entries: [
        { key: 'user', roll1: 1, roll2: 2 },
        { key: 'rax', roll1: 3, roll2: 4 },
        { key: 'lyra', roll1: 5, roll2: 6 },
        { key: 'ally', roll1: 7, roll2: 8 },
        { key: 'enemy', roll1: 9, roll2: 10 },
    ],
});
assert.equal(
    buildInitiativeSection(snapshot),
    '<initiative>2d20 each; high/low for adv/dis: user=1,2 rax=3,4 lyra=5,6 ally=7,8 enemy=9,10 | pets use owner init; combat starts: call combat start; else ignore</initiative>',
);

const controllerSource = await readFile(new URL('../src/features/combatAutomation.js', import.meta.url), 'utf8');
const testableControllerSource = `
let fakeContext = { chatId: 'chat-a', characterId: 'char-a', chat: [{ is_user: true }] };
function getContext() { return fakeContext; }
export function setTestContext(next) { fakeContext = next; }
${controllerSource.replace(/^import .*;\r?\n/gm, '')}
`;
const controllerUrl = `data:text/javascript;base64,${Buffer.from(testableControllerSource).toString('base64')}`;
const controller = await import(controllerUrl);
let builds = 0;
const factory = turnKey => ({ turnKey, build: ++builds });
const first = controller.getOrCreateCurrentInitiativeSnapshot(factory);
assert.equal(controller.getOrCreateCurrentInitiativeSnapshot(factory), first, 'regenerate/swipe must reuse the turn snapshot');
assert.equal(builds, 1);

const sameContext = { chatId: 'chat-a', characterId: 'char-a', chat: [{ is_user: true }, { is_user: false }] };
controller.setTestContext(sameContext);
assert.equal(controller.getOrCreateCurrentInitiativeSnapshot(factory), first, 'assistant messages do not advance the user turn');
controller.clearCurrentCombatSnapshots();
assert.equal(
    controller.getOrCreateCurrentInitiativeSnapshot(factory),
    first,
    'starting/ending combat must preserve initiative for a regenerate of the opening turn',
);
sameContext.chat.push({ is_user: true });
assert.notEqual(controller.getOrCreateCurrentInitiativeSnapshot(factory), first, 'a new user message gets new initiative');
assert.equal(builds, 2);

const injectorSource = await readFile(new URL('../src/generation/injector.js', import.meta.url), 'utf8');
assert.ok(injectorSource.includes('const initiative = combatAutomation.enabled'));
assert.ok(injectorSource.includes("? ''"));
assert.ok(injectorSource.includes('getOrCreateCurrentInitiativeSnapshot'));
assert.ok(injectorSource.includes('const rollParts = [initiative, saves, combatDice || nonCombatDice].filter(Boolean)'));
assert.ok(injectorSource.includes('if (rollsSection) sections.push(rollsSection)'));
assert.ok(!injectorSource.includes('if (initiative) sections.push(initiative)'));
assert.ok(injectorSource.includes('const isCombat = !!combatDice'));
assert.ok(injectorSource.includes('const isTrackedCombat = combatAutomation.enabled'));
assert.ok(injectorSource.includes('if (isTrackedCombat) {'));
assert.ok(!injectorSource.includes('if (combatDice) {\n        const combatTacticsSection'));

console.log('initiative validation: all assertions passed');
