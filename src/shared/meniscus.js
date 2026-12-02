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

// Both shapes keep their top edge fixed. The Pill keeps its capsule and
// joins its lower edge to the expanding body.
export function shapeAt(g, u) {
    const {spread, depth} = phase(u);
    const {compact, expanded, mode, scale = 1} = g;
    const notch = mode === IslandShape.NOTCH;
    const lerp = (a, b, amount) => a + (b - a) * amount;
    const top = compact.y;
    if (notch) {
        const height = lerp(compact.height, expanded.y + expanded.height - top, depth);
        const bottom = top + height;
        const shoulder = Math.min(height * 0.36, lerp(8, 16, spread) * scale);
        const flare = Math.min(compact.width / 8, shoulder * 1.15);
        const radius = Math.min(Math.max(g.radius, 0.18 * height), height / 2, compact.width / 2 - flare);
        // Keep the screen-edge opening within the free panel slot. The
        // shoulders can spread once the body is below the panel controls.
        const joinTop = Math.max(expanded.y, top + shoulder);
        const room = Math.max(0, bottom - radius - joinTop);
        const grow = spread * easeInOutCubic(clamp01(room / (24 * scale)));
        const joinBottom = joinTop + Math.min(18 * scale, room / 2);
        const neckLeft = compact.x;
        const neckRight = compact.x + compact.width;
        const edge = 6 * scale * grow;
        const bodyLeft = lerp(neckLeft, expanded.x, grow) - edge;
        const bodyRight = lerp(neckRight, expanded.x + expanded.width, grow) + edge;
        return {mode, left: Math.min(neckLeft, bodyLeft), right: Math.max(neckRight, bodyRight),
            neckLeft, neckRight, bodyLeft, bodyRight, joinTop, joinBottom, grow,
            top, bottom, radius, shoulder, flare, spread, depth, scale};
    }

    const left = lerp(compact.x, expanded.x, spread);
    const right = lerp(compact.x + compact.width, expanded.x + expanded.width, spread);
    const anchor = {
        left: compact.x, right: compact.x + compact.width, bottom: top + compact.height,
        radius: Math.min(compact.height, compact.width) / 2,
    };
    const bodyTop = lerp(anchor.bottom, Math.max(anchor.bottom, expanded.y), depth);
    const bodyHeight = expanded.height * depth;
    const radius = bodyHeight > 0
        ? Math.min(Math.max(g.radius, 0.18 * bodyHeight), bodyHeight / 2, (right - left) / 2)
        : anchor.radius;
    return {mode, anchor, left: Math.min(left, anchor.left), right: Math.max(right, anchor.right),
        top, bottom: bodyTop + bodyHeight, bodyTop, bodyLeft: left, bodyRight: right,
        radius, shoulder: 0, flare: 0, spread, depth, scale};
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

// The Notch curves inward immediately at the top edge.
function rightShoulder(cr, shape) {
    const {anchor, top, neckRight, shoulder, flare} = shape;
    const k = KAPPA;
    if (!anchor) {
        cr.moveTo(neckRight, top);
        cr.curveTo(neckRight - flare * k, top, neckRight - flare, top + shoulder * (1 - k),
            neckRight - flare, top + shoulder);
    } else {
        const {right: edge, radius} = anchor;
        cr.moveTo(edge - radius, top);
        cr.curveTo(edge - radius * (1 - k), top, edge, top + radius * (1 - k), edge, top + radius);
    }
}

function roundedFloor(cr, left, right, bottom, radius) {
    const inset = radius * (1 - KAPPA);
    cr.lineTo(right, bottom - radius);
    cr.curveTo(right, bottom - inset, right - inset, bottom, right - radius, bottom);
    cr.lineTo(left + radius, bottom);
    cr.curveTo(left + inset, bottom, left, bottom - inset, left, bottom - radius);
}

function tracePillBody(cr, shape) {
    const {anchor, bodyTop, bodyLeft, bodyRight, bottom, radius} = shape;
    const k = KAPPA;
    const centre = (anchor.left + anchor.right) / 2;
    const half = (anchor.right - anchor.left) / 2;
    const neck = Math.min(half * 0.52, half - anchor.radius);
    const landing = Math.min(half * 0.76, (bodyRight - bodyLeft) / 2 - radius);
    const landingCentre = Math.max(bodyLeft + radius + landing,
        Math.min(bodyRight - radius - landing, centre));
    const handle = Math.min((bodyTop - anchor.bottom) * 1.3, neck / 2);
    const anchorRight = centre + neck;
    const anchorLeft = centre - neck;
    const landingRight = landingCentre + landing;
    const landingLeft = landingCentre - landing;

    // Follow the original capsule down each side and leave its floor
    // tangent to the bridge. The same path draws the shoulders and body.
    cr.lineTo(anchor.right, anchor.bottom - anchor.radius);
    cr.curveTo(anchor.right, anchor.bottom - anchor.radius * (1 - k),
        anchor.right - anchor.radius * (1 - k), anchor.bottom, anchor.right - anchor.radius, anchor.bottom);
    cr.lineTo(anchorRight, anchor.bottom);
    cr.curveTo(anchorRight - handle, anchor.bottom, landingRight - handle, bodyTop, landingRight, bodyTop);
    cr.lineTo(bodyRight - radius, bodyTop);
    cr.curveTo(bodyRight - radius * (1 - k), bodyTop,
        bodyRight, bodyTop + radius * (1 - k), bodyRight, bodyTop + radius);
    roundedFloor(cr, bodyLeft, bodyRight, bottom, radius);
    cr.lineTo(bodyLeft, bodyTop + radius);
    cr.curveTo(bodyLeft, bodyTop + radius * (1 - k),
        bodyLeft + radius * (1 - k), bodyTop, bodyLeft + radius, bodyTop);
    cr.lineTo(landingLeft, bodyTop);
    cr.curveTo(landingLeft + handle, bodyTop, anchorLeft + handle, anchor.bottom, anchorLeft, anchor.bottom);
    cr.lineTo(anchor.left + anchor.radius, anchor.bottom);
    cr.curveTo(anchor.left + anchor.radius * (1 - k), anchor.bottom,
        anchor.left, anchor.bottom - anchor.radius * (1 - k), anchor.left, anchor.bottom - anchor.radius);
}

export function trace(cr, shape, open = false) {
    const {mode, top, bottom, radius, shoulder, flare} = shape;
    const notch = mode === IslandShape.NOTCH;
    const k = KAPPA;
    rightShoulder(cr, shape);
    if (notch) {
        const {neckLeft, neckRight, bodyLeft, bodyRight, joinTop, joinBottom, grow} = shape;
        const left = neckLeft + flare;
        const right = neckRight - flare;
        if (grow > 0) {
            const middle = (joinTop + joinBottom) / 2;
            cr.lineTo(right, joinTop);
            cr.curveTo(right, middle, bodyRight - flare, middle, bodyRight - flare, joinBottom);
            roundedFloor(cr, bodyLeft + flare, bodyRight - flare, bottom, radius);
            cr.lineTo(bodyLeft + flare, joinBottom);
            cr.curveTo(bodyLeft + flare, middle, left, middle, left, joinTop);
        } else {
            roundedFloor(cr, left, right, bottom, radius);
        }
        cr.lineTo(left, top + shoulder);
        cr.curveTo(left, top + shoulder * (1 - k), neckLeft + flare * k, top, neckLeft, top);
    } else {
        if (shape.depth > 0)
            tracePillBody(cr, shape);
        else
            roundedFloor(cr, shape.anchor.left, shape.anchor.right, bottom, radius);
        const {left: edge, radius: anchorRadius} = shape.anchor;
        cr.lineTo(edge, top + anchorRadius);
        cr.curveTo(edge, top + anchorRadius * (1 - k),
            edge + anchorRadius * (1 - k), top, edge + anchorRadius, top);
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

    // One band of light travelling left to right along the edge (charger connected).
    if (paint.glint) {
        const {at, color} = paint.glint;
        const x = shape.left + width * at;
        const half = Math.max(18 * s, width * 0.16);
        const band = new Cairo.LinearGradient(x - half, 0, x + half, 0);
        const alpha = 0.9 * Math.sin(Math.PI * at);
        band.addColorStopRGBA(0, ...color, 0);
        band.addColorStopRGBA(0.5, ...color, alpha);
        band.addColorStopRGBA(1, ...color, 0);
        trace(cr, shape, true);
        cr.setLineWidth(1.6 * s);
        cr.setSource(band);
        cr.stroke();
    }

    const reflection = notch ? shape.flare : shape.anchor.radius;
    if (reflection > 0) {
        const shine = new Cairo.LinearGradient(0, shape.top, 0, shape.top + (notch ? shape.shoulder : reflection));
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
