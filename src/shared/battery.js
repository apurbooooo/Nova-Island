// Battery state and drawing shared by the Shell indicator and its tests.
// Values come from UPower's aggregate DisplayDevice; nothing here invents them.
import {hexToChannels, mixChannels} from './meniscus.js';

// org.freedesktop.UPower.Device: State and Type enumerations.
const State = Object.freeze({UNKNOWN: 0, CHARGING: 1, DISCHARGING: 2, EMPTY: 3,
    FULLY_CHARGED: 4, PENDING_CHARGE: 5, PENDING_DISCHARGE: 6});
const TYPE_BATTERY = 2;
const MAX_ESTIMATE = 24 * 3600;  // UPower reports bogus multi-day estimates while it calibrates.

export const BatteryKind = Object.freeze({
    CHARGING: 'charging', FULL: 'full', PENDING: 'pending', DISCHARGING: 'discharging', UNKNOWN: 'unknown',
});

const PLUGGED = new Set([BatteryKind.CHARGING, BatteryKind.FULL, BatteryKind.PENDING]);

// Choreography of the plug-in announcement, in milliseconds at 100% speed.
export const CHARGE_TIMING = Object.freeze({
    response: 120,  // pulse, edge glint and the ring's pop begin
    expand: 300,    // the island widens; headline and level trade places with the readings
    ring: 640,      // the arc draws clockwise while the level counts up
    boltDelay: 140,
    bolt: 280,      // the bolt springs in with a slight overshoot
    sweep: 720,     // one light pass around the ring, after the arc lands
    hold: 2200,     // the announcement stays readable
    collapse: 240,
    tint: 380,      // unplug: colour drains to pearl and the bolt fades
});

// Raw DisplayDevice properties ({IsPresent, Type, State, Percentage, TimeToFull})
// to a status, or null when the device has no battery.
export function batteryStatus(props) {
    if (!props?.IsPresent || props.Type !== TYPE_BATTERY || !Number.isFinite(props.Percentage))
        return null;
    const percentage = Math.max(0, Math.min(100, Math.round(props.Percentage)));
    const kind = {
        [State.CHARGING]: BatteryKind.CHARGING,
        [State.FULLY_CHARGED]: BatteryKind.FULL,
        [State.PENDING_CHARGE]: BatteryKind.PENDING,
        [State.DISCHARGING]: BatteryKind.DISCHARGING,
        [State.EMPTY]: BatteryKind.DISCHARGING,
        [State.PENDING_DISCHARGE]: BatteryKind.DISCHARGING,
    }[props.State] ?? BatteryKind.UNKNOWN;
    const estimate = kind === BatteryKind.CHARGING && props.TimeToFull > 0 && props.TimeToFull < MAX_ESTIMATE
        ? props.TimeToFull : 0;
    return {kind, percentage, timeToFull: estimate};
}

export const isPlugged = status => Boolean(status) && PLUGGED.has(status.kind);

// 'connect' only for a real discharging → plugged change. Startup (no previous
// reading), unknown readings and percentage updates never announce.
export function chargeTransition(previous, next) {
    if (previous?.kind === BatteryKind.DISCHARGING && isPlugged(next))
        return 'connect';
    if (isPlugged(previous) && next?.kind === BatteryKind.DISCHARGING)
        return 'disconnect';
    return 'none';
}

// Continuous red → orange → amber → lime → green, centred in each 20% band.
const STOPS = [[10, '#ef4444'], [30, '#f97316'], [50, '#f59e0b'], [70, '#a3cf32'], [90, '#22b56a']]
    .map(([at, hex]) => [at, hexToChannels(hex)]);

export function batteryChannels(percentage) {
    const p = Math.max(STOPS[0][0], Math.min(STOPS.at(-1)[0], percentage));
    const index = Math.max(0, STOPS.findIndex(([at]) => at >= p) - 1);
    const [from, a] = STOPS[index];
    const [to, b] = STOPS[index + 1];
    return mixChannels(a, b, (p - from) / (to - from));
}

export const toHex = channels => `#${channels.map(c => Math.round(c * 255).toString(16).padStart(2, '0')).join('')}`;

export function formatDuration(seconds) {
    const minutes = Math.max(1, Math.round(seconds / 60));
    const hours = Math.floor(minutes / 60);
    if (!hours)
        return `${minutes} min`;
    return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
}

export function headline(status) {
    return {
        [BatteryKind.CHARGING]: 'Charging',
        [BatteryKind.FULL]: 'Charged',
        [BatteryKind.PENDING]: 'Charging',
    }[status?.kind] ?? '';
}

export function accessibleLabel(status) {
    if (!status)
        return '';
    if (status.kind === BatteryKind.FULL)
        return 'Battery fully charged';
    const state = {
        [BatteryKind.CHARGING]: 'charging',
        [BatteryKind.PENDING]: 'plugged in',
        [BatteryKind.DISCHARGING]: 'discharging',
    }[status.kind];
    const estimate = status.timeToFull ? `, full in ${formatDuration(status.timeToFull)}` : '';
    return `Battery ${status.percentage} percent${state ? `, ${state}` : ''}${estimate}`;
}

// The level beside the ring; a plugged-in battery at 100% reads "Charged".
export const levelText = status => isPlugged(status) && status.percentage >= 100 ? 'Charged' : `${status.percentage}%`;

// Lightning bolt in a unit box, drawn clockwise.
const BOLT = [[0.60, 0.02], [0.18, 0.57], [0.46, 0.57], [0.38, 0.98], [0.82, 0.41], [0.54, 0.41]];

function bolt(cr, cx, cy, size) {
    cr.newPath();
    BOLT.forEach(([x, y], index) => {
        const px = cx + (x - 0.5) * size;
        const py = cy + (y - 0.5) * size;
        if (index === 0)
            cr.moveTo(px, py);
        else
            cr.lineTo(px, py);
    });
    cr.closePath();
}

// The ring. `color` defaults to the level colour (pearl while unplugged),
// `reveal` draws the arc clockwise from 12 o'clock, `boltIn` scales and fades
// the bolt (it may overshoot 1 for a spring), `sweep` (0..1, or null) is the
// one light pass, `glow` the restrained halo. All in the context's own pixels.
export function paintRing(cr, size, {percentage, pearl, color = batteryChannels(percentage), reveal = 1,
    boltIn = 1, sweep = null, glow = 0.35, hollow = false}) {
    const width = Math.max(1.5, size * 0.125);
    const c = size / 2;
    const r = c - width / 2 - size * 0.06;
    const start = -Math.PI / 2;
    const fraction = Math.max(0, Math.min(1, percentage / 100)) * Math.max(0, Math.min(1, reveal));
    const end = start + 2 * Math.PI * fraction;
    const full = fraction >= 0.999;
    const arc = () => {
        cr.newPath();
        if (full)
            cr.arc(c, c, r, 0, 2 * Math.PI);
        else
            cr.arc(c, c, r, start, end);
    };
    cr.setLineCap(1);  // ROUND: rounded arc endpoints

    cr.setLineWidth(width);
    cr.setSourceRGBA(...pearl, 0.16);
    cr.newPath();
    cr.arc(c, c, r, 0, 2 * Math.PI);
    cr.stroke();

    if (fraction > 0.004) {
        if (glow > 0) {
            cr.setLineWidth(width * 2.1);
            cr.setSourceRGBA(...color, 0.16 * glow);
            arc();
            cr.stroke();
        }
        cr.setLineWidth(width);
        cr.setSourceRGBA(...color, hollow ? 0.55 : 1);
        arc();
        cr.stroke();
    }

    if (sweep !== null && sweep > 0 && sweep < 1) {
        const head = start + 2 * Math.PI * sweep;
        const alpha = Math.sin(Math.PI * sweep) * 0.85;
        cr.setLineWidth(width * 0.9);
        for (let i = 0; i < 6; i++) {
            cr.setSourceRGBA(1, 1, 1, alpha * (1 - i / 6));
            cr.newPath();
            cr.arc(c, c, r, head - (i + 1) * 0.09, head - i * 0.09);
            cr.stroke();
        }
    }

    const b = Math.max(0, boltIn);
    if (b > 0.01) {
        const boltSize = (r - width / 2) * 1.55 * (0.55 + 0.45 * b);
        bolt(cr, c, c, boltSize);
        cr.setSourceRGBA(...color, Math.min(1, b));
        if (hollow) {
            cr.setLineWidth(Math.max(1, size * 0.06));
            cr.setLineJoin(1);
            cr.stroke();
        } else {
            cr.fill();
        }
    }
}
