import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/features/savingThrows.js', import.meta.url), 'utf8');
const url = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const { buildSavingThrowEntries, buildSavingThrowSection } = await import(url);

let nextRoll = 1;
const entries = buildSavingThrowEntries({
    allyGroups: [
        { name: 'Guard', count: 2, attacks: 3 },
        { name: 'Mage', count: 1, attacks: 1 },
    ],
    enemyGroups: [
        { name: 'Manticore', count: 1, attacks: 3 },
        { name: 'Kobold', count: 2, attacks: 2 },
    ],
}, [
    { name: 'Rax', key: 'rax', source: 'sidekick' },
    { name: 'Echo', key: 'echo', source: 'v2-companion' },
    { name: 'Fang', key: 'fang', source: 'character-companion' },
], sides => {
    assert.equal(sides, 20);
    return nextRoll++;
});

assert.deepEqual(entries.map(entry => entry.key), [
    'user', 'rax', 'echo', 'fang',
    'ally1', 'ally2', 'ally3',
    'enemy1', 'enemy2', 'enemy3',
]);
assert.equal(entries.length, 10, 'attack counts must not create extra saving-throw pairs');
assert.equal(entries[0].roll1, 1);
assert.equal(entries.at(-1).roll2, 20);
assert.equal(
    buildSavingThrowSection({ saveEntries: entries }),
    '<saves>2d20 each; high/low for adv/dis: user=1,2 rax=3,4 echo=5,6 fang=7,8 ally1=9,10 ally2=11,12 ally3=13,14 enemy1=15,16 enemy2=17,18 enemy3=19,20</saves>',
);
assert.equal(buildSavingThrowSection({}), '');

const diceSource = await readFile(new URL('../src/features/dice.js', import.meta.url), 'utf8');
assert.ok(diceSource.includes('saveEntries: buildSavingThrowEntries(config, rosterSpecs, secureRoll)'));

const injectorSource = await readFile(new URL('../src/generation/injector.js', import.meta.url), 'utf8');
assert.ok(injectorSource.includes("const rollParts = [initiative, saves, combatDice || nonCombatDice].filter(Boolean)"));
assert.ok(injectorSource.includes('`<rolls>\\n${rollParts.join(\'\\n\')}\\n</rolls>`'));
assert.ok(injectorSource.includes('saves = buildSavingThrowSection(autoSnapshot)'));
assert.ok(injectorSource.includes('if (rollsSection) sections.push(rollsSection)'));
assert.ok(!injectorSource.includes('if (initiative) sections.push(initiative)'));

const tacticsIndex = injectorSource.indexOf('if (combatDice) {');
const rollsIndex = injectorSource.indexOf('if (rollsSection) sections.push(rollsSection)', tacticsIndex);
const randomIndex = injectorSource.indexOf('if (randomEvent &&', rollsIndex);
assert.ok(tacticsIndex >= 0 && rollsIndex > tacticsIndex && randomIndex > rollsIndex,
    'roll wrapper must stay at the current dice injection position');

console.log('savingThrows validation: all assertions passed');
