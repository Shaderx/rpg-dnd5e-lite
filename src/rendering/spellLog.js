/**
 * D&D 5e Lite - Spell Log Renderer
 * Renders the spell log with drag-to-reorder, inline editing, and rest dividers.
 * Two-line layout: spell/rest name on line 1, date/time on line 2.
 */

import { spellLog, extensionSettings } from '../core/state.js';
import { saveSpellLog } from '../core/persistence.js';
import { addManualSpellCast, addManualRest, addManualShortRest, addManualDispel, addManualDropConcentration, hardRefreshSpellLog, actionLabels } from '../features/spellTracker.js';
import { getEffectStatusByLogIndex, formatEffectStatusTag } from '../v2/features/activeEffects.js';
import { renderV2Spellbook } from '../v2/rendering/spellbook.js';
import { renderV2CharacterPanel } from '../v2/rendering/character.js';

let dragSrcIdx = null;

function persist() {
    saveSpellLog(spellLog);
}

function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

function formatTimestamp(entry) {
    const parts = [];
    if (entry.time) parts.push(entry.time);
    if (entry.date) parts.push(entry.date);
    return parts.length > 0 ? parts.join(' \u2014 ') : '';
}

function buildTimestampHtml(entry, index) {
    if (!entry._reaction) {
        const timestamp = formatTimestamp(entry);
        return timestamp ? escapeHtml(timestamp) : '';
    }

    const time = entry.time ? escapeHtml(entry.time) : '';
    const date = entry.date ? escapeHtml(entry.date) : '';
    const separator = date ? '<span class="dnd-spell-log-time-separator"> \u2014 </span>' : '';
    return `<span class="dnd-spell-log-reaction-time${time ? '' : ' is-empty'}" contenteditable="true" data-reaction-time-idx="${index}" data-placeholder="set time" title="Edit reaction time">${time}</span>${separator}${date}`;
}

/**
 * Render the spell log inside #dnd-spell-log-list.
 */
export function renderSpellLog() {
    const container = document.getElementById('dnd-spell-log-list');
    if (!container) return;

    if (spellLog.length === 0) {
        container.innerHTML = '<div class="dnd-spell-log-empty">No spells tracked</div>';
        if (extensionSettings.v2Enabled) {
            renderV2Spellbook();
            renderV2CharacterPanel();
        }
        return;
    }

    let html = '';
    const statusByIndex = getEffectStatusByLogIndex();

    // Display newest first; data-idx still maps to the original spellLog index
    for (let di = spellLog.length - 1; di >= 0; di--) {
        const i = di;
        const entry = spellLog[i];
        const isRest = entry.type === 'rest';
        const isShortRest = entry.type === 'short-rest';
        const isDispel = entry.type === 'dispel';
        const isDropConc = entry.type === 'drop-concentration';
        let typeClass, icon, iconClass, label;
        let statusBadge = '';
        if (isDropConc) {
            typeClass = 'dnd-spell-log-dispel';
            icon = 'fa-link-slash';
            iconClass = 'dnd-spell-log-icon-dispel';
            const target = entry.spell ? `concentration on ${escapeHtml(entry.spell)}` : 'all concentration';
            label = `Ended ${target}`;
        } else if (isDispel) {
            typeClass = 'dnd-spell-log-dispel';
            icon = 'fa-ban';
            iconClass = 'dnd-spell-log-icon-dispel';
            label = escapeHtml(entry.text);
        } else if (isShortRest) {
            typeClass = 'dnd-spell-log-short-rest';
            icon = 'fa-mug-hot';
            iconClass = 'dnd-spell-log-icon-short-rest';
            label = escapeHtml(entry.text);
        } else if (isRest) {
            typeClass = 'dnd-spell-log-rest';
            icon = 'fa-bed';
            iconClass = 'dnd-spell-log-icon-rest';
            label = escapeHtml(entry.text);
        } else {
            const action = entry.action || 'cast';
            typeClass = 'dnd-spell-log-cast';
            icon = action === 'cast' ? 'fa-wand-sparkles' : 'fa-bolt';
            iconClass = 'dnd-spell-log-icon-cast';
            const { present } = actionLabels(action);
            const elementTag = entry.chosenElement ? ` <span class="dnd-spell-log-details">[${escapeHtml(entry.chosenElement)}]</span>` : '';
            const detailStr = entry.details ? ` <span class="dnd-spell-log-details">(${escapeHtml(entry.details)})</span>` : '';
            const resolved = statusByIndex.get(i);
            if (resolved && resolved.status !== 'instant') {
                const tag = formatEffectStatusTag(resolved);
                const isDismissable = resolved.status === 'active' || resolved.status === 'unknown' || resolved.status === 'dismissed';
                const badgeClass = resolved.status === 'active' || resolved.status === 'unknown'
                    ? 'dnd-spell-log-status-active'
                    : resolved.status === 'dismissed'
                        ? 'dnd-spell-log-status-dismissed'
                        : 'dnd-spell-log-status-expired';
                const shortTag = tag.replace(/^\[|\]$/g, '');
                const clickableClass = isDismissable ? ' dnd-spell-log-status-clickable' : '';
                const clickAttr = isDismissable ? ` data-dismiss-idx="${i}"` : '';
                const title = isDismissable
                    ? (resolved.status === 'dismissed' ? 'Click to reactivate' : 'Click to dismiss')
                    : '';
                const titleAttr = title ? ` title="${title}"` : '';
                statusBadge = `<span class="dnd-spell-log-status ${badgeClass}${clickableClass}"${clickAttr}${titleAttr}>${escapeHtml(shortTag)}</span>`;
            }
            label = `${present} <strong>${escapeHtml(entry.spell)}</strong>${elementTag}${detailStr}`;
        }
        const timestampHtml = buildTimestampHtml(entry, i);
        const manualTag = entry._manual ? '<span class="dnd-spell-log-manual-tag">manual</span>' : '';

        html += `<div class="dnd-spell-log-item ${typeClass}" data-idx="${i}" draggable="true">
            <span class="dnd-spell-log-drag-handle" title="Drag to reorder"><i class="fa-solid fa-grip-vertical"></i></span>
            <div class="dnd-spell-log-icon ${iconClass}"><i class="fa-solid ${icon}"></i></div>
            <div class="dnd-spell-log-body">
                <span class="dnd-spell-log-name-line"><span class="dnd-spell-log-name" contenteditable="true" data-idx="${i}">${label}</span>${statusBadge}</span>
                <span class="dnd-spell-log-timestamp">${timestampHtml}${manualTag}</span>
            </div>
            <button class="dnd-spell-log-delete" data-idx="${i}" title="Delete entry">
                <i class="fa-solid fa-xmark"></i>
            </button>
        </div>`;
    }

    container.innerHTML = html;
    bindSpellLogEvents(container);
    if (extensionSettings.v2Enabled) {
        renderV2Spellbook();
        renderV2CharacterPanel();
    }
}

function bindSpellLogEvents(container) {
    container.querySelectorAll('[data-dismiss-idx]').forEach(badge => {
        badge.addEventListener('click', (e) => {
            e.stopPropagation();
            const idx = parseInt(badge.dataset.dismissIdx);
            if (spellLog[idx] && spellLog[idx].type === 'cast') {
                spellLog[idx].dismissed = !spellLog[idx].dismissed;
                persist();
                renderSpellLog();
            }
        });
    });

    container.querySelectorAll('.dnd-spell-log-delete').forEach(btn => {
        btn.addEventListener('click', () => {
            const idx = parseInt(btn.dataset.idx);
            spellLog.splice(idx, 1);
            persist();
            renderSpellLog();
        });
    });

    container.querySelectorAll('.dnd-spell-log-name').forEach(el => {
        el.addEventListener('blur', () => {
            const idx = parseInt(el.dataset.idx);
            const newText = el.textContent.trim();
            if (spellLog[idx] && newText) {
                if (spellLog[idx].type === 'cast') {
                    spellLog[idx].spell = newText;
                    spellLog[idx]._edited = true;
                } else {
                    spellLog[idx].text = newText;
                    spellLog[idx]._edited = true;
                }
                persist();
            } else if (spellLog[idx] && !newText) {
                spellLog.splice(idx, 1);
                persist();
                renderSpellLog();
            }
        });
        el.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                el.blur();
            }
        });
    });

    container.querySelectorAll('[data-reaction-time-idx]').forEach(el => {
        el.addEventListener('blur', () => {
            const idx = parseInt(el.dataset.reactionTimeIdx);
            const entry = spellLog[idx];
            if (!entry?._reaction) return;
            const newTime = el.textContent
                .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 80);
            entry.time = newTime || null;
            entry._edited = true;
            persist();
            renderSpellLog();
        });
        el.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                el.blur();
            } else if (e.key === 'Escape') {
                e.preventDefault();
                renderSpellLog();
            }
        });
    });

    const draggables = container.querySelectorAll('.dnd-spell-log-item[draggable="true"]');
    draggables.forEach(item => {
        item.addEventListener('dragstart', (e) => {
            dragSrcIdx = parseInt(item.dataset.idx);
            item.classList.add('dnd-spell-log-dragging');
            e.dataTransfer.effectAllowed = 'move';
        });

        item.addEventListener('dragend', () => {
            item.classList.remove('dnd-spell-log-dragging');
            container.querySelectorAll('.dnd-spell-log-drag-over')
                .forEach(el => el.classList.remove('dnd-spell-log-drag-over'));
        });

        item.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            item.classList.add('dnd-spell-log-drag-over');
        });

        item.addEventListener('dragleave', () => {
            item.classList.remove('dnd-spell-log-drag-over');
        });

        item.addEventListener('drop', (e) => {
            e.preventDefault();
            item.classList.remove('dnd-spell-log-drag-over');
            const targetIdx = parseInt(item.dataset.idx);
            if (dragSrcIdx === null || dragSrcIdx === targetIdx) {
                dragSrcIdx = null;
                return;
            }
            const [moved] = spellLog.splice(dragSrcIdx, 1);
            const insertAt = dragSrcIdx < targetIdx ? targetIdx - 1 : targetIdx;
            spellLog.splice(insertAt, 0, moved);
            dragSrcIdx = null;
            persist();
            renderSpellLog();
        });
    });
}

/**
 * Add a spell from the inline input field.
 */
export function addSpellFromInput() {
    const input = /** @type {HTMLInputElement} */ (document.getElementById('dnd-add-spell-input'));
    if (!input) return;
    const text = input.value.trim();
    if (!text) return;

    addManualSpellCast(text);
    input.value = '';
    renderSpellLog();
}

/**
 * Add a rest entry from the UI button.
 */
export function addRestFromButton() {
    addManualRest();
    renderSpellLog();
}

/**
 * Add a short rest entry from the UI button.
 */
export function addShortRestFromButton() {
    addManualShortRest();
    renderSpellLog();
}

/**
 * Add a dispel entry from the UI button.
 */
export function addDispelFromButton() {
    addManualDispel();
    renderSpellLog();
}

/**
 * Drop concentration from the UI button.
 */
export function addDropConcFromButton() {
    addManualDropConcentration();
    renderSpellLog();
}

/**
 * Hard-refresh the spell log: wipe stored entries and rebuild from visible chat.
 */
export function hardRefreshSpellLogFromButton() {
    hardRefreshSpellLog();
    renderSpellLog();
}
