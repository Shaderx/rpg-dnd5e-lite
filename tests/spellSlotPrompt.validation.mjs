import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const promptFiles = [
    '../src/v1/generation/promptBuilder.js',
    '../src/v2/generation/characterPrompt.js',
];

for (const promptFile of promptFiles) {
    const source = await readFile(new URL(promptFile, import.meta.url), 'utf8');
    assert.match(
        source,
        /lines\.push\(`  Max Spell Slots: \$\{sc\.slotsStr\}`\);/,
        `${promptFile} should identify injected spell-slot totals as maximum values`,
    );
    assert.doesNotMatch(
        source,
        /lines\.push\(`  Slots: \$\{sc\.slotsStr\}`\);/,
        `${promptFile} should not present maximum spell slots as current slots`,
    );
}

console.log('Spell-slot prompt validation passed.');
