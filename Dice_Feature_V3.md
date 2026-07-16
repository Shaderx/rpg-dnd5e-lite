# Dice Feature V3 — Combat Auto-Roll Tools

Status: **plan only — no implementation in this document**

## Goal

Add one V2 `combat` game-state tool with four actions—`start`, `add`, `modify`, and `end`—that lets the LLM control combat tracking and auto-rolling using the same `tool` + `action` convention as quests and inventory. While combat auto-roll is locked, fresh named-roster, ally, and enemy rolls are prepared for each new turn and injected into that turn's prompt.

This feature controls only generic enemies and generic allies (non-roster). Player rolls and player roll counts remain manual. Named active companions, familiars, and sidekicks continue using the automatic stat-block rolls from Dice Feature V2.

## Tool contract

### 1. `combat` / `start`

Starts combat mode and replaces any previous combat configuration.

```json
{
  "tool": "combat",
  "action": "start",
  "enemies": [
    { "name": "Enemy", "count": 3, "attacks": 2 }
  ],
  "allies": [
    { "name": "Ally", "count": 1, "attacks": 1 }
  ]
}
```

- `enemies`: complete list of generic enemy groups.
- `allies`: complete list of generic non-roster ally groups.
- `name`: optional short display label; defaults to `Enemy` or `Ally`.
- `count`: number of creatures in that group.
- `attacks`: independently available roll sets for each creature for one action/turn.
- Group arrays support different attack counts in the same encounter without flattening away creature identity.
- These values describe roll availability; the LLM still decides whether a creature can or should attack.
- Player roll count is deliberately absent and remains controlled by the user.
- Active named roster creatures are deliberately absent because their parsed stat blocks already determine their rolls.
- The call changes state immediately but does **not** roll during the assistant response. Its first rolls appear on the next generation.

Mixed encounter example:

```json
{
  "tool": "combat",
  "action": "start",
  "enemies": [
    { "name": "Manticore", "count": 1, "attacks": 3 },
    { "name": "Kobold", "count": 1, "attacks": 2 }
  ],
  "allies": []
}
```

Defaults and limits:

- `enemies`: required array; an empty array is valid.
- `allies`: optional array; defaults to `[]`.
- Each `count`: required integer `1..16` for enemies or `1..8` for allies.
- Each `attacks`: optional, defaults to `1`, integer `1..8`.
- Each `name`: optional string, trimmed and length-limited before display.
- Reject invalid values instead of silently coercing malformed tool calls.
- Reject the whole configuration when the sum of `count * attacks` exceeds 64 enemy sets or 32 ally sets; never silently truncate a valid-looking tool call.

### 2. `combat` / `add`

Adds a new indexed group while combat remains active.

```json
{
  "tool": "combat",
  "action": "add",
  "side": "enemy",
  "name": "Kobold",
  "count": 2,
  "attacks": 1
}
```

- Uses the same group validation and aggregate limits as `start`.
- Appends the group to the selected side and assigns the next displayed `[#N]`.
- Supports both `side: "enemy"` and `side: "ally"`.
- Takes effect on the next new turn key.

### 3. `combat` / `modify`

Patches one indexed group in an active combat configuration. Omitted fields remain unchanged.

```json
{
  "tool": "combat",
  "action": "modify",
  "side": "enemy",
  "index": 2,
  "count": 1,
  "attacks": 2
}
```

- `side`: required, either `enemy` or `ally`.
- `index`: required 1-based index matching the injected `[#N]` on that side's group list.
- Only include changing fields: `name`, `count`, and/or `attacks`.
- Resolve `index` exactly like the existing quest/inventory handlers: reject non-numbers, values below 1, and missing entries; convert valid 1-based input to the internal 0-based array index.
- `count: 0` removes the indexed group. Later group indices shift to match the newly injected list.
- Revalidate per-field and aggregate set limits after every modification; reject the change atomically if it would exceed them.
- To modify several groups in one response, emit several `combat` / `modify` objects in the existing `game_actions` array, one indexed object per group.
- Fails clearly when combat mode is not active; it must not silently start combat.
- Takes effect on the next new turn key and never rewrites rolls already injected for the current turn. Same-turn swipes, regenerates, and continuations keep the snapshot's prior configuration.
- The LLM should call it only when combatant counts or attack multiplicity materially changes.

### 4. `combat` / `end`

Ends combat auto-rolling.

```json
{
  "tool": "combat",
  "action": "end"
}
```

- Disables combat auto-roll.
- Clears the current/queued automatic snapshot and the optional manual player d20 slice for that combat turn.
- Stops automatic rolls on later generations.
- Does not change player count, manual roll defaults, roster activation, or companion data.

## Turn lifecycle

1. The assistant emits `{"tool":"combat","action":"start",...}` in its `game_actions` block.
2. `onMessageReceived` clears the existing one-use manual dice field, then the inline parser validates and persists combat mode. The separate auto-snapshot store is not touched by that legacy clear.
3. The roll module updates to the locked state and displays the configured enemy/ally counts.
4. Nothing is rolled into the response that contained the `combat` / `start` action.
5. At the next `GENERATION_STARTED`, after any game-action revert, the auto-roll controller derives a stable turn key from chat identity plus the latest user-message index.
6. If that key has no snapshot, the controller prepares one fresh automatic snapshot. If it already has one, the controller reuses it.
7. The normal prompt builder injects the automatic groups plus a player set only if the user manually rolled one for this turn.
8. The complete merged snapshot remains available in the sidebar and turn-keyed store after the assistant reply, allowing swipes, regenerates, and continuations to reuse it.
9. A new user-message index creates a new turn key and retires the prior snapshot while combat mode stays locked.

`combat` / `add` and `combat` / `modify` change step 5's future configuration. `combat` / `end` cancels the cycle and clears the visible snapshot.

### Swipe and regenerate rule

A swipe, regenerate, or continuation without a new user message is the same narrative turn, so it reuses the same pre-rolled values. Use one explicit design: a separate in-memory `currentAutoSnapshot` keyed by chat identity and latest user-message index. `buildCombatDiceSection()` must accept the selected/merged snapshot (or receive it through one dedicated selector) instead of treating global `extensionSettings.lastDiceRoll` as the automatic owner.

## State and persistence

Add a normalized per-chat state object in `src/core/state.js`:

```js
{
  enabled: false,
  enemyGroups: [],
  allyGroups: []
}
```

Persist it in `chat_metadata.dnd5e_combatAutomation` through `src/core/persistence.js`.

- State is per-chat so combat mode cannot leak when changing chats.
- Load and normalize it during extension initialization and every chat change.
- Preserve the user's global manual `extensionSettings.allyCount` and `enemyCount` defaults. While locked, the module displays and uses the per-chat combat values; when unlocked, it returns to the manual defaults.
- Do not put generated auto dice in global extension settings. Retain turn-keyed snapshots in a per-chat in-memory map so they cannot leak across chats and can survive an in-session chat switch.
- Snapshot determinism is session-only; reloading SillyTavern may create a new snapshot for the still-current turn. Persist only the combat configuration, not rolled values.

## Parser and revert behavior

Add a focused handler module, proposed as `src/v2/tools/combatTool.js`, with separate handlers for `start`, `add`, `modify`, and `end`. Route the single `combat` tool from `src/v2/tools/inlineParser.js`, then dispatch on `args.action`, matching the existing quest/inventory pattern.

Before applying a `game_actions` block, include combat automation and its turn-keyed snapshot/controller state in `_backup` alongside quests, inventory, and sidekicks. Capture this independently of `extensionSettings.lastDiceRoll`, because `onMessageReceived` currently clears that legacy field before parsing. A swipe, regenerate revert, or explicit game-action revert must restore:

- enabled/disabled state;
- complete enemy and ally group arrays;
- lock icon, tooltips, and displayed counts;
- the current auto snapshot, turn key, and optional manual player slice.

This prevents a swiped combat start, add, modify, or end action from leaving stale auto-roll state behind.

During `GENERATION_STARTED`, run the existing `revertGameActions()` first. Only then select or create a snapshot, so the reverted combat configuration is authoritative.

JSON calls remain part of the existing V2 `game_actions` parser. The manual lock control can work in every extension mode because it does not require an LLM tool call.

## Prompt instructions

Extend `buildToolInstructionsSection()` with a compact combat section:

- Update the `<game_state_actions>` header to identify quests, inventory, combat tracking, and conditional sidekick inventory as tracked state, and list the exact available tool names.

- Start combat only once when combat actually begins.
- Enemy/ally groups refer only to non-roster creatures. The permanent roster section tells the LLM which named creatures are already handled automatically.
- Prefix every ally and enemy group with a 1-based `[#N]`, independently numbered within its side. These are the exact indices used by `combat` / `modify`.
- Attack counts mean independently available roll sets per creature for its turn.
- Modify only when those values change.
- End when combat conclusively ends.
- Start/add/modify rolls appear on the next turn.
- Do not call `combat` / `start` every turn.

Inject a short roster section as the first item inside `<dnd5e_game_state>` on every turn, including outside combat:

```text
<roster>Rax, Lyra Ashwood, Echo, Fang</roster>
```

It contains only active named companions, familiars, and sidekicks, uses `<roster>none</roster>` when empty, and appears before the character card and all other sections.

When combat mode is active, inject one compact status line so the LLM knows the tracked generic groups:

```text
Combat tracking: ON | allies=none | enemies=[#1] Manticore 1x3, [#2] Kobold 1x2
```

Keep this status with the combat dice header rather than adding a large new prompt section.

Each automatic snapshot stores the normalized configuration that produced it. Build the status line from that snapshot configuration, not live mutable state, so same-turn reuse can never describe different counts from the injected rolls. If combat mode is active with zero enemies, zero allies, no active roster, and no manual player roll, emit the status-only combat section anyway.

Remove zero-count groups from the compact state. The remaining groups are renumbered and later modifications use the newly injected `[#N]` values.

### Combat dice order

Keep the existing combat header and do not add another reminder. Reorder the existing content as follows:

1. Combat header and compact combat-tracking state. The global roster section already appears at the start of the consolidated prompt.
2. Legacy `Attributes:` line only in legacy or V1 mode when enabled. Never inject it in V2 or later, where the character card is authoritative.
3. Manual player d20 lines, when the player rolled.
4. Existing manual pool d4–d12 injection.
5. Existing buff/debuff modifier injection.
6. Named roster roll groups.
7. Generic ally roll groups.
8. Generic enemy roll groups.

The pool d4–d12 and buff/modifier blocks move directly below the player block because they are expected to apply primarily to the player. This is an ordering change only: do not add explanatory reminder text. Per-creature d4–d12 side dice remain attached to their own ally/enemy attack sets.

## Roll generation and naming

Refactor combat roll construction in `src/features/dice.js` into group-aware helpers while preserving the current unlocked manual behavior.

- Unlocked mode keeps the current `rollD20()` behavior.
- Locked mode's main d20 control creates or clears only the manual player slice, using `extensionSettings.playerCount` exactly as today.
- At generation start, after any action revert, the auto controller selects/creates named-roster, ally, and enemy groups, then merges the optional manual player slice into the injection snapshot.
- If the user did not press the main d20 control, no player d20 line is generated or injected.
- Named companion/sidekick/familiar rolls remain unchanged.
- Generic ally/enemy groups come from combat state only while locked.
- Expand every group into creatures, then expand every creature into its configured attack sets.
- Each configured attack set produces one advantage/disadvantage d20 pair and one generic d4–d12 side-dice set.
- A new turn key replaces prior-turn automatic groups without replacing a player roll prepared for the new current turn.
- Reserve `user`, `ally`, and `enemy` namespaces when allocating named-roster keys so a companion literally named “Ally” or “Enemy” cannot collide with generic variables.

Use entity-aware but backward-compatible variable names:

```text
Manticore 1/3: enemy1_d20_1=..., enemy1_d20_2=... | dice: enemy1_d4=..., ... enemy1_d12=...
Manticore 2/3: enemy1a2_d20_1=..., enemy1a2_d20_2=... | dice: enemy1a2_d4=..., ... enemy1a2_d12=...
Manticore 3/3: enemy1a3_d20_1=..., enemy1a3_d20_2=... | dice: enemy1a3_d4=..., ... enemy1a3_d12=...
Kobold 1/2: enemy2_d20_1=..., enemy2_d20_2=... | dice: enemy2_d4=..., ... enemy2_d12=...
Kobold 2/2: enemy2a2_d20_1=..., enemy2a2_d20_2=... | dice: enemy2a2_d4=..., ... enemy2a2_d12=...
```

The first set for each creature retains the existing `allyN_` / `enemyN_` naming. Only later sets add `a2`, `a3`, and so on. Entity numbers are flattened across groups, while labels retain the group name. If a group contains multiple creatures, add the creature ordinal to the label, such as `Kobold 1 1/2` and `Kobold 2 1/2`.

Therefore:

- Two enemies with two attacks each produce four attack sets total.
- Every one of those four sets contains two d20s plus one d4–d12 side-dice set.
- One Manticore with three attacks plus one Kobold with two attacks produces five sets total, grouped as three under `enemy1` and two under `enemy2`.

The roll list remains neutral. Do not label dice as mandatory attacks, damage, or healing; they are simply available values for the LLM to use or ignore according to the narrative.

## Roll module controls

Integrate with the user's revised compact roll console rather than restoring the earlier layout.

Add a span-based lock control inside `#dnd-roll-btn`, between the player minus and plus controls, beside the central d20 icon. Do not nest a real button inside the existing button.

```html
<span id="dnd-combat-auto-toggle" role="button" tabindex="0">
  <i class="fa-solid fa-lock-open"></i>
</span>
```

Behavior:

- Unlocked icon: `fa-lock-open`; tooltip `Manual combat rolls — click to auto-roll each turn`.
- Locked icon: `fa-lock`; tooltip `Auto combat rolls ON — click to return to manual`.
- Same visual hitbox as the player `−` and `+` controls.
- Click, Enter, and Space toggle the mode and stop propagation to the parent roll button.
- Auto mode uses a separate class/ARIA state such as `.dnd-combat-auto-active`; do not reuse `.dnd-roll-locked`, which currently means a one-use snapshot is present and controls the delete overlay.
- Locked auto state receives the active/gold treatment; unlocked state stays muted.
- Manually locking creates one generic enemy group and one generic ally group from the currently displayed manual counts, with one attack each.
- Manually unlocking disables auto-roll and clears the current/queued automatic snapshot plus the optional manual player d20 slice, but leaves manual defaults unchanged.
- A tool call updates the same lock state, count labels, and sidebar immediately.
- While locked with zero or one unnamed uniform group, enemy and ally `−`/`+` controls adjust that group's count and save it. For named or heterogeneous groups, show totals but disable these ambiguous count buttons; indexed `combat` / `modify` actions update the groups, or the user can unlock and return to manual counts.
- While locked, uniform groups can display compact labels such as `3 Foe x2`. Heterogeneous groups display total creatures and sets, such as `2 Foe · 5 sets`. Unlocked mode retains the current labels.
- Clicking the main d20 area while locked rolls or clears only the player's manual sets; it never refreshes enemy, ally, or named-roster values. The lock is the only control that starts/stops automatic mode.
- The compact strip's roll/clear interaction follows the same locked-mode rule: it controls only the manual player slice and never clears or rerolls automatic groups.

## Files expected to change during implementation

- `src/core/state.js` — normalized per-chat combat automation runtime state.
- `src/core/persistence.js` — save/load combat automation metadata.
- `src/v2/tools/combatTool.js` — four validated combat action handlers.
- `src/v2/tools/inlineParser.js` — routing, backup, revert, and UI refresh.
- `src/v2/generation/promptBuilder.js` — combat tool instructions.
- `src/generation/injector.js` — generation-start auto-roll lifecycle and snapshot reuse.
- `src/features/dice.js` — configurable roll construction, grouped attack sets, clearing, and display refresh.
- `src/generation/promptBuilder.js` — compact active state and grouped generic roll injection.
- `src/ui/desktop.js` — compact roll display support for grouped generic sets.
- `index.js` — load/chat-change wiring and lock/count event handlers.
- `template.html` — lock control in the revised roll module.
- `style.css` — lock states and compact multiplicity labels.
- `tests/` — parser, lifecycle, naming, limits, revert, and UI-state validation.

## Test plan

### Tool validation

- `combat` / `start` accepts valid uniform, mixed-group, empty-enemy, and defaulted-ally payloads.
- Start rejects missing enemy arrays, malformed groups, fractional values, negatives, strings, and aggregate set-limit overflow.
- `combat` / `modify` uses 1-based per-side indices, applies field patch semantics, and rejects calls while inactive.
- Enemy `[#1]` and ally `[#1]` resolve independently through the required `side` field.
- `combat` / `add` appends a validated group and rejects aggregate cap overflow atomically.
- Setting an indexed group to `count:0` removes it and renumbers later groups.
- Multiple modify objects in one `game_actions` array update multiple groups without replacing either full side.
- `combat` / `end` is idempotent and leaves manual defaults/player/roster state untouched.
- A mixed `game_actions` array can contain combat, quest, and inventory tools.

### Lifecycle

- Start response contains no newly generated rolls; the next generation does.
- A new user turn creates new values.
- Swipe/regenerate reuses the current turn's values.
- Modify affects only the next new turn key; same-turn continuation/retry retains the prior snapshot and matching status.
- A valid empty enemy/ally configuration still injects `Combat tracking: ON` without fabricated roll groups.
- End and manual unlock clear dice and prevent later automatic rolls.
- Chat switching loads each chat's independent lock/configuration state.
- In-session chat switching never exposes another chat's snapshot; returning to a chat rebinds its own turn-keyed snapshot.

### Counts and naming

- One enemy group `{ count: 2, attacks: 3 }` produces six enemy sets grouped as three per creature.
- One ally group `{ count: 2, attacks: 2 }` produces four ally sets grouped as two per creature.
- Manticore `{ count: 1, attacks: 3 }` plus Kobold `{ count: 1, attacks: 2 }` produces five sets under two entity prefixes.
- One attack preserves existing `enemyN_` and `allyN_` names.
- Later attacks use collision-free `enemy{entity}a{attack}_` / `ally{entity}a{attack}_` names.
- Player naming/count behavior is byte-for-byte unchanged when the user manually rolls.
- Locked auto mode with no manual player roll injects no `user_d20` variables.
- Named roster keys cannot collide with generic ally/enemy keys.
- Prompt-size caps are enforced before rolling.
- Manual pool d4–d12 and modifier blocks appear immediately after the player lines and before any ally/roster/enemy groups, with no new reminder text.
- Named roster names and roll groups appear before generic allies.
- The compact `<roster>` identity section is injected first even when combat tracking is off.
- V2 and later never inject the legacy `Attributes:` line; legacy/V1 behavior remains available.

### Parser revert

- Reverting a start restores unlocked state.
- Reverting a modify restores the prior values.
- Reverting an end restores locked state and its current-turn snapshot semantics.
- Invalid combat actions do not corrupt quest/inventory/sidekick backups.

### UI

- Lock fits the user's compact module at desktop and narrow sidebar widths.
- Tooltip/icon/ARIA state always matches runtime state.
- Lock click and keyboard activation never trigger the parent roll button.
- `.dnd-combat-auto-active` and `.dnd-roll-locked` can coexist without changing each other's icon, delete overlay, or click semantics.
- Tool calls, chat changes, manual toggles, and parser reverts all refresh the same view.

## Acceptance criteria

- The LLM can start, add to, patch, and end combat tracking through one `combat` tool with four actions, matching the repository's existing JSON convention.
- The first changed automatic rolls appear on the turn after start/add/modify, never retroactively.
- A locked combat produces exactly one fresh roster/ally/enemy snapshot per new narrative turn.
- Swipe/regenerate is deterministic for that turn.
- Unlock/end reliably stops future rolls and clears combat dice.
- Player rolling remains manual; auto mode never generates a player d20.
- Named roster rolling remains stat-block-driven and unchanged.
- Active roster identity remains explicitly available outside combat.
- The revised compact roll module remains intact, with only the requested lock/status additions.
