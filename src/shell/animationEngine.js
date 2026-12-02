import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {IslandShape, TIMING, compactContentAlpha, contentAlpha} from '../shared/meniscus.js';

const SWITCH_DURATION = 180;
const SWITCH_DISTANCE = 16;
const STAGGER_STEP = 35;
const STAGGER_DURATION = 200;
const STAGGER_RISE = 6;
const CONTENT_DROP = 6;
const STAGGER_LIMIT = 6;
const RIPPLE_DURATION = 460;
const INDICATOR_DURATION = 220;

export function motionEnabled(settings) {
    const {enableAnimations, reducedMotion} = St.Settings.get();
    return enableAnimations && reducedMotion !== St.ReducedMotion.REDUCE && !settings.reduceMotion;
}

const scaleFactor = () => St.ThemeContext.get_for_stage(global.stage).scale_factor;
const easeOutQuint = t => 1 - (1 - t) ** 5;
const easeOutCubic = t => 1 - (1 - t) ** 3;

// Children that enter one after another: the top-level rows of a module view.
// Media owns its own artwork and lyrics transitions and is left alone.
function staggerTargets(view) {
    const root = view instanceof St.Button ? view.get_child() : view;
    if (!root || root.name === 'nova-media-surface' || !(root instanceof St.BoxLayout))
        return [];
    return root.get_children().filter(child => child.visible).slice(0, STAGGER_LIMIT);
}

export class AnimationEngine {
    #surface;
    #layer;
    #settings;
    #compact;
    #generation = 0;
    #staggered = [];
    #indicatorTimeline = null;
    #indicatorTarget = null;

    constructor(surface, layer, settings, compact) {
        this.#surface = surface;
        this.#layer = layer;
        this.#settings = settings;
        this.#compact = compact;
    }

    #duration(value) {
        return Math.round(value * 100 / this.#settings.motion.speed);
    }

    #settle() {
        for (const actor of this.#staggered) {
            actor.remove_all_transitions();
            actor.opacity = 255;
            actor.translation_y = 0;
        }
        this.#staggered = [];
    }

    // Interrupts without snapping: the Meniscus progress stays where it is.
    #stop() {
        this.#generation++;
        this.#settle();
        this.#layer.stop();
        this.#surface.remove_all_transitions();
        this.#surface.first_child.remove_all_transitions();
    }

    // Content never shows outside the drawn silhouette while it moves.
    // A clip is paint-only: it does not relayout the surface.
    #clipToShape() {
        const surface = this.#surface;
        const shape = this.#layer.shape;
        if (!shape)
            return;
        const left = Math.max(0, (shape.bodyLeft ?? shape.left) - surface.x);
        const right = Math.min(surface.width, (shape.bodyRight ?? shape.right) - surface.x);
        const top = Math.max(0, (shape.bodyTop ?? shape.top) - surface.y);
        const bottom = Math.min(surface.height, shape.bottom - surface.y);
        if (left === 0 && right >= surface.width && top === 0 && bottom >= surface.height)
            surface.remove_clip();
        else
            surface.set_clip(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
    }

    #setCompactOpacity(progress) {
        this.#compact.opacity = this.#settings.islandShape === IslandShape.PILL
            ? 255 : Math.round(255 * compactContentAlpha(progress));
    }

    hide() {
        this.#stop();
        this.#surface.remove_clip();
        this.#indicatorTimeline?.stop();
        this.#layer.setProgress(0);
        this.#setCompactOpacity(0);
        const content = this.#surface.first_child;
        content.opacity = 255;
        content.translation_y = 0;
        this.#surface.hide();
    }

    // Rows of the incoming view rise into place one after another.
    #stagger(view, delay = 0) {
        this.#settle();
        if (!view || !motionEnabled(this.#settings))
            return;
        const rise = STAGGER_RISE * scaleFactor() * this.#settings.motion.intensity;
        this.#staggered = staggerTargets(view);
        this.#staggered.forEach((actor, index) => {
            actor.opacity = 0;
            actor.translation_y = rise;
            actor.ease({opacity: 255, translation_y: 0, delay: delay + index * STAGGER_STEP,
                duration: this.#duration(STAGGER_DURATION), mode: Clutter.AnimationMode.EASE_OUT_CUBIC});
        });
    }

    // Module switch: the incoming view fades in while sliding from the side of
    // the dock it came from, and its rows stagger in; the outgoing view hides
    // at once so two modules never overlap. `direction` is -1, 0, or 1.
    switchContent(actor, direction) {
        actor.remove_all_transitions();
        const {intensity, style} = this.#settings.motion;
        const duration = this.#duration(SWITCH_DURATION);
        if (!this.#surface.visible || !motionEnabled(this.#settings) || duration === 0) {
            this.#settle();
            actor.opacity = 255;
            actor.translation_x = 0;
            return;
        }
        actor.opacity = 0;
        actor.translation_x = style === 'fade' ? 0 : SWITCH_DISTANCE * direction * intensity * scaleFactor();
        actor.ease({opacity: 255, translation_x: 0, duration, mode: Clutter.AnimationMode.EASE_OUT_CUBIC});
        this.#stagger(actor);
    }

    // Content-driven size changes while open (module switch, list growth).
    // The silhouette follows the surface's animated box (MeniscusLayer is
    // fed from its notify signals); width leads and height follows.
    resize(bounds) {
        const surface = this.#surface;
        if (!surface.visible)
            return;
        const duration = this.#duration(Math.min(this.#settings.motion.expand, 260));
        const {x, y, width, height} = bounds;
        if (!motionEnabled(this.#settings) || duration === 0) {
            surface.remove_all_transitions();
            surface.set_position(x, y);
            surface.set_size(width, height);
            return;
        }
        surface.ease({x, width, duration: Math.round(duration * 0.78), mode: Clutter.AnimationMode.EASE_OUT_QUINT});
        surface.ease({y, height, duration, mode: Clutter.AnimationMode.EASE_OUT_CUBIC});
    }

    // The Meniscus choreography. The surface takes its final box at once and
    // stays there; only the drawn silhouette (one progress value) and the
    // content's opacity move, so no frame relayouts. Expansion: shoulders open
    // by 70 ms, content is readable by 175 ms, the surface settles at 280 ms.
    // Collapse: content recedes in the first third, then the body draws back
    // into the pill. Either direction resumes from the current shape.
    present(bounds, expanded, animate, view = null) {
        const surface = this.#surface;
        const layer = this.#layer;
        const content = surface.first_child;
        this.#stop();
        surface.reactive = expanded;
        const {expand, collapse, style} = this.#settings.motion;
        const expandDuration = this.#duration(expand);
        const collapseDuration = this.#duration(collapse);
        const wasVisible = surface.visible;
        if (expanded) {
            surface.set_position(bounds.x, bounds.y);
            surface.set_size(bounds.width, bounds.height);
            surface.opacity = 255;
        }
        const motion = animate && motionEnabled(this.#settings) &&
            (expanded ? expandDuration : collapseDuration) > 0;
        if (!motion || style === 'fade') {
            // Reduced motion (or the Fade style): the settled shape at once.
            layer.setProgress(expanded ? 1 : 0);
            this.#setCompactOpacity(expanded ? 1 : 0);
            surface.remove_clip();
            content.translation_y = 0;
            if (expanded) {
                content.opacity = motion ? 0 : 255;
                surface.show();
                if (motion)
                    content.ease({opacity: 255, duration: this.#duration(this.#settings.motion.fade),
                        mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            } else {
                content.opacity = 255;
                surface.hide();
            }
            return;
        }

        const generation = this.#generation;
        const from = layer.progress;
        const drop = -CONTENT_DROP * scaleFactor() * this.#settings.motion.intensity;
        if (expanded) {
            if (!wasVisible) {
                content.opacity = 0;
                this.#clipToShape();
                surface.show();
            }
            const startOpacity = content.opacity;
            layer.animate(1, Math.round(expandDuration * (1 - from)), u => {
                this.#setCompactOpacity(u);
                // Never dims content a reversal left visible.
                const alpha = Math.max(startOpacity / 255, contentAlpha(u));
                content.opacity = Math.round(255 * alpha);
                content.translation_y = drop * (1 - alpha);
                this.#clipToShape();
            });
            const readableAt = Math.max(0, Math.round(expandDuration * (0.42 - from)));
            this.#stagger(view, readableAt);
        } else if (wasVisible) {
            const duration = Math.round(collapseDuration * from);
            const recede = Math.max(1, Math.round(duration * TIMING.recede / TIMING.collapse));
            const startOpacity = content.opacity;
            let elapsed = 0;
            layer.animate(0, duration, u => {
                this.#setCompactOpacity(u);
                elapsed = (1 - (from ? u / from : 0)) * duration;
                content.opacity = Math.round(startOpacity * Math.max(0, 1 - elapsed / recede));
                this.#clipToShape();
            }, () => {
                if (this.#generation !== generation)
                    return;
                surface.hide();
                surface.remove_clip();
                content.opacity = 255;
                content.translation_y = 0;
            });
        } else {
            layer.setProgress(0);
            this.#setCompactOpacity(0);
        }
    }

    // A drop landing on the pill: a soft disc spreads and fades inside the
    // clipped compact host. Skipped entirely with reduced motion.
    ripple(host) {
        if (!motionEnabled(this.#settings) || !host.mapped)
            return;
        const size = Math.max(1, Math.min(host.width, host.height));
        const drop = new St.Widget({style_class: 'nova-ripple', width: size, height: size, reactive: false,
            x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER,
            scale_x: 0.3, scale_y: 0.3, opacity: 150});
        drop.set_pivot_point(0.5, 0.5);
        host.add_child(drop);
        const spread = Math.max(2, host.width / size) * 1.1;
        drop.ease({scale_x: spread, scale_y: spread, opacity: 0, duration: this.#duration(RIPPLE_DURATION),
            mode: Clutter.AnimationMode.EASE_OUT_QUAD, onStopped: () => drop.destroy()});
    }

    // The dock indicator flows between tabs: its leading edge arrives quickly
    // and its trailing edge catches up, so it stretches like a bead of liquid
    // and settles at the target width. Drawn with scale_x (pivot at its left
    // edge), so no relayout happens while it moves.
    moveIndicator(indicator, target, animate) {
        // Repeated layout passes ask for the same target; let the motion run.
        const same = this.#indicatorTarget && ['x', 'y', 'width', 'height']
            .every(key => this.#indicatorTarget[key] === target[key]);
        if (same && (this.#indicatorTimeline || indicator.opacity === 255))
            return;
        this.#indicatorTarget = target;
        this.#indicatorTimeline?.stop();
        this.#indicatorTimeline = null;
        const place = (left, right) => {
            indicator.translation_x = left;
            indicator.scale_x = Math.max(0.01, (right - left) / target.width);
        };
        indicator.set_size(target.width, target.height);
        indicator.translation_y = target.y;
        indicator.set_pivot_point(0, 0.5);
        const startLeft = indicator.translation_x;
        const startRight = startLeft + indicator.width * indicator.scale_x;
        const duration = this.#duration(INDICATOR_DURATION);
        if (!animate || !indicator.mapped || !motionEnabled(this.#settings) || duration === 0 ||
            indicator.opacity === 0) {
            place(target.x, target.x + target.width);
            indicator.opacity = 255;
            return;
        }
        const rightward = target.x >= startLeft;
        const timeline = new Clutter.Timeline({actor: indicator, duration});
        timeline.connect('new-frame', () => {
            const progress = timeline.get_progress();
            const lead = easeOutQuint(progress);
            const trail = easeOutCubic(progress);
            const left = startLeft + (target.x - startLeft) * (rightward ? trail : lead);
            const right = startRight + (target.x + target.width - startRight) * (rightward ? lead : trail);
            place(left, right);
        });
        // Interrupted or finished, the indicator always rests on its target.
        timeline.connect('stopped', () => {
            place(target.x, target.x + target.width);
            if (this.#indicatorTimeline === timeline)
                this.#indicatorTimeline = null;
        });
        this.#indicatorTimeline = timeline;
        timeline.start();
    }
}
