// Meniscus: NOVA Island's silhouette.
//
// The pill's top edge stays on the panel. Beneath the panel line a short lip
// flares out of the pill; as the island opens, two shoulders spread from that
// lip and the body hangs from them as one continuous surface. One number,
// progress `u` (0 = compact, 1 = settled), describes every in-between shape,
// so an interrupted animation reverses from wherever the shape is.
//
// Process-independent: the Shell layer (St.DrawingArea) and the Customization
// Studio (Gtk.DrawingArea) both trace and paint with these functions.
import Cairo from 'cairo';

// Approved choreography (Astra "Meniscus" motion boards), in milliseconds at
// 100% speed. Expansion milestones are fractions of the expand duration.
export const TIMING = Object.freeze({
    open: 70,       // shoulders begin to open
    readable: 175,  // the body has room to read
    settle: 280,    // the surface settles
    collapse: 180,  // controls recede, then the body draws back
    recede: 60,     // share of the collapse in which content fades out
    accent: 480,    // edge colour change when artwork changes
    digit: 140,     // a changing clock digit rolls in
});

// Logical pixels; multiply by the display scale.
export const SHOULDER = 52;  // panel line to the silhouette's full width
export const BULGE = 16;     // the silhouette's sides swell past the content box
export const CONTENT_TOP = 28;  // content starts here: the shoulders clear it by then
export const FLARE = 4;      // concave fillet where the pill meets the panel line (width)
export const RISE = 10;      // ...and how far it climbs the pill's sides
export const LIP = 5;        // compact foot along the panel line, beyond the fillets

const KAPPA = 0.5523;  // cubic Bézier approximation of a quarter circle
const clamp01 = value => Math.max(0, Math.min(1, value));
const easeInOutCubic = t => t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;

// Spread (width) leads and depth (height) follows, both with continuous
// velocity: tension by 70 ms, readable by 175 ms, settled at 280 ms.
export function phase(u) {
    const p = clamp01(u);
    return {
        spread: easeInOutCubic(clamp01(p / 0.78)),
        depth: easeInOutCubic(clamp01((p - 0.06) / 0.86)),
    };
}

// Content opacity during expansion: invisible while the shoulders open,
// fully readable when the body reaches its readable size.
export function contentAlpha(u) {
    return clamp01((u - 0.42) / (TIMING.readable / TIMING.settle - 0.42));
}

// `g` (stage or widget coordinates):
//   neckLeft, neckRight  the pill's horizontal extent
//   top                  the pill's bottom edge (the lip covers anything between)
//   line                 the panel's bottom edge; flare 0 when floating
//   bodyLeft, bodyRight, bodyBottom, radius   the settled expanded surface
//   scale                display scale factor
export function shapeAt(g, u) {
    const {spread, depth} = phase(u);
    const s = g.scale ?? 1;
    const flare = g.flare ?? FLARE * s;
    // Narrow (clear of the calendar button) but tall, so it reads at any scale.
    const rise = flare ? RISE * s : 0;
    const lip = LIP * s;
    const innerLeft = g.neckLeft - flare;
    const innerRight = g.neckRight + flare;
    // Compact: the pill flares into the panel line and stops there, so the
    // compact island never paints over windows below the panel.
    const lerp = (a, b) => a + (b - a) * spread;
    const bulge = BULGE * s;
    const left = Math.min(innerLeft - lip, lerp(innerLeft - lip, g.bodyLeft - bulge));
    const right = Math.max(innerRight + lip, lerp(innerRight + lip, g.bodyRight + bulge));
    const bottom = Math.max(g.line, g.line + (g.bodyBottom - g.line) * depth);
    const shoulder = Math.min(bottom - g.line, lip + (SHOULDER * s - lip) * spread);
    // The floor rounds like a drop: at least a fifth of the body's height.
    const floorRadius = Math.max(g.radius, 0.22 * (g.bodyBottom - g.line));
    const radius = Math.max(0, Math.min(floorRadius * spread, bottom - g.line - shoulder,
        (right - left) / 2 - lip));
    return {neckLeft: g.neckLeft, neckRight: g.neckRight, top: Math.min(g.top, g.line - rise),
        line: g.line, flare, rise, innerLeft, innerRight, left, right, bottom, shoulder, radius, spread, depth, scale: s};
}

// Extent the shape can reach, for sizing the drawing surface once per state.
// `compactOnly` is the resting box: it ends at the panel line.
export function extent(g, margin, compactOnly = false) {
    const compact = shapeAt(g, 0);
    if (compactOnly) {
        return {x1: Math.floor(compact.left - margin), y1: Math.floor(compact.top),
            x2: Math.ceil(compact.right + margin), y2: Math.floor(g.line)};
    }
    const settled = shapeAt(g, 1);
    return {
        x1: Math.floor(Math.min(compact.left, settled.left) - margin),
        y1: Math.floor(compact.top),
        x2: Math.ceil(Math.max(compact.right, settled.right) + margin),
        y2: Math.ceil(Math.max(compact.bottom, settled.bottom) + margin),
    };
}

// The outline, clockwise from the pill's bottom-right. With `open`, the
// segment hidden inside the pill (the neck's top) is left out for stroking.
export function trace(cr, shape, open = false) {
    const {neckLeft, neckRight, top, line, flare, rise, innerLeft, innerRight, left, right, bottom, shoulder,
        radius} = shape;
    const k = KAPPA;
    cr.moveTo(neckRight, top);
    cr.lineTo(neckRight, line - rise);
    // Concave fillet into the panel line, then the convex right shoulder.
    cr.curveTo(neckRight, line - rise * (1 - k), innerRight - flare * k, line, innerRight, line);
    const wR = right - innerRight;
    cr.curveTo(innerRight + wR * k, line, right, line + shoulder * (1 - k), right, line + shoulder);
    cr.lineTo(right, bottom - radius);
    cr.curveTo(right, bottom - radius * (1 - k), right - radius * (1 - k), bottom, right - radius, bottom);
    cr.lineTo(left + radius, bottom);
    cr.curveTo(left + radius * (1 - k), bottom, left, bottom - radius * (1 - k), left, bottom - radius);
    cr.lineTo(left, line + shoulder);
    const wL = innerLeft - left;
    cr.curveTo(left, line + shoulder * (1 - k), innerLeft - wL * k, line, innerLeft, line);
    cr.curveTo(innerLeft + flare * k, line, neckLeft, line - rise * (1 - k), neckLeft, line - rise);
    cr.lineTo(neckLeft, top);
    if (!open)
        cr.closePath();
}

function traceFillets(cr, shape) {
    const {neckLeft, neckRight, top, line, flare, rise, innerLeft, innerRight} = shape;
    const k = KAPPA;
    cr.moveTo(neckRight, top);
    cr.lineTo(neckRight, line - rise);
    cr.curveTo(neckRight, line - rise * (1 - k), innerRight - flare * k, line, innerRight, line);
    cr.moveTo(neckLeft, top);
    cr.lineTo(neckLeft, line - rise);
    cr.curveTo(neckLeft, line - rise * (1 - k), innerLeft + flare * k, line, innerLeft, line);
}

// The right shoulder alone, where the cyan reflection catches.
function traceShoulder(cr, shape) {
    const {line, innerRight, right, shoulder, bottom, radius} = shape;
    const k = KAPPA;
    const wR = right - innerRight;
    cr.moveTo(innerRight, line);
    cr.curveTo(innerRight + wR * k, line, right, line + shoulder * (1 - k), right, line + shoulder);
    cr.lineTo(right, line + shoulder + Math.max(0, Math.min(shoulder, bottom - radius - line - shoulder)) * 0.6);
}

// Paints one frame. `paint` colours are [r, g, b] in 0..1:
//   top, bottom: fill gradient stops (top matches the pill's lower edge)
//   alpha: glass opacity; edge, edgeAlpha: hairline; accent: reflection;
//   ambient: the cool second light on the left shoulder; shadow: 0..1
export function paintShape(cr, shape, paint) {
    const s = shape.scale;
    const height = Math.max(1, shape.bottom - shape.top);
    const width = shape.right - shape.left;
    cr.setLineJoin(Cairo.LineJoin.ROUND);
    cr.setLineCap(Cairo.LineCap.ROUND);

    // Soft drop shadow: one wide translucent stroke beneath the fill.
    if (paint.shadow > 0) {
        cr.save();
        cr.translate(0, 4 * s);
        trace(cr, shape);
        cr.setLineWidth(12 * s);
        cr.setSourceRGBA(0, 0, 0, 0.09 * paint.shadow);
        cr.stroke();
        cr.restore();
    }

    // Glass body: one vertical gradient continuing the pill's own light.
    // Opaque through the shoulders, so the seam with the pill (backed by the
    // panel) and the body (backed by the wallpaper) shows no step; the glass
    // reaches the theme's opacity further down.
    const fill = new Cairo.LinearGradient(0, shape.top, 0, shape.bottom);
    fill.addColorStopRGBA(0, ...paint.top, 1);
    fill.addColorStopRGBA(Math.min(1, (shape.line + shape.shoulder - shape.top) / height),
        ...paint.top, 1);
    fill.addColorStopRGBA(1, ...paint.bottom, paint.alpha);
    trace(cr, shape);
    cr.setSource(fill);
    cr.fillPreserve();

    if (paint.artwork && shape.depth > 0) {
        cr.save();
        cr.clipPreserve();
        cr.translate(shape.left, shape.top);
        cr.scale(width / paint.artwork.getWidth(), height / paint.artwork.getHeight());
        cr.setSourceSurface(paint.artwork, 0, 0);
        cr.getSource().setExtend(Cairo.Extend.PAD);
        // Fade into the pill and the floor; cap even white artwork so the
        // dark glass continues to support readable text across the body.
        const mask = new Cairo.LinearGradient(0, 0, 0, paint.artwork.getHeight());
        mask.addColorStopRGBA(0, 0, 0, 0, 0);
        mask.addColorStopRGBA(0.35, 0, 0, 0, 0.22 * shape.depth);
        mask.addColorStopRGBA(1, 0, 0, 0, 0.06 * shape.depth);
        cr.mask(mask);
        cr.restore();
    }

    // Ambient light: indigo along the left side, accent along the right.
    // Linear, not radial: a radial pass costs ~20x more per frame in Cairo.
    if (shape.spread > 0) {
        const ambient = new Cairo.LinearGradient(shape.left, 0, shape.right, 0);
        ambient.addColorStopRGBA(0, ...paint.ambient, 0.24 * shape.spread);
        ambient.addColorStopRGBA(0.3, ...paint.ambient, 0);
        ambient.addColorStopRGBA(0.75, ...paint.accent, 0);
        ambient.addColorStopRGBA(1, ...paint.accent, 0.1 * shape.spread);
        cr.setSource(ambient);
        cr.fill();
    } else {
        cr.newPath();
    }

    // Hairline edge (open: never across the pill's bottom). At rest the body
    // has no height: only the fillets are edged, nothing along the panel line.
    if (shape.bottom - shape.line < 0.5)
        traceFillets(cr, shape);
    else
        trace(cr, shape, true);
    cr.setLineWidth(Math.max(1, s));
    cr.setSourceRGBA(...paint.edge, paint.edgeAlpha);
    cr.stroke();

    // The signature: a short reflection on the right shoulder (once there is one).
    const strength = Math.max(0.45, shape.spread);
    for (const [lineWidth, alpha] of shape.bottom - shape.line < 0.5 ? [] : [[5, 0.22], [1.6, 1]]) {
        const shine = new Cairo.LinearGradient(shape.innerRight, 0, shape.right, 0);
        shine.addColorStopRGBA(0, ...paint.accent, 0);
        shine.addColorStopRGBA(0.55, ...paint.accent, 0.95 * alpha * strength);
        shine.addColorStopRGBA(1, ...paint.accent, 0.35 * alpha * strength);
        traceShoulder(cr, shape);
        cr.setLineWidth(lineWidth * s);
        cr.setSource(shine);
        cr.stroke();
    }

    // A thin light pooled at the floor once the body has dropped.
    if (shape.depth > 0.5) {
        const centre = (shape.left + shape.right) / 2;
        const half = width * 0.14;
        const floor = new Cairo.LinearGradient(centre - half, 0, centre + half, 0);
        floor.addColorStopRGBA(0, ...paint.accent, 0);
        floor.addColorStopRGBA(0.5, ...paint.accent, 0.7 * (shape.depth - 0.5) * 2);
        floor.addColorStopRGBA(1, ...paint.accent, 0);
        cr.moveTo(centre - half, shape.bottom - 2 * s);
        cr.lineTo(centre + half, shape.bottom - 2 * s);
        cr.setLineWidth(1.5 * s);
        cr.setSource(floor);
        cr.stroke();
    }
}

export const hexToChannels = hex => hex.slice(1).match(/../g).map(pair => parseInt(pair, 16) / 255);

// Linear mix of two [r, g, b] colours.
export const mixChannels = (a, b, t) => a.map((value, index) => value + (b[index] - value) * t);
