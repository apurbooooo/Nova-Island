import {AMBIENT_FLOOR, GLASS_LIFT, MENISCUS_AMBIENT, mixHex} from './tokens.js';
import {IslandShape, hexToChannels} from './meniscus.js';

export const ISLAND_SHAPES = [
    [IslandShape.PILL, 'Pill', 'A rounded capsule that opens into a floating surface.'],
    [IslandShape.NOTCH, 'Notch', 'Joins the top panel and reserves room above maximized windows.'],
];

export function readIslandShape(settings) {
    return readSetting(settings, 'island-shape', IslandShape.PILL);
}

export const SIZE = [
    ['compact-width', 'Compact width'], ['compact-height', 'Compact height'],
    ['expanded-width', 'Expanded width'], ['expanded-height', 'Expanded height'],
];
export const SURFACE = [
    ['glass-opacity', 'Surface opacity'], ['border-radius', 'Corner radius'],
    ['border-thickness', 'Border thickness'], ['border-opacity', 'Border opacity'],
    ['shadow-intensity', 'Shadow intensity'], ['shadow-blur', 'Shadow blur'],
    ['shadow-spread', 'Shadow spread'],
];
export const COLORS = [
    ['surface-color', 'Surface'], ['border-color', 'Border'], ['accent-color', 'Accent'],
    ['text-color', 'Text'], ['secondary-text-color', 'Secondary text'],
];
export const CONTENT = [
    ['clock-font-size', 'Clock font size'], ['compact-spacing', 'Compact spacing'],
    ['expanded-spacing', 'Expanded spacing'],
];
export const MOTION = [
    ['animation-speed', 'Speed (%)'], ['expand-duration', 'Expansion duration (ms)'],
    ['collapse-duration', 'Collapse duration (ms)'], ['content-fade-duration', 'Content fade (ms)'],
    ['animation-intensity', 'Intensity (%)'], ['mouse-leave-delay', 'Mouse-leave delay (ms)'],
];
export const THEME_TOKENS = [...SURFACE, ...COLORS, ...CONTENT].map(([key]) => key);

// NOVA Dark (0.6): midnight graphite glass, deep-blue ambient floor, violet accent.
const dark = Object.freeze({
    'glass-opacity': 93, 'border-radius': 24, 'border-thickness': 1, 'border-opacity': 30,
    'shadow-intensity': 50, 'shadow-blur': 28, 'shadow-spread': 0, 'surface-color': '#0b0e1a',
    'border-color': '#aab6ff', 'accent-color': '#a99cff', 'text-color': '#f4f5fc',
    'secondary-text-color': '#aeb6d8', 'clock-font-size': 14, 'compact-spacing': 9, 'expanded-spacing': 6,
});

// Meniscus (0.7 identity): deep-ocean glass, pearl type, restrained cyan edge light.
const meniscus = Object.freeze({
    'glass-opacity': 94, 'border-radius': 30, 'border-thickness': 1, 'border-opacity': 22,
    'shadow-intensity': 55, 'shadow-blur': 30, 'shadow-spread': 0, 'surface-color': '#0a1824',
    'border-color': '#cfe9ea', 'accent-color': '#73e8dd', 'text-color': '#ecf6f6',
    'secondary-text-color': '#9fbcc2', 'clock-font-size': 14, 'compact-spacing': 9, 'expanded-spacing': 6,
});

// Meniscus: the schema defaults and the fallback for any invalid token.
export const DEFAULT_THEME = meniscus;

export const THEMES = Object.freeze({
    meniscus: ['Meniscus', meniscus],
    'nova-dark': ['NOVA Dark', dark],
    midnight: ['Midnight', {...dark, 'surface-color': '#101734', 'accent-color': '#a8baff',
        'border-color': '#8ea5ff', 'secondary-text-color': '#c1ccf8', 'border-opacity': 46}],
    frosted: ['Frosted Glass', {...dark, 'surface-color': '#26324a', 'glass-opacity': 86,
        'border-color': '#d7eeff', 'accent-color': '#c5eaff', 'border-opacity': 62,
        'secondary-text-color': '#e3edfa', 'shadow-intensity': 28, 'shadow-blur': 26}],
    minimal: ['Minimal Black', {...dark, 'surface-color': '#080808', 'glass-opacity': 100,
        'accent-color': '#eeeeee', 'border-opacity': 18, 'shadow-intensity': 0,
        'border-radius': 16, 'secondary-text-color': '#bdbdbd'}],
    aurora: ['Aurora', {...dark, 'surface-color': '#142632', 'accent-color': '#77e9cb',
        'border-color': '#79dac8', 'secondary-text-color': '#bbe5dc', 'glass-opacity': 90,
        'border-opacity': 55, 'shadow-blur': 30}],
    custom: ['Custom', null],
});
export const ALIGNMENTS = [['start', 'Start'], ['center', 'Center'], ['end', 'End']];
export const ANIMATIONS = [['nova', 'NOVA'], ['smooth', 'Smooth'], ['spring', 'Spring'], ['fade', 'Fade']];
export const COLOR_PATTERN = /^#[0-9a-f]{6}$/i;
// Dock, wheel and Modules page order: Clock, Quick Settings, then the rest.
export const MODULES = [['clock', 'Clock'], ['quick-settings', 'Quick Settings'], ['media', 'Media Player'],
    ['notifications', 'Notifications'], ['productivity', 'Productivity'], ['clipboard', 'Clipboard'],
    ['emoji', 'Emoji'], ['screenshot', 'Screenshot Studio'], ['system-monitor', 'System Monitor']];
export const MODULE_ICONS = Object.freeze({
    clock: 'preferences-system-time-symbolic',
    media: 'audio-x-generic-symbolic',
    notifications: 'preferences-system-notifications-symbolic',
    productivity: 'x-office-calendar-symbolic',
    clipboard: 'edit-paste-symbolic',
    emoji: 'face-smile-symbolic',
    screenshot: 'applets-screenshooter-symbolic',
    'system-monitor': 'power-profile-performance-symbolic',
    'quick-settings': 'view-grid-symbolic',
});

export function readSetting(settings, key, fallback = undefined) {
    return settings.settings_schema.has_key(key) ? settings.get_value(key).deepUnpack() : fallback;
}

export function readAppearance(settings) {
    return Object.fromEntries(THEME_TOKENS.map(key => {
        const value = readSetting(settings, key, DEFAULT_THEME[key]);
        return [key, typeof DEFAULT_THEME[key] === 'string' && !COLOR_PATTERN.test(value) ? DEFAULT_THEME[key] : value];
    }));
}

export function rgba(hex, percent) {
    const rgb = hex.slice(1).match(/../g).map(pair => parseInt(pair, 16));
    return `rgba(${rgb.join(', ')}, ${percent / 100})`;
}

// Resolved glass surface for one island view. Both the Shell (St) and the
// Customization Studio (GTK) render from this, so the preview cannot drift
// from the real surface. Ambient light: the top edge is lit by the theme
// accent and the floor settles toward deep blue, from the user's own tokens.
export function surfacePaint(tokens, compact) {
    const opacity = tokens['glass-opacity'];
    const surface = tokens['surface-color'];
    const lift = compact ? GLASS_LIFT.compact : GLASS_LIFT.expanded;
    const blur = tokens['shadow-blur'];
    return {
        // The exact theme color stays the base fill; the gradient is the light on it.
        base: rgba(surface, opacity),
        top: rgba(mixHex(surface, tokens['accent-color'], lift), opacity),
        bottom: rgba(mixHex(surface, AMBIENT_FLOOR.color, AMBIENT_FLOOR.amount), opacity),
        text: tokens['text-color'],
        borderWidth: tokens['border-thickness'],
        border: rgba(tokens['border-color'], tokens['border-opacity']),
        radius: tokens['border-radius'],
        shadow: `0 ${compact ? 1 : 8}px ${compact ? Math.round(blur / 5) : blur}px ` +
            `${tokens['shadow-spread']}px ${rgba('#000000', tokens['shadow-intensity'])}`,
    };
}

// CSS declarations for the surface. `target` is 'st' for the Shell and 'gtk'
// for GTK 4, which spell gradients differently.
export function surfaceStyle(tokens, compact, target = 'st') {
    const paint = surfacePaint(tokens, compact);
    const fill = target === 'gtk'
        ? [`background-color: ${paint.base}`,
            `background-image: linear-gradient(to bottom, ${paint.top}, ${paint.bottom})`]
        : [`background-color: ${paint.base}`, 'background-gradient-direction: vertical',
            `background-gradient-start: ${paint.top}`, `background-gradient-end: ${paint.bottom}`];
    return [
        ...fill,
        `color: ${paint.text}`,
        `border: ${paint.borderWidth}px solid ${paint.border}`,
        `border-radius: ${paint.radius}px`,
        `box-shadow: ${paint.shadow}`,
    ].join('; ') + ';';
}

// The theme whose colours are actually in effect. A stored theme name whose
// tokens no longer match (an older NOVA Dark, or hand edits) reads as Custom,
// so no picker claims colours the island is not showing. Never writes.
export function activeTheme(settings) {
    const key = readSetting(settings, 'theme', 'meniscus');
    const tokens = THEMES[key]?.[1];
    if (!tokens)
        return 'custom';
    return THEME_TOKENS.every(token => !settings.settings_schema.has_key(token) ||
        readSetting(settings, token) === tokens[token]) ? key : 'custom';
}

// Colours for the Meniscus silhouette (shared/meniscus.paintShape), from the
// same theme tokens as surfacePaint().
// `emphasis` is themeManager.Emphasis (string or null).
export function meniscusPaint(tokens, emphasis = null) {
    const surface = tokens['surface-color'];
    const accent = tokens['accent-color'];
    const edge = {focus: [accent, 1], pinned: [accent, 0.6], active: [accent, 0.4]}[emphasis] ??
        [tokens['border-color'], Math.min(1, (tokens['border-opacity'] + (emphasis === 'hover' ? 24 : 0)) / 100)];
    return {
        top: hexToChannels(mixHex(surface, accent, GLASS_LIFT.compact)),
        bottom: hexToChannels(mixHex(surface, '#000000', 0.2)),
        alpha: tokens['glass-opacity'] / 100,
        borderWidth: tokens['border-thickness'],
        edge: hexToChannels(edge[0]),
        edgeAlpha: edge[1],
        accent: hexToChannels(accent),
        ambient: hexToChannels(MENISCUS_AMBIENT),
        shadow: tokens['shadow-intensity'] / 100,
        shadowBlur: tokens['shadow-blur'],
        shadowSpread: tokens['shadow-spread'],
    };
}
