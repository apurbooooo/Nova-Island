// Battery model, colour scale and ring geometry, without a Shell: gjs -m tests/battery.js
// With NOVA_TEST_SCREENSHOTS=<dir>, also writes battery-<state>-<percent>.png glyphs.
import Cairo from 'cairo';
import GLib from 'gi://GLib';
import GdkPixbuf from 'gi://GdkPixbuf';

import {BatteryKind, accessibleLabel, batteryChannels, batteryStatus, chargeTransition, formatDuration,
    headline, isPlugged, levelText, paintRing, toHex} from '../src/shared/battery.js';

const assert = (ok, message) => {
    if (!ok)
        throw new Error(message);
};
const device = (State, Percentage, extra = {}) => ({IsPresent: true, Type: 2, State, Percentage, TimeToFull: 0, ...extra});

// States, separately.
assert(batteryStatus(device(1, 78)).kind === BatteryKind.CHARGING, 'charging');
assert(batteryStatus(device(2, 78)).kind === BatteryKind.DISCHARGING, 'discharging');
assert(batteryStatus(device(4, 100)).kind === BatteryKind.FULL, 'fully charged');
assert(batteryStatus(device(5, 80)).kind === BatteryKind.PENDING, 'pending charge');
assert(batteryStatus(device(6, 80)).kind === BatteryKind.DISCHARGING, 'pending discharge');
assert(batteryStatus(device(3, 0)).kind === BatteryKind.DISCHARGING, 'empty');
assert(batteryStatus(device(0, 50)).kind === BatteryKind.UNKNOWN, 'unknown');
assert(!isPlugged(batteryStatus(device(0, 50))), 'unknown is not shown as charging');
assert(batteryStatus({...device(2, 50), IsPresent: false}) === null, 'no battery present');
assert(batteryStatus({...device(2, 50), Type: 0}) === null, 'no battery type');
assert(batteryStatus(null) === null && batteryStatus({}) === null, 'service gone');
assert(batteryStatus(device(2, Number.NaN)) === null, 'unreadable percentage');
assert(batteryStatus(device(2, 78.6)).percentage === 79, 'percentage rounds');
assert(batteryStatus(device(1, 50, {TimeToFull: 4800})).timeToFull === 4800, 'time to full while charging');
assert(batteryStatus(device(2, 50, {TimeToFull: 4800})).timeToFull === 0, 'no estimate while discharging');
assert(batteryStatus(device(1, 50, {TimeToFull: 0})).timeToFull === 0, 'no invented estimate');
assert(batteryStatus(device(1, 50, {TimeToFull: 9 * 86400})).timeToFull === 0, 'calibration estimates rejected');
print('PASS states: charging, discharging, full, pending, unknown, empty, no battery, service gone');

// Transitions: only a real plug-in announces.
const at = (State, p = 50) => batteryStatus(device(State, p));
assert(chargeTransition(at(2), at(1)) === 'connect', 'plug in');
assert(chargeTransition(at(2), at(4, 100)) === 'connect', 'plug in when full');
assert(chargeTransition(at(2), at(5)) === 'connect', 'plug in, pending charge');
assert(chargeTransition(null, at(1)) === 'none', 'startup while charging does not replay');
assert(chargeTransition(at(0), at(1)) === 'none', 'unknown (resume) does not replay');
assert(chargeTransition(at(1, 50), at(1, 51)) === 'none', 'percentage change does not replay');
assert(chargeTransition(at(1, 99), at(4, 100)) === 'none', 'reaching 100% does not replay');
assert(chargeTransition(at(1), at(2)) === 'disconnect', 'unplug');
assert(chargeTransition(at(4, 100), at(2, 100)) === 'disconnect', 'unplug when full');
assert(chargeTransition(at(1), null) === 'none' && chargeTransition(null, at(2)) === 'none', 'service loss');
// Rapid plug/unplug: every edge is reported once, none twice.
const sequence = [2, 1, 2, 1, 1, 2, 2].map(state => at(state));
const edges = sequence.slice(1).map((next, index) => chargeTransition(sequence[index], next));
assert(edges.join() === 'connect,disconnect,connect,none,disconnect,none', `rapid changes: ${edges}`);
print('PASS transitions: plug, unplug, startup, resume, 100%, rapid changes');

// Continuous colour scale.
const hex = p => toHex(batteryChannels(p));
assert(hex(5) === '#ef4444' && hex(10) === '#ef4444', `red at 5/10%: ${hex(5)}`);
assert(hex(30) === '#f97316' && hex(50) === '#f59e0b' && hex(70) === '#a3cf32', 'band centres');
assert(hex(90) === '#22b56a' && hex(100) === '#22b56a', 'green at 90/100%');
for (let p = 1; p <= 100; p++) {
    const step = batteryChannels(p).map((c, i) => Math.abs(c - batteryChannels(p - 1)[i]));
    assert(Math.max(...step) < 0.06, `colour jumps at ${p}%`);
}
print('PASS colour: red → orange → amber → lime → green, continuous');

assert(formatDuration(45 * 60) === '45 min' && formatDuration(80 * 60) === '1 h 20 min' &&
    formatDuration(7200) === '2 h' && formatDuration(10) === '1 min', 'durations');
assert(accessibleLabel(at(1, 78)) === 'Battery 78 percent, charging', accessibleLabel(at(1, 78)));
assert(accessibleLabel(at(2, 78)) === 'Battery 78 percent, discharging', accessibleLabel(at(2, 78)));
assert(accessibleLabel(at(4, 100)) === 'Battery fully charged', 'full label');
assert(accessibleLabel(at(5, 80)) === 'Battery 80 percent, plugged in', 'pending label');
assert(accessibleLabel(at(0, 80)) === 'Battery 80 percent', 'unknown label');
assert(accessibleLabel(null) === '', 'no battery label');
assert(headline(at(1)) === 'Charging' && headline(at(5)) === 'Charging' && headline(at(4, 100)) === 'Charged' && headline(at(2)) === '', 'headlines');
assert(levelText(at(1, 78)) === '78%' && levelText(at(2, 100)) === '100%', 'level text');
assert(levelText(at(4, 100)) === 'Charged' && levelText(at(1, 100)) === 'Charged', 'plugged at 100% reads Charged');
print('PASS text: durations, headlines, level text and accessible labels');

// Ring geometry: the arc covers exactly the percentage, clockwise from 12 o'clock.
const pearl = [0.925, 0.965, 0.965];
const SIZE = 96;
const render = (percentage, options = {}) => {
    const surface = new Cairo.ImageSurface(Cairo.Format.ARGB32, SIZE, SIZE);
    const cr = new Cairo.Context(surface);
    paintRing(cr, SIZE, {percentage, pearl, glow: 0, boltIn: 0, ...options});
    cr.$dispose();
    const [file, path] = GLib.file_open_tmp('nova-ring-XXXXXX.png');
    GLib.close(file);
    surface.writeToPNG(path);
    const pixbuf = GdkPixbuf.Pixbuf.new_from_file(path);
    GLib.unlink(path);
    return pixbuf;
};
// Pixel alpha and red/green at an angle on the ring (0 = 12 o'clock, clockwise).
const sample = (surface, turn) => {
    const width = SIZE * 0.125;
    const r = SIZE / 2 - width / 2 - SIZE * 0.06;
    const angle = -Math.PI / 2 + 2 * Math.PI * turn;
    const x = Math.round(SIZE / 2 + r * Math.cos(angle));
    const y = Math.round(SIZE / 2 + r * Math.sin(angle));
    const data = surface.get_pixels();
    return data[y * surface.get_rowstride() + x * surface.get_n_channels() + 3];
};
const filled = alpha => alpha > 200;
let checked = false;
for (const p of [5, 15, 25, 30, 50, 70, 75, 85, 100]) {
    const surface = render(p);
    const probe = sample(surface, 0.5 * p / 100);
    checked = true;
    assert(filled(probe), `${p}%: arc must cover half its own span`);
    if (p < 95)
        assert(!filled(sample(surface, Math.min(0.995, p / 100 + 0.08))), `${p}%: arc must stop at ${p}%`);
    else
        assert(filled(sample(surface, 0.97)), '100% must close the ring');
}
assert(checked, 'ring probes ran');
assert(filled(sample(render(50, {reveal: 1}), 0.4)) && !filled(sample(render(50, {reveal: 0.5}), 0.4)),
    'reveal draws the arc progressively');
// The track stays faint where the arc has not reached; the bolt stays opaque at 5%.
assert(sample(render(25), 0.6) < 80, 'unfilled track must stay faint');
const bolt = render(5, {boltIn: 1});
assert(bolt.get_pixels()[(SIZE / 2) * bolt.get_rowstride() + (SIZE / 2) * bolt.get_n_channels() + 3] > 200,
    'bolt must be visible at 5%');
const pearlRing = render(50, {color: pearl, boltIn: 0});
const px = (pb, turn) => {
    const width = SIZE * 0.125;
    const r = SIZE / 2 - width / 2 - SIZE * 0.06;
    const angle = -Math.PI / 2 + 2 * Math.PI * turn;
    const o = Math.round(SIZE / 2 + r * Math.sin(angle)) * pb.get_rowstride() +
        Math.round(SIZE / 2 + r * Math.cos(angle)) * pb.get_n_channels();
    return [...pb.get_pixels().slice(o, o + 3)];
};
const [pr, pg, pbl] = px(pearlRing, 0.25);
assert(pr > 200 && pg > 200 && pbl > 200 && sample(pearlRing, 0.25) > 200, `unplugged ring must be pearl: ${pr},${pg},${pbl}`);
print('PASS ring: 5–100% arcs cover the reading clockwise, 100% closes, reveal is progressive, bolt visible');

const directory = GLib.getenv('NOVA_TEST_SCREENSHOTS');
if (directory) {
    const states = [['charging', 1], ['discharging', 2], ['full', 4], ['pending', 5]];
    for (const [name, state] of states) {
        for (const p of state === 4 ? [100] : [5, 15, 30, 50, 70, 85, 100]) {
            const surface = new Cairo.ImageSurface(Cairo.Format.ARGB32, 80, 80);
            const cr = new Cairo.Context(surface);
            cr.setSourceRGB(0.03, 0.09, 0.12);
            cr.paint();
            cr.translate(8, 8);
            paintRing(cr, 64, {percentage: p, pearl, hollow: state === 5,
                ...(state === 2 ? {color: pearl, boltIn: 0, glow: 0} : {})});
            cr.$dispose();
            surface.writeToPNG(`${directory}/battery-${name}-${p}.png`);
        }
    }
    print(`PASS glyph captures written to ${directory}`);
}
