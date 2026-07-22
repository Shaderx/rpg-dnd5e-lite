import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

function moduleUrl(source) {
    return `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
}

const randomEventSource = await readFile(new URL('../src/features/randomEvents.js', import.meta.url), 'utf8');
const randomEventModule = await import(moduleUrl(`
const EVENT_CATEGORIES = { encounter: { label: 'Encounter', directive: 'Introduce an encounter.' } };
const EVENT_TABLE = { encounter: { critical: ['A critical encounter.'] } };
const extensionSettings = {};
let eventCooldown = 0;
let lastEventRoll = null;
function secureRoll(sides) { return sides === 20 ? 13 : sides === 100 ? 100 : 1; }
function setEventCooldown(value) { eventCooldown = value; }
function setLastEventRoll(value) { lastEventRoll = value; }
function saveRandomEventState() {}
${randomEventSource.replace(/^import .*;\r?\n/gm, '')}
`));

const eventResult = randomEventModule.rollRandomEvent();
assert.equal(eventResult.plotRoll, 13, 'triggered events should retain one d20 plot roll');
const cooldownResult = randomEventModule.rollRandomEvent();
assert.equal(cooldownResult.cooldownActive, true);
assert.equal(cooldownResult.plotRoll, 13, 'cooldown turns should still retain one d20 plot roll');

const promptSource = await readFile(new URL('../src/generation/promptBuilder.js', import.meta.url), 'utf8');
const functionMatch = promptSource.match(/export function buildRandomEventSection[\s\S]*?\n}\r?\n\r?\nfunction findSpellInCache/);
assert.ok(functionMatch, 'random event prompt builder should be extractable');
const promptModule = await import(moduleUrl(`
const extensionSettings = { randomEventPlotRollEnabled: true };
${functionMatch[0].replace(/\r?\n\r?\nfunction findSpellInCache$/, '')}
export function disablePlotRoll() { extensionSettings.randomEventPlotRollEnabled = false; }
`));

const injected = promptModule.buildRandomEventSection(eventResult);
assert.match(injected, /PLOT_Roll = 13/);
assert.match(injected, /<plot_events>\nPLOT_Roll = 13\n<\/plot_events>/);
assert.doesNotMatch(injected, /<random_world_event>[\s\S]*PLOT_Roll/);
assert.equal(
    promptModule.buildRandomEventSection({ ...cooldownResult, severity: null }),
    '<plot_events>\nPLOT_Roll = 13\n</plot_events>',
    'plot roll injection should persist when no random event occurs',
);
promptModule.disablePlotRoll();
assert.doesNotMatch(promptModule.buildRandomEventSection(eventResult), /PLOT_Roll/);

const tooltipSource = await readFile(new URL('../src/rendering/tooltip.js', import.meta.url), 'utf8');
assert.match(tooltipSource, /<strong>PLOT_Roll:<\/strong> \$\{plotRoll\}/);
assert.match(tooltipSource, /showEventTooltip\(anchorEl, eventRoll, enabled = true, plotRollEnabled = false\)/);

const templateSource = await readFile(new URL('../template.html', import.meta.url), 'utf8');
assert.match(templateSource, /id="dnd-setting-plot-roll"/);

console.log('random event plot roll validation: all assertions passed');
