// Shared Cairo geometry and material for the Shell and Customization Studio.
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

export const IslandShape = Object.freeze({PILL: 'pill', NOTCH: 'notch'});
export const CONTENT_TOP = 28;
export const PILL_CLEARANCE = 4;
export const PAINT_MARGIN = 40;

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

// The compact and expanded boxes use the same coordinates as the painter.
// For Notch, both boxes start at the bottom of the panel. Only width and
// depth change during motion. For Pill, depth also moves the top into place.
export function shapeAt(g, u) {
    const {spread, depth} = phase(u);
    const {compact, expanded, mode, scale = 1} = g;
    const notch = mode === IslandShape.NOTCH;
    const lerp = (a, b, amount) => a + (b - a) * amount;
    const edge = notch ? 6 * scale * spread : 0;
    const left = lerp(compact.x, expanded.x, spread) - edge;
    const right = lerp(compact.x + compact.width, expanded.x + expanded.width, spread) + edge;
    // Clear the panel before the pill spreads far enough to reach its neighbors.
    const top = notch ? compact.y : lerp(compact.y, expanded.y, easeInOutCubic(clamp01(u / 0.25)));
    const height = lerp(compact.height, expanded.height, depth);
    const bottom = top + height;
    const shoulder = notch ? Math.min(height * 0.36, lerp(8, 16, spread) * scale) : 0;
    const flare = notch ? Math.min((right - left) / 8, shoulder * 1.15) : 0;
    const desiredRadius = notch ? Math.max(g.radius, 0.18 * height) : lerp(compact.height / 2,
        Math.max(g.radius, 0.18 * height), depth);
    const radius = Math.min(desiredRadius, height / 2, (right - left) / 2 - flare);
    return {mode, left, right, top, bottom, radius, shoulder, flare, spread, depth, scale};
}

export function extent(g, margin, compactOnly = false) {
    const compact = shapeAt(g, 0);
    const settled = compactOnly ? compact : shapeAt(g, 1);
    return {
        x1: Math.floor(Math.min(compact.left, settled.left) - margin),
        y1: Math.floor(Math.min(compact.top, settled.top) - (compactOnly ? 0 : margin)),
        x2: Math.ceil(Math.max(compact.right, settled.right) + margin),
        y2: Math.ceil(compactOnly ? compact.bottom : Math.max(compact.bottom, settled.bottom) + margin),
    };
}

// Both outlines share rounded lower corners. The notch starts at the panel
// seam, then turns inward toward each vertical wall. For strokes the seam
// stays open so it reads as part of the panel.
function rightShoulder(cr, shape) {
    const {mode, top, right, radius, shoulder, flare} = shape;
    const k = KAPPA;
    if (mode === IslandShape.NOTCH) {
        cr.moveTo(right, top);
        cr.curveTo(right - flare * k, top, right - flare, top + shoulder * (1 - k),
            right - flare, top + shoulder);
    } else {
        cr.moveTo(right - radius, top);
        cr.curveTo(right - radius * (1 - k), top, right, top + radius * (1 - k), right, top + radius);
    }
}

export function trace(cr, shape, open = false) {
    const {mode, top, bottom, radius, shoulder, flare} = shape;
    const notch = mode === IslandShape.NOTCH;
    const left = shape.left + flare;
    const right = shape.right - flare;
    const k = KAPPA;
    rightShoulder(cr, shape);
    cr.lineTo(right, bottom - radius);
    cr.curveTo(right, bottom - radius * (1 - k), right - radius * (1 - k), bottom, right - radius, bottom);
    cr.lineTo(left + radius, bottom);
    cr.curveTo(left + radius * (1 - k), bottom, left, bottom - radius * (1 - k), left, bottom - radius);
    if (notch) {
        cr.lineTo(left, top + shoulder);
        cr.curveTo(left, top + shoulder * (1 - k), shape.left + flare * k, top, shape.left, top);
    } else {
        cr.lineTo(left, top + radius);
        cr.curveTo(left, top + radius * (1 - k), left + radius * (1 - k), top, left + radius, top);
    }
    if (!notch || !open)
        cr.closePath();
}

export function compactContentAlpha(u) {
    return 1 - clamp01(u / 0.24);
}

// Paints one frame. `paint` colours are [r, g, b] in 0..1:
//   top, bottom: fill gradient stops
//   alpha: glass opacity; edge, edgeAlpha: hairline; accent: reflection;
//   ambient: the cool second light on the left shoulder; shadow: 0..1
export function paintShape(cr, shape, paint) {
    const s = shape.scale;
    const height = Math.max(1, shape.bottom - shape.top);
    const width = shape.right - shape.left;
    const notch = shape.mode === IslandShape.NOTCH;
    // Keep the seam flush and confine the resting shadow and edge to the
    // compact box. The Shell reserves precisely that depth for Notch.
    cr.save();
    const margin = PAINT_MARGIN * s;
    if (notch || shape.spread === 0) {
        const bottom = shape.bottom + (shape.spread > 0 ? margin : 0);
        cr.rectangle(shape.left - margin, shape.top, width + 2 * margin, bottom - shape.top);
        cr.clip();
    }
    cr.setLineJoin(Cairo.LineJoin.ROUND);
    cr.setLineCap(Cairo.LineCap.ROUND);

    // Layer translucent strokes for a soft glass shadow, with a shorter
    // falloff while compact.
    if (paint.shadow > 0) {
        const blur = paint.shadowBlur * (0.2 + 0.8 * shape.depth) * s;
        const spread = paint.shadowSpread * s;
        cr.save();
        cr.translate(0, (1 + 5 * shape.depth) * s);
        trace(cr, shape);
        if (blur + spread > 0) {
            cr.setSourceRGBA(0, 0, 0, 0.045 * paint.shadow);
            for (const fraction of [1, 0.8, 0.6, 0.4, 0.2]) {
                cr.setLineWidth(blur * fraction + 2 * spread);
                cr.strokePreserve();
            }
        }
        cr.setSourceRGBA(0, 0, 0, 0.15 * paint.shadow);
        cr.fill();
        cr.restore();
    }

    const fill = new Cairo.LinearGradient(0, shape.top, 0, shape.bottom);
    fill.addColorStopRGBA(0, ...paint.top, notch ? 1 : paint.alpha);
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

    if (paint.borderWidth > 0) {
        trace(cr, shape, true);
        cr.setLineWidth(paint.borderWidth * s);
        cr.setSourceRGBA(...paint.edge, paint.edgeAlpha);
        cr.stroke();
    }

    const reflection = notch ? shape.flare : shape.radius;
    if (reflection > 0) {
        const shine = new Cairo.LinearGradient(0, shape.top, 0, shape.top + (notch ? shape.shoulder : shape.radius));
        const strength = Math.max(notch ? 0.58 : 0.28, shape.spread);
        shine.addColorStopRGBA(0, ...paint.accent, 0);
        shine.addColorStopRGBA(0.55, ...paint.accent, strength);
        shine.addColorStopRGBA(1, ...paint.accent, 0);
        rightShoulder(cr, shape);
        cr.setLineWidth(1.6 * s);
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
    cr.restore();
}

export const hexToChannels = hex => hex.slice(1).match(/../g).map(pair => parseInt(pair, 16) / 255);

// Linear mix of two [r, g, b] colours.
export const mixChannels = (a, b, t) => a.map((value, index) => value + (b[index] - value) * t);
