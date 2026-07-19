/**
 * Utilities for expanding 5etools generic magic variants onto base equipment.
 * Kept DOM-free so the parser can be validated independently.
 */

function baseHasProperty(base, wanted) {
    const wantedCode = String(wanted || '').toLowerCase();
    return (base.property || []).some(prop => {
        const raw = typeof prop === 'string' ? prop : prop?.uid || prop?.abbreviation || '';
        return String(raw).toLowerCase() === wantedCode;
    });
}

function valueMatches(baseValue, wanted, key, base) {
    if (key === 'weapon') return !!wanted === !!(base._kind === 'weapon' || base.weapon || base.weaponCategory);
    if (key === 'armor') return !!wanted === !!(base._kind === 'armor' || base.armor);
    if (key === 'property') {
        const values = Array.isArray(wanted) ? wanted : [wanted];
        return values.some(value => baseHasProperty(base, value));
    }
    if (Array.isArray(wanted)) return wanted.some(value => valueMatches(baseValue, value, key, base));
    if (typeof wanted === 'boolean') return !!baseValue === wanted;
    return String(baseValue ?? '').toLowerCase() === String(wanted ?? '').toLowerCase();
}

/** A requirement object is an AND group; a variant's requirements array is OR. */
export function matchesMagicVariantRequirement(base, requirement) {
    if (!base || !requirement || typeof requirement !== 'object') return false;
    return Object.entries(requirement).every(([key, wanted]) =>
        valueMatches(base[key], wanted, key, base),
    );
}

export function isMagicVariantApplicable(base, variant) {
    const requirements = variant?.requires || [];
    if (!base || requirements.length === 0) return false;
    if (!requirements.some(requirement => matchesMagicVariantRequirement(base, requirement))) return false;
    const exclusions = Array.isArray(variant.excludes) ? variant.excludes : [variant.excludes];
    if (exclusions.some(exclusion => exclusion && Object.entries(exclusion).some(([key, wanted]) =>
        valueMatches(base[key], wanted, key, base),
    ))) return false;
    return true;
}

function resolveInheritedValue(value, inherits) {
    if (typeof value === 'string') {
        return value.replace(/{=([^}]+)}/g, (full, key) =>
            inherits[key] === undefined || inherits[key] === null ? full : String(inherits[key]),
        );
    }
    if (Array.isArray(value)) return value.map(entry => resolveInheritedValue(entry, inherits));
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([key, entry]) =>
            [key, resolveInheritedValue(entry, inherits)],
        ));
    }
    return value;
}

/** Merge one generic variant's inherited metadata and rules text onto a base item. */
export function applyMagicVariant(base, variant) {
    if (!isMagicVariantApplicable(base, variant)) return null;
    const inherits = resolveInheritedValue(variant.inherits || {}, variant.inherits || {});
    const prefix = inherits.namePrefix || '';
    const suffix = inherits.nameSuffix || '';
    if (!prefix && !suffix) return null;

    return {
        ...base,
        ...inherits,
        name: `${prefix}${base.name}${suffix}`.trim(),
        source: inherits.source || base.source,
        _baseItemName: base.name,
        _baseItemSource: base.source,
        _variantName: variant.name,
        _kind: base._kind,
        _magic: true,
        _variant: true,
    };
}

function strip5eMarkup(text) {
    return String(text || '')
        .replace(/{@dc\s+([^}]+)}/gi, 'DC $1')
        .replace(/{@(damage|dice)\s+([^}]+)}/gi, '$2')
        .replace(/{@recharge\s*([^}]*)}/gi, (_, n) => n ? `(Recharge ${n.trim()})` : '(Recharge)')
        .replace(/{@\w+\s+([^}|]+)(?:\|[^}]*)?}/g, '$1')
        .replace(/{=([^}]+)}/g, '$1')
        .replace(/\s+/g, ' ')
        .trim();
}

function flattenRuleEntries(entries, parts) {
    for (const entry of Array.isArray(entries) ? entries : []) {
        if (typeof entry === 'string') {
            const text = strip5eMarkup(entry);
            if (text) parts.push(text);
            continue;
        }
        if (!entry || typeof entry !== 'object') continue;
        if (entry.type === 'table') continue;
        if (entry.type === 'list' && Array.isArray(entry.items)) {
            for (const item of entry.items) {
                if (typeof item === 'string') flattenRuleEntries([item], parts);
                else if (item?.entries) flattenRuleEntries(item.entries, parts);
            }
            continue;
        }
        if (entry.entries) {
            const nested = [];
            flattenRuleEntries(entry.entries, nested);
            const text = nested.join(' ');
            if (text) parts.push(entry.name ? `${strip5eMarkup(entry.name)}: ${text}` : text);
        }
    }
}

function collectAttachedSpellNames(attachedSpells) {
    const found = new Set();
    function visit(value) {
        if (Array.isArray(value)) {
            for (const spell of value) {
                const name = String(spell || '').split('|')[0].trim();
                if (name) found.add(name.replace(/\b\w/g, char => char.toUpperCase()));
            }
        } else if (value && typeof value === 'object') {
            for (const nested of Object.values(value)) visit(nested);
        }
    }
    visit(attachedSpells);
    return [...found];
}

/**
 * Produce a bounded, single-line prompt/tooltip append from inherited magic data.
 * Rules text remains the primary source; structured abilities/spells are included
 * when the prose is absent or truncated.
 */
export function compactMagicItemNotes(item, maxLength = 420) {
    if (!item?._magic) return '';
    const parts = [];
    if (item.reqAttune) {
        parts.push(item.reqAttune === true ? 'Requires attunement.' : `Requires attunement ${item.reqAttune}.`);
    }

    if (item.ability && typeof item.ability === 'object') {
        const ability = Object.entries(item.ability)
            .map(([key, value]) => `${key.toUpperCase()} ${Number(value) >= 0 ? '+' : ''}${value}`)
            .join(', ');
        if (ability) parts.push(`Ability: ${ability}.`);
    }

    const spells = collectAttachedSpellNames(item.attachedSpells);
    if (spells.length > 0) parts.push(`Spells: ${spells.join(', ')}.`);

    const rules = [];
    flattenRuleEntries(item.entries, rules);
    if (rules.length > 0) parts.push(rules.join(' '));

    const text = parts.join(' ').replace(/\s+/g, ' ').trim();
    if (text.length <= maxLength) return text;
    const clipped = text.slice(0, Math.max(0, maxLength - 1));
    const lastBreak = Math.max(clipped.lastIndexOf('. '), clipped.lastIndexOf('; '), clipped.lastIndexOf(' '));
    return `${clipped.slice(0, lastBreak > maxLength * 0.65 ? lastBreak : clipped.length).trimEnd()}…`;
}
