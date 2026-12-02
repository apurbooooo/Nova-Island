// NOVA Island design tokens.
//
// Process-independent: imported by the Shell UI kit and by the GTK preferences
// (Customization Studio). St CSS has no custom properties, so stylesheet.css
// repeats these literal values; tests/designTokens.js keeps the two in sync.
//
// Theme tokens that users edit (surface, border, accent, text colors, radius,
// opacity, shadow) live in studio.js and GSettings. The values here are the
// fixed neutral layers that sit on top of any theme so every module reads as
// one product.

// Neutral ink for text and glyphs, as alpha over a cool white.
export const INK_RGB = [235, 240, 255];
export const INK = Object.freeze({
    strong: 0.94,     // hover/active glyphs on muted controls
    secondary: 0.64,  // subtitles, captions, values
    tertiary: 0.46,   // overlines, hints, de-emphasized meta
    disabled: 0.3,    // insensitive text and glyphs
});

// Neutral fills layered on the glass, as white alpha. Two state ladders:
// surfaces (cards, wells) and controls (buttons, chips, fields).
export const FILL = Object.freeze({
    subtle: 0.04,       // quiet wells and placeholders
    rest: 0.06,         // cards, dock and segmented tracks
    restHover: 0.1,     // a card or row under the pointer or keyboard focus
    restPressed: 0.14,  // a card or row while pressed
    control: 0.08,      // buttons, chips, fields at rest
    hover: 0.12,        // control hover and keyboard focus
    pressed: 0.16,      // control :active and pressed toggles
});

// Hairline strokes, as white alpha.
export const STROKE = Object.freeze({
    subtle: 0.06,  // card and well edges
    rest: 0.1,     // separators and control edges
    strong: 0.18,  // focused search field edge
});

// Keyboard focus ring: inset so it never changes layout.
export const FOCUS_RING_ALPHA = 0.55;

// Accent tints for badges, selected items and soft emphasis.
export const ACCENT_TINT = Object.freeze({
    soft: 0.12,      // empty-state halos
    rest: 0.16,      // header and metric badges, chip-accent
    selected: 0.2,   // selected dock item and segment
});

// Fixed status hues. Used for meaning (state), never decoration.
export const TONES = Object.freeze({
    success: '#7ee8b4',
    warning: '#ffc566',
    danger: '#ff8a8a',
    info: '#7cc4ff',
    violet: '#c7a6ff',
    rose: '#ff9fcf',
    amber: '#ffb26b',
});

// Corner radii. Nested surfaces subtract their parent's padding (concentric).
export const RADIUS = Object.freeze({
    hairline: 2,  // bars and indicators
    xs: 6,        // small thumbnails
    sm: 8,        // nested chips/badges inside cards, tooltips
    md: 10,       // icon badges, calendar cells
    control: 12,  // buttons, search, dock items, list rows
    card: 16,     // cards, dock well, artwork
    tile: 20,     // large tiles
    surface: 24,  // island popover fallback (the theme's border-radius wins)
    pill: 999,    // fully rounded
});

// Spacing scale (px). Odd values are reserved for optical one-pixel nudges.
export const SPACE = Object.freeze([0, 1, 2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 28]);

// Type scale (px) and roles.
// 22 and 26 are emoji glyph sizes; the emoji grid geometry is tuned to them.
export const TYPE_SCALE = Object.freeze([10, 11, 12, 13, 14, 15, 20, 22, 24, 26, 28, 32, 46, 58]);
export const WEIGHTS = Object.freeze([300, 400, 500, 600, 700]);
export const TYPE = Object.freeze({
    overline: {size: 10, weight: 700, tracking: 1},
    caption: {size: 11, weight: 500},
    label: {size: 12, weight: 600},
    body: {size: 13, weight: 400},
    compact: {size: 14, weight: 600},  // the panel pill; the clock follows clock-font-size
    title: {size: 15, weight: 700},
    headline: {size: 20, weight: 700},
    metric: {size: 24, weight: 700},
    display: {size: 58, weight: 300},
});

// Icon sizes (px).
export const ICON = Object.freeze({xs: 12, sm: 14, md: 16, lg: 20, xl: 22, hero: 26});

// Motion for micro-interactions (hover, focus). Island geometry motion is
// user-configurable in the Motion page and lives in animationEngine.js.
export const MOTION = Object.freeze({fast: 120, base: 160});

// Ambient light on the glass: the top edge takes this much of the theme
// accent and the floor this much deep blue. Two stops only (St gradients).
export const GLASS_LIFT = Object.freeze({compact: 0.1, expanded: 0.13});
export const AMBIENT_FLOOR = Object.freeze({color: '#0b3a6e', amount: 0.22});

// Meniscus: the cool second light on the left shoulder (the identity's indigo).
export const MENISCUS_AMBIENT = '#565ca4';

// Cyan is the identity's second hue: live/streaming indicators and the
// ripple, never large fills.
export const CYAN = '#73e8dd';

const HEX = /^#[0-9a-f]{6}$/i;

export function hexChannels(hex, fallback = '#000000') {
    const value = HEX.test(hex ?? '') ? hex : fallback;
    return value.slice(1).match(/../g).map(pair => parseInt(pair, 16));
}

export function toHex(channels) {
    return `#${channels.map(value => Math.round(Math.max(0, Math.min(255, value)))
        .toString(16).padStart(2, '0')).join('')}`;
}

// Linear blend of two hex colors; t = 0 returns `from`, t = 1 returns `to`.
export function mixHex(from, to, t) {
    const a = hexChannels(from);
    const b = hexChannels(to);
    return toHex(a.map((value, index) => value + (b[index] - value) * t));
}

// Alpha is 0..1 here (studio.rgba() keeps its historical 0..100 percent form).
export function rgbaAlpha(hex, alpha) {
    return `rgba(${hexChannels(hex).join(', ')}, ${Number(alpha.toFixed(3))})`;
}

export function inkCss(level) {
    return `rgba(${INK_RGB.join(', ')}, ${INK[level]})`;
}

export function fillCss(level) {
    return `rgba(255, 255, 255, ${FILL[level]})`;
}

export function strokeCss(level) {
    return `rgba(255, 255, 255, ${STROKE[level]})`;
}

// WCAG relative luminance of a hex color.
export function luminance(hex) {
    const [r, g, b] = hexChannels(hex).map(value => {
        const channel = value / 255;
        return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a, b) {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (high + 0.05) / (low + 0.05);
}

// Readable ink on an accent fill: dark ink on light accents, white otherwise.
// Picks whichever has the higher WCAG contrast against the fill.
export const INK_ON_LIGHT = '#0b1020';
export function inkOn(hex) {
    return contrastRatio(hex, INK_ON_LIGHT) >= contrastRatio(hex, '#ffffff') ? INK_ON_LIGHT : '#ffffff';
}

// Customization Studio chrome (GTK preferences). A dark, quiet frame so the
// island preview is judged against the same kind of surroundings as the Shell.
export const STUDIO = Object.freeze({
    canvas: '#0c0f1a',   // window
    header: '#11152a',   // header bar
    raised: '#161b2c',   // boxed lists
    overlay: '#1a2034',  // popovers
    text: '#eef1f8',
    desktop: '#1b2030',  // preview stage backdrop
    panel: '#000000',    // GNOME's top bar
});

// A legible accent from an artwork's average color: keep its hue, lift it
// into the light range used for accents on dark glass. Returns null when the
// art is near-grey or the input is invalid.
export function artworkAccent([r, g, b]) {
    if (![r, g, b].every(Number.isFinite))
        return null;
    const [rn, gn, bn] = [r, g, b].map(value => value / 255);
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const delta = max - min;
    let hue = 0;
    if (delta > 0) {
        hue = max === rn ? ((gn - bn) / delta) % 6 : max === gn ? (bn - rn) / delta + 2 : (rn - gn) / delta + 4;
        hue *= 60;
    }
    const lightness = (max + min) / 2;
    const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1));
    // Near-grey art has no hue worth keeping; the theme accent stays.
    if (saturation < 0.12 || delta < 0.06)
        return null;
    const s = Math.min(0.85, Math.max(0.45, saturation));
    const l = 0.74;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
    const m = l - c / 2;
    const [r1, g1, b1] = hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x]
        : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x];
    return toHex([r1, g1, b1].map(value => (value + m) * 255));
}
