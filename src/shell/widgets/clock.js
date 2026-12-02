import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GnomeDesktop from 'gi://GnomeDesktop?version=4.0';
import St from 'gi://St';

import {clockFont} from '../../shared/clockFonts.js';
import {TIMING} from '../../shared/meniscus.js';
import {motionEnabled} from '../animationEngine.js';

import {box, chip, label, setChip} from '../ui/kit.js';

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
    compact.add_child(dot);
    compact.add_child(time);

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
    [week, day, zone].forEach(actor => meta.add_child(actor));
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

    return {
        compact,
        expanded: new St.Button({child: expanded, button_mask: St.ButtonMask.PRIMARY, reactive: true}),
        clickPreview: true,
        fit: {minHeight: 150, maxHeight: 320},
        applyTheme(tokens, alignment) {
            compact.x_align = alignment;
            compact.style = `spacing: ${tokens['compact-spacing']}px;`;
            expanded.style = `spacing: ${tokens['expanded-spacing']}px;`;
            for (const actor of [weekday, largeTime, date, meta])
                actor.x_align = alignment;
            dot.style = `background-color: ${tokens['accent-color']}; box-shadow: 0 0 6px ${tokens['accent-color']};`;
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
        describe: isExpanded => isExpanded ? `${largeText}, ${weekday.text}, ${date.text}` : time.text,
    };
}
