// Meniscus geometry and choreography, without a Shell: gjs -m tests/meniscus.js
// With NOVA_TEST_SCREENSHOTS=<dir>, also writes meniscus-<ms>.png filmstrip frames.
import Cairo from 'cairo';
import GLib from 'gi://GLib';

import {BULGE, CONTENT_TOP, SHOULDER, TIMING, contentAlpha, extent, hexToChannels, paintShape, phase,
    shapeAt} from '../src/shared/meniscus.js';

const assert = (ok, message) => {
    if (!ok)
        throw new Error(message);
};
const near = (a, b, epsilon = 0.5) => Math.abs(a - b) <= epsilon;
const at = ms => ms / TIMING.settle;

// Choreography milestones.
assert(phase(0).spread === 0 && phase(0).depth === 0, 'compact must be the rest shape');
assert(phase(1).spread === 1 && phase(1).depth === 1, 'settled must be the full shape');
const tension = phase(at(TIMING.open));
assert(tension.spread > 0.05 && tension.spread < 0.35 && tension.depth < 0.15,
    `70 ms should only begin opening the shoulders: ${JSON.stringify(tension)}`);
const readable = phase(at(TIMING.readable));
assert(readable.spread > 0.9 && readable.depth > 0.75, `175 ms should be readable: ${JSON.stringify(readable)}`);
assert(contentAlpha(at(TIMING.open)) === 0, 'content must stay hidden while the shoulders open');
assert(contentAlpha(at(TIMING.readable)) === 1, 'content must be readable at 175 ms');
// Monotonic and continuous: reversal from any point retraces the same shapes.
let previous = phase(0);
for (let i = 1; i <= 280; i++) {
    const next = phase(i / 280);
    assert(next.spread >= previous.spread && next.depth >= previous.depth, `phase not monotonic at ${i} ms`);
    assert(next.spread - previous.spread < 0.03 && next.depth - previous.depth < 0.03, `phase jumps at ${i} ms`);
    previous = next;
}
print('PASS choreography: 70 ms tension, 175 ms readable, 280 ms settled; monotonic and continuous');

// Geometry for a 1.25x fractional display: 194 px pill, 456 px body.
for (const scale of [1, 1.25, 2]) {
    const panel = 32 * scale;
    const g = {neckLeft: 543 * scale, neckRight: 737 * scale, top: panel - 2 * scale, line: panel,
        bodyLeft: 412 * scale, bodyRight: 868 * scale, bodyBottom: panel + 300 * scale, radius: 30 * scale, scale};
    const compact = shapeAt(g, 0);
    // Compact: the flare meets the panel line and stops there; nothing below.
    assert(compact.bottom === panel && compact.shoulder === 0 && compact.radius === 0 &&
        compact.left < g.neckLeft && compact.right > g.neckRight,
    `compact silhouette must end at the panel line at ${scale}x: ${JSON.stringify(compact)}`);
    const resting = extent(g, 24 * scale, true);
    assert(resting.y2 <= panel && resting.y1 <= g.top, `resting surface reaches below the panel at ${scale}x`);
    assert(compact.top <= g.top, `the lip must reach into the pill so no seam shows at ${scale}x`);
    const settled = shapeAt(g, 1);
    assert(near(settled.left, g.bodyLeft - BULGE * scale) && near(settled.right, g.bodyRight + BULGE * scale) &&
        near(settled.bottom, g.bodyBottom) && near(settled.shoulder, SHOULDER * scale) &&
        near(settled.radius, 0.22 * 300 * scale),
    `settled shape must equal the body at ${scale}x: ${JSON.stringify(settled)}`);
    for (let i = 0; i <= 20; i++) {
        const shape = shapeAt(g, i / 20);
        assert(shape.left <= shape.innerLeft && shape.right >= shape.innerRight && shape.bottom >= shape.line &&
            shape.radius >= 0 && shape.shoulder >= 0 && shape.line + shape.shoulder + shape.radius <= shape.bottom + 0.01,
        `degenerate shape at u=${i / 20}, ${scale}x: ${JSON.stringify(shape)}`);
        // The top edge never moves: it is always the pill's own edge.
        assert(shape.neckLeft === g.neckLeft && shape.neckRight === g.neckRight && shape.top === compact.top,
            'the top edge moved');
    }
    // Content starts at CONTENT_TOP: by then the shoulder has passed the body's edge.
    const y = g.line + CONTENT_TOP * scale;
    const t = 1 - (settled.line + settled.shoulder - y) / settled.shoulder;
    const reach = settled.innerRight + (settled.right - settled.innerRight) * Math.sqrt(1 - (1 - t) ** 2);
    assert(reach >= g.bodyRight - 0.5, `shoulder clips content at ${scale}x: ${reach} < ${g.bodyRight}`);
    const box = extent(g, 24 * scale);
    assert(box.x1 <= g.bodyLeft - 24 * scale && box.y2 >= g.bodyBottom && box.y1 <= g.top, 'extent misses the body');
}
print('PASS geometry: fixed top edge, compact silhouette ends at the panel line, settled body, valid in-between shapes at 1x/1.25x/2x');

// Paint every frame of an expansion; Cairo must not error at any progress.
const directory = GLib.getenv('NOVA_TEST_SCREENSHOTS');
const paint = {top: hexToChannels('#10202e'), bottom: hexToChannels('#0b1e2d'), alpha: 0.94,
    edge: hexToChannels('#cfe9ea'), edgeAlpha: 0.22, accent: hexToChannels('#73e8dd'),
    ambient: hexToChannels('#565ca4'), shadow: 0.55};
const g = {neckLeft: 163, neckRight: 357, top: 30, line: 32, bodyLeft: 48, bodyRight: 472, bodyBottom: 300,
    radius: 30, scale: 1};
for (const ms of [0, 35, 70, 120, 175, 230, 280]) {
    const surface = new Cairo.ImageSurface(Cairo.Format.ARGB32, 520, 330);
    const cr = new Cairo.Context(surface);
    cr.setSourceRGB(0.86, 0.9, 0.92);
    cr.paint();
    cr.setSourceRGB(0.04, 0.06, 0.08);
    cr.rectangle(0, 0, 520, 32);
    cr.fill();
    // The pill, with its squared lower edge, so the frames show the seam.
    cr.setSourceRGB(...paint.top);
    cr.rectangle(163, 2, 194, 28);
    cr.fill();
    paintShape(cr, shapeAt(g, at(ms)), paint);
    if (directory)
        surface.writeToPNG(GLib.build_filenamev([directory, `meniscus-${String(ms).padStart(3, '0')}.png`]));
    cr.$dispose();
    surface.finish();
}
print('PASS painter renders every milestone frame');
