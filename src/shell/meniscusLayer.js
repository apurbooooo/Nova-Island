import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {IslandShape, PAINT_MARGIN, TIMING, extent, hexToChannels, mixChannels, paintShape, shapeAt} from '../shared/meniscus.js';

import {blendArtwork} from './mediaGlass.js';

// The island's one continuous surface: a non-reactive drawing under the
// preview content, so panel controls beside the pill (the calendar shortcut)
// keep receiving input. The surface is sized only when the geometry changes;
// motion repaints it and never relayouts.
export class MeniscusLayer {
    #area;
    #compactArea;
    #paintCompact = false;
    #geometry = null;
    #box = null;
    #progress = 0;
    #timeline = null;
    #paint = null;
    #accent = null;
    #accentTimeline = null;
    #mediaColor = null;
    #artwork = null;
    #target = null;
    #glint = null;
    #glintTimeline = null;

    constructor(parent, sibling, compactHost) {
        this.#area = new St.DrawingArea({name: 'nova-meniscus', reactive: false, visible: false});
        parent.insert_child_below(this.#area, sibling);
        this.#area.connect('repaint', area => this.#repaint(area));
        // Paint the part inside the Pill's panel slot below its compact
        // content. The floating canvas continues the same path at its floor.
        this.#compactArea = new St.DrawingArea({name: 'nova-pill-glass', reactive: false,
            x_expand: true, y_expand: true});
        compactHost.insert_child_at_index(this.#compactArea, 0);
        this.#compactArea.connect('repaint', area => this.#repaintCompact(area));
        // Read-only, for the Shell motion tests.
        Object.defineProperties(this.#area, {
            novaProgress: {get: () => this.#progress},
            novaShape: {get: () => this.shape},
        });
    }

    get actor() {
        return this.#area;
    }

    get progress() {
        return this.#progress;
    }

    get shape() {
        return this.#geometry ? shapeAt(this.#geometry, this.#progress) : null;
    }

    // Compact neck and panel line plus the settled body (stage pixels).
    setGeometry(geometry) {
        const previous = this.#geometry;
        const sameBox = (first, second) => first.x === second.x && first.y === second.y &&
            first.width === second.width && first.height === second.height;
        if (previous && geometry.mode === previous.mode && geometry.radius === previous.radius &&
            geometry.scale === previous.scale && sameBox(geometry.compact, previous.compact) &&
            sameBox(geometry.expanded, previous.expanded))
            return;
        this.#geometry = geometry;
        this.#fit();
        this.#queueRepaint();
    }

    // Allocate the full extent only while open or moving.
    #fit() {
        if (!this.#geometry)
            return;
        const resting = this.#progress === 0 && !this.#timeline;
        const box = extent(this.#geometry, PAINT_MARGIN * this.#geometry.scale, resting);
        if (!this.#box || ['x1', 'y1', 'x2', 'y2'].some(key => box[key] !== this.#box[key])) {
            this.#box = box;
            this.#area.set_position(box.x1, box.y1);
            this.#area.set_size(box.x2 - box.x1, box.y2 - box.y1);
        }
    }

    setPaint(paint) {
        this.#paint = {...paint, accent: this.#accent ?? paint.accent};
        this.#accent ??= paint.accent;
        this.#queueRepaint();
    }

    // One clock for the artwork, its edge reflection and the media controls.
    setMediaPaint(edge, accent, artwork, animate, paintControls) {
        if (this.#target?.edge === edge && this.#target.accent === accent &&
            this.#target.artwork === artwork && (animate || !this.#accentTimeline))
            return;
        this.#target = {edge, accent, artwork};
        this.#accentTimeline?.stop();
        this.#accentTimeline = null;
        const toEdge = hexToChannels(edge);
        const toMedia = hexToChannels(accent);
        const fromEdge = this.#accent ?? toEdge;
        const fromMedia = this.#mediaColor ?? toMedia;
        const fromArt = this.#artwork;
        const frame = t => {
            this.#accent = mixChannels(fromEdge, toEdge, t);
            this.#mediaColor = mixChannels(fromMedia, toMedia, t);
            this.#artwork = blendArtwork(fromArt, artwork, t);
            paintControls('#' + this.#mediaColor.map(c => Math.round(c * 255).toString(16).padStart(2, '0')).join(''));
            this.#queueRepaint();
        };
        if (!animate || !this.#area.mapped) {
            frame(1);
            return;
        }
        const timeline = new Clutter.Timeline({actor: this.#area, duration: TIMING.accent});
        timeline.connect('new-frame', () => frame(timeline.get_progress()));
        timeline.connect('completed', () => {
            frame(1);
            this.#accentTimeline = null;
        });
        this.#accentTimeline = timeline;
        timeline.start();
    }

    // A single reflection travelling along the glass edge, then gone.
    glint(color, duration) {
        this.#glintTimeline?.stop();
        const channels = hexToChannels(color);
        const timeline = new Clutter.Timeline({actor: this.#area, duration});
        const frame = at => {
            this.#glint = at < 1 ? {at, color: channels} : null;
            this.#queueRepaint();
        };
        timeline.connect('new-frame', () => frame(timeline.get_progress()));
        timeline.connect('stopped', () => {
            if (this.#glintTimeline === timeline)
                this.#glintTimeline = null;
            frame(1);
        });
        this.#glintTimeline = timeline;
        timeline.start();
    }

    setProgress(value) {
        this.stop();
        this.#progress = value;
        this.#fit();
        this.#queueRepaint();
    }

    // Moves progress linearly in time from where it is now, so a reversal
    // retraces the same shapes. `onFrame(u)` choreographs the content.
    animate(target, duration, onFrame, onDone) {
        this.stop();
        const from = this.#progress;
        if (duration <= 0 || from === target) {
            this.#progress = target;
            this.#fit();
            onFrame?.(target);
            this.#queueRepaint();
            onDone?.();
            return;
        }
        // The choreography clock starts at the first presented frame, so a
        // slow first frame (first paint of the content) cannot skip phases.
        const timeline = new Clutter.Timeline({actor: this.#area, duration: duration + 1000});
        let first = null;
        let finished = false;
        timeline.connect('new-frame', () => {
            const elapsed = timeline.get_elapsed_time();
            first ??= elapsed;
            const t = Math.min(1, (elapsed - first) / duration);
            this.#progress = from + (target - from) * t;
            onFrame?.(this.#progress);
            this.#queueRepaint();
            if (t < 1 || finished)
                return;
            finished = true;
            this.#timeline = null;
            timeline.stop();
            this.#fit();
            onDone?.();
        });
        // Headroom exhausted (an extreme stall): still land on the target.
        timeline.connect('completed', () => {
            if (finished)
                return;
            finished = true;
            this.#timeline = null;
            this.#progress = target;
            this.#fit();
            onFrame?.(target);
            this.#queueRepaint();
            onDone?.();
        });
        // Stopped early (interrupted): progress stays where the shape is.
        timeline.connect('stopped', () => {
            if (this.#timeline === timeline)
                this.#timeline = null;
        });
        this.#timeline = timeline;
        this.#fit();
        timeline.start();
    }

    stop() {
        const timeline = this.#timeline;
        this.#timeline = null;
        timeline?.stop();
        if (timeline)
            this.#fit();
    }

    set visible(value) {
        this.#area.visible = value && Boolean(this.#geometry);
    }

    destroy() {
        this.stop();
        this.#accentTimeline?.stop();
        this.#glintTimeline?.stop();
        this.#area.destroy();
        this.#compactArea.destroy();
    }

    #queueRepaint() {
        const compact = this.#geometry?.mode === IslandShape.PILL;
        if (compact || this.#paintCompact !== compact)
            this.#compactArea.queue_repaint();
        this.#paintCompact = compact;
        this.#area.queue_repaint();
    }

    // The Pill's glass fills its slot and is drawn from the slot's live box, so
    // it stays in step with the content while the slot resizes (the stored
    // geometry is only refreshed after layout).
    #repaintCompact(area) {
        if (!this.#paintCompact || !this.#paint)
            return;
        const [x, y] = area.get_transformed_position();
        const [width, height] = area.get_transformed_size();
        const live = width > 0 && height > 0 ? {x, y, width, height} : this.#geometry.compact;
        const cr = area.get_context();
        cr.translate(-live.x, -live.y);
        paintShape(cr, shapeAt({...this.#geometry, compact: live}, this.#progress),
            {...this.#paint, accent: this.#accent, artwork: this.#artwork, glint: this.#glint});
        cr.$dispose();
    }

    #repaint(area) {
        if (!this.#geometry || !this.#paint)
            return;
        const shape = this.shape;
        if (shape.anchor && shape.depth === 0)
            return;
        const cr = area.get_context();
        const box = this.#box;
        if (shape.anchor) {
            // A one-stage-pixel overlap keeps fractional filtering at the
            // slot edge from showing a dark line through the bridge.
            const top = shape.anchor.bottom - box.y1 - 1;
            cr.rectangle(0, top, box.x2 - box.x1, box.y2 - box.y1 - top);
            cr.clip();
        }
        cr.translate(-box.x1, -box.y1);
        paintShape(cr, shape, {...this.#paint, accent: this.#accent, artwork: this.#artwork, glint: this.#glint});
        cr.$dispose();
    }

}

export {hexToChannels};
