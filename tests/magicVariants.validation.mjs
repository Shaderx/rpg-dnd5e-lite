import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
    applyMagicVariant,
    compactMagicItemNotes,
    isMagicVariantApplicable,
} from '../src/features/magicVariants.js';

function moduleUrl(source) {
    return `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
}

function withoutImports(source) {
    return source.replace(/^import .*;\r?\n/gm, '');
}

const dagger = {
    name: 'Dagger', source: 'PHB', type: 'M', weapon: true,
    weaponCategory: 'simple', dmg1: '1d4', dmgType: 'P', property: ['F', 'L', 'T'],
    _kind: 'weapon',
};
const warningVariant = {
    name: 'Weapon of Warning',
    requires: [{ weapon: true }],
    inherits: {
        nameSuffix: ' of Warning', source: 'DMG', rarity: 'uncommon', reqAttune: true,
        entries: [
            'This magic weapon warns you of danger.',
            'While it is on your person, you have advantage on initiative rolls and cannot be {@status surprised}.',
        ],
    },
};

const warningDagger = applyMagicVariant(dagger, warningVariant);
assert.equal(warningDagger.name, 'Dagger of Warning');
assert.equal(warningDagger._baseItemName, 'Dagger');
assert.equal(warningDagger.reqAttune, true);
assert.equal(warningDagger.rarity, 'uncommon');
assert.match(compactMagicItemNotes(warningDagger), /^Requires attunement\./);
assert.match(compactMagicItemNotes(warningDagger), /advantage on initiative rolls/);
assert.doesNotMatch(compactMagicItemNotes(warningDagger), /{@status/);

const returning = {
    requires: [{ weaponCategory: 'simple', property: 'T' }],
    excludes: { name: 'Net' },
    inherits: { namePrefix: 'Returning ', source: 'EFA', rarity: 'uncommon', entries: ['It returns.'] },
};
assert.equal(isMagicVariantApplicable(dagger, returning), true, 'AND constraints should match within one requirement');
assert.equal(isMagicVariantApplicable({ ...dagger, name: 'Net' }, returning), false, 'exclusions should win');
assert.equal(isMagicVariantApplicable({ ...dagger, property: ['F'] }, returning), false, 'required properties should be enforced');

const spellBlade = applyMagicVariant(dagger, {
    requires: [{ name: 'Dagger', source: 'PHB' }],
    inherits: {
        namePrefix: 'Oracle ', source: 'TEST', reqAttune: 'by a spellcaster', charges: 3,
        ability: { wis: 2 }, entries: ['The blade has three charges.'],
        attachedSpells: { charges: { 1: ['augury|phb'] } },
    },
});
const spellNotes = compactMagicItemNotes(spellBlade);
assert.match(spellNotes, /Requires attunement by a spellcaster/);
assert.match(spellNotes, /Ability: WIS \+2/);
assert.match(spellNotes, /Spells: Augury/);

// Inventory V2 should retain the magic display name while linking base weapon stats.
const toolSource = await readFile(new URL('../src/v2/tools/inventoryTool.js', import.meta.url), 'utf8');
const inventoryTool = await import(moduleUrl(`
let v2Inventory = [];
const MAX_ATTUNEMENT = 3;
function createDefaultItem(overrides = {}) { return { quantity: 1, rarity: 0, location: 'stored', type: 'none', magic: false, magicNotes: '', reqAttune: false, charges: null, equipmentData: null, ...overrides }; }
function isItemEquipped(item) { return item.location === 'equipped' || item.location === 'attuned'; }
function saveV2Inventory() {}
function renderV2Inventory() {}
function renderV2CharacterPanel() {}
function normalizeRarity(value) { return ({ uncommon: 2 })[value] ?? (Number(value) || 0); }
let match;
function fuzzyLookupItem(name) { return match && name.toLowerCase() === match.name.toLowerCase() ? match : null; }
function searchMagicItems() { return []; }
function lookupSpellByName() { return null; }
function compactMagicItemNotes(item) { return item._compactNotes || ''; }
match = ${JSON.stringify({ ...warningDagger, _compactNotes: compactMagicItemNotes(warningDagger) })};
function searchEquipment(name) { return name.toLowerCase() === match.name.toLowerCase() ? [match] : []; }
${withoutImports(toolSource)}
export function testInventory() { return v2Inventory; }
`));

inventoryTool.handleInventoryAction({ action: 'add', name: 'Dagger of Warning', location: 'equipped' });
const stored = inventoryTool.testInventory()[0];
assert.equal(stored.name, 'Dagger of Warning');
assert.equal(stored.type, 'weapon');
assert.equal(stored.equipmentData.name, 'Dagger');
assert.equal(stored.equipmentData.damageDice, '1d4');
assert.equal(stored.reqAttune, true);
assert.equal(stored.magic, true);
assert.equal(stored.rarity, 2);
assert.match(stored.magicNotes, /advantage on initiative rolls/);

// Prompt injection uses the variant name, base link, attunement metadata, and compact append.
const promptSource = await readFile(new URL('../src/v2/generation/promptBuilder.js', import.meta.url), 'utf8');
const prompt = await import(moduleUrl(`
let v2Quests = [];
let v2Inventory = [];
let v2Companions = [];
const extensionSettings = { milestoneXP: false };
const sidekicks = [];
const RARITY_LABELS = ['', 'Common', 'Uncommon'];
function normalizeRarity(value) { return value; }
function isItemEquipped(item) { return item.location === 'equipped' || item.location === 'attuned'; }
function getComputedStats() { return {}; }
const CATEGORY_META = {};
${withoutImports(promptSource)}
export function setTestInventory(value) { v2Inventory = value; }
`));
prompt.setTestInventory([stored]);
const injection = prompt.buildV2InventorySection();
assert.match(injection, /Dagger of Warning/);
assert.match(injection, /\{weapon, magic, requires-attunement\}/);
assert.match(injection, /\[base:Dagger\]/);
assert.match(injection, /advantage on initiative rolls/);

// Direct player-item attunement works at the requested 1-based index.
const inventory = inventoryTool.testInventory();
inventory.length = 0;
inventory.push(
    { name: 'Rope', location: 'stored', magic: false, type: 'none' },
    { name: 'Torch', location: 'stored', magic: false, type: 'none' },
    { name: 'Rations', location: 'stored', magic: false, type: 'none' },
    { name: 'Bedroll', location: 'stored', magic: false, type: 'none' },
    { name: 'Dagger of Warning', location: 'stored', magic: false, type: 'none', rarity: 0, magicNotes: '' },
);
assert.match(
    inventoryTool.handleInventoryAction({ action: 'attune', index: 5 }),
    /Item attuned/,
);
assert.equal(inventory[4].location, 'attuned');
assert.equal(inventory[4].magic, true);

console.log('magicVariants validation: all assertions passed');
