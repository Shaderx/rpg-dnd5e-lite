import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

function moduleUrl(source) {
    return `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
}

const source = await readFile(new URL('../src/features/spellTracker.js', import.meta.url), 'utf8');
const testableSource = source.replace(/^import .*;\r?\n/gm, '');

const tracker = await import(moduleUrl(`
let chat = [];
let spellLog = [];
let savedSpellLog = [];
let autoLongRestEnabled = true;
function getContext() { return { chat, name1: 'Hero' }; }
function parseHeader(text) { return JSON.parse(text); }
function setSpellLog(next) { spellLog = next; }
function saveSpellLog(next) { savedSpellLog = structuredClone(next); }
${testableSource}
export function setTestState(nextChat, nextSpellLog) {
    chat = nextChat;
    spellLog = structuredClone(nextSpellLog);
    savedSpellLog = [];
}
export function getSavedSpellLog() { return savedSpellLog; }
`));

function assistant(date, time) {
    return { is_user: false, mes: JSON.stringify({ date, time }) };
}

const chat = [
    assistant('Day 1', '10:00 AM'),
    { is_user: true, mes: 'I cast [Bless, 1st, Conc].' },
    assistant('Day 1', '10:01 AM'),
    { is_user: true, mes: 'I wait.' },
];

tracker.setTestState(chat, [{
    type: 'cast',
    spell: 'Bless',
    action: 'cast',
    conc: true,
    chosenElement: null,
    details: '1st',
    time: '10:01 AM',
    date: 'Day 1',
    msgIndex: 1,
    dismissed: true,
}]);
tracker.refreshSpellLog();
assert.equal(
    tracker.getSavedSpellLog().find(entry => entry.spell === 'Bless')?.dismissed,
    true,
    'a dismissed concentration spell must stay dismissed after a message-triggered refresh',
);

tracker.setTestState([
    assistant('Day 1', '10:00 AM'),
    { is_user: true, mes: 'I cast [Bless, Conc], then cast [Bless, Conc] again.' },
    assistant('Day 1', '10:01 AM'),
], [
    { type: 'cast', spell: 'Bless', action: 'cast', conc: true, details: '', chosenElement: null, msgIndex: 1 },
    { type: 'cast', spell: 'Bless', action: 'cast', conc: true, details: '', chosenElement: null, msgIndex: 1, dismissed: true },
]);
tracker.refreshSpellLog();
assert.deepEqual(
    tracker.getSavedSpellLog().map(entry => !!entry.dismissed),
    [false, true],
    'duplicate casts must retain dismissal state by occurrence order',
);

tracker.setTestState([
    assistant('Day 1', '10:00 AM'),
    { is_user: true, mes: 'I cast [Bane, Conc].' },
    assistant('Day 1', '10:01 AM'),
], [{
    type: 'cast', spell: 'Bless', action: 'cast', conc: true, details: '', chosenElement: null, msgIndex: 1, dismissed: true,
}]);
tracker.refreshSpellLog();
assert.equal(
    tracker.getSavedSpellLog()[0]?.dismissed,
    undefined,
    'editing the source message to a different spell must not transfer dismissal state',
);

console.log('spell dismissal persistence validation: all assertions passed');
