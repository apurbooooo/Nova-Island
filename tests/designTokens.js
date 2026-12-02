// Design-system consistency: stylesheet.css must stay on the token scales in
// src/shared/tokens.js, and the shared surface paint must serve St and GTK.
// Run: gjs -m tests/designTokens.js
import Gio from 'gi://Gio';

import {DEFAULT_THEME, THEMES, surfacePaint, surfaceStyle} from '../src/shared/studio.js';
import {FILL, FOCUS_RING_ALPHA, INK, INK_RGB, RADIUS, SPACE, STROKE, TONES, TYPE_SCALE, WEIGHTS, artworkAccent,
    contrastRatio, hexChannels, inkOn, mixHex} from '../src/shared/tokens.js';

const assert = (ok, message) => {
    if (!ok)
        throw new Error(message);
};
const root = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent();
const [, bytes] = root.get_child('stylesheet.css').load_contents(null);
const css = new TextDecoder().decode(bytes).replace(/\/\*[\s\S]*?\*\//g, '');

const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].map(([, selector, body]) => ({
    selectors: selector.split(',').map(value => value.trim()).filter(Boolean),
    declarations: body.split(';').map(value => value.trim()).filter(Boolean).map(line => {
        const index = line.indexOf(':');
        return [line.slice(0, index).trim(), line.slice(index + 1).trim()];
    }),
}));
assert(rules.length > 100, 'stylesheet did not parse');
const px = value => [...value.matchAll(/(-?\d+(?:\.\d+)?)px/g)].map(match => Number(match[1]));
const problems = [];
const radii = new Set(Object.values(RADIUS));
const alphaOf = (rgb, value) => [...value.matchAll(new RegExp(`rgba\\(${rgb.join(',\\s*')},\\s*([\\d.]+)\\)`, 'g'))]
    .map(match => Number(match[1]));
const fillAlphas = new Set([...Object.values(FILL), ...Object.values(STROKE), FOCUS_RING_ALPHA]);
const inkAlphas = new Set(Object.values(INK));

for (const {selectors, declarations} of rules) {
    const where = selectors.join(', ');
    for (const [property, value] of declarations) {
        if (property === 'font-size' && !px(value).every(size => TYPE_SCALE.includes(size)))
            problems.push(`${where}: font-size ${value} is off the type scale`);
        if (property === 'font-weight' && !WEIGHTS.includes(Number(value)))
            problems.push(`${where}: font-weight ${value} is off the weight scale`);
        if (property === 'border-radius' && !px(value).every(radius => radii.has(radius)))
            problems.push(`${where}: border-radius ${value} is off the radius scale`);
        if (property === 'spacing' && !px(value).every(gap => SPACE.includes(gap)))
            problems.push(`${where}: spacing ${value} is off the spacing scale`);
        // St renders one box-shadow; a list silently drops the rest.
        if (property === 'box-shadow' && /\)\s*,/.test(value))
            problems.push(`${where}: St supports a single box-shadow`);
        for (const alpha of alphaOf([255, 255, 255], value)) {
            if (!fillAlphas.has(alpha))
                problems.push(`${where}: white alpha ${alpha} is not a FILL/STROKE/focus token`);
        }
        for (const alpha of alphaOf(INK_RGB, value)) {
            if (!inkAlphas.has(alpha))
                problems.push(`${where}: ink alpha ${alpha} is not an INK token`);
        }
    }
}

// The same selector must not be declared twice with conflicting values.
const seen = new Map();
for (const {selectors, declarations} of rules) {
    for (const selector of selectors) {
        for (const [property, value] of declarations) {
            const key = `${selector} { ${property}`;
            if (seen.has(key) && seen.get(key) !== value)
                problems.push(`${selector}: conflicting ${property} (${seen.get(key)} vs ${value})`);
            seen.set(key, value);
        }
    }
}

// Status chips and indicators use the shared tones.
for (const tone of ['success', 'warning', 'danger']) {
    const rule = rules.find(({selectors}) => selectors.includes(`.nova-chip-${tone}`));
    const color = rule?.declarations.find(([property]) => property === 'color')?.[1];
    const background = rule?.declarations.find(([property]) => property === 'background-color')?.[1] ?? '';
    if (color !== TONES[tone] || !background.startsWith(`rgba(${hexChannels(TONES[tone]).join(', ')},`))
        problems.push(`.nova-chip-${tone} does not use TONES.${tone}`);
}

// Every focusable control class carries the shared focus ring.
const ring = `inset 0 0 0 1.5px rgba(255, 255, 255, ${FOCUS_RING_ALPHA})`;
for (const control of ['nova-dock-item', 'nova-btn', 'nova-icon-btn', 'nova-round-btn', 'nova-segment',
    'nova-card-button', 'nova-media-action', 'nova-media-lyrics-toggle', 'nova-cal-day', 'nova-clip-main',
    'nova-emoji-cell', 'nova-qs-tile']) {
    const focused = rules.filter(({selectors}) => selectors.includes(`.${control}:focus`));
    if (!focused.some(({declarations}) => declarations.some(([property, value]) =>
        property === 'box-shadow' && value === ring)))
        problems.push(`.${control}:focus has no shared focus ring`);
}

assert(!problems.length, `stylesheet token violations:\n  ${problems.join('\n  ')}`);
print(`PASS stylesheet: ${rules.length} rules on the type, weight, radius, spacing, ink, fill and tone scales; ` +
    'single shadows; no conflicting duplicates; shared focus ring');

// Shared surface paint feeds both renderers from the same theme tokens.
for (const [key, [, tokens]] of Object.entries(THEMES)) {
    if (!tokens)
        continue;
    for (const compact of [true, false]) {
        const paint = surfacePaint(tokens, compact);
        const st = surfaceStyle(tokens, compact);
        const gtk = surfaceStyle(tokens, compact, 'gtk');
        assert(st.includes(`background-gradient-start: ${paint.top}`) && st.includes(`background-gradient-end: ${paint.bottom}`),
            `${key}: St surface gradient`);
        assert(gtk.includes(`linear-gradient(to bottom, ${paint.top}, ${paint.bottom})`), `${key}: GTK surface gradient`);
        for (const css of [st, gtk]) {
            assert(css.includes(`background-color: ${paint.base}`) && css.includes(`color: ${tokens['text-color']}`) && css.includes(paint.border) &&
                css.includes(`border-radius: ${tokens['border-radius']}px`) && css.includes(paint.shadow),
            `${key}: surface CSS lost a theme token`);
        }
    }
}
assert(mixHex('#000000', '#ffffff', 0.5) === '#808080' && mixHex('#123456', '#ffffff', 0) === '#123456', 'mixHex');
print('PASS shared surface paint renders every built-in theme identically for St and GTK');

// Accent ink must stay readable for every built-in accent and the extremes.
for (const accent of [...Object.values(THEMES).map(([, tokens]) => tokens?.['accent-color']).filter(Boolean),
    DEFAULT_THEME['accent-color'], '#ffffff', '#000000', '#3584e4', '#e01b24', '#33d17a', '#f6d32d', '#9141ac'])
    assert(contrastRatio(accent, inkOn(accent)) >= 3.5, `ink on ${accent} is unreadable`);
print('PASS accent fills choose the higher-contrast ink for built-in and sample accents');

// Artwork accents keep the artwork's hue, stay light enough for dark glass,
// and fall back (null) for grey art or bad input.
for (const [rgb, hue] of [[[200, 30, 30], 'red'], [[10, 40, 120], 'blue'], [[20, 140, 60], 'green']]) {
    const accent = artworkAccent(rgb);
    const [r, g, b] = hexChannels(accent);
    const dominant = {red: r > g && r > b, blue: b > r && b > g, green: g > r && g > b}[hue];
    assert(dominant && contrastRatio(accent, DEFAULT_THEME['surface-color']) >= 7, `artwork accent for ${hue}: ${accent}`);
}
assert(artworkAccent([128, 128, 128]) === null && artworkAccent([30, 32, 34]) === null &&
    artworkAccent([NaN, 0, 0]) === null, 'grey or invalid artwork must keep the theme accent');
print('PASS artwork accents keep hue, read on the glass, and fall back for grey art');
