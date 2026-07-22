import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildLevelChoicePromptLines } from '../src/features/levelChoicePrompt.js';
import * as v1 from '../src/v1/features/levelFeatures.js';
import * as v2 from '../src/v2/features/levelFeatures.js';

function selectionData(feature) {
    if (feature.type === 'single-select' || feature.type === 'companion') {
        return { selected: feature.options[0].id };
    }
    if (feature.type === 'multi-select') {
        const option = feature.options.find(candidate => !candidate.prereq) || feature.options[0];
        return { selectedMulti: [option.id] };
    }
    if (feature.type === 'proficiency-pick') return { picks: ['test-proficiency'] };
    if (feature.type === 'spell-pick') return { picks: ['Test Spell'] };
    return null;
}

function assertAllDefinitionsResolve(module, version) {
    const cases = [];
    for (const [classKey, features] of Object.entries(module.CLASS_LEVEL_FEATURES)) {
        cases.push({ classKey, subclassName: null, features });
    }
    for (const [key, features] of Object.entries(module.SUBCLASS_LEVEL_FEATURES)) {
        const separator = key.indexOf('|');
        cases.push({
            classKey: key.slice(0, separator),
            subclassName: key.slice(separator + 1),
            features,
        });
    }

    for (const testCase of cases) {
        const levelChoices = {};
        const expected = [];
        const allFeatures = [
            ...(module.CLASS_LEVEL_FEATURES[testCase.classKey] || []),
            ...testCase.features,
        ];
        for (const feature of allFeatures) {
            const data = selectionData(feature);
            if (!data) continue;
            levelChoices[feature.level] ||= {};
            levelChoices[feature.level][feature.id] = data;
            expected.push(`${feature.level}|${feature.id}`);
        }

        const effects = module.collectLevelChoiceEffects(
            levelChoices,
            testCase.classKey,
            testCase.subclassName,
            20,
        );
        const actual = effects.choices.map(choice => `${choice.level}|${choice.id}`);
        for (const key of expected) {
            assert.ok(
                actual.includes(key),
                `${version} should resolve ${testCase.classKey}|${testCase.subclassName || ''} ${key} for prompt injection`,
            );
        }
    }
}

for (const [version, module] of [['V1', v1], ['V2', v2]]) {
    assertAllDefinitionsResolve(module, version);

    const draconic = module.collectLevelChoiceEffects(
        { 3: { 'draconic-element': { selected: 'fire' } } },
        'sorcerer',
        'Draconic Sorcery',
        3,
    );
    assert.equal(draconic.draconicElement, 'fire');
    assert.deepEqual(draconic.choices[0], {
        level: 3,
        id: 'draconic-element',
        type: 'single-select',
        label: 'Draconic Ancestry Element',
        source: 'subclass',
        selections: [{ id: 'fire', label: 'Fire (Brass/Gold/Red)', desc: '' }],
    });

    const stale = module.collectLevelChoiceEffects(
        {
            3: {
                'draconic-element': { selected: 'fire' },
                'storm-aura': { selected: 'sea' },
            },
            17: { 'element-resistance': { selected: 'cold' } },
        },
        'sorcerer',
        'Draconic Sorcery',
        3,
    );
    assert.deepEqual(stale.choices.map(choice => choice.id), ['draconic-element']);

    const invalid = module.collectLevelChoiceEffects(
        { 3: { 'draconic-element': { selected: 'water' } } },
        'sorcerer',
        'Draconic Sorcery',
        3,
    );
    assert.equal(invalid.draconicElement, null);
    assert.deepEqual(invalid.choices, []);

    const capped = module.collectLevelChoiceEffects(
        { 2: { metamagic: { selectedMulti: ['invalid', 'careful', 'careful', 'distant', 'quickened'] } } },
        'sorcerer',
        null,
        2,
    );
    assert.deepEqual(capped.metamagic, ['careful', 'distant']);

    const tool = module.collectLevelChoiceEffects(
        { 3: { 'tool-proficiency': { picks: ['alchemist'] } } },
        'fighter',
        'Battle Master',
        3,
    );
    assert.equal(tool.choices.find(choice => choice.id === 'tool-proficiency').selections[0].label, 'Alchemist\'s Supplies');

    const spell = module.collectLevelChoiceEffects(
        { 6: { 'magical-discoveries': { picks: ['Armor of Agathys'] } } },
        'bard',
        'College of Lore',
        6,
    );
    assert.equal(spell.choices.find(choice => choice.id === 'magical-discoveries').selections[0].label, 'Armor of Agathys');

    const invalidInvocations = module.collectLevelChoiceEffects(
        {
            2: { invocations: { selectedMulti: ['ascendant-step', 'improved-pact-weapon', 'agonizing-blast'] } },
            3: { 'pact-boon': { selected: 'tome' } },
        },
        'warlock',
        null,
        3,
    );
    assert.deepEqual(invalidInvocations.invocations, []);

    const eligibleInvocations = module.collectLevelChoiceEffects(
        {
            2: { invocations: { selectedMulti: ['improved-pact-weapon', 'agonizing-blast'] } },
            3: { 'pact-boon': { selected: 'blade' } },
        },
        'warlock',
        null,
        3,
        ['Eldritch Blast'],
    );
    assert.deepEqual(eligibleInvocations.invocations, ['improved-pact-weapon', 'agonizing-blast']);
}

const lines = buildLevelChoicePromptLines({
    choices: [{
        level: 3,
        source: 'subclass',
        label: 'Draconic Ancestry Element',
        selections: [{ label: 'Fire (Brass/Gold/Red)', desc: '' }],
    }],
});
assert.deepEqual(lines, [
    'Class Choices:',
    '  Lv 3: [SC] Draconic Ancestry Element: Fire (Brass/Gold/Red)',
]);
assert.deepEqual(buildLevelChoicePromptLines(null), []);
assert.deepEqual(buildLevelChoicePromptLines({
    choices: [{ id: 'metamagic', level: 2, label: 'Metamagic Options', selections: [{ label: 'Careful Spell' }] }],
}), [], 'choices with existing specialized prompt sections should not be injected twice');

for (const promptFile of [
    '../src/v1/generation/promptBuilder.js',
    '../src/v2/generation/characterPrompt.js',
]) {
    const source = await readFile(new URL(promptFile, import.meta.url), 'utf8');
    assert.match(source, /buildLevelChoicePromptLines\(stats\.levelChoiceDetails\)/);
}

console.log('Level-choice injection validation passed.');
