import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {EventEmitter as EventBus} from 'resource:///org/gnome/shell/misc/signals.js';

import {ModuleScroll} from '../shared/moduleScroll.js';
import {CONTENT_TOP, IslandShape, PILL_CLEARANCE} from '../shared/meniscus.js';
import {MODULES, MODULE_ICONS, meniscusPaint} from '../shared/studio.js';
import {CHARGE_TIMING} from '../shared/battery.js';
import {IslandScrollAction} from './islandScrollAction.js';
import {AnimationEngine, motionEnabled} from './animationEngine.js';
import {MeniscusLayer} from './meniscusLayer.js';
import {notchAnchor, previewBounds} from './layoutEngine.js';
import {PanelAdapter, PanelPlacement} from './panelAdapter.js';
import {StateManager} from './stateManager.js';
import {Emphasis, applyAppearance, applyPinnedStyle, contentAlignment, emphasisFor} from './themeManager.js';
import {Theme, Tooltip} from './ui/kit.js';

const CHARGE_GLINT = '#4fe3c1';  // Meniscus cyan-green, independent of the battery level

export class IslandController {
    #lifecycle;
    #settings;
    #widgets;
    #bus = new EventBus();
    #state = new StateManager(this.#bus);
    #button;
    #notchButton;
    #preview;
    #panel;
    #placement = PanelPlacement.HIDDEN;
    #instances = new Map();
    #compactHost;
    #placeholder;
    #expandedHost;
    #moduleButtons = new Map();
    #moduleTabs;
    #dockIndicator;
    #dockScroll;
    #tooltip;
    #openPreferences;
    #selectedModule;
    #selectedCompactModule;
    #mediaPlaying = false;
    #trackSource = 0;
    #compact;
    #expanded;
    #animation;
    #meniscus;
    #borrowed = null;
    #borrowSource = 0;
    #theme;
    #layoutSource = 0;
    #leaveSource = 0;
    #previewTarget = null;
    #anchor = null;
    #shuttingDown = false;

    constructor(lifecycle, settings, widgets, openPreferences) {
        this.#lifecycle = lifecycle;
        this.#settings = settings;
        this.#widgets = widgets;
        this.#openPreferences = openPreferences;
    }

    mount() {
        const lifecycle = this.#lifecycle;
        const button = new St.Button({
            name: 'nova-island',
            style_class: 'nova-island',
            reactive: true,
            can_focus: true,
            button_mask: St.ButtonMask.PRIMARY,
            visible: false,
        });
        this.#button = button;
        const notchButton = new St.Button({
            name: 'nova-island-notch',
            style_class: 'nova-island',
            reactive: true,
            can_focus: true,
            button_mask: St.ButtonMask.PRIMARY,
            visible: false,
        });
        this.#notchButton = notchButton;
        for (const control of [button, notchButton]) {
            lifecycle.add(() => control.destroy());
            control.get_accessible().set_description('Activate to open or collapse the preview. Press Down to reach preview controls.');
            control.add_accessible_state(Atk.StateType.EXPANDABLE);
        }
        const preview = new St.Bin({
            name: 'nova-island-preview',
            style_class: 'nova-island-popover',
            visible: false,
            reactive: false,
        });
        this.#preview = preview;
        lifecycle.add(() => preview.destroy());

        const makeHost = () => new St.Widget({layout_manager: new Clutter.BinLayout(), clip_to_allocation: true});
        this.#compactHost = makeHost();
        this.#expandedHost = makeHost();
        button.set_child(this.#compactHost);
        this.#placeholder = new St.Icon({icon_name: 'open-menu-symbolic', icon_size: 14,
            x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER});
        this.#compactHost.add_child(this.#placeholder);
        for (const id of this.#widgets.ids()) {
            const widget = this.#widgets.create(id, lifecycle, peek => this.#onWidgetChanged(id, peek), this.#settings);
            if (widget.clickPreview)
                lifecycle.connect(widget.expanded, 'clicked', () => this.#activate());
            this.#instances.set(id, widget);
            this.#compactHost.add_child(widget.compact);
            this.#expandedHost.add_child(widget.expanded);
        }
        this.#expandedHost.y_expand = true;
        this.#expandedHost.style_class = 'nova-frame-content';
        const frame = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, clip_to_allocation: true,
            style_class: 'nova-frame'});
        frame.add_child(this.#expandedHost);

        // Icon dock: one recognizable glyph per module, with tooltips instead of clipped labels.
        this.#tooltip = new Tooltip(Main.layoutManager.uiGroup);
        lifecycle.add(() => this.#tooltip.actor.destroy());
        const dockWrap = new St.BoxLayout({name: 'nova-module-dock', style_class: 'nova-dock-wrap',
            x_align: Clutter.ActorAlign.CENTER});
        this.#moduleTabs = new St.BoxLayout({name: 'nova-module-tabs', style_class: 'nova-dock-row'});
        // The selected-tab highlight is one actor that travels under the row.
        this.#dockIndicator = new St.Widget({style_class: 'nova-dock-indicator', opacity: 0,
            x_align: Clutter.ActorAlign.START, y_align: Clutter.ActorAlign.START});
        const dockTrack = new St.Viewport({style_class: 'nova-dock', layout_manager: new Clutter.BinLayout()});
        dockTrack.add_child(this.#dockIndicator);
        dockTrack.add_child(this.#moduleTabs);
        const dockScroll = new St.ScrollView({hscrollbar_policy: St.PolicyType.EXTERNAL,
            vscrollbar_policy: St.PolicyType.NEVER, y_align: Clutter.ActorAlign.CENTER});
        dockScroll.set_child(dockTrack);
        this.#dockScroll = dockScroll;
        dockWrap.add_child(dockScroll);
        // Wheel switching belongs to the stable Island actors; dock icons
        // retain their existing click selection and tooltips.
        frame.add_child(dockWrap);
        for (const [id, label] of MODULES) {
            const tab = new St.Button({name: `nova-module-${id}`, accessible_name: label, can_focus: true,
                reactive: true, style_class: 'nova-dock-item',
                child: new St.Icon({icon_name: MODULE_ICONS[id] ?? 'application-x-addon-symbolic', icon_size: 16})});
            this.#moduleTabs.add_child(tab);
            this.#moduleButtons.set(id, tab);
            this.#tooltip.attach(tab, label);
            lifecycle.connect(tab, 'key-focus-in', () => this.#revealTab(tab));
            // The row notifies before its children move; follow the selected tab itself.
            lifecycle.connect(tab, 'notify::allocation', () => {
                if (tab.has_style_class_name('nova-media-selected'))
                    this.#syncIndicator(false);
            });
            lifecycle.connect(tab, 'clicked', () => {
                this.#cancelTrackTimer();
                this.#selectedModule = id;
                this.#onWidgetChanged();
            });
        }
        const separator = new St.Widget({style_class: 'nova-dock-separator', y_expand: true});
        dockWrap.add_child(separator);
        const preferences = new St.Button({name: 'nova-settings', accessible_name: 'NOVA Island Settings',
            child: new St.Icon({icon_name: 'emblem-system-symbolic', icon_size: 16}),
            reactive: true, can_focus: true, style_class: 'nova-dock-item', y_align: Clutter.ActorAlign.CENTER});
        this.#tooltip.attach(preferences, 'Settings');
        dockWrap.add_child(preferences);
        lifecycle.connect(preferences, 'clicked', () => {
            this.#collapseImmediately();
            this.#openPreferences();
        });
        preview.set_child(frame);
        Main.layoutManager.addChrome(preview);
        // Shell 51 hosts native banners in this sibling above the panel.
        Main.layoutManager.uiGroup.set_child_below_sibling(preview, Main.messageTray);
        lifecycle.add(() => Main.layoutManager.removeChrome(preview));
        // The silhouette is drawn beneath the preview by one non-reactive layer.
        this.#meniscus = new MeniscusLayer(Main.layoutManager.uiGroup, preview, this.#compactHost);
        lifecycle.add(() => this.#meniscus.destroy());
        Main.layoutManager.addChrome(notchButton);
        Main.layoutManager.uiGroup.set_child_above_sibling(notchButton, preview);
        lifecycle.add(() => Main.layoutManager.removeChrome(notchButton));
        this.#animation = new AnimationEngine(preview, this.#meniscus, this.#settings, this.#compactHost);
        for (const property of ['x', 'y', 'width', 'height', 'visible'])
            lifecycle.connect(preview, `notify::${property}`, () => this.#syncMeniscus());
        this.#theme = St.ThemeContext.get_for_stage(global.stage);

        const queueLayout = () => this.#queueLayout();
        this.#panel = new PanelAdapter(Main.panel, Main.layoutManager, button, lifecycle,
            queueLayout, () => this.#collapseImmediately());
        Main.ctrlAltTabManager.addGroup(button, 'NOVA Island', 'preferences-system-time-symbolic', {
            focusCallback: () => this.#compactControl.grab_key_focus(),
        });

        this.#bindInput();
        lifecycle.connect(this.#bus, 'state-changed', () => this.#render(true));
        lifecycle.connect(button, 'notify::allocation', queueLayout);
        // The surface is styled inline, so CSS :hover/:focus cannot reach it.
        for (const control of [button, notchButton]) {
            for (const signal of ['key-focus-in', 'key-focus-out', 'notify::hover'])
                lifecycle.connect(control, signal, () => this.#paintSurfaces());
        }
        lifecycle.connect(Main.layoutManager, 'monitors-changed', queueLayout);
        lifecycle.connect(global.display, 'workareas-changed', queueLayout);
        lifecycle.connect(global.display, 'in-fullscreen-changed', queueLayout);
        lifecycle.connect(Main.overview, 'showing', () => this.#syncLayout());
        lifecycle.connect(Main.overview, 'hidden', queueLayout);
        lifecycle.connect(Main.sessionMode, 'updated', queueLayout);
        lifecycle.connect(this.#theme, 'notify::scale-factor', queueLayout);
        lifecycle.connect(Main.layoutManager, 'system-modal-opened', () => this.#collapseImmediately());
        for (const signal of ['notify::reduced-motion', 'notify::enable-animations'])
            lifecycle.connect(St.Settings.get(), signal, () => this.#render(false));
        // Shell destroys its panel before running the remaining shutdown handlers.
        lifecycle.connect(Main.panel, 'destroy', () => this.#stopScheduling());
        lifecycle.connect(global, 'shutdown', () => this.#stopScheduling());
        this.#settings.observe(lifecycle, key => this.#onSettingsChanged(key));
        this.#updateWidgets();
        this.#updateAppearance();
        lifecycle.add(() => this.#animation.hide());
        lifecycle.add(() => this.#cancelCollapse());
        lifecycle.add(() => this.#stopScheduling());
        lifecycle.add(() => this.#endBorrow());
        this.#syncLayout();
    }

    get #isNotch() {
        return this.#settings.islandShape === IslandShape.NOTCH;
    }

    get #compactControl() {
        return this.#isNotch ? this.#notchButton : this.#button;
    }

    #bindInput() {
        const lifecycle = this.#lifecycle;
        for (const actor of [this.#button, this.#notchButton, this.#preview]) {
            const wheel = new ModuleScroll();
            actor.add_action_full('nova-island-wheel', Clutter.EventPhase.CAPTURE,
                new IslandScrollAction(event => this.#onIslandScroll(actor, event, wheel)));
            const motion = new Clutter.MotionController();
            actor.add_action(motion);
            lifecycle.connect(motion, 'enter', () => {
                this.#cancelCollapse();
                this.#cancelTrackTimer();
                if (actor === this.#compactControl && this.#expanded && !this.#panel.calendarOpen &&
                    this.#settings.get('hover-expand', true))
                    this.#state.hover();
            });
            lifecycle.connect(motion, 'leave', () => {
                wheel.reset();
                this.#scheduleCollapse();
            });
            const keys = new Clutter.KeyController();
            actor.add_action(keys);
            lifecycle.connect(keys, 'key-press', () => this.#onKeyPress(actor, keys));
        }
        for (const control of [this.#button, this.#notchButton]) {
            lifecycle.connect(control, 'clicked', () => {
                this.#activate();
                this.#animation.ripple(this.#compactHost);
            });
        }
    }

    #syncIndicator(animate) {
        const indicator = this.#dockIndicator;
        const tab = [...this.#moduleButtons.values()].find(button => button.has_style_class_name('nova-media-selected'));
        // Restyling the selected tab queues a relayout; its last box stays valid.
        const box = tab?.visible ? tab.get_allocation_box() : null;
        if (!box || box.x2 - box.x1 <= 0) {
            indicator.opacity = 0;
            return;
        }
        // Translate from the indicator's own slot to the tab's slot in the track;
        // the viewport places its children itself, so both boxes are measured.
        // A short accent rule under the selected glyph (Meniscus rail).
        const row = this.#moduleTabs.get_allocation_box();
        const slot = indicator.get_allocation_box();
        const height = Math.max(2, Math.round(2 * this.#theme.scale_factor));
        this.#animation.moveIndicator(indicator, {x: row.x1 + box.x1 - slot.x1,
            y: row.y1 + box.y2 - slot.y1 - height, width: box.x2 - box.x1, height}, animate);
    }

    #isIslandScrollTarget(actor, event) {
        // Capture is already scoped to the control's reactive event path.
        // PickMode.ALL can return the glass above it or a decorative child.
        if (actor !== this.#preview)
            return actor === this.#compactControl;

        const [x, y] = event.get_coords();
        // Pick ALL includes non-reactive text and backgrounds. Using only the
        // reactive event source could mistake a module's body for empty space.
        const hit = global.stage.get_actor_at_pos(Clutter.PickMode.ALL, x, y);
        let header = false;
        let node = hit;
        for (; node && node !== actor; node = node.get_parent()) {
            if (node instanceof St.ScrollView || node instanceof St.Button ||
                node instanceof St.Entry || node.reactive || node.can_focus ||
                node === this.#moduleTabs || node.has_style_class_name?.('nova-dock-wrap'))
                return false;
            header ||= node.has_style_class_name?.('nova-header') ?? false;
        }
        if (node !== actor)
            return false;
        // Only structural background or a non-interactive header is opt-in.
        // Other module content remains untouched even without a ScrollView.
        return header || hit === actor || hit === actor.get_child() ||
            hit === this.#expandedHost || hit === this.#expanded?.expanded;
    }

    #onIslandScroll(actor, event, wheel) {
        if (event.type() !== Clutter.EventType.SCROLL || this.#shuttingDown ||
            !this.#state.visible || !this.#isIslandScrollTarget(actor, event))
            return Clutter.EVENT_PROPAGATE;

        const compact = actor === this.#compactControl;
        const candidates = this.#widgets.candidates(this.#instances, this.#settings,
            compact ? 'compact' : 'expanded', compact);
        if (candidates.length < 2)
            return Clutter.EVENT_PROPAGATE;

        let dx = 0;
        let dy = 0;
        switch (event.get_scroll_direction()) {
        case Clutter.ScrollDirection.DOWN: dy = 1; break;
        case Clutter.ScrollDirection.UP: dy = -1; break;
        case Clutter.ScrollDirection.SMOOTH: [dx, dy] = event.get_scroll_delta(); break;
        default: return Clutter.EVENT_PROPAGATE;
        }
        if (!Number.isFinite(dy) || !dy || Math.abs(dx) > Math.abs(dy))
            return Clutter.EVENT_PROPAGATE;

        // Mutter may emit a discrete companion to smooth input. Own the
        // gesture here, but never count that emulated event a second time.
        if (event.get_flags() & Clutter.EventFlags.FLAG_POINTER_EMULATED)
            return Clutter.EVENT_STOP;
        const step = wheel.step(dx, dy, GLib.get_monotonic_time() / 1000);
        if (step) {
            const current = candidates.findIndex(([, widget]) =>
                widget === (compact ? this.#compact : this.#expanded));
            const index = current < 0 ? (step > 0 ? 0 : candidates.length - 1)
                : (current + step + candidates.length) % candidates.length;
            const [id] = candidates[index];
            this.#cancelTrackTimer();
            this.#cancelCollapse();
            this.#selectedCompactModule = id;
            this.#selectedModule = id;
            this.#tooltip.hide();
            this.#onWidgetChanged();
            const tab = this.#moduleButtons.get(id);
            if (tab?.mapped)
                this.#revealTab(tab);
        }
        // Accumulation and burst suppression belong to this eligible vertical
        // gesture too. Horizontal, outside, content and single-module events
        // propagate unchanged.
        return Clutter.EVENT_STOP;
    }

    #revealTab(tab) {
        const adjustment = this.#dockScroll.hadjustment;
        const {x1, x2} = tab.get_allocation_box();
        if (x1 < adjustment.value)
            adjustment.value = x1;
        else if (x2 > adjustment.value + adjustment.page_size)
            adjustment.value = x2 - adjustment.page_size;
    }

    #activate() {
        this.#cancelCollapse();
        this.#cancelTrackTimer();
        if (this.#expanded && !this.#panel.calendarOpen)
            this.#state.activate(this.#settings.get('click-to-pin', true));
    }

    #onKeyPress(actor, keys) {
        const [hasKey, symbol] = keys.get_key();
        if (!hasKey || !this.#state.expanded)
            return Clutter.EVENT_PROPAGATE;
        if (symbol === Clutter.KEY_Escape) {
            this.#cancelCollapse();
            this.#state.collapse();
            if (actor === this.#preview)
                this.#compactControl.grab_key_focus();
            return Clutter.EVENT_STOP;
        }
        if (actor === this.#compactControl && symbol === Clutter.KEY_Down &&
            this.#preview.navigate_focus(null, St.DirectionType.TAB_FORWARD, false)) {
            this.#cancelTrackTimer();
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    #cancelTrackTimer() {
        if (this.#trackSource) {
            GLib.Source.remove(this.#trackSource);
            this.#trackSource = 0;
        }
    }

    #trackPreview(id, duration) {
        if (!this.#state.visible || this.#state.expanded || this.#panel.calendarOpen ||
            (id === 'media' && !this.#settings.get('track-previews', false)) ||
            (id === 'notifications' && !this.#settings.get('notifications-auto-expand', true)) ||
            !this.#widgets.candidates(this.#instances, this.#settings, 'expanded').some(([key]) => key === id))
            return;
        this.#cancelTrackTimer();
        this.#selectedModule = id;
        this.#updateWidgets();
        this.#state.hover();
        this.#trackSource = GLib.timeout_add_once(GLib.PRIORITY_DEFAULT,
            duration ?? this.#settings.get('track-preview-duration', 3500), () => {
                this.#trackSource = 0;
                if (!this.#state.pinned)
                    this.#state.collapse();
            });
    }

    #scheduleCollapse() {
        this.#cancelCollapse();
        const selected = this.#selectedModule || this.#selectedCompactModule;
        if (this.#shuttingDown || (!selected && (!this.#state.expanded || this.#state.pinned)))
            return;

        const delay = this.#settings.mouseLeaveDelay;
        if (delay === 0) {
            this.#collapseAfterLeave();
            return;
        }

        this.#leaveSource = GLib.timeout_add_once(GLib.PRIORITY_DEFAULT, delay, () => {
            this.#leaveSource = 0;
            this.#collapseAfterLeave();
        });
    }

    #collapseAfterLeave() {
        const [x, y] = global.get_pointer();
        const actor = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x, y);
        if (actor && (this.#compactControl.contains(actor) || this.#preview.contains(actor)))
            return;

        if (this.#state.expanded) {
            this.#state.collapse();
        } else {
            this.#resetModuleSelection();
            this.#updateAccessibleName();
            this.#queueLayout();
        }
    }

    #cancelCollapse() {
        if (this.#leaveSource === 0)
            return;

        GLib.Source.remove(this.#leaveSource);
        this.#leaveSource = 0;
    }

    #collapseImmediately() {
        if (this.#shuttingDown)
            return;

        this.#cancelCollapse();
        this.#cancelTrackTimer();
        if (this.#state.expanded)
            this.#state.collapse();
        else
            this.#resetModuleSelection();
        this.#animation.hide();
    }

    #updateAppearance() {
        const tokens = this.#settings.appearance;
        if (this.#isNotch)
            this.#expandedHost.add_style_class_name('nova-frame-content-notch');
        else
            this.#expandedHost.remove_style_class_name('nova-frame-content-notch');
        Theme.set(tokens);
        const alignment = contentAlignment(this.#settings.get('content-alignment', 'center'));
        for (const widget of this.#instances.values())
            widget.applyTheme?.(tokens, alignment);
        this.#paintSurfaces(tokens);
    }

    #paintSurfaces(tokens = this.#settings.appearance) {
        const button = this.#compactControl;
        const emphasis = emphasisFor(button.has_key_focus(), this.#state.pinned, button.hover, this.#state.expanded);
        for (const actor of [this.#button, this.#notchButton, this.#preview])
            applyAppearance(actor, tokens);
        this.#meniscus.setPaint(meniscusPaint(tokens, emphasis));
        this.#syncAccent(tokens);
    }

    // The edge light takes the artwork's colour while Media is open.
    #syncAccent(tokens = this.#settings.appearance) {
        const media = this.#instances.get('media');
        const themeAccent = tokens['accent-color'];
        const mediaAccent = media?.accent || themeAccent;
        const mediaOpen = media && this.#expanded === media;
        const mediaEdge = this.#state.expanded ? mediaOpen : media && this.#compact === media;
        const animate = motionEnabled(this.#settings) && this.#settings.get('media-animations', true);
        this.#meniscus.setMediaPaint(mediaEdge ? mediaAccent : themeAccent, mediaAccent,
            mediaOpen ? media.backdrop : null, animate, color => media?.paintAccent(color));
    }

    #panelRect() {
        const [x, y] = Main.panel.get_transformed_position();
        const [width, height] = Main.panel.get_transformed_size();
        return {x, y, width, height};
    }

    #notchBounds(panel, workArea, scale) {
        return notchAnchor(panel, workArea, this.#anchor, this.#settings.layout.horizontalOffset, scale,
            this.#panel.notchObstacles());
    }

    #syncMeniscus() {
        const button = this.#button;
        if (this.#shuttingDown || !button.mapped)
            return;
        if (button.has_allocation()) {
            const [x, y] = button.get_transformed_position();
            const [width, height] = button.get_transformed_size();
            if (width > 0 && height > 0)
                this.#anchor = {x, y, width, height};
        }
        if (!this.#anchor)
            return;
        const scale = this.#theme.scale_factor;
        const notch = this.#isNotch;
        const {primaryMonitor: monitor} = Main.layoutManager;
        const panel = notch ? this.#panelRect() : null;
        const compact = notch && monitor
            ? this.#notchBounds(panel, Main.layoutManager.getWorkAreaForMonitor(monitor.index), scale)
            : this.#anchor;
        if (!compact || !monitor) {
            this.#notchButton.hide();
            this.#meniscus.visible = false;
            return;
        }
        if (notch) {
            this.#notchButton.set_position(compact.x, compact.y);
            this.#notchButton.set_size(compact.width, compact.height);
        }
        const preview = this.#preview;
        const expanded = preview.visible || this.#state.expanded
            ? {x: notch ? compact.x + (compact.width - preview.width) / 2 : preview.x,
                y: preview.y, width: preview.width, height: preview.height}
            : compact;
        this.#meniscus.setGeometry({mode: this.#settings.islandShape, compact, expanded,
            radius: this.#settings.appearance['border-radius'] * scale, scale});
        this.#notchButton.visible = notch;
        this.#meniscus.visible = true;
    }

    // A new notification briefly takes the compact slot, then hands it back
    // to whatever was there; selections, playback and timers are untouched.
    #borrowCompact(id, duration) {
        this.#endBorrow();
        this.#borrowed = id;
        this.#borrowSource = GLib.timeout_add_once(GLib.PRIORITY_DEFAULT, duration, () => {
            this.#borrowSource = 0;
            this.#borrowed = null;
            // Re-render restores the widget's own compact text, then the slot returns.
            this.#instances.get(id)?.configure?.();
            this.#onWidgetChanged();
        });
    }

    #endBorrow() {
        if (this.#borrowSource)
            GLib.Source.remove(this.#borrowSource);
        this.#borrowSource = 0;
        this.#borrowed = null;
    }

    #resetModuleSelection() {
        if (!this.#selectedModule && !this.#selectedCompactModule)
            return;

        this.#selectedModule = null;
        this.#selectedCompactModule = null;
        this.#updateWidgets();
    }

    #updateWidgets() {
        // Explicit wheel selection is independent of automatic compact visibility.
        // Invalidated selections fall back to the original priority rules.
        const manual = this.#widgets.candidates(this.#instances, this.#settings, 'compact', true)
            .find(([id]) => id === this.#selectedCompactModule);
        if (!manual)
            this.#selectedCompactModule = null;
        const borrowed = this.#borrowed && this.#widgets.candidates(this.#instances, this.#settings, 'compact', true)
            .find(([id]) => id === this.#borrowed);
        this.#compact = borrowed?.[1] ?? manual?.[1] ?? this.#widgets.select(this.#instances, this.#settings, 'compact');
        const expanded = this.#widgets.candidates(this.#instances, this.#settings, 'expanded');
        const selected = expanded.find(([id]) => id === (this.#selectedModule ?? this.#selectedCompactModule)) ?? expanded[0];
        const previous = this.#expanded;
        this.#expanded = selected?.[1] ?? null;
        // The landscape monitor must fill the surface even after a narrower
        // module has cached its natural width in the parent layout chain.
        for (const host of [this.#expandedHost, this.#preview.get_child()]) {
            if (this.#expanded?.fillWidth)
                host.x_expand = true;
            else
                host.x_expand_set = false;
        }
        for (const [id, tab] of this.#moduleButtons) {
            tab.visible = expanded.length > 1 && expanded.some(([key]) => key === id);
            if (selected?.[0] === id) {
                tab.add_style_class_name('nova-media-selected');
                tab.style = `color: ${Theme.accent}; background-color: transparent;`;
            } else {
                tab.remove_style_class_name('nova-media-selected');
                tab.style = null;
            }
        }
        this.#dockIndicator.style = `background-color: ${Theme.accent}; box-shadow: 0 0 6px ${Theme.accent};`;
        this.#syncIndicator(this.#state.expanded && this.#preview.visible);
        this.#dockScroll.visible = this.#moduleButtons.size > 0 && expanded.length > 1;
        this.#dockScroll.get_parent().get_children()[1].visible = this.#dockScroll.visible;
        for (const widget of this.#instances.values()) {
            widget.compact.visible = widget === this.#compact;
            widget.expanded.visible = widget === this.#expanded;
            // A view hidden mid-switch must not keep a half-faded state.
            if (widget !== this.#expanded && (widget.expanded.opacity !== 255 || widget.expanded.translation_x !== 0)) {
                widget.expanded.remove_all_transitions();
                widget.expanded.opacity = 255;
                widget.expanded.translation_x = 0;
            }
        }
        if (previous && this.#expanded && previous !== this.#expanded && this.#state.expanded) {
            const ids = [...this.#instances.keys()];
            const order = id => ids.indexOf(id);
            const from = ids.find(id => this.#instances.get(id) === previous);
            this.#animation.switchContent(this.#expanded.expanded, Math.sign(order(selected[0]) - order(from)));
        }
        this.#placeholder.visible = !this.#compact;
        this.#syncAccent();
        if (!this.#expanded)
            this.#collapseImmediately();
    }

    #onWidgetChanged(id, peek) {
        if (this.#shuttingDown || !this.#animation)
            return;
        if (peek === 'close') {
            this.#collapseImmediately();
            return;
        }
        if (id === 'clock' && ['layout', 'charging', 'discharging'].includes(peek)) {
            this.#onCharging(peek);
            return;
        }
        if (peek === 'preferences') {
            this.#collapseImmediately();
            this.#openPreferences();
            return;
        }
        if (id === 'media') {
            const playing = this.#instances.get(id).playing;
            if (playing !== this.#mediaPlaying) {
                this.#mediaPlaying = playing;
                this.#selectedCompactModule = null;
                if (!this.#state.expanded)
                    this.#selectedModule = null;
            }
            if (this.#trackSource && this.#selectedModule === id && !playing)
                this.#state.collapse();
        }
        if (id === 'notifications' && peek && !this.#state.expanded)
            this.#borrowCompact(id, typeof peek === 'number' ? peek : 3500);
        this.#updateWidgets();
        if (peek)
            this.#trackPreview(id, typeof peek === 'number' ? peek : undefined);
        this.#updateAccessibleName();
        this.#queueLayout();
    }

    // The charger was connected or removed. The clock borrows the compact slot
    // for its announcement only while the island is compact; an expanded or
    // pinned island keeps its module and only shows the edge reflection.
    #onCharging(peek) {
        // Called from the announcement's frame callback, before this frame's
        // layout: sizing now (not at idle) keeps the glass in step with the content.
        if (peek === 'layout') {
            this.#syncLayout();
            return;
        }
        const clock = this.#instances.get('clock');
        if (peek === 'discharging') {
            if (this.#borrowed === 'clock') {
                this.#endBorrow();
                this.#updateWidgets();
            }
            return;
        }
        if (!motionEnabled(this.#settings) || !this.#settings.get('battery-animation', true))
            return;
        this.#meniscus.glint(CHARGE_GLINT, Math.round(CHARGE_TIMING.sweep * 100 / this.#settings.motion.speed));
        if (this.#state.expanded || this.#state.pinned || !this.#compactControl.mapped)
            return;
        this.#borrowCompact('clock', 0);
        this.#updateWidgets();
        const duration = clock.announce();
        if (duration > 0)
            this.#borrowCompact('clock', duration);
        else
            this.#endBorrow();
        this.#updateWidgets();
        this.#updateAccessibleName();
    }

    #onSettingsChanged(key) {
        if (this.#shuttingDown)
            return;

        if (key === 'mouse-leave-delay' && this.#leaveSource !== 0)
            this.#scheduleCollapse();
        if (key === 'reduce-motion')
            this.#render(false);
        if (key.startsWith('media-') || key.startsWith('lyrics-') || [
            'default-player', 'last-player', 'player-priority', 'artwork-size',
            'remote-artwork', 'visualizer-intensity', 'reduce-motion',
        ].includes(key))
            this.#instances.get('media')?.configure();
        if (key.startsWith('notifications-'))
            this.#instances.get('notifications')?.configure();
        if (key.startsWith('productivity-') && !['productivity-state', 'productivity-focus-active'].includes(key))
            this.#instances.get('productivity')?.configure();
        for (const id of ['clipboard', 'emoji', 'screenshot', 'system-monitor', 'quick-settings']) {
            if (key.startsWith(`${id}-`))
                this.#instances.get(id)?.configure();
        }
        if (key === 'track-previews' && this.#trackSource && !this.#settings.get('track-previews'))
            this.#collapseImmediately();
        this.#updateAppearance();
        this.#updateWidgets();
        this.#updateAccessibleName();
        if (key === 'island-shape') {
            const focus = this.#button.has_key_focus() || this.#notchButton.has_key_focus();
            this.#render(false);
            if (focus)
                this.#compactControl.grab_key_focus();
        }
        this.#queueLayout();
    }

    #bounds() {
        const {primaryMonitor} = Main.layoutManager;
        const button = this.#button;
        if (!primaryMonitor || !button.mapped)
            return null;
        // A pending relayout (restyle, ripple) must not cost the first
        // expansion its anchor: the mapped pill's last allocation is valid.
        if (button.has_allocation() || !this.#anchor) {
            const [x, y] = button.get_transformed_position();
            const [width, height] = button.get_transformed_size();
            if ([x, y, width, height].every(Number.isFinite))
                this.#anchor = {x, y, width, height};
        }
        // Metadata and icon changes invalidate allocation before the next frame.
        // Use the last mapped anchor while the panel is waiting to relayout.
        if (!this.#anchor)
            return null;

        const workArea = Main.layoutManager.getWorkAreaForMonitor(primaryMonitor.index);
        const notch = this.#isNotch;
        const scale = this.#theme.scale_factor;
        const layout = this.#settings.layout;
        const panel = this.#panelRect();
        const anchor = notch ? this.#notchBounds(panel, workArea, scale) : this.#anchor;
        if (!anchor)
            return null;
        const {x: anchorX, y: anchorY, width: anchorWidth, height: anchorHeight} = anchor;
        const top = !notch && this.#placement === PanelPlacement.FLOATING
            ? anchorY + anchorHeight : panel.y + panel.height;
        layout.topOffset = notch ? 0 : PILL_CLEARANCE;
        layout.expandedHeight += CONTENT_TOP;
        if (this.#expanded?.lyricsOpen) {
            layout.expandedWidth = this.#settings.get('lyrics-width', 620);
            layout.expandedHeight = this.#settings.get('lyrics-height', 540) + CONTENT_TOP;
        } else if (this.#expanded?.fit) {
            // Size to the module's content: the configured width is a floor and the
            // configured height is a floor for the maximum before scrolling.
            const {minWidth = 0, minHeight = 140, maxHeight = 520} = this.#expanded.fit;
            layout.expandedWidth = Math.max(layout.expandedWidth, minWidth);
            // The surface carries an explicit animated size, so measure its child.
            const node = this.#preview.get_theme_node();
            const inner = node.adjust_for_width(layout.expandedWidth * scale);
            const [, childNatural] = this.#preview.get_child().get_preferred_height(inner);
            const [, natural] = node.adjust_preferred_height(childNatural, childNatural);
            layout.expandedHeight = Math.max(minHeight + CONTENT_TOP,
                Math.min(Number.isFinite(natural) ? Math.ceil(natural / scale) : layout.expandedHeight, Math.max(maxHeight, layout.expandedHeight)));
        }
        const bounds = previewBounds(workArea, top, anchorX + anchorWidth / 2, layout, scale,
            {panelAnchored: this.#placement === PanelPlacement.PANEL || notch, fixedCenter: notch});
        if (bounds && !Object.values(bounds).every(Number.isFinite)) {
            return this.#previewTarget;
        }
        return bounds;
    }

    #queueLayout() {
        if (this.#shuttingDown || this.#layoutSource !== 0)
            return;

        this.#layoutSource = GLib.idle_add_once(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this.#layoutSource = 0;
            this.#syncLayout();
        });
    }

    #stopScheduling() {
        this.#shuttingDown = true;
        this.#cancelTrackTimer();
        this.#cancelCollapse();
        if (this.#layoutSource !== 0) {
            GLib.Source.remove(this.#layoutSource);
            this.#layoutSource = 0;
        }
    }

    #syncLayout() {
        if (this.#shuttingDown)
            return;

        const monitor = Main.layoutManager.primaryMonitor;
        const allowed = (this.#compact || this.#expanded) && monitor && !monitor.inFullscreen && !Main.overview.visible &&
            Main.sessionMode.hasWindows && !Main.sessionMode.isLocked;
        const workArea = allowed ? Main.layoutManager.getWorkAreaForMonitor(monitor.index) : null;
        const layout = this.#settings.layout;
        // The clock's charging announcement widens the compact island briefly.
        if (!this.#state.expanded)
            layout.compactWidth += this.#compact?.compactBoost ?? 0;
        const placement = this.#panel.sync(allowed ? monitor : null, workArea,
            layout, this.#theme.scale_factor);
        if (placement !== this.#placement) {
            this.#placement = placement;
            this.#anchor = null;
            this.#collapseImmediately();
        }

        const available = placement === PanelPlacement.PANEL || placement === PanelPlacement.FLOATING;
        this.#syncMeniscus();
        if (this.#state.setAvailable(available) || !this.#state.expanded)
            return;

        const target = this.#bounds();
        if (target && (!this.#previewTarget ||
            Object.keys(target).some(key => target[key] !== this.#previewTarget[key]))) {
            if (this.#previewTarget && this.#preview.visible) {
                this.#previewTarget = target;
                this.#animation.resize(target);
            } else {
                this.#render(false);
            }
        }
    }

    #updateAccessibleName() {
        if (this.#shuttingDown)
            return;

        const widget = this.#state.expanded ? this.#expanded : this.#compact ?? this.#expanded;
        this.#compactControl.accessible_name = widget
            ? `NOVA Island, ${widget.describe(this.#state.expanded)}` : 'NOVA Island';
    }

    #render(animate) {
        if (this.#shuttingDown)
            return;

        const button = this.#button;
        if (!this.#state.visible) {
            this.#cancelCollapse();
            this.#cancelTrackTimer();
            this.#resetModuleSelection();
            this.#animation.hide();
            this.#previewTarget = null;
            button.hide();
            this.#notchButton.hide();
            this.#meniscus.visible = false;
            return;
        }

        const control = this.#compactControl;
        if (this.#compactHost.get_parent() !== control) {
            this.#compactHost.get_parent().set_child(null);
            control.set_child(this.#compactHost);
        }
        button.reactive = button.can_focus = control === button;
        if (control === button)
            this.#notchButton.hide();
        const expanded = this.#state.expanded;
        if (!expanded) {
            this.#tooltip.hide();
            this.#cancelTrackTimer();
            if (this.#previewTarget || this.#preview.visible)
                this.#resetModuleSelection();
        }
        const target = expanded || this.#preview.visible ? this.#bounds() : null;
        if (!target)
            this.#animation.hide();
        else if (!animate || expanded !== Boolean(this.#previewTarget))
            this.#animation.present(target, expanded, animate, this.#expanded?.expanded);
        this.#previewTarget = expanded ? target : null;
        // Content-fitted modules settle their size once styled and allocated.
        if (expanded && this.#expanded?.fit)
            this.#queueLayout();

        applyPinnedStyle(control, this.#state.pinned);
        applyPinnedStyle(this.#preview, this.#state.pinned);
        if (expanded)
            control.add_accessible_state(Atk.StateType.EXPANDED);
        else
            control.remove_accessible_state(Atk.StateType.EXPANDED);
        this.#updateAppearance();
        this.#updateAccessibleName();
        button.show();
        this.#syncMeniscus();
    }
}
