import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GnomeDesktop from 'gi://GnomeDesktop?version=4.0';
import St from 'gi://St';

import {BatteryKind, CHARGE_TIMING, accessibleLabel, batteryChannels, chargeTransition, formatDuration,
    headline, isPlugged, levelText, paintRing, toHex} from '../../shared/battery.js';
import {clockFont} from '../../shared/clockFonts.js';
import {TIMING, hexToChannels, mixChannels} from '../../shared/meniscus.js';
import {motionEnabled} from '../animationEngine.js';
import {watchBattery} from '../upower.js';

import {box, chip, label, rgbaCss, setChip} from '../ui/kit.js';

const easeOutCubic = t => 1 - (1 - t) ** 3;
const clamp01 = t => Math.max(0, Math.min(1, t));
// Spring-like settle with a slight overshoot (Penner's back curve).
const easeInOutCubic = t => t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
const easeOutBack = t => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2;

export function createClockWidget(lifecycle, onChanged, settings) {
    const compact = new St.BoxLayout({
        style_class: 'nova-island-compact',
        x_align: Clutter.ActorAlign.CENTER,
        y_align: Clutter.ActorAlign.CENTER,
    });
    const dot = new St.Widget({
        style_class: 'nova-island-dot',
        y_align: Clutter.ActorAlign.CENTER,
    });
    const time = new St.Label({
        name: 'nova-clock-compact-time',
        style_class: 'nova-island-time',
        y_align: Clutter.ActorAlign.CENTER,
    });
    // The battery takes the dot's place: a ring at the leading edge with the
    // level beside it, the time at the trailing edge. The dot returns when
    // there is no battery or the indicator is switched off.
    const battery = box({style_class: 'nova-battery', y_align: Clutter.ActorAlign.CENTER, visible: false});
    const glyphHolder = new St.Widget({layout_manager: new Clutter.BinLayout(), y_align: Clutter.ActorAlign.CENTER});
    const pulse = new St.Widget({style_class: 'nova-battery-pulse', opacity: 0,
        x_align: Clutter.ActorAlign.FILL, y_align: Clutter.ActorAlign.FILL});
    const glyph = new St.DrawingArea({name: 'nova-battery-glyph'});
    glyphHolder.add_child(pulse);
    glyphHolder.add_child(glyph);
    const percent = new St.Label({name: 'nova-battery-percent', style_class: 'nova-battery-percent',
        y_align: Clutter.ActorAlign.CENTER});
    // Announcement pair: the headline takes the level's place, the counted-up
    // level takes the time's place.
    const announcement = new St.Label({name: 'nova-battery-headline', style_class: 'nova-battery-headline',
        y_align: Clutter.ActorAlign.CENTER, visible: false});
    [glyphHolder, percent, announcement].forEach(actor => battery.add_child(actor));
    const spacer = new St.Widget({x_expand: true, visible: false});
    const level = new St.Label({name: 'nova-battery-level', style_class: 'nova-battery-level',
        y_align: Clutter.ActorAlign.CENTER, visible: false});
    // The time stays the last child.
    [dot, battery, spacer, level, time].forEach(actor => compact.add_child(actor));

    const expanded = new St.BoxLayout({
        style_class: 'nova-island-preview',
        orientation: Clutter.Orientation.VERTICAL,
        x_align: Clutter.ActorAlign.FILL,
        y_align: Clutter.ActorAlign.CENTER,
    });
    const weekday = label('', 'nova-clock-weekday', {x_align: Clutter.ActorAlign.CENTER, ellipsize: false});
    // One cell per character: only a cell whose character changes rolls.
    const largeTime = box({name: 'nova-clock-digits', style_class: 'nova-clock-digits',
        x_align: Clutter.ActorAlign.CENTER, clip_to_allocation: true});
    const suffix = new St.Label({style_class: 'nova-island-preview-time nova-clock-suffix',
        y_align: Clutter.ActorAlign.END});
    largeTime.add_child(suffix);
    const cells = [];
    let cellStyle = '';
    let largeText = '';
    const setLargeTime = (digits, ampm) => {
        largeText = ampm ? `${digits} ${ampm}` : digits;
        const chars = [...digits];
        while (cells.length < chars.length) {
            // The first cell keeps the historical name tests and tools look up.
            const cell = new St.Label({name: cells.length ? null : 'nova-clock-large-time',
                style_class: 'nova-island-preview-time', style: cellStyle, y_align: Clutter.ActorAlign.CENTER});
            largeTime.insert_child_at_index(cell, cells.length);
            cells.push(cell);
        }
        while (cells.length > chars.length)
            cells.pop().destroy();
        const roll = largeTime.mapped && motionEnabled(settings);
        chars.forEach((char, index) => {
            const cell = cells[index];
            if (cell.text === char)
                return;
            const previous = cell.text;
            cell.text = char;
            cell.remove_all_transitions();
            if (!roll || !previous) {
                cell.translation_y = 0;
                cell.opacity = 255;
                return;
            }
            // The new digit rises into its slot from below; the box clips it.
            cell.translation_y = Math.max(1, cell.height) * 0.6;
            cell.opacity = 0;
            cell.ease({translation_y: 0, opacity: 255, duration: TIMING.digit,
                mode: Clutter.AnimationMode.EASE_OUT_CUBIC});
        });
        suffix.text = ampm ? ` ${ampm}` : '';
        suffix.visible = Boolean(ampm);
    };
    const date = new St.Label({
        style_class: 'nova-island-preview-date',
        x_align: Clutter.ActorAlign.CENTER,
    });
    const meta = box({style_class: 'nova-clock-meta', x_align: Clutter.ActorAlign.CENTER});
    const week = chip('', {iconName: 'x-office-calendar-symbolic'});
    const day = chip('');
    const zone = chip('', {iconName: 'preferences-system-time-symbolic'});
    const power = chip('', {name: 'nova-clock-battery'});
    [week, day, zone, power].forEach(actor => meta.add_child(actor));
    [weekday, largeTime, date, meta].forEach(actor => expanded.add_child(actor));

    const wallClock = new GnomeDesktop.WallClock({time_only: true});
    const refresh = () => {
        // WallClock tracks timezone changes; new_now_local() can keep a cached zone.
        const now = GLib.DateTime.new_now(wallClock.timezone ?? GLib.TimeZone.new_local());
        time.text = wallClock.clock;
        // A 12-hour suffix is set smaller so the digits carry the hierarchy.
        const [, digits, ampm] = /^(.*?\d)\s*(\D*)$/u.exec(time.text) ?? [null, time.text, ''];
        setLargeTime(digits, ampm.trim());
        weekday.text = now.format('%A').toLocaleUpperCase();
        date.text = now.format('%B %-d, %Y');
        const year = now.get_year();
        const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
        setChip(week, `Week ${now.get_week_of_year()}`, 'neutral');
        setChip(day, `Day ${now.get_day_of_year()} of ${leap ? 366 : 365}`, 'neutral');
        const abbreviation = now.format('%Z');
        const offset = /^[A-Za-z]{2,5}$/.test(abbreviation) ? abbreviation : `UTC${now.format('%:::z')}`;
        // Region/City identifiers name the place; paths, Etc/ and UTC stay as the offset.
        const id = now.get_timezone().get_identifier();
        const city = /^[A-Z][A-Za-z]+\/[A-Za-z_/-]+$/.test(id) && !id.startsWith('Etc/')
            ? id.split('/').pop().replaceAll('_', ' ') : '';
        setChip(zone, city ? `${city} · ${offset}` : offset, 'neutral');
    };
    refresh();
    lifecycle.connect(wallClock, 'notify::clock', () => {
        refresh();
        onChanged();
    });
    // Hidden views can sit across minute, date or resume boundaries while another
    // module is selected; re-read the wall clock the moment either view returns.
    for (const actor of [compact, expanded]) {
        lifecycle.connect(actor, 'notify::mapped', () => {
            if (actor.mapped)
                refresh();
        });
    }

    // ---- Battery ----------------------------------------------------------
    // tint: 0 pearl ring (unplugged) → 1 level colour (charging).
    const REST = {reveal: 1, boltIn: 1, sweep: null, glow: 0.35, tint: 1};
    const paint = {...REST};
    const timelines = new Map();
    const shifted = [percent, announcement, level, time];
    let pearl = hexToChannels('#ecf6f6');
    let alignment = Clutter.ActorAlign.CENTER;
    let compactStyle = '';
    let glyphHeight = 16;
    let status = null;
    let shown = false;
    let drawn = 0;     // the percentage the ring draws (eased toward the reading)
    let boost = 0;     // extra compact width while the charging announcement shows
    let holdSource = 0;

    const ms = value => Math.round(value * 100 / settings.motion.speed);
    const enabled = () => settings.get('battery-indicator', true);
    const showLevel = () => settings.get('battery-percentage', true);
    const animated = () => compact.mapped && motionEnabled(settings) && settings.get('battery-animation', true);
    const stop = name => {
        timelines.get(name)?.timeline.stop();
        timelines.delete(name);
    };
    // Frame-driven value tweens; stopping one leaves values where they are.
    const tween = (name, duration, frame, done) => {
        stop(name);
        const finish = () => {
            timelines.delete(name);
            frame(1);
            done?.();
        };
        if (duration <= 0 || !compact.mapped) {
            finish();
            return;
        }
        const timeline = new Clutter.Timeline({actor: compact, duration});
        timeline.connect('new-frame', () => frame(timeline.get_progress()));
        timeline.connect('completed', finish);
        timelines.set(name, {timeline, finish});
        timeline.start();
    };
    // Hidden or reparented (Pill ↔ Notch) mid-motion: land on the end state.
    lifecycle.connect(compact, 'notify::mapped', () => {
        if (compact.mapped)
            return;
        for (const {timeline, finish} of [...timelines.values()]) {
            timeline.stop();
            finish();
        }
    });
    lifecycle.add(() => {
        for (const name of [...timelines.keys()])
            stop(name);
        if (holdSource)
            GLib.Source.remove(holdSource);
        holdSource = 0;
    });

    glyph.set_pivot_point(0.5, 0.5);
    glyphHolder.set_pivot_point(0.5, 0.5);
    pulse.set_pivot_point(0.5, 0.5);
    glyph.connect('repaint', area => {
        const cr = area.get_context();
        const [width, height] = area.get_surface_size();
        try {
            if (shown) {
                paintRing(cr, Math.min(width, height), {percentage: drawn, pearl, ...paint,
                    color: mixChannels(pearl, batteryChannels(drawn), paint.tint), glow: paint.glow * paint.tint,
                    hollow: status?.kind === BatteryKind.PENDING});
            }
        } finally {
            cr.$dispose();
        }
    });

    const sizeGlyph = () => {
        glyph.style = `width: ${glyphHeight}px; height: ${glyphHeight}px;`;
        pulse.style = `border-radius: 999px; border: 1.5px solid ${status ? toHex(batteryChannels(status.percentage)) : 'transparent'};`;
        glyph.queue_repaint();
    };

    // Applies the current reading. Colour and bolt follow the plug state
    // unless a transition is drawing them.
    const render = () => {
        const visible = enabled() && Boolean(status);
        battery.visible = visible;
        spacer.visible = visible;
        dot.visible = !visible;
        power.visible = visible;
        // Ring and time sit at the two ends; the ring's inset matches the pill's vertical margin.
        compact.x_align = visible ? Clutter.ActorAlign.FILL : alignment;
        compact.x_expand = visible;
        // The Notch body sits inside its shoulder flare, so it needs a wider inset.
        const inset = settings.islandShape === 'notch' ? 18 : 7;
        compact.style = visible ? `${compactStyle} padding: 1px ${inset}px;` : compactStyle;
        if (!visible) {
            shown = false;
            return;
        }
        if (!shown) {
            shown = true;
            drawn = status.percentage;
            sizeGlyph();
        }
        if (!timelines.has('reveal') && !timelines.has('tint')) {
            paint.tint = isPlugged(status) ? 1 : 0;
            paint.boltIn = paint.tint;
        }
        percent.text = levelText(status);
        percent.visible = showLevel() && !announcement.visible;
        const state = headline(status);
        setChip(power, state ? `${status.percentage}% · ${state}` : `Battery ${status.percentage}%`, 'neutral');
        glyph.queue_repaint();
    };

    // Whole logical pixels: a fractional pill width blurs its edge and re-centres by rounding.
    const setBoost = value => {
        const next = Math.round(value);
        if (next === boost)
            return;
        boost = next;
        onChanged('layout');
    };

    const resetAnnouncement = () => {
        stop('announce');
        if (holdSource)
            GLib.Source.remove(holdSource);
        holdSource = 0;
        for (const actor of shifted) {
            actor.opacity = 255;
            actor.set_translation(0, 0, 0);
        }
        announcement.visible = false;
        level.visible = false;
        time.visible = true;
        glyphHolder.set_scale(1, 1);
        if (boost)
            setBoost(0);
        render();
    };

    // Swaps the readings (level, time) for the announcement (headline, counted
    // level) or back. `out` fades and drifts the outgoing pair, then `enter`
    // brings the incoming pair in, each drifting a few pixels.
    const trade = (out, enter, showing) => {
        const [outLeft, outRight, inLeft, inRight] = showing
            ? [percent, time, announcement, level] : [announcement, level, percent, time];
        outLeft.opacity = outRight.opacity = Math.round(255 * (1 - out));
        outLeft.translation_x = -6 * out;
        outRight.translation_y = (showing ? 5 : -5) * out;
        if (out < 1)
            return;
        outLeft.visible = outRight.visible = false;
        inLeft.visible = inLeft === percent ? showLevel() : true;
        inRight.visible = true;
        inLeft.opacity = inRight.opacity = Math.round(255 * enter);
        inLeft.translation_x = 10 * (1 - enter);
        inRight.translation_y = (showing ? -5 : 5) * (1 - enter);
    };

    // The island draws back to the readings as its width returns.
    const collapse = () => {
        if (holdSource)
            GLib.Source.remove(holdSource);
        holdSource = 0;
        if (!announcement.visible && !level.visible && !boost) {
            resetAnnouncement();
            return;
        }
        const from = boost;
        const scale = glyphHolder.scale_x;
        tween('announce', animated() ? ms(CHARGE_TIMING.collapse) : 0, t => {
            const k = easeInOutCubic(t);
            trade(clamp01(t / 0.45), easeOutCubic(clamp01((t - 0.45) / 0.55)), false);
            glyphHolder.set_scale(scale + (1 - scale) * k, scale + (1 - scale) * k);
            setBoost(from * (1 - k));
        }, resetAnnouncement);
    };

    // Stage B. Called by the controller once the compact slot shows the clock.
    // Returns how long the slot is needed, or 0 when nothing is announced.
    const announce = () => {
        if (!status || !enabled() || !animated())
            return 0;
        resetAnnouncement();
        const label = headline(status) || 'Charging';
        announcement.text = settings.get('battery-time-to-full', true) && status.timeToFull
            ? `${label} · ${formatDuration(status.timeToFull)}` : label;
        level.text = `${status.percentage}%`;
        level.style = `${time.style ?? ''} color: ${toHex(batteryChannels(status.percentage))};`;
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const width = actor => actor.get_preferred_width(-1)[1];
        const grow = width(announcement) - (percent.visible ? width(percent) : 0) + width(level) - width(time);
        // Logical pixels: layout multiplies by the scale factor. The panel caps it.
        const target = Math.max(40, grow / scale + 28);
        // The readings leave first, then the island widens; the new labels
        // arrive while the growth slows, so nothing outruns the glass edge.
        const {response, expand} = CHARGE_TIMING;
        const total = response + expand;
        tween('announce', ms(total), t => {
            const e = t * total;
            const grow = clamp01((e - response) / expand);
            trade(clamp01(e / response), easeOutCubic(clamp01((grow - 0.35) / 0.65)), true);
            const pop = 1 + 0.16 * easeOutBack(t);
            glyphHolder.set_scale(pop, pop);
            setBoost(target * easeInOutCubic(grow));
        }, () => {
            holdSource = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms(CHARGE_TIMING.hold), () => {
                holdSource = 0;
                collapse();
                return GLib.SOURCE_REMOVE;
            });
        });
        return ms(CHARGE_TIMING.response + CHARGE_TIMING.expand + CHARGE_TIMING.hold + CHARGE_TIMING.collapse) + 60;
    };

    // Stages A + C: pulse; pearl gives way to the level colour while the arc
    // draws clockwise and the level counts up; the bolt springs in; one light pass.
    const reveal = () => {
        stop('tint');
        stop('level');
        render();
        drawn = status.percentage;
        if (!animated()) {
            Object.assign(paint, REST);
            glyph.queue_repaint();
            return;
        }
        pulse.remove_all_transitions();
        pulse.set_scale(1, 1);
        pulse.opacity = 210;
        pulse.ease({scale_x: 2.4, scale_y: 2.4, opacity: 0, duration: ms(700),
            mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        const sweep = status.kind === BatteryKind.CHARGING;
        const {ring, boltDelay, bolt} = CHARGE_TIMING;
        const total = ring + (sweep ? CHARGE_TIMING.sweep : 0);
        tween('reveal', ms(total), t => {
            const e = t * total;
            paint.reveal = easeOutCubic(clamp01(e / ring));
            paint.tint = easeOutCubic(clamp01(e / (ring * 0.6)));
            paint.boltIn = e < boltDelay ? 0 : easeOutBack(clamp01((e - boltDelay) / bolt));
            paint.sweep = sweep && e > ring && t < 1 ? (e - ring) / CHARGE_TIMING.sweep : null;
            paint.glow = REST.glow + 0.45 * Math.sin(Math.PI * t);
            if (level.visible)
                level.text = `${Math.round(status.percentage * paint.reveal)}%`;
            glyph.queue_repaint();
        });
    };

    // Unplugged: the colour drains back to pearl and the bolt fades, with a small dip.
    const drain = () => {
        stop('reveal');
        const from = {tint: paint.tint, bolt: Math.min(1, paint.boltIn)};
        Object.assign(paint, {reveal: 1, sweep: null, glow: REST.glow});
        tween('tint', animated() ? ms(CHARGE_TIMING.tint) : 0, t => {
            const k = easeOutCubic(t);
            paint.tint = from.tint * (1 - k);
            paint.boltIn = from.bolt * (1 - k);
            const dip = 1 - 0.1 * Math.sin(Math.PI * t);
            glyph.set_scale(dip, dip);
            glyph.queue_repaint();
        });
    };

    const onStatus = next => {
        const change = chargeTransition(status, next);
        const from = drawn;
        const was = shown;
        status = next;
        if (!next || !enabled()) {
            resetAnnouncement();
            onChanged('discharging');
        } else if (change === 'connect') {
            // The controller may lend the clock the compact slot and call announce().
            onChanged('charging');
            reveal();
        } else if (change === 'disconnect') {
            collapse();
            onChanged('discharging');
            drain();
            render();
        } else {
            render();
            const to = next.percentage;
            if (was && from !== to && animated())
                tween('level', ms(420), t => {
                    drawn = from + (to - from) * easeOutCubic(t);
                    glyph.queue_repaint();
                });
            else
                drawn = to;
        }
        onChanged();
    };
    watchBattery(lifecycle, onStatus);

    return {
        compact,
        expanded: new St.Button({child: expanded, button_mask: St.ButtonMask.PRIMARY, reactive: true}),
        clickPreview: true,
        announce,
        get compactBoost() {
            return boost;
        },
        fit: {minHeight: 150, maxHeight: 320},
        applyTheme(tokens, contentAlignment) {
            alignment = contentAlignment;
            compact.x_align = alignment;
            compactStyle = `spacing: ${tokens['compact-spacing']}px;`;
            compact.style = compactStyle;
            expanded.style = `spacing: ${tokens['expanded-spacing']}px;`;
            for (const actor of [weekday, largeTime, date, meta])
                actor.x_align = contentAlignment;
            dot.style = `background-color: ${tokens['accent-color']}; box-shadow: 0 0 6px ${tokens['accent-color']};`;
            pearl = hexToChannels(tokens['text-color']);
            const size = tokens['clock-font-size'];
            glyphHeight = Math.round(size + 2);
            percent.style = `color: ${rgbaCss(tokens['text-color'], 0.82)}; font-size: ${Math.max(10, size - 2)}px;`;
            announcement.style = `color: ${tokens['text-color']}; font-size: ${Math.max(10, size - 1)}px;`;
            if (!enabled() && (boost || announcement.visible))
                resetAnnouncement();
            render();
            if (shown)
                sizeGlyph();
            const family = clockFont(settings.get('clock-font', ''));
            const fontFamily = family ? ` font-family: "${family}";` : '';
            // Both actual time labels share the selection; size and weight
            // continue to come from their existing tokens and style classes.
            time.style = `font-size: ${tokens['clock-font-size']}px;${fontFamily}`;
            weekday.style = `color: ${tokens['accent-color']};`;
            cellStyle = `font-size: ${tokens['clock-font-size'] + 44}px;${fontFamily}`;
            cells.forEach(cell => (cell.style = cellStyle));
            suffix.style = `font-size: ${Math.round((tokens['clock-font-size'] + 44) * 0.42)}px; font-weight: 500;` +
                ` padding-bottom: 10px;${fontFamily}`;
            date.style = `color: ${tokens['secondary-text-color']};`;
        },
        describe: isExpanded => {
            const spoken = enabled() ? accessibleLabel(status) : '';
            const text = isExpanded ? `${largeText}, ${weekday.text}, ${date.text}` : time.text;
            return spoken ? `${text}, ${spoken}` : text;
        },
    };
}
