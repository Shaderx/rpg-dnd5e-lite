import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const indexSource = await readFile(new URL('../index.js', import.meta.url), 'utf8');
const templateSource = await readFile(new URL('../template.html', import.meta.url), 'utf8');

assert.match(
    indexSource,
    /#dnd-v1-character-edit[\s\S]*?openV2ConfigModal\(characterV2\?\.id \|\| null, false, e\.shiftKey\)/,
    'The character edit button should pass Shift state to the V2 edit-lock bypass.',
);
assert.match(
    templateSource,
    /id="dnd-v1-character-edit"[^>]*title="Edit character · Shift-click for full edit"/,
    'The character edit button should advertise its full-edit shortcut.',
);

console.log('character full-edit validation: all assertions passed');
