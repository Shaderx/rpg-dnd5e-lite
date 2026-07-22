import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

function moduleUrl(source) {
    return `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
}

const source = await readFile(new URL('../src/features/spellTracker.js', import.meta.url), 'utf8');
const testableSource = source
    .replace(/^import .*;\r?\n/gm, '')
    .replace('function scanChatForSpells(', 'export function scanChatForSpells(');

const tracker = await import(moduleUrl(`
let chat = [];
let autoLongRestEnabled = true;
const spellLog = [];
function getContext() { return { chat, name1: 'Hero' }; }
function parseHeader(text) { return JSON.parse(text); }
function setSpellLog() {}
function saveSpellLog() {}
${testableSource}
export function setTestChat(nextChat) { chat = nextChat; }
`));

function assistant(date, time) {
    return { is_user: false, mes: JSON.stringify({ date, time }) };
}

tracker.setTestChat([
    assistant('Day 1', '11:50 PM'),
    assistant('Day 2', '12:10 AM'),
    assistant('Day 2', '05:59 AM'),
]);
assert.equal(
    tracker.scanChatForSpells().filter(entry => entry.type === 'rest').length,
    0,
    'a date change before 6 AM must not insert a long rest',
);

tracker.setTestChat([
    assistant('Day 1', '11:50 PM'),
    assistant('Day 2', '12:10 AM'),
    assistant('Day 2', '06:00 AM'),
]);
assert.deepEqual(
    tracker.scanChatForSpells().filter(entry => entry.type === 'rest'),
    [{
        type: 'rest',
        date: 'Day 2',
        text: 'Hero full rested here recovering all spell slots.',
    }],
    'the pending date change should insert its rest when morning begins',
);

tracker.setTestChat([
    assistant('Day 1', '05:00 AM'),
    assistant('Day 2', '07:15 AM'),
    assistant('Day 2', '08:30 AM'),
]);
assert.equal(
    tracker.scanChatForSpells().filter(entry => entry.type === 'rest').length,
    1,
    'a morning date change must insert only one long rest',
);

console.log('autoLongRest validation: all assertions passed');
