// Motion behavior in a real GNOME Shell: module-switch transition, rapid and
// interrupted switching, no stale half-faded views, rapid pin toggling, and
// reduced motion. Run through gnome-shell-test-tool like tests/smoke.js.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {sleep} from 'resource:///org/gnome/shell/ui/scripting.js';

const UUID = 'nova-island@fromapurbo';
const IDS = ['clock', 'notifications', 'clipboard', 'emoji', 'system-monitor'];
const assert = (ok, message) => {
    if (!ok)
        throw new Error(message);
};
function find(actor, name) {
    if (actor?.name === name)
        return actor;
    for (const child of actor?.get_children() ?? []) {
        const result = find(child, name);
        if (result)
            return result;
    }
    return null;
}
async function until(condition, description) {
    for (let i = 0; i < 300; i++) {
        if (condition())
            return;
        await sleep(20);
    }
    throw new Error(`Timed out: ${description}`);
}

export async function run() {
    await until(() => Main.extensionManager.lookup(UUID)?.stateObj, 'extension');
    const settings = Main.extensionManager.lookup(UUID).stateObj.getSettings();
    const preview = () => find(Main.layoutManager.uiGroup, 'nova-island-preview');
    const island = () => find(Main.panel, 'nova-island');
    // The clock's expanded view is an unnamed St.Button around the content.
    const view = id => id === 'clock' ? find(preview(), 'nova-clock-digits')?.get_parent()?.get_parent()
        : find(preview(), `nova-${id}`);
    const tab = id => find(preview(), `nova-module-${id}`);
    const settled = actor => actor.opacity === 255 && actor.translation_x === 0;

    Main.overview.hide();
    settings.set_boolean('hover-expand', false);
    settings.set_boolean('reduce-motion', false);
    settings.set_int('mouse-leave-delay', 2000);
    settings.set_string('default-expanded-module', 'clock');
    for (const id of IDS)
        settings.set_boolean(`${id}-enabled`, true);
    await until(() => island()?.mapped, 'panel');
    await until(() => island().has_allocation() && Number.isFinite(island().get_transformed_position()[0]), 'pill layout');
    await sleep(300);
    const host = island().get_child();
    const before = host.get_n_children();
    const layer = () => find(Main.layoutManager.uiGroup, 'nova-meniscus');
    const progress = () => layer().novaProgress;
    const calendar = Main.panel.statusArea.dateMenu;
    assert(layer()?.visible && !layer().reactive && progress() === 0, 'compact Meniscus lip must be drawn, non-reactive');
    let firstProgress = null;
    const frameSignal = layer().connect('repaint', () => {
        if (firstProgress === null && progress() > 0) firstProgress = progress();
    });
    island().emit('clicked', 0);
    await until(() => preview()?.visible, 'preview shown');
    // Meniscus: the surface takes its final box at once; only the drawing moves.
    assert(!preview().get_transition('width') && !preview().get_transition('height'),
        'expansion must not animate the surface size (no per-frame relayout)');
    assert(preview().first_child.opacity < 255, 'content must wait for the shoulders to open');
    // Time-based: a slow first frame (software rendering) can skip ahead.
    await until(() => progress() > 0, 'first Meniscus frame');
    const opening = firstProgress ?? progress();
    layer().disconnect(frameSignal);
    assert(opening > 0 && opening < 0.6, `shoulders should be opening, progress ${opening}`);
    assert(preview().has_clip, 'content must be clipped to the opening silhouette');
    // The calendar shortcut beside the pill stays reachable while the island opens.
    assert(calendar?.mapped, 'the GNOME calendar shortcut must stay in the panel');
    const [cx, cy] = calendar.get_transformed_position();
    const [cw, ch] = calendar.get_transformed_size();
    // Its corner nearest the pill sits right above the Meniscus flare.
    for (const [px, py] of [[cx + cw / 2, cy + ch / 2], [cx + 1, cy + ch - 1]]) {
        const hit = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, px, py);
        assert(calendar.contains(hit), `calendar at ${px},${py} picked ${hit?.name ?? hit} during expansion`);
    }
    assert(host.get_n_children() === before + 1 && host.get_last_child().has_style_class_name('nova-ripple'),
        'activation ripple was not added to the pill');
    await until(() => progress() === 1 && preview().first_child.opacity === 255, 'settled expansion');
    assert(!preview().has_clip, 'settled surface must not keep a clip');
    await until(() => preview()?.mapped && view('clock')?.mapped, 'expanded clock');
    await until(() => host.get_n_children() === before, 'ripple removed after it fades');
    print('PASS expansion opens the Meniscus without resizing the surface; calendar stays clickable; ripple cleaned up');

    // Collapse reversal during expansion, and expansion reversal during collapse.
    island().emit('clicked', 0);
    await until(() => progress() < 0.95, 'collapse started');
    const collapsing = progress();
    island().emit('clicked', 0);
    await sleep(20);
    assert(progress() >= collapsing - 0.05 && progress() < 1, `re-expansion jumped: ${collapsing} -> ${progress()}`);
    await until(() => progress() === 1, 're-expanded');
    island().emit('clicked', 0);
    await until(() => progress() < 0.7 && progress() > 0, 'mid-collapse');
    const middle = progress();
    island().emit('clicked', 0);
    await sleep(20);
    assert(progress() >= middle - 0.05 && preview().visible, `expansion did not resume from ${middle}: ${progress()}`);
    await until(() => progress() === 1 && preview().first_child.opacity === 255, 'resumed expansion settles');
    print('PASS reversal resumes from the current shape in both directions and settles');

    // Fast repeated clicking ends in a settled, consistent state.
    for (let i = 0; i < 7; i++) {
        island().emit('clicked', 0);
        await sleep(25);
    }
    await sleep(600);
    assert((progress() === 1 && preview().visible && preview().first_child.opacity === 255) ||
        (progress() === 0 && !preview().visible), `fast clicking left progress ${progress()}`);
    if (!preview().visible) {
        island().emit('clicked', 0);
        await until(() => progress() === 1, 'reopen');
    }
    print('PASS fast repeated clicking never leaves the island between states');
    await sleep(400);
    assert(settled(view('clock')), 'initial expansion left the clock unsettled');

    // A switch to the right starts transparent and offset toward the right.
    tab('clipboard').emit('clicked', 0);
    const incoming = view('clipboard');
    assert(incoming.visible && !view('clock').visible, 'outgoing module overlaps the incoming one');
    assert(incoming.opacity < 255 && incoming.translation_x > 0, 'module switch did not start a transition');
    await until(() => settled(incoming), 'switch transition to settle');
    // Back to the left slides from the left.
    tab('notifications').emit('clicked', 0);
    assert(view('notifications').translation_x < 0, 'leftward switch is not directional');
    print('PASS module switch fades in and slides from the dock direction; outgoing view hides at once');

    // Rapid, interrupted switching: one visible view, nothing stuck mid-fade.
    for (const id of ['emoji', 'clock', 'system-monitor', 'clipboard', 'emoji', 'notifications']) {
        tab(id).emit('clicked', 0);
        await sleep(30);
    }
    await sleep(500);
    const visible = IDS.filter(id => view(id)?.visible);
    assert(visible.length === 1 && visible[0] === 'notifications', `visible after rapid switching: ${visible}`);
    assert(IDS.every(id => !view(id) || settled(view(id))), 'a view kept a stale opacity or offset');
    const indicator = find(preview(), 'nova-module-tabs').get_parent().get_first_child();
    const selectedTab = tab('notifications');
    // On screen, not just in arithmetic: the indicator covers the selected tab.
    const [indicatorX] = indicator.get_transformed_position();
    const [tabX] = selectedTab.get_transformed_position();
    assert(Math.abs(indicatorX - tabX) < 1.5, `indicator drawn at ${indicatorX}, selected tab at ${tabX}`);
    assert(indicator.has_style_class_name('nova-dock-indicator') && indicator.opacity === 255 &&
        Math.abs(indicator.scale_x - 1) < 0.01, `dock indicator not settled: scale ${indicator.scale_x}`);
    let maximumStretch = 1;
    const stretchSignal = indicator.connect('notify::scale-x', () => { maximumStretch = Math.max(maximumStretch, indicator.scale_x); });
    tab('system-monitor').emit('clicked', 0);
    await sleep(260);
    indicator.disconnect(stretchSignal);
    assert(maximumStretch > 1.05, `indicator did not stretch while travelling: ${indicator.scale_x}`);
    tab('notifications').emit('clicked', 0);
    await sleep(400);
    assert(Math.abs(indicator.get_transformed_position()[0] - selectedTab.get_transformed_position()[0]) < 1.5 &&
        Math.abs(indicator.scale_x - 1) < 0.01, 'interrupted indicator did not settle on the final tab');
    print('PASS rapid interrupted switching leaves one settled view and no stale transition state');
    print('PASS dock indicator stretches between tabs and settles on the selected tab after interruption');

    // Rapid pin/unpin toggling ends in a consistent state.
    for (let i = 0; i < 5; i++) {
        island().emit('clicked', 0);
        await sleep(40);
    }
    await sleep(700);
    const pinned = island().has_style_class_name('nova-island-pinned');
    assert(pinned === preview().visible, `pin state ${pinned} disagrees with preview visibility ${preview().visible}`);
    if (!pinned) {
        island().emit('clicked', 0);
        await until(() => preview().mapped, 'reopen');
    }
    print('PASS rapid pin/unpin toggling settles on a consistent surface state');

    // Reduced motion: switches apply immediately.
    settings.set_boolean('reduce-motion', true);
    await sleep(100);
    tab('clock').emit('clicked', 0);
    assert(view('clock').visible && settled(view('clock')), 'reduced motion still animated the switch');
    await sleep(50);
    assert(Math.abs(indicator.get_transformed_position()[0] - tab('clock').get_transformed_position()[0]) < 1.5 &&
        indicator.scale_x === 1,
        'reduced motion indicator must jump straight to the tab');
    const children = host.get_n_children();
    island().emit('clicked', 0);
    assert(host.get_n_children() === children, 'reduced motion must not add a ripple');
    island().emit('clicked', 0);
    await until(() => preview().visible, 'reopen under reduced motion');
    assert(progress() === 1 && preview().first_child.opacity === 255, 'reduced motion must present the settled state');
    island().emit('clicked', 0);
    assert(!preview().visible && progress() === 0, 'reduced motion collapse did not hide the preview immediately');
    settings.set_boolean('reduce-motion', false);
    print('PASS reduced motion applies switches, indicator, and collapse immediately with no ripple');
}
