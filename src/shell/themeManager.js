import Clutter from 'gi://Clutter';

export function contentAlignment(value) {
    return {start: Clutter.ActorAlign.START, end: Clutter.ActorAlign.END}[value] ?? Clutter.ActorAlign.CENTER;
}

export const Emphasis = Object.freeze({NONE: null, HOVER: 'hover', ACTIVE: 'active', PINNED: 'pinned',
    FOCUS: 'focus'});

export function emphasisFor(focused, pinned, hover, expanded) {
    if (focused)
        return Emphasis.FOCUS;
    if (pinned)
        return Emphasis.PINNED;
    return hover ? Emphasis.HOVER : expanded ? Emphasis.ACTIVE : Emphasis.NONE;
}

// All surface chrome is painted in MeniscusLayer. St supplies the text and
// interaction without changing the geometry on hover, focus or pin.
export function applyAppearance(actor, tokens) {
    const style = `color: ${tokens['text-color']}; background-color: transparent; border-width: 0; box-shadow: none;`;
    if (actor.style !== style)
        actor.style = style;
}

export function applyPinnedStyle(actor, pinned) {
    if (pinned)
        actor.add_style_class_name('nova-island-pinned');
    else
        actor.remove_style_class_name('nova-island-pinned');
}
