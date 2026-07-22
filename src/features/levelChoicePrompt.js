/**
 * Format resolved level-derived character choices for prompt injection.
 * The resolver supplies only choices valid for the active class, subclass,
 * and level, so this formatter can remain presentation-only.
 */
const SEPARATELY_INJECTED_IDS = new Set([
    'metamagic',
    'invocations',
    'pact-boon',
    'maneuvers',
    'arcane-shots',
    'kensei-weapons',
    'primal-companion',
]);

export function buildLevelChoicePromptLines(levelChoiceDetails) {
    const choices = (levelChoiceDetails?.choices || [])
        .filter(choice => !SEPARATELY_INJECTED_IDS.has(choice.id));
    if (choices.length === 0) return [];

    const lines = ['Class Choices:'];
    for (const choice of choices) {
        const prefix = choice.source === 'subclass' ? '[SC] ' : '';
        const values = (choice.selections || []).map(selection =>
            selection.desc
                ? `${selection.label} (${selection.desc})`
                : selection.label,
        );
        if (values.length === 0) continue;
        lines.push(`  Lv ${choice.level}: ${prefix}${choice.label}: ${values.join('; ')}`);
    }

    return lines.length > 1 ? lines : [];
}
