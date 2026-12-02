import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {TIMING, extent, hexToChannels, mixChannels, paintShape, shapeAt} from '../shared/meniscus.js';

import {blendArtwork} from './mediaGlass.js';

const MARGIN = 24;

// The island's one continuous surface: a non-reactive drawing under the
// preview content, so panel controls beside the pill (the calendar shortcut)
// keep receiving input. The surface is sized only when the geometry changes;
// motion repaints it and never relayouts.
export class MeniscusLayer {
    #area;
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

    constructor(parent, sibling) {
        this.#area = new St.DrawingArea({name: 'nova-meniscus', reactive: false, visible: false});
        parent.insert_child_below(this.#area, sibling);
        this.#area.connect('repaint', area => this.#repaint(area));
        // Read-only, for the Shell motion tests.
        Object.defineProperty(this.#area, 'novaProgress', {get: () => this.#progress});
    }

    get actor() {
        return this.#area;
    }

    get progress() {
        return this.#progress;
    }

    // The silhouette's current floor in stage pixels (content is clipped to it).
    get bottom() {
        return this.#geometry ? shapeAt(this.#geometry, this.#progress).bottom : 0;
    }

    get animating() {
        return Boolean(this.#timeline);
    }

    // Compact neck and panel line plus the settled body (stage pixels).
    setGeometry(geometry) {
        if (this.#geometry && Object.keys(geometry).every(key => geometry[key] === this.#geometry[key]))
            return;
        this.#geometry = geometry;
        this.#fit();
        this.#area.queue_repaint();
    }

    // At rest the surface ends exactly at the panel line, so the compact
    // island cannot cover a pixel of the windows below (shadow included).
    // It takes the full extent only while open or moving; sized per state,
    // never per frame.
    #fit() {
        if (!this.#geometry)
            return;
        const resting = this.#progress === 0 && !this.#timeline;
        const box = extent(this.#geometry, MARGIN * this.#geometry.scale, resting);
        if (this.#box && ['x1', 'y1', 'x2', 'y2'].every(key => box[key] === this.#box[key]))
            return;
        this.#box = box;
        this.#area.set_position(box.x1, box.y1);
        this.#area.set_size(box.x2 - box.x1, box.y2 - box.y1);
    }

    setPaint(paint) {
        this.#paint = {...paint, accent: this.#accent ?? paint.accent};
        this.#accent ??= paint.accent;
        this.#area.queue_repaint();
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
            this.#area.queue_repaint();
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

    setProgress(value) {
        this.stop();
        this.#progress = value;
        this.#fit();
        this.#area.queue_repaint();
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
            this.#area.queue_repaint();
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
            this.#area.queue_repaint();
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
            this.#area.queue_repaint();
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
        this.#area.destroy();
    }

    #repaint(area) {
        if (!this.#geometry || !this.#paint)
            return;
        const cr = area.get_context();
        cr.translate(-this.#box.x1, -this.#box.y1);
        paintShape(cr, shapeAt(this.#geometry, this.#progress),
            {...this.#paint, accent: this.#accent, artwork: this.#artwork});
        cr.$dispose();
    }
}

export {hexToChannels};
