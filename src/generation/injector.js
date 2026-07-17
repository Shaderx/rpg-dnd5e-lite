/**
 * D&D 5e Lite - Injector
 * Builds and injects a single consolidated <dnd5e_game_state> prompt at the configured depth.
 */

import { extension_prompt_types, extension_prompt_roles, setExtensionPrompt } from '../../../../../../script.js';
import { extensionSettings, spellTrackerDisabled, setLastNonCombatRoll, combatAutomation } from '../core/state.js';
import { saveSettings } from '../core/persistence.js';
import { buildQuestSection, buildInventorySection, buildRosterSection, buildCombatDiceSection, buildCombatTacticsSection, buildNonCombatDiceSection, buildSpellLogSection, buildActiveEffectsSection, buildActiveSpellsSection, buildSidekickSection, buildRandomEventSection } from './promptBuilder.js';
import { refreshHeaderFromChat } from '../features/headerParser.js';
import { refreshSpellLog } from '../features/spellTracker.js';
import { rollRandomEvent, getLastEventRoll } from '../features/randomEvents.js';
import { buildCharacterSection } from '../v1/generation/promptBuilder.js';
import { buildV2QuestSection, buildV2InventorySection, buildToolInstructionsSection, buildCompanionSection } from '../v2/generation/promptBuilder.js';
import { buildV2CharacterSection } from '../v2/generation/characterPrompt.js';
import { revertGameActions } from '../v2/tools/inlineParser.js';
import { buildAutomaticCombatSnapshot } from '../features/dice.js';
import { buildInitiativeSection, buildInitiativeSnapshot } from '../features/initiative.js';
import { buildSavingThrowSection } from '../features/savingThrows.js';
import { claimCurrentPlayerSlice, getOrCreateCurrentAutoSnapshot, getOrCreateCurrentInitiativeSnapshot, mergeCurrentCombatSnapshot } from '../features/combatAutomation.js';

const LEGACY_KEYS = [
    'dnd5e-quests',
    'dnd5e-inventory',
    'dnd5e-roll',
    'dnd5e-noncombat',
    'dnd5e-spelllog',
    'dnd5e-spellinfo',
    'dnd5e-sidekicks',
    'dnd5e-character',
];

export function clearExtensionPrompts() {
    setExtensionPrompt('dnd5e-main', '', extension_prompt_types.IN_CHAT, 0, false);
    setExtensionPrompt('dnd5e-random-event', '', extension_prompt_types.IN_CHAT, 0, false);
    for (const key of LEGACY_KEYS) {
        setExtensionPrompt(key, '', extension_prompt_types.IN_CHAT, 0, false);
    }
}

/**
 * Assemble the consolidated game state prompt from all active sections.
 * Sections are ordered from most permanent to most ephemeral.
 * Empty sections are omitted entirely.
 */
function buildConsolidatedPrompt(options) {
    const { initiative, saves, combatDice, nonCombatDice, randomEvent, randomEventRole } = options;
    const sections = [];
    const isCombat = !!combatDice;
    const isTrackedCombat = combatAutomation.enabled;
    const rollParts = [initiative, saves, combatDice || nonCombatDice].filter(Boolean);
    const rollsSection = rollParts.length > 0
        ? `<rolls>\n${rollParts.join('\n')}\n</rolls>`
        : '';

    // 1. Compact active roster identity — always available, even outside combat.
    const rosterSection = buildRosterSection();
    if (rosterSection) sections.push(rosterSection);

    // 2. Character (V1 or V2 system)
    if (extensionSettings.mode === 'v2') {
        const charSection = buildV2CharacterSection({ isCombat });
        if (charSection) sections.push(charSection);
    } else if (extensionSettings.v1Enabled) {
        const charSection = buildCharacterSection();
        if (charSection) sections.push(charSection);
    }

    // 3. Sidekicks
    const sidekickSection = buildSidekickSection();
    if (sidekickSection) sections.push(sidekickSection);

    // 3b. Companions (always active)
    const companionSection = buildCompanionSection();
    if (companionSection) sections.push(companionSection);

    // 3. Inventory (V2 or legacy)
    if (extensionSettings.v2Enabled) {
        const v2Inv = buildV2InventorySection();
        if (v2Inv) sections.push(v2Inv);
    } else {
        const inventorySection = buildInventorySection();
        if (inventorySection) sections.push(inventorySection);
    }

    // 4. Quests (V2 or legacy)
    if (extensionSettings.v2Enabled) {
        const v2Quest = buildV2QuestSection();
        if (v2Quest) sections.push(v2Quest);
    } else {
        const questSection = buildQuestSection();
        if (questSection) sections.push(questSection);
    }

    // 5. Spell Log + active effects (spell tracker)
    if (!spellTrackerDisabled) {
        const spellLogSection = buildSpellLogSection();
        if (spellLogSection) sections.push(spellLogSection);
        const activeEffectsSection = buildActiveEffectsSection();
        if (activeEffectsSection) sections.push(activeEffectsSection);
    }

    // 6. Active Spells + Concentration (concentration always; spell details when inject enabled)
    const activeSpellsSection = buildActiveSpellsSection();
    if (activeSpellsSection) sections.push(activeSpellsSection);

    // 7. Combat tactics follow tracked combat; roll data remains independent.
    if (isTrackedCombat) {
        const combatTacticsSection = buildCombatTacticsSection();
        if (combatTacticsSection) sections.push(combatTacticsSection);
    }
    if (rollsSection) sections.push(rollsSection);

    // 8. Random Event (only included here if role is USER; SYSTEM role injects separately)
    if (randomEvent && randomEventRole !== extension_prompt_roles.SYSTEM) {
        sections.push(randomEvent);
    }

    // 9. V2 Tool Instructions (when V2 is enabled, appended after all data sections)
    if (extensionSettings.v2Enabled) {
        sections.push(buildToolInstructionsSection());
    }

    if (sections.length === 0) return '';

    const header = '<dnd5e_game_state>';
    const footer = '</dnd5e_game_state>';

    return `${header}\n\n${sections.join('\n\n')}\n\n${footer}`;
}

/**
 * Called on generation start.
 * Builds and injects the consolidated game state prompt.
 * @param {string} [type] - Generation type from SillyTavern ('swipe', 'regenerate', etc.)
 */
export function onGenerationStarted(type) {
    if (!extensionSettings.enabled || extensionSettings.softDisabled) {
        clearExtensionPrompts();
        return;
    }

    const isRegenerate = type === 'swipe' || type === 'regenerate';
    if (isRegenerate) {
        if (extensionSettings.v2Enabled) revertGameActions();
        refreshHeaderFromChat({ skipLastAssistant: true });
        if (!spellTrackerDisabled) refreshSpellLog({ skipLastAssistant: true });
    } else {
        if (!spellTrackerDisabled) refreshSpellLog();
    }

    const depth = extensionSettings.injectionDepth ?? 0;

    const initiative = combatAutomation.enabled
        ? ''
        : buildInitiativeSection(getOrCreateCurrentInitiativeSnapshot(turnKey =>
            buildInitiativeSnapshot(turnKey)));

    // Select/create auto rolls only after a regenerate has reverted its prior
    // game_actions. Manual player rolls are a separate, optional turn slice.
    let selectedCombatRoll;
    let saves = '';
    if (combatAutomation.enabled) {
        const autoSnapshot = getOrCreateCurrentAutoSnapshot(turnKey =>
            buildAutomaticCombatSnapshot(combatAutomation, turnKey));
        claimCurrentPlayerSlice(autoSnapshot);
        selectedCombatRoll = mergeCurrentCombatSnapshot(autoSnapshot);
        saves = buildSavingThrowSection(autoSnapshot);
    }

    const combatDice = buildCombatDiceSection(selectedCombatRoll);
    if (combatDice) {
        if (!combatAutomation.enabled) extensionSettings.lastDiceRoll = null;
        extensionSettings.lastDamageRoll = null;
        extensionSettings.lastModifierRolls = {};
        setLastNonCombatRoll(null);
        saveSettings();
    }

    // Non-combat path: auto-roll d20s when enabled, and always include pool
    // dice (d4-d12) + modifiers (Guide, Bless, etc.) when present.
    let nonCombatDice = '';
    if (!combatDice) {
        if (extensionSettings.nonCombatDiceEnabled) {
            const isReroll = type === 'swipe' || type === 'regenerate';
            if (!isReroll) {
                const roll1 = () => Math.floor(Math.random() * 20) + 1;
                setLastNonCombatRoll({
                    user: { roll1: roll1(), roll2: roll1() },
                    ally: { roll1: roll1(), roll2: roll1() },
                    npc: { roll1: roll1(), roll2: roll1() },
                });
                extensionSettings.lastDiceRoll = null;
                saveSettings();
            }
        }
        nonCombatDice = buildNonCombatDiceSection();
        if (nonCombatDice && (extensionSettings.lastDamageRoll || Object.keys(extensionSettings.lastModifierRolls || {}).length > 0)) {
            extensionSettings.lastDamageRoll = null;
            extensionSettings.lastModifierRolls = {};
            saveSettings();
        }
    }

    // Prepare random event
    let randomEvent = '';
    let randomEventRole = extension_prompt_roles.USER;
    if (extensionSettings.randomEventsEnabled) {
        const isReroll = type === 'swipe' || type === 'regenerate';
        const eventResult = isReroll ? getLastEventRoll() : rollRandomEvent();
        randomEvent = buildRandomEventSection(eventResult);
        randomEventRole = extensionSettings.randomEventRole === 'system'
            ? extension_prompt_roles.SYSTEM
            : extension_prompt_roles.USER;
    }

    // Build and inject consolidated prompt
    const mainPrompt = buildConsolidatedPrompt({ initiative, saves, combatDice, nonCombatDice, randomEvent, randomEventRole });
    if (mainPrompt) {
        setExtensionPrompt('dnd5e-main', mainPrompt, extension_prompt_types.IN_CHAT, depth, false, extension_prompt_roles.USER);
    } else {
        setExtensionPrompt('dnd5e-main', '', extension_prompt_types.IN_CHAT, 0, false);
    }

    // Random event with SYSTEM role injects separately (different role from main block)
    if (randomEvent && randomEventRole === extension_prompt_roles.SYSTEM) {
        setExtensionPrompt('dnd5e-random-event', randomEvent, extension_prompt_types.IN_CHAT, depth, false, extension_prompt_roles.SYSTEM);
    } else {
        setExtensionPrompt('dnd5e-random-event', '', extension_prompt_types.IN_CHAT, 0, false);
    }

    // Clear any leftover legacy keys from previous version
    for (const key of LEGACY_KEYS) {
        setExtensionPrompt(key, '', extension_prompt_types.IN_CHAT, 0, false);
    }
}
