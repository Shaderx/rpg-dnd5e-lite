import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

function moduleUrl(source) {
    return `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
}

function withoutImports(source) {
    return source.replace(/^import .*;\r?\n/gm, '');
}

const stateSource = await readFile(new URL('../src/v2/core/state.js', import.meta.url), 'utf8');
const state = await import(moduleUrl(stateSource));
assert.equal(state.createDefaultQuest().outcome, '');

const migrationSource = await readFile(new URL('../src/v2/core/migration.js', import.meta.url), 'utf8');
const migration = await import(moduleUrl(`
let chat_metadata = null;
function setV2Quests() {}
function setV2Inventory() {}
function createDefaultQuest(overrides = {}) { return { outcome: '', ...overrides }; }
function createDefaultItem(overrides = {}) { return overrides; }
function getChatDataVersion() { return 0; }
function saveV2Quests() {}
function saveV2Inventory() {}
${withoutImports(migrationSource)}
`));
assert.deepEqual(
    migration.migrateQuests([{ text: 'Old victory', priority: 3, completed: true }]),
    [{ outcome: '', title: 'Old victory', priority: 3, status: 'completed' }],
);

const persistenceSource = await readFile(new URL('../src/v2/core/persistence.js', import.meta.url), 'utf8');
const persistence = await import(moduleUrl(`
let chat_metadata = { dnd5e_v2_quests: [
    { id: 'old', title: 'Old', outcome: 42, rewards: { items: [] } },
    { id: 'new', title: 'New', outcome: '  City saved; cult scattered.  ', rewards: { items: [] } }
] };
let loadedQuests = null;
function saveChatDebounced() {}
function setV2Quests(value) { loadedQuests = value; }
function setV2Inventory() {}
function setV2Companions() {}
function normalizeRarity(value) { return value; }
${withoutImports(persistenceSource)}
export function testLoadedQuests() { return loadedQuests; }
`));
persistence.loadV2Quests();
assert.equal(persistence.testLoadedQuests()[0].outcome, '');
assert.equal(persistence.testLoadedQuests()[1].outcome, 'City saved; cult scattered.');

const toolSource = await readFile(new URL('../src/v2/tools/questTool.js', import.meta.url), 'utf8');
const questTool = await import(moduleUrl(`
let v2Quests = [];
function createDefaultQuest(overrides = {}) {
    return { title: '', outcome: '', objectives: [], rewards: { xp: 0, gold: 0, items: [] }, ...overrides };
}
function saveV2Quests() {}
function renderV2Quests() {}
${withoutImports(toolSource)}
export function setTestQuests(value) { v2Quests = value; }
export function testQuests() { return v2Quests; }
`));

const rawOrder = [
    { title: 'Failed first', status: 'failed', outcome: '', objectives: [] },
    { title: 'Target second', status: 'in_progress', outcome: '', objectives: [{ text: 'Win', completed: false }] },
];
questTool.setTestQuests(rawOrder);
assert.match(
    questTool.handleQuestAction({ action: 'complete', index: 2, outcome: 99 }),
    /outcome is required/,
);
assert.equal(rawOrder[1].status, 'in_progress', 'invalid outcomes must not partially complete a quest');
assert.match(
    questTool.handleQuestAction({ action: 'complete', index: 2, outcome: '  Threat ended; refugees return.  ' }),
    /Quest completed/,
);
assert.equal(rawOrder[1].outcome, 'Threat ended; refugees return.');
assert.equal(rawOrder[1].objectives[0].completed, true);

const promptSource = await readFile(new URL('../src/v2/generation/promptBuilder.js', import.meta.url), 'utf8');
const prompt = await import(moduleUrl(`
let v2Quests = [];
let v2Inventory = [];
let v2Companions = [];
const extensionSettings = { milestoneXP: false };
const sidekicks = [];
const RARITY_LABELS = {};
function normalizeRarity(value) { return value; }
function isItemEquipped() { return false; }
function getComputedStats() { return {}; }
const CATEGORY_META = {};
${withoutImports(promptSource)}
export function setTestQuests(value) { v2Quests = value; }
`));
prompt.setTestQuests([
    { title: 'Broken pact', status: 'failed', priority: 2, outcome: 'Must stay hidden' },
    { title: 'Live lead', status: 'in_progress', priority: 1 },
    { title: 'Saved town', status: 'completed', priority: 3, outcome: 'Beast slain; town safe, road reopened.' },
    { title: 'Legacy win', status: 'completed', priority: 1, outcome: '' },
    { title: 'Bad data', status: 'completed', priority: 1, outcome: 42 },
]);
const section = prompt.buildV2QuestSection();
assert.match(section, /\[#2\] \[Reminder\] Live lead/);
assert.match(section, /\[#1\] \[Side Quest\] Broken pact \(FAILED\)/);
assert.match(section, /\[#3\] \[Main Quest\] Saved town \(done\)\n  Outcome: Beast slain; town safe, road reopened\./);
assert.match(section, /\[#4\] \[Reminder\] Legacy win \(done\)/);
assert.match(section, /\[#5\] \[Reminder\] Bad data \(done\)/);
assert.equal(section.includes('Must stay hidden'), false, 'failed quest outcomes must not be injected');
assert.equal((section.match(/Outcome:/g) || []).length, 1, 'only non-empty completed outcomes are shown');

const instructions = prompt.buildToolInstructionsSection();
assert.ok(instructions.includes('outcome required; ~15 words, result+impact'));
assert.ok(instructions.includes('{"tool":"quest","action":"complete","index":2,"outcome":'));

console.log('questOutcome validation: all assertions passed');
