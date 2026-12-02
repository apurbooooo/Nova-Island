import Adw from 'gi://Adw?version=1';
import Cairo from 'cairo';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import Gtk from 'gi://Gtk?version=4.0';

import {clockFont} from '../shared/clockFonts.js';
import {writeSettings} from '../shared/presets.js';
import {CONTENT_TOP, IslandShape, PILL_CLEARANCE, compactContentAlpha, contentAlpha, paintShape, shapeAt} from '../shared/meniscus.js';
import {ISLAND_SHAPES, MODULES, MODULE_ICONS, activeTheme, meniscusPaint, readAppearance, readIslandShape,
    readSetting, rgba, surfaceStyle, THEMES,
    THEME_TOKENS} from '../shared/studio.js';
import {ACCENT_TINT, ICON, INK_ON_LIGHT, RADIUS, STUDIO, TYPE, fillCss, inkCss, inkOn,
    strokeCss} from '../shared/tokens.js';
import {watch} from './controls.js';

const px = (value, scale) => value > 0 ? Math.max(1, Math.round(value * scale)) : 0;
const ink = level => inkCss(level);
const fill = level => fillCss(level);
const stroke = level => strokeCss(level);

// Studio chrome, built from the same neutral token layers as the Shell UI.
const STUDIO_CSS = `
    window.nova-studio { background-color: ${STUDIO.canvas}; color: ${STUDIO.text}; }
    .nova-studio headerbar { background-color: ${STUDIO.header}; color: ${STUDIO.text}; box-shadow: none; }
    .nova-studio list.boxed-list { background-color: ${STUDIO.raised}; color: ${STUDIO.text};
        border-radius: ${RADIUS.card}px; box-shadow: 0 0 0 1px ${stroke('subtle')}; }
    .nova-studio list.boxed-list > row { border-color: ${fill('subtle')}; }
    .nova-studio popover contents { background-color: ${STUDIO.overlay}; color: ${STUDIO.text}; }
    .nova-studio row:hover { background-color: ${fill('subtle')}; }
    .nova-studio entry, .nova-studio spinbutton { background-color: ${fill('control')}; color: ${STUDIO.text}; }
    .nova-studio viewswitcher button:checked, .nova-studio headerbar button:checked {
        background-color: ${fill('hover')}; }
    .nova-studio preferencesgroup > box > box > label.heading { font-size: ${TYPE.body.size}px; letter-spacing: 0.4px; }
    .nova-stage { border-radius: ${RADIUS.tile}px; padding: 20px 20px 16px; background-color: ${STUDIO.desktop};
        box-shadow: inset 0 0 0 1px ${stroke('subtle')}; }
    .nova-stage-title { font-size: ${TYPE.title.size}px; font-weight: ${TYPE.title.weight}; color: ${STUDIO.text}; }
    .nova-stage-caption { color: ${ink('secondary')}; font-size: ${TYPE.label.size}px; }
    .nova-stage-note { color: ${ink('tertiary')}; font-size: ${TYPE.caption.size}px; }
    .nova-chip-dim { color: ${ink('secondary')}; font-size: ${TYPE.caption.size}px; font-weight: 600;
        padding: 4px 10px; border-radius: ${RADIUS.pill}px; background-color: ${fill('control')}; }
    .nova-desktop { border-radius: ${RADIUS.control}px; }
    .nova-desktop-content { padding-bottom: 28px; }
    .nova-sample-modes { margin-top: 2px; }
    .nova-sample-chip { padding: 0 8px; border-radius: ${RADIUS.pill}px; background-color: ${fill('control')};
        color: ${ink('strong')}; font-weight: 600; }
    .nova-sample-dock-wrap image.nova-sample-gear, .nova-sample-dock image { color: ${ink('secondary')}; }
    .nova-sample-dock { background-color: ${fill('rest')}; box-shadow: inset 0 0 0 1px ${stroke('subtle')}; }
    .nova-sample-separator { background-color: ${stroke('rest')}; min-width: 1px; }
    .nova-theme-card { padding: 0; border-radius: ${RADIUS.card}px; background: transparent; box-shadow: none; }
    .nova-theme-card > box { padding: 10px; border-radius: ${RADIUS.card}px; background-color: ${fill('subtle')};
        box-shadow: inset 0 0 0 1px ${stroke('subtle')}; }
    .nova-shape-card:checked > box { box-shadow: inset 0 0 0 2px ${ink('strong')};
        background-color: ${fill('control')}; }
    .nova-shape-card:checked .nova-theme-name { color: ${ink('strong')}; }
    .nova-theme-card:hover > box { background-color: ${fill('control')}; }
    .nova-theme-name { font-weight: 700; font-size: ${TYPE.body.size}px; }
    .nova-theme-check { color: ${INK_ON_LIGHT}; padding: 3px; border-radius: ${RADIUS.pill}px; min-width: 18px; min-height: 18px; }
`;

// Same format as the Shell clock (GnomeDesktop.WallClock follows this key).
function sampleTime() {
    let twelveHour = true;
    const source = Gio.SettingsSchemaSource.get_default();
    if (source?.lookup('org.gnome.desktop.interface', true)?.has_key('clock-format'))
        twelveHour = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).get_string('clock-format') !== '24h';
    const now = new Date();
    const minutes = String(now.getMinutes()).padStart(2, '0');
    return twelveHour ? `${now.getHours() % 12 || 12}:${minutes} ${now.getHours() < 12 ? 'AM' : 'PM'}`
        : `${String(now.getHours()).padStart(2, '0')}:${minutes}`;
}

// Widest preview that fits the default preferences window without scrolling.
const STAGE_WIDTH = 520;
// The Shell pill is limited by the top bar; GNOME's default bar is 32 px with
// a 2 px inset above and below the pill (layoutEngine.panelGeometry).
const PANEL_HEIGHT = 32;

// Modules the Shell dock would list. Media joins only while a player is
// running, which the preferences process cannot know, so it is left out.
const enabledDockModules = settings => MODULES.map(([id]) => id).filter(id => id !== 'media' &&
    readSetting(settings, `${id}-enabled`, id === 'clock') && readSetting(settings, `${id}-expanded`, true));

// Studio preview of the selected silhouette with sample Clock content.
export function createPreview(section, settings, window) {
    window.add_css_class('nova-studio');
    const stage = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 12});
    stage.add_css_class('nova-stage');
    const top = new Gtk.Box({spacing: 10});
    const titles = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, hexpand: true, spacing: 2});
    const title = new Gtk.Label({label: 'Studio preview', xalign: 0});
    title.add_css_class('nova-stage-title');
    const theme = new Gtk.Label({xalign: 0, wrap: true});
    theme.add_css_class('nova-stage-caption');
    titles.append(title);
    titles.append(theme);
    top.append(titles);
    const size = new Gtk.Label({valign: Gtk.Align.CENTER});
    size.add_css_class('nova-chip-dim');
    top.append(size);
    stage.append(top);

    // The desktop, panel bar and Meniscus silhouette are drawn with the same
    // Cairo painter as the Shell; GTK widgets above it carry the text.
    const canvas = new Gtk.DrawingArea({hexpand: true, vexpand: true});
    const overlay = new Gtk.Overlay({child: canvas, overflow: Gtk.Overflow.HIDDEN});
    overlay.add_css_class('nova-desktop');
    const desktop = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, can_target: false});
    desktop.add_css_class('nova-desktop-content');
    overlay.add_overlay(desktop);
    overlay.set_measure_overlay(desktop, true);
    const panel = new Gtk.Box({hexpand: true, valign: Gtk.Align.START});
    panel.add_css_class('nova-sample-panel');
    const compact = new Gtk.Box({halign: Gtk.Align.CENTER, valign: Gtk.Align.START});
    compact.add_css_class('nova-sample-compact');
    const compactContent = new Gtk.Box({hexpand: true, valign: Gtk.Align.CENTER});
    const dot = new Gtk.Box({valign: Gtk.Align.CENTER});
    dot.add_css_class('nova-sample-dot');
    const compactTime = new Gtk.Label({label: sampleTime(), valign: Gtk.Align.CENTER});
    compactTime.add_css_class('nova-sample-compact-time');
    compactContent.append(dot);
    compactContent.append(compactTime);
    compact.append(compactContent);
    desktop.append(panel);
    overlay.add_overlay(compact);

    const expanded = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, halign: Gtk.Align.CENTER});
    expanded.add_css_class('nova-sample-expanded');
    const body = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, vexpand: true, valign: Gtk.Align.CENTER});
    body.add_css_class('nova-sample-body');
    const today = new Date();
    const weekday = new Gtk.Label({label: today.toLocaleDateString(undefined, {weekday: 'long'}).toUpperCase()});
    weekday.add_css_class('nova-sample-weekday');
    const largeClock = new Gtk.Label({label: sampleTime()});
    largeClock.add_css_class('nova-sample-clock');
    const date = new Gtk.Label({label: today.toLocaleDateString(undefined, {month: 'long', day: 'numeric', year: 'numeric'})});
    date.add_css_class('nova-sample-date');
    const meta = new Gtk.Box({halign: Gtk.Align.CENTER});
    meta.add_css_class('nova-sample-meta');
    const start = new Date(today.getFullYear(), 0, 1);
    const dayOfYear = Math.floor((today - start) / 86400000) + 1;
    const week = Math.ceil((dayOfYear + ((start.getDay() + 6) % 7)) / 7);
    for (const [icon_name, text] of [['x-office-calendar-symbolic', `Week ${week}`],
        [null, `Day ${dayOfYear}`], ['preferences-system-time-symbolic', 'Local']]) {
        const chip = new Gtk.Box({valign: Gtk.Align.CENTER});
        chip.add_css_class('nova-sample-chip');
        if (icon_name)
            chip.append(new Gtk.Image({icon_name, pixel_size: ICON.xs}));
        chip.append(new Gtk.Label({label: text}));
        meta.append(chip);
    }
    [weekday, largeClock, date, meta].forEach(widget => body.append(widget));
    expanded.append(body);

    const dockWrap = new Gtk.Box({halign: Gtk.Align.CENTER});
    dockWrap.add_css_class('nova-sample-dock-wrap');
    const dock = new Gtk.Box();
    dock.add_css_class('nova-sample-dock');
    const separator = new Gtk.Box();
    separator.add_css_class('nova-sample-separator');
    const gear = new Gtk.Image({icon_name: 'emblem-system-symbolic', valign: Gtk.Align.CENTER});
    gear.add_css_class('nova-sample-gear');
    dockWrap.append(dock);
    dockWrap.append(separator);
    dockWrap.append(gear);
    expanded.append(dockWrap);
    desktop.append(expanded);
    stage.append(overlay);

    // Compact / Expanded, and a replay of the expand-collapse choreography.
    const modes = new Gtk.Box({spacing: 8, halign: Gtk.Align.CENTER});
    modes.add_css_class('nova-sample-modes');
    const compactMode = new Gtk.ToggleButton({label: 'Compact'});
    const expandedMode = new Gtk.ToggleButton({label: 'Expanded', group: compactMode, active: true});
    const linked = new Gtk.Box();
    linked.add_css_class('linked');
    linked.append(compactMode);
    linked.append(expandedMode);
    const replay = new Gtk.Button({tooltip_text: 'Replay the expansion and collapse with your Motion settings'});
    replay.set_child(new Adw.ButtonContent({label: 'Play motion', icon_name: 'media-playback-start-symbolic'}));
    modes.append(linked);
    modes.append(replay);
    stage.append(modes);

    const note = new Gtk.Label({xalign: 0, wrap: true, label: 'Approximation drawn by the preferences window from ' +
        'your settings with the same silhouette code as the Shell. GNOME Shell renders the final island with its ' +
        'own theme scale, top bar, wallpaper, and fonts.'});
    note.add_css_class('nova-stage-note');
    stage.append(note);

    section.add(new Adw.Bin({child: stage}));
    const provider = new Gtk.CssProvider();
    const display = window.get_display();
    Gtk.StyleContext.add_provider_for_display(display, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
    window.connect('close-request', () => {
        Gtk.StyleContext.remove_provider_for_display(display, provider);
        return false;
    });

    // Meniscus progress: 0 compact, 1 expanded (shared/meniscus.js).
    let tokensNow = null;
    let scaleNow = 1;
    let mode = readIslandShape(settings);
    let progress = 1;
    let collapsing = null;
    let tick = 0;
    const bounds = widget => {
        const [ok, rect] = widget.compute_bounds(canvas);
        return ok ? {x: rect.get_x(), y: rect.get_y(), width: rect.get_width(), height: rect.get_height()} : null;
    };
    canvas.set_draw_func((_area, cr, width, height) => {
        const pill = bounds(compact);
        const bar = bounds(panel);
        const body = bounds(expanded);
        if (!tokensNow || !pill || !bar || !body)
            return;
        // A cool ocean backdrop and GNOME's black top bar.
        const backdrop = new Cairo.LinearGradient(0, 0, 0, height);
        backdrop.addColorStopRGBA(0, 0.36, 0.49, 0.55, 1);
        backdrop.addColorStopRGBA(1, 0.1, 0.16, 0.2, 1);
        cr.setSource(backdrop);
        cr.paint();
        cr.setSourceRGB(0, 0, 0);
        cr.rectangle(0, 0, width, bar.y + bar.height);
        cr.fill();
        const shape = shapeAt({mode, compact: pill, expanded: body,
            radius: tokensNow['border-radius'] * scaleNow, scale: scaleNow}, progress);
        paintShape(cr, shape, meniscusPaint(tokensNow));
        cr.$dispose();
    });
    const refresh = () => {
        const alpha = collapsing ? Math.max(0, 1 - 3 * (1 - progress / collapsing)) : contentAlpha(progress);
        expanded.opacity = alpha;
        compact.opacity = mode === IslandShape.PILL ? 1 : compactContentAlpha(progress);
        canvas.queue_draw();
    };
    const desktopSettings = Gtk.Settings.get_default();
    const accessibilitySchema = Gio.SettingsSchemaSource.get_default()?.lookup('org.gnome.desktop.a11y.interface', true);
    const accessibility = accessibilitySchema?.has_key('reduced-motion')
        ? new Gio.Settings({settings_schema: accessibilitySchema}) : null;
    const reduceMotion = () => readSetting(settings, 'reduce-motion', false) ||
        !desktopSettings.gtk_enable_animations || accessibility?.get_string('reduced-motion') === 'reduce';

    // The preview uses the Shell timings and settles immediately with reduced motion.
    const animateTo = (to, done) => {
        if (tick)
            canvas.remove_tick_callback(tick);
        tick = 0;
        const from = progress;
        const speed = Math.max(1, readSetting(settings, 'animation-speed', 100));
        const total = readSetting(settings, to ? 'expand-duration' : 'collapse-duration', to ? 280 : 180) * 100 / speed;
        const duration = total * Math.abs(to - from);
        collapsing = to < from ? from : null;
        if (reduceMotion() || duration <= 0) {
            progress = to;
            collapsing = null;
            refresh();
            done?.();
            return;
        }
        let start = null;
        tick = canvas.add_tick_callback((_widget, clock) => {
            const now = clock.get_frame_time() / 1000;
            start ??= now;
            const t = Math.min(1, (now - start) / duration);
            progress = from + (to - from) * t;
            if (t >= 1)
                collapsing = null;
            refresh();
            if (t < 1)
                return GLib.SOURCE_CONTINUE;
            tick = 0;
            done?.();
            return GLib.SOURCE_REMOVE;
        });
    };
    const modeTarget = () => expandedMode.active ? 1 : 0;
    let replaySource = 0;
    const stopReplay = () => {
        if (replaySource)
            GLib.Source.remove(replaySource);
        replaySource = 0;
    };
    expandedMode.connect('toggled', () => {
        stopReplay();
        animateTo(modeTarget());
    });
    const settleReducedMotion = () => {
        if (reduceMotion()) {
            stopReplay();
            animateTo(modeTarget());
        }
    };
    watch(settings, window, 'changed::reduce-motion', settleReducedMotion);
    watch(desktopSettings, window, 'notify::gtk-enable-animations', settleReducedMotion);
    if (accessibility)
        watch(accessibility, window, 'changed::reduced-motion', settleReducedMotion);
    const pause = (ms, next) => {
        replaySource = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            replaySource = 0;
            next();
            return GLib.SOURCE_REMOVE;
        });
    };
    replay.connect('clicked', () => {
        stopReplay();
        if (reduceMotion()) {
            animateTo(modeTarget());
            return;
        }
        progress = 0;
        refresh();
        animateTo(1, () => pause(700, () => animateTo(0, () => pause(400, () => animateTo(modeTarget())))));
    });
    window.connect('close-request', () => {
        stopReplay();
        if (tick)
            canvas.remove_tick_callback(tick);
        tick = 0;
        return false;
    });

    let dockKey = '';
    const syncDock = (scale, accent) => {
        const modules = enabledDockModules(settings);
        // Shell shows the dock only when more than one module can expand.
        dockWrap.visible = modules.length > 1;
        const key = modules.join(',');
        if (key !== dockKey) {
            dockKey = key;
            for (let child = dock.get_first_child(); child; child = dock.get_first_child())
                dock.remove(child);
            for (const id of modules) {
                const image = new Gtk.Image({icon_name: MODULE_ICONS[id], tooltip_text: MODULES.find(([key]) => key === id)[1]});
                if (id === 'clock')
                    image.add_css_class('nova-sample-active');
                dock.append(image);
            }
        }
        return `
            .nova-sample-dock-wrap { padding: ${px(4, scale)}px ${px(12, scale)}px ${px(12, scale)}px; }
            .nova-sample-dock { padding: ${px(4, scale)}px; border-radius: ${px(RADIUS.card, scale)}px; }
            .nova-sample-dock image, .nova-sample-gear { -gtk-icon-size: ${px(ICON.md, scale)}px;
                min-width: ${px(34, scale)}px; min-height: ${px(30, scale)}px;
                border-radius: ${px(RADIUS.control, scale)}px; }
            .nova-sample-dock image.nova-sample-active { color: ${accent};
                background-color: ${rgba(accent, ACCENT_TINT.selected * 100)}; }
            .nova-sample-separator { margin: ${px(8, scale)}px ${px(4, scale)}px; }`;
    };

    const update = () => {
        const t = readAppearance(settings);
        const layout = Object.fromEntries(['compact-width', 'compact-height', 'expanded-width', 'expanded-height',
            'top-offset'].map(key => [key, settings.get_int(key)]));
        const width = Math.max(layout['compact-width'], layout['expanded-width']);
        const scale = Math.min(1, STAGE_WIDTH / width);
        const s = value => px(value, scale);
        compactTime.label = largeClock.label = sampleTime();
        const align = readSetting(settings, 'content-alignment', 'center');
        const alignment = {start: Gtk.Align.START, end: Gtk.Align.END, center: Gtk.Align.CENTER}[align];
        compactContent.halign = alignment;
        compactContent.set_spacing(s(t['compact-spacing']));
        body.set_spacing(s(t['expanded-spacing']));
        meta.set_spacing(s(6));
        for (const widget of [weekday, largeClock, date, meta])
            widget.halign = alignment;
        // Name only the theme whose colours are in effect; an older saved
        // theme whose colours differ is reported, never relabelled.
        const active = activeTheme(settings);
        const stored = readSetting(settings, 'theme', 'meniscus');
        theme.label = active === 'custom' && THEMES[stored]?.[1]
            ? `Custom colours · saved theme “${THEMES[stored][0]}” no longer matches its colours`
            : `${THEMES[active]?.[0] ?? 'Custom'} theme · Clock module`;
        size.label = `${layout['expanded-width']} × ${layout['expanded-height']} · ${Math.round(scale * 100)}%`;
        mode = readIslandShape(settings);
        const notch = mode === IslandShape.NOTCH;
        const pillHeight = s(Math.min(layout['compact-height'], PANEL_HEIGHT - 4));
        compact.set_size_request(s(layout['compact-width']), pillHeight);
        compact.margin_top = notch ? 0 : Math.floor((s(PANEL_HEIGHT) - pillHeight) / 2);
        expanded.margin_top = notch ? 0 : s(PILL_CLEARANCE);
        tokensNow = t;
        scaleNow = scale;
        const family = clockFont(settings.get_string('clock-font'));
        for (const label of [compactTime, largeClock]) {
            const attributes = new Pango.AttrList();
            if (family) attributes.insert(Pango.attr_family_new(family));
            label.attributes = attributes;
        }
        const fontFamily = family ? `font-family: "${family}";` : '';
        const swatches = Object.entries(THEMES).map(([key, [, tokens]]) => {
            const value = tokens ?? t;
            return `.nova-swatch-${key} { ${surfaceStyle(value, false, 'gtk')} min-height: 70px; border-radius: ${RADIUS.card}px; }
                .nova-swatch-${key} .nova-swatch-time { color: ${value['text-color']}; font-weight: 300; font-size: ${TYPE.headline.size}px; }
                .nova-swatch-${key} .nova-swatch-dot { background-color: ${value['accent-color']};
                    min-width: 8px; min-height: 8px; border-radius: ${RADIUS.pill}px; }
                .nova-swatch-${key} .nova-swatch-bar { background-color: ${rgba(value['accent-color'], 55)};
                    min-height: 4px; border-radius: ${RADIUS.hairline * 2}px; }`;
        }).join('\n');
        provider.load_from_string(`${STUDIO_CSS}
            .nova-sample-panel { min-height: ${s(PANEL_HEIGHT)}px; }
            .nova-sample-compact { color: ${t['text-color']}; padding: 0 ${s(14)}px; }
            .nova-sample-expanded { color: ${t['text-color']}; }
            .nova-sample-dot { min-width: ${s(7)}px; min-height: ${s(7)}px; border-radius: ${RADIUS.pill}px;
                background-color: ${t['accent-color']}; box-shadow: 0 0 ${s(6)}px ${t['accent-color']}; }
            .nova-sample-compact-time { ${fontFamily} font-size: ${s(t['clock-font-size'])}px; font-weight: 600;
                font-feature-settings: "tnum"; }
            .nova-sample-expanded { min-width: ${s(width)}px; min-height: ${s(150 + CONTENT_TOP)}px; }
            .nova-sample-body { padding: ${s(CONTENT_TOP)}px ${s(28)}px ${s(16)}px; }
            .nova-sample-weekday { color: ${t['accent-color']}; font-size: ${s(11)}px; font-weight: 700;
                letter-spacing: ${s(2)}px; }
            .nova-sample-clock { ${fontFamily} font-weight: 300; letter-spacing: -1px; font-feature-settings: "tnum";
                font-size: ${s(t['clock-font-size'] + 44)}px; }
            .nova-sample-date { color: ${t['secondary-text-color']}; font-size: ${s(15)}px; font-weight: 500; }
            .nova-sample-meta { margin-top: ${s(12)}px; }
            .nova-sample-chip { font-size: ${s(11)}px; min-height: ${s(22)}px; }
            .nova-sample-chip > image { margin-right: ${s(4)}px; }
            ${syncDock(scale, t['accent-color'])}
            .nova-theme-card.selected > box { box-shadow: inset 0 0 0 2px ${t['accent-color']};
                background-color: ${rgba(t['accent-color'], ACCENT_TINT.soft * 100)}; }
            .nova-theme-card:focus-visible > box { box-shadow: inset 0 0 0 2px ${ink('strong')}; }
            .nova-theme-check { background-color: ${t['accent-color']}; color: ${inkOn(t['accent-color'])}; }
            ${swatches}
        `);
    };
    watch(settings, window, 'changed', () => {
        update();
        refresh();
    });
    update();
    refresh();
}

export function createShapePicker(section, settings, window) {
    if (!settings.settings_schema.has_key('island-shape'))
        return;

    const row = new Gtk.Box({spacing: 12, homogeneous: true});
    const buttons = new Map();
    let group = null;
    for (const [mode, name, description] of ISLAND_SHAPES) {
        const preview = new Gtk.DrawingArea({content_height: 48});
        preview.set_draw_func((_area, cr, width) => {
            const panel = 16;
            cr.setSourceRGB(0.16, 0.20, 0.24);
            cr.paint();
            cr.setSourceRGB(0.02, 0.03, 0.04);
            cr.rectangle(0, 0, width, panel);
            cr.fill();
            const notch = mode === IslandShape.NOTCH;
            const compact = {x: (width - 76) / 2, y: notch ? 0 : 1, width: 76, height: notch ? 16 : 14};
            const paint = meniscusPaint(readAppearance(settings), buttons.get(mode).active ? 'focus' : null);
            paintShape(cr, shapeAt({mode, compact, expanded: compact, radius: 16, scale: 0.8}, 0), paint);
            cr.$dispose();
        });
        const content = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 6});
        const header = new Gtk.Box({spacing: 6});
        const label = new Gtk.Label({label: name, xalign: 0, hexpand: true});
        label.add_css_class('nova-theme-name');
        const check = new Gtk.Image({icon_name: 'object-select-symbolic', pixel_size: 14, opacity: 0});
        header.append(label);
        header.append(check);
        const detail = new Gtk.Label({label: description, xalign: 0, wrap: true,
            valign: Gtk.Align.START, vexpand: true});
        detail.add_css_class('nova-stage-caption');
        content.append(preview);
        content.append(header);
        content.append(detail);
        const button = new Gtk.ToggleButton({child: content, group});
        group ??= button;
        button.add_css_class('nova-theme-card');
        button.add_css_class('nova-shape-card');
        button.update_property([Gtk.AccessibleProperty.LABEL, Gtk.AccessibleProperty.DESCRIPTION], [name, description]);
        button.connect('clicked', () => {
            settings.set_string('island-shape', mode);
            button.active = true;
        });
        button.connect('toggled', () => {
            check.opacity = Number(button.active);
            preview.queue_draw();
        });
        watch(settings, window, 'changed', () => preview.queue_draw());
        buttons.set(mode, button);
        row.append(button);
    }
    const sync = () => {
        buttons.get(readIslandShape(settings)).active = true;
    };
    watch(settings, window, 'changed::island-shape', sync);
    sync();
    section.add(new Adw.Bin({child: row}));
}

// Visual theme picker. Selecting a built-in theme writes all of its tokens.
export function createThemeGallery(section, settings, window) {
    const has = key => settings.settings_schema.has_key(key);
    if (!has('theme'))
        return;
    const flow = new Gtk.FlowBox({selection_mode: Gtk.SelectionMode.NONE, homogeneous: true,
        min_children_per_line: 2, max_children_per_line: 3, column_spacing: 12, row_spacing: 12,
        margin_top: 4});
    const cards = new Map();
    for (const [key, [name, tokens]] of Object.entries(THEMES)) {
        const content = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 8});
        const swatch = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 8, valign: Gtk.Align.START});
        swatch.add_css_class(`nova-swatch-${key}`);
        const row = new Gtk.Box({spacing: 8, margin_start: 12, margin_top: 12, margin_end: 12});
        const dot = new Gtk.Box({valign: Gtk.Align.CENTER});
        dot.add_css_class('nova-swatch-dot');
        const time = new Gtk.Label({label: '10:42', xalign: 0});
        time.add_css_class('nova-swatch-time');
        row.append(dot);
        row.append(time);
        const bar = new Gtk.Box({margin_start: 12, margin_end: 40, margin_bottom: 12});
        bar.add_css_class('nova-swatch-bar');
        swatch.append(row);
        swatch.append(bar);
        const footer = new Gtk.Box({spacing: 6});
        const label = new Gtk.Label({label: name, xalign: 0, hexpand: true});
        label.add_css_class('nova-theme-name');
        const check = new Gtk.Image({icon_name: 'object-select-symbolic', pixel_size: 12, valign: Gtk.Align.CENTER});
        check.add_css_class('nova-theme-check');
        footer.append(label);
        footer.append(check);
        content.append(swatch);
        content.append(footer);
        const button = new Gtk.Button({child: content, tooltip_text: tokens ? `Apply ${name}` : 'Your own colors'});
        button.add_css_class('nova-theme-card');
        button.update_property([Gtk.AccessibleProperty.LABEL], [`${name} theme`]);
        button.connect('clicked', () => {
            if (tokens)
                writeSettings(settings, [...Object.entries(tokens), ['theme', key]].filter(([token]) => has(token)));
            else
                settings.set_string('theme', 'custom');
        });
        flow.append(button);
        cards.set(key, {button, check});
    }
    const sync = () => {
        const active = activeTheme(settings);
        for (const [key, {button, check}] of cards) {
            check.visible = key === active;
            if (key === active)
                button.add_css_class('selected');
            else
                button.remove_css_class('selected');
        }
    };
    watch(settings, window, 'changed', sync);
    sync();
    section.add(new Adw.Bin({child: flow}));

    // Editing any token by hand turns the selection into Custom.
    const themeKeys = THEME_TOKENS.filter(has);
    for (const key of themeKeys) {
        watch(settings, window, `changed::${key}`, () => {
            const tokens = THEMES[settings.get_string('theme')]?.[1];
            if (tokens && themeKeys.some(token => settings.get_value(token).deepUnpack() !== tokens[token]))
                settings.set_string('theme', 'custom');
        });
    }
}
