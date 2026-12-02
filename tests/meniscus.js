// Meniscus geometry and choreography, without a Shell: gjs -m tests/meniscus.js
// With NOVA_TEST_SCREENSHOTS=<dir>, also writes meniscus-<ms>.png filmstrip frames.
import Cairo from 'cairo';
import GLib from 'gi://GLib';

import {IslandShape, PILL_CLEARANCE, TIMING, contentAlpha, extent, paintShape, phase,
    shapeAt, trace} from '../src/shared/meniscus.js';
import {THEMES, meniscusPaint} from '../src/shared/studio.js';
import {notchAnchor, previewBounds} from '../src/shell/layoutEngine.js';

const assert = (ok, message) => {
    if (!ok)
        throw new Error(message);
};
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

const directory = GLib.getenv('NOVA_TEST_SCREENSHOTS');
for (const scale of [1, 1.25, 2]) {
    const panel = 32 * scale;
    for (const mode of Object.values(IslandShape)) {
        const notch = mode === IslandShape.NOTCH;
        const compact = {x: 163 * scale, y: notch ? 0 : 2 * scale, width: 194 * scale, height: 28 * scale};
        const expanded = {x: 48 * scale, y: notch ? panel : panel + PILL_CLEARANCE * scale,
            width: 424 * scale, height: 268 * scale};
        const g = {mode, compact, expanded, radius: 30 * scale, scale};
        const rest = shapeAt(g, 0);
        const open = shapeAt(g, 1);
        const resting = extent(g, 24 * scale, true);
        assert(resting.y2 === Math.ceil(compact.y + compact.height), 'compact extent must stop at its floor');
        assert(rest.top === compact.y && rest.bottom === compact.y + compact.height, 'incorrect compact depth');
        assert((open.bodyTop ?? open.joinTop) === expanded.y && open.bottom === expanded.y + expanded.height &&
            open.radius > rest.radius && open.right - open.left > compact.width, 'incorrect expanded surface');
        if (notch)
            assert(rest.top === 0 && rest.bottom < panel && rest.flare > 0, 'notch must start at the display edge');
        else
            assert(rest.bottom <= panel && rest.radius === compact.height / 2, 'compact pill must be a capsule');
        const surface = new Cairo.ImageSurface(Cairo.Format.ARGB32, 520 * scale, 350 * scale);
        const cr = new Cairo.Context(surface);
        for (let i = 0; i <= 20; i++) {
            const shape = shapeAt(g, i / 20);
            assert(shape.radius > 0 && shape.top + shape.shoulder <= shape.bottom - shape.radius,
                'invalid rounded corners');
            if (notch) {
                assert(shape.top === 0 && shape.neckLeft === compact.x && shape.neckRight === compact.x + compact.width,
                    'Notch opening moved during expansion');
                const shoulderX = shape.neckRight - shape.flare / 2;
                trace(cr, shape);
                assert(!cr.inFill(shoulderX, -0.5) &&
                    cr.inFill(shoulderX, 0.2 * scale) &&
                    !cr.inFill(shoulderX, shape.shoulder),
                'notch shoulder must turn inward from the display edge');
                assert(!cr.inFill(shape.bodyRight - shape.flare - 0.1, shape.bottom - 0.1),
                    'notch floor needs rounded corners');
                assert(!cr.inFill(compact.x - scale, panel - scale), 'expanded Notch must leave nearby panel controls clear');
            } else {
                const centre = compact.x + compact.width / 2;
                const wing = compact.x + compact.width * 0.15;
                const inset = Math.min(0.5 * scale, (shape.bottom - rest.bottom) / 2);
                const {anchor} = shape;
                assert(shape.top === compact.y && anchor.left === compact.x &&
                    anchor.right === compact.x + compact.width && anchor.bottom === rest.bottom &&
                    anchor.radius === compact.height / 2, 'Pill anchor changed during motion');
                trace(cr, shape);
                const x = anchor.right - 0.5 * scale;
                assert(!cr.inFill(x, shape.top + 0.5 * scale) &&
                    cr.inFill(x, shape.top + anchor.radius) && cr.inFill(wing, anchor.bottom - 0.5 * scale),
                'Pill must retain rounded corners and visible wings');
                if (inset >= 0.1 * scale && shape.bodyTop - anchor.bottom >= 0.2 * scale) {
                    const join = (anchor.bottom + shape.bodyTop) / 2;
                    assert(cr.inFill(centre, anchor.bottom - inset) &&
                        cr.inFill(centre, join) && cr.inFill(centre, shape.bodyTop + inset) &&
                        !cr.inFill(wing, join), 'one continuous path must join the capsule to the body');
                }
            }
            cr.newPath();
        }

        for (const [name, tokens] of Object.values(THEMES)) {
            if (!tokens)
                continue;
            const paint = meniscusPaint(tokens);
            for (const ms of [0, 35, 70, 175, 280]) {
                cr.setSourceRGB(0.32, 0.46, 0.55);
                cr.paint();
                cr.setSourceRGB(0.04, 0.06, 0.08);
                cr.rectangle(0, 0, 520 * scale, panel);
                cr.fill();
                paintShape(cr, shapeAt(g, at(ms)), paint);
            }
            if (directory && name === 'Meniscus')
                surface.writeToPNG(GLib.build_filenamev([directory, `geometry-${mode}-${scale}x.png`]));
        }
        cr.$dispose();
        surface.finish();
    }
    print(`PASS Pill and Notch paths, compact boundary, fixed notch seam, expanded surface and theme paints at ${scale}x`);

    const screen = {x: -960 * scale, y: -200 * scale, width: 960 * scale, height: 720 * scale};
    const panelRect = {...screen, height: 32 * scale};
    const workArea = {...screen, y: panelRect.y + 60 * scale, height: 660 * scale};
    const compact = {width: 194 * scale, height: 28 * scale};
    const panelCentre = panelRect.x + panelRect.width / 2;
    for (const offset of [-600, -180, 0, 180, 600]) {
        const anchor = notchAnchor(panelRect, workArea, compact, offset, scale);
        const centre = anchor.x + anchor.width / 2;
        assert(anchor.y === panelRect.y, 'Notch must attach even on a display with a negative origin');
        if (Math.abs(offset) <= 180)
            assert(centre === panelCentre + offset * scale, 'Notch compact anchor ignores the configured offset');
        for (const expandedWidth of [260, 456, 640]) {
            const bounds = previewBounds(workArea, anchor.y + panelRect.height, centre,
                {compactWidth: 194, expandedWidth, expandedHeight: 320, topOffset: 0, horizontalOffset: offset},
                scale, {panelAnchored: true, fixedCenter: true});
            const open = shapeAt({mode: IslandShape.NOTCH, compact: anchor, expanded: bounds, radius: 30 * scale, scale}, 1);
            assert(open.top === anchor.y && bounds.x + bounds.width / 2 === centre &&
                open.left >= panelRect.x && open.right <= panelRect.x + panelRect.width,
            'Notch width changed its center or pushed a shoulder off the display');
        }
    }
    const calendar = {left: panelCentre + 100 * scale, right: panelCentre + 145 * scale};
    const right = notchAnchor(panelRect, workArea, compact, 205, scale, [calendar]);
    assert(right.x >= calendar.right && right.y === panelRect.y, 'offset Notch must avoid the calendar');
    print(`PASS Notch offsets and edge clamping at ${scale}x`);
}
