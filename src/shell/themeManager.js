import Clutter from 'gi://Clutter';

import {rgba, surfaceStyle} from '../shared/studio.js';

export function contentAlignment(value) {
    return {start: Clutter.ActorAlign.START, end: Clutter.ActorAlign.END}[value] ?? Clutter.ActorAlign.CENTER;
}

// Emphasis states for the island surfaces, strongest first. Each one is
// visibly distinct: focus is a full accent edge with a halo, pinned a held
// accent edge with a soft glow, active (open) a faint accent edge, hover a
// lifted edge with an ambient glow. Glows replace the drop shadow because St
// draws a single box-shadow.
export const Emphasis = Object.freeze({NONE: null, HOVER: 'hover', ACTIVE: 'active', PINNED: 'pinned',
    FOCUS: 'focus'});

const HOVER_BORDER_LIFT = 24;

export function emphasisFor(focused, pinned, hover, expanded) {
    if (focused)
        return Emphasis.FOCUS;
    if (pinned)
        return Emphasis.PINNED;
    return hover ? Emphasis.HOVER : expanded ? Emphasis.ACTIVE : Emphasis.NONE;
}

// The pill keeps its own glass and edge; its lower edge is squared and open
// because the Meniscus lip continues it below the panel line. The expanded
// surface paints nothing itself: MeniscusLayer draws its glass and edge.
export function applyAppearance(actor, tokens, compact, emphasis = Emphasis.NONE) {
    if (!compact) {
        actor.style = `color: ${tokens['text-color']}; background-color: transparent; border-width: 0; ` +
            'box-shadow: none;';
        return;
    }
    const accent = tokens['accent-color'];
    const lifted = rgba(tokens['border-color'], Math.min(100, tokens['border-opacity'] + HOVER_BORDER_LIFT));
    const glow = (alpha, blur) => ` box-shadow: 0 0 ${blur}px ${rgba(accent, alpha)};`;
    const highlight = {
        [Emphasis.FOCUS]: ` border-color: ${accent};${glow(45, 14)}`,
        [Emphasis.PINNED]: ` border-color: ${rgba(accent, 60)};${glow(30, 12)}`,
        [Emphasis.ACTIVE]: ` border-color: ${rgba(accent, 40)};`,
        [Emphasis.HOVER]: ` border-color: ${lifted};${glow(28, 12)}`,
    }[emphasis] ?? '';
    const radius = tokens['border-radius'];
    actor.style = surfaceStyle(tokens, compact) + highlight +
        ` border-radius: ${radius}px ${radius}px 0 0; border-bottom-width: 0;`;
}

export function applyPinnedStyle(actor, pinned) {
    if (pinned)
        actor.add_style_class_name('nova-island-pinned');
    else
        actor.remove_style_class_name('nova-island-pinned');
}
