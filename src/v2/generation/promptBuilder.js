/**
 * V2 Prompt Builder
 * Enhanced quest/inventory sections with index numbering,
 * plus inline JSON game-actions instructions for the LLM.
 * Inventory items include type tags (armor/shield/weapon) for equipment tracking.
 */

import { v2Quests, v2Inventory, v2Companions, isItemEquipped } from '../core/state.js';
import { extensionSettings, sidekicks } from '../../core/state.js';
import { RARITY_LABELS, normalizeRarity } from '../../features/inventoryRarity.js';
import { getComputedStats, CATEGORY_META } from '../features/companion.js';

const PRIORITY_LABELS = { 1: 'Reminder', 2: 'Side Quest', 3: 'Main Quest' };

/**
 * Build the V2 <quests> section with index numbering and full quest details.
 * @returns {string} XML section or empty string
 */
export function buildV2QuestSection() {
    if (!v2Quests || v2Quests.length === 0) return '';

    const indexed = v2Quests.map((quest, i) => ({ quest, index: i + 1 }));
    const active = indexed.filter(({ quest }) => quest.status !== 'completed' && quest.status !== 'failed');
    const done = indexed.filter(({ quest }) => quest.status === 'completed' || quest.status === 'failed');

    if (active.length === 0 && done.length === 0) return '';

    const lines = ['<quests>'];
    if (active.length > 0) {
        for (const { quest: q, index } of active) {
            const p = PRIORITY_LABELS[q.priority] || 'Reminder';
            const meta = [];
            if (q.giver) meta.push(q.giver);
            if (q.location) meta.push(q.location);
            const metaStr = meta.length > 0 ? ` (${meta.join(', ')})` : '';
            lines.push(`[#${index}] [${p}] ${q.title}${metaStr}`);

            const dateParts = [];
            if (q.dateCreated) dateParts.push(`Started: ${q.dateCreated}`);
            if (q.duration) dateParts.push(`Duration: ${q.duration}`);
            if (dateParts.length > 0) lines.push(`  ${dateParts.join(' | ')}`);

            if (q.description) lines.push(`  ${q.description}`);
            if (q.notes?.trim()) lines.push(`  Notes: ${q.notes.trim()}`);

            if (q.objectives?.length > 0) {
                for (let oi = 0; oi < q.objectives.length; oi++) {
                    const obj = q.objectives[oi];
                    lines.push(`  [#${oi + 1}] [${obj.completed ? 'x' : ' '}] ${obj.text}`);
                }
            }

            const rewards = [];
            if (!extensionSettings.milestoneXP && q.rewards?.xp) rewards.push(`${q.rewards.xp}XP`);
            if (q.rewards?.gold) rewards.push(`${q.rewards.gold}GP`);
            if (q.rewards?.items?.length > 0) rewards.push(...q.rewards.items);
            if (rewards.length > 0) lines.push(`  Reward: ${rewards.join(', ')}`);

        }
    }

    if (done.length > 0) {
        lines.push('Resolved:');
        for (const { quest: q, index } of done) {
            const p = PRIORITY_LABELS[q.priority] || 'Reminder';
            const tag = q.status === 'failed' ? 'FAILED' : 'done';
            const dateTag = q.dateCreated ? `, ${q.dateCreated}` : '';
            lines.push(`[#${index}] [${p}] ${q.title} (${tag}${dateTag})`);
            const outcome = typeof q.outcome === 'string' ? q.outcome.trim() : '';
            if (q.status === 'completed' && outcome) {
                lines.push(`  Outcome: ${outcome}`);
            }
        }
    }

    lines.push('</quests>');
    return lines.join('\n');
}

function formatItemLine(item, globalIdx) {
    const qty = `(x${item.quantity || 1})`;
    const r = normalizeRarity(item.rarity);
    const rTag = r >= 1 ? ` [${RARITY_LABELS[r]}]` : '';
    const typeTags = [];
    if (item.type && item.type !== 'none') typeTags.push(item.type);
    if (item.magic) typeTags.push('magic');
    if (item.reqAttune) typeTags.push('requires-attunement');
    if (item.charges !== null && item.charges !== undefined) typeTags.push(`charges:${item.charges}`);
    const typeStr = typeTags.length > 0 ? ` {${typeTags.join(', ')}}` : '';
    const attunedTag = item.location === 'attuned' ? ' [attuned]' : '';
    const notes = item.magicNotes ? ` (${item.magicNotes})` : '';
    const baseName = item.equipmentData?.name;
    const baseTag = (baseName && baseName !== item.name) ? ` [base:${baseName}]` : '';
    return `  [#${globalIdx}] ${item.name} ${qty}${rTag}${typeStr}${attunedTag}${baseTag}${notes}`;
}

/**
 * Build the V2 <inventory> section with index numbering.
 * Items include type annotations ({armor}, {weapon}, {shield}, {magic}).
 * @returns {string} XML section or empty string
 */
export function buildV2InventorySection() {
    const equipped = v2Inventory ? v2Inventory.filter(item => isItemEquipped(item)) : [];
    const stored = v2Inventory ? v2Inventory.filter(item => !isItemEquipped(item)) : [];

    if (equipped.length === 0 && stored.length === 0) return '';

    const lines = ['<inventory>'];
    let globalIdx = 1;

    if (equipped.length > 0) {
        lines.push('Equipped:');
        for (const item of equipped) {
            lines.push(formatItemLine(item, globalIdx++));
        }
    }

    if (stored.length > 0) {
        lines.push('Stored:');
        for (const item of stored) {
            lines.push(formatItemLine(item, globalIdx++));
        }
    }

    lines.push('</inventory>');
    return lines.join('\n');
}

/**
 * Build the <game_state_actions> instruction section.
 * Tells the LLM to output a JSON block at the end of its response
 * when quest/inventory changes occur, instead of using native tool calling.
 * @returns {string} XML section
 */
export function buildToolInstructionsSection() {
    const ms = extensionSettings.milestoneXP;
    const hasSidekickTool = !!(sidekicks && sidekicks.some(sk => sk.enabled));
    const trackedState = hasSidekickTool
        ? 'quests, inventory, sidekick inventory, combat tracking, or an armed reaction spell log'
        : 'quests, inventory, combat tracking, or an armed reaction spell log';
    const availableTools = hasSidekickTool
        ? 'quest, inventory, sidekick_inventory, combat, reaction'
        : 'quest, inventory, combat, reaction';
    const rewardsEx = ms
        ? '"rewards":{"gold":200,"items":["Manticore Hide"]}'
        : '"rewards":{"xp":500,"gold":200,"items":["Manticore Hide"]}';
    const msNote = ms ? '\n- Milestone campaign: no XP tracking.' : '';

    return `<game_state_actions>
When ${trackedState} changes occur, output a JSON action block at the END of your response.
Available tools: ${availableTools}.
Format: <details><summary>game_actions</summary>[...actions...]</details>
Each object needs "tool" + "action". [#N] from lists above = "index" for existing entries.

== QUEST (tool:"quest") ==
priority: 1 reminder/obligation; 2 side; 3 main/PC plot.
add (title required): {"tool":"quest","action":"add","title":"Slay Manticore","priority":3,"giver":"Liora","location":"Wastes","date":"15 Mirtul","duration":"3 days","description":"Beast threatens village","objectives":[{"text":"Find lair"}],${rewardsEx}}
Optional: priority(1), giver, location, date(in-world), duration, description, notes, objectives[{text,completed}], ${ms ? 'rewards{gold,items}' : 'rewards{xp,gold,items}'}. description=original briefing/set once; notes=progress.
update: {"tool":"quest","action":"update","index":1,"notes":"Found gate; offering opened crossing."} Never overwrite description.
objectives by [#N]: {"tool":"quest","action":"update","index":1,"objectives_update":[{"objective_index":1,"completed":true}]}
complete (outcome required; ~15 words, result+impact): {"tool":"quest","action":"complete","index":2,"outcome":"Manticore slain; village safe, trade reopened."}
fail: {"tool":"quest","action":"fail","index":3}
remove: {"tool":"quest","action":"remove","index":4}

== INVENTORY (tool:"inventory") ==
Item types:
  "none" = DEFAULT. Normal items: potions, cloaks, rope, tools, scrolls, food, clothing, trinkets, gems, etc.
  "armor" = ONLY actual D&D armor (Leather, Chain Mail, Plate, etc.) that provides a base AC calculation.
  "shield" = ONLY a shield (+2 AC).
  "weapon" = ONLY actual D&D weapons (Longsword, Shortbow, Dagger, etc.) with attack/damage stats.
Do NOT set type for mundane/generic items. A cloak, ring, boots, or potion is type "none".

add: add a new item to inventory:
  Normal item: {"tool":"inventory","action":"add","name":"Potion of Greater Healing","quantity":2,"rarity":"uncommon","location":"stored"}
  Described item: {"tool":"inventory","action":"add","name":"Vinton Leyline Chart","rarity":"uncommon","notes":"Cartographic chart mapping 7 Feywild crossing nodes across southern Neverwinter Wood"}
  Magic item: {"tool":"inventory","action":"add","name":"Cold Iron Bell","rarity":"uncommon","magic":true,"notes":"Repels fey within 30ft for 1hr when rung 3 times"}
  Equipment: {"tool":"inventory","action":"add","name":"Chain Mail","type":"armor","location":"equipped"}
  Magic weapon: {"tool":"inventory","action":"add","name":"Staff of Fire","type":"weapon","magic":true,"charges":10,"notes":"Fireball (3ch), Wall of Fire (4ch)","location":"equipped"}
  Required: name
  Optional: quantity (default 1), rarity, location (equipped/stored), type, magic, notes, charges
  notes: brief static description of what the item is or does
  Naming: use canonical D&D names when possible (e.g. "Potion of Healing" not "Healing Potion", "Scroll of [Spell]" not "[Spell] Scroll")

update: modify an existing item. Only include fields that are CHANGING — omit unchanged fields:
  {"tool":"inventory","action":"update","index":1,"quantity_change":-1}
  quantity_change: +/- relative change (e.g. -1 to consume one). Prefer over absolute quantity.
  notes: static factual description of what the item is or does. Only set when the description itself needs rewriting. Never narrative prose.

equip: {"tool":"inventory","action":"equip","index":1}
unequip: {"tool":"inventory","action":"unequip","index":1}
attune: {"tool":"inventory","action":"attune","index":1}
unattune: {"tool":"inventory","action":"unattune","index":1}
  Attunement requires a short rest. Only attune/unattune when narratively appropriate (e.g. during a rest).
remove: {"tool":"inventory","action":"remove","index":2}

charges: modify charges on a magic item:
  {"tool":"inventory","action":"charges","index":1,"op":"reduce","value":3}
  ops: set (absolute), reduce (subtract), increase (add), reset (restore to value)

== COMBAT TRACKING (tool:"combat") ==
Groups are generic enemies/allies only; named roster creatures are tracked automatically. Changes affect the next turn's rolls.
start: {"tool":"combat","action":"start","enemies":[{"name":"Manticore","count":1,"attacks":3}],"allies":[]}
add: {"tool":"combat","action":"add","side":"enemy","name":"Kobold","count":2,"attacks":1}
modify [#N]: {"tool":"combat","action":"modify","side":"enemy","index":1,"count":1,"attacks":2}
  count 0 removes that group.
end: {"tool":"combat","action":"end"}

== ARMED REACTION LOG (tool:"reaction") ==
If a Prepared Reaction triggers in prose, log only one—the highest-priority applicable [#N] (lowest number): {"tool":"reaction","action":"log","index":1}. Use the index only; never log an unarmed spell.

${buildSidekickInventoryInstructions()}== RULES ==${msNote}
- Only output game_actions when state actually changed. Omit entirely if nothing changed.
- In update/modify actions, only include fields whose values are changing. Never echo back unchanged fields.
- Do NOT mention game_actions in prose. It is invisible metadata.
- Quest description is the original briefing. Never overwrite it on update. Put evolving progress in notes instead.
- Equipment type auto-resolves stats from D&D database. Only 1 armor + 1 shield can be equipped.
- Magic properties tagged requires-attunement are inactive unless the item is [attuned].
- No gold/currency in inventory. Track items only.
</game_state_actions>`;
}

function buildSidekickInventoryInstructions() {
    if (!sidekicks || !sidekicks.some(sk => sk.enabled)) return '';

    return `
== SIDEKICK INVENTORY (tool:"sidekick_inventory") ==
Target a sidekick by name. [#N] from sidekick gear lists = "index".
Equipment (armor/shield/weapon) has no quantity. General items track quantity.

add: give an item to a sidekick:
  {"tool":"sidekick_inventory","action":"add","sidekick":"Thorn","name":"Potion of Healing","quantity":2,"rarity":"common"}
  {"tool":"sidekick_inventory","action":"add","sidekick":"Thorn","name":"Longsword","type":"weapon","location":"equipped"}
  Required: sidekick, name
  Optional: quantity (default 1), type (none/armor/shield/weapon, default none), rarity, magic, notes, location (equipped/stored)

update: modify existing gear/inventory/ammo. Only include changing fields:
  {"tool":"sidekick_inventory","action":"update","sidekick":"Thorn","index":4,"quantity_change":-1}
  quantity_change: +/- relative (preferred). quantity: absolute override. Item removed if quantity reaches 0.
  notes: static factual description of what the item is or does. Only set when the description itself needs rewriting.

remove: {"tool":"sidekick_inventory","action":"remove","sidekick":"Thorn","index":3}
equip: {"tool":"sidekick_inventory","action":"equip","sidekick":"Thorn","index":2}
unequip: {"tool":"sidekick_inventory","action":"unequip","sidekick":"Thorn","index":1}

`;
}

/**
 * Render a single enabled companion's stat block as a list of lines.
 */
function renderCompanionBlock(active) {
    const meta = CATEGORY_META[active.category] || CATEGORY_META.familiar;
    const computed = getComputedStats(active);
    const ctypeLabel = active.creatureType
        ? active.creatureType.charAt(0).toUpperCase() + active.creatureType.slice(1)
        : '';

    let ownerLabel = 'Player';
    if (active.owner) {
        const sk = sidekicks?.find(s => s.id === active.owner);
        ownerLabel = sk ? sk.name : 'Unknown';
    }

    const lines = [];
    lines.push(`[${active.name || 'Unnamed'} (${active.creatureName}), ${ctypeLabel} ${meta.label}, Owner: ${ownerLabel}]`);

    const speedStr = computed.speed || active.speed || '';
    lines.push(`HP: ${computed.hp} | AC: ${computed.ac} | Speed: ${speedStr} | Size: ${active.size || 'M'}`);

    const ABILITY_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
    const abilLine = ABILITY_KEYS.map(a => {
        const score = active[a] ?? 10;
        const mod = Math.floor((score - 10) / 2);
        const modS = mod >= 0 ? `+${mod}` : `${mod}`;
        return `${a.toUpperCase()} ${score}(${modS})`;
    }).join(' ');
    lines.push(abilLine);

    if (active.senses) lines.push(`Senses: ${active.senses}`);
    if (active.skills) lines.push(`Skills: ${active.skills}`);

    const traits = computed.traits || active.traits || [];
    if (traits.length > 0) {
        lines.push('Traits:');
        for (const t of traits) lines.push(`  ${t.name}: ${t.desc}`);
    }

    const actions = computed.actions || active.actions || [];
    if (actions.length > 0) {
        lines.push('Actions:');
        for (const a of actions) lines.push(`  ${a.name}: ${a.desc}`);
    }

    if (active.description) lines.push(`Notes: ${active.description}`);
    return lines;
}

/**
 * Build the <companion> section for all enabled companions.
 * Only included if at least one companion is enabled.
 */
export function buildCompanionSection() {
    if (!v2Companions || v2Companions.length === 0) return '';
    const enabled = v2Companions.filter(c => c.enabled);
    if (enabled.length === 0) return '';

    const blocks = enabled.map(renderCompanionBlock);
    return `<companion>\n${blocks.map(b => b.join('\n')).join('\n\n')}\n</companion>`;
}
