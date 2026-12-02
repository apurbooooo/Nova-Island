// Both Island shapes at each monitor scale in NOVA_SCALES (default 1,1.25,2).
// Pass --extra-filter org.gnome.Shell.Extensions to gnome-shell-test-tool.
// Use a 2560x1440 virtual monitor for 2x.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GdkPixbuf from 'gi://GdkPixbuf';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {sleep, waitTestWindows} from 'resource:///org/gnome/shell/ui/scripting.js';

import {IslandShape, PILL_CLEARANCE} from '../src/shared/meniscus.js';

const UUID = 'nova-island@fromapurbo';
const assert = (ok, message) => {
    if (!ok)
        throw new Error(message);
};
function find(actor, name) {
    if (actor?.name === name)
        return actor;
    for (const child of actor?.get_children() ?? []) {
        const found = find(child, name);
        if (found)
            return found;
    }
    return null;
}
async function until(condition, description, tries = 300) {
    for (let i = 0; i < tries; i++) {
        if (condition())
            return;
        await sleep(20);
    }
    throw new Error(`Timed out: ${description}`);
}

const call = (proxy, method, args) => new Promise((resolve, reject) =>
    proxy.call(method, args, Gio.DBusCallFlags.NONE, -1, null, (source, result) => {
        try {
            resolve(source.call_finish(result).deepUnpack());
        } catch (error) {
            reject(error);
        }
    }));

async function applyScale(proxy, scale) {
    const [serial, monitors, logical] = await call(proxy, 'GetCurrentState', null);
    const [[connector, , , ], modes] = monitors[0];
    const mode = modes.find(([, , , , , , props]) => props['is-current']?.deepUnpack?.() ?? props['is-current']) ?? modes[0];
    const [modeId, width, height, , , supported] = mode;
    const chosen = supported.reduce((best, value) => Math.abs(value - scale) < Math.abs(best - scale) ? value : best);
    if (Math.abs(chosen - scale) > 0.02)
        return {skipped: `${width}x${height} offers ${supported.map(v => v.toFixed(2)).join(', ')}`};
    if (logical[0]?.[2] === chosen)
        return {chosen, mode: `${width}x${height}`};
    const changed = new Promise(resolve => {
        const id = Main.layoutManager.connect('monitors-changed', () => {
            Main.layoutManager.disconnect(id);
            resolve();
        });
    });
    await call(proxy, 'ApplyMonitorsConfig', new GLib.Variant('(uua(iiduba(ssa{sv}))a{sv})', [serial, 1,
        [[0, 0, chosen, 0, true, [[connector, modeId, {}]]]], {}]));
    await changed;
    return {chosen, mode: `${width}x${height}`};
}

async function shot(x, y, width, height, path = null) {
    const stream = path ? Gio.File.new_for_path(path).replace(null, false, Gio.FileCreateFlags.NONE, null)
        : Gio.MemoryOutputStream.new_resizable();
    try {
        await new Shell.Screenshot().screenshot_area(Math.round(x), Math.round(y),
            Math.round(width), Math.round(height), stream);
    } finally {
        stream.close(null);
    }
    if (path)
        return null;
    const bytes = stream.steal_as_bytes();
    const pixbuf = GdkPixbuf.Pixbuf.new_from_stream(Gio.MemoryInputStream.new_from_bytes(bytes), null);
    const source = pixbuf.get_pixels();
    const rowLength = pixbuf.width * pixbuf.n_channels;
    const pixels = new Uint8Array(rowLength * pixbuf.height);
    for (let y = 0; y < pixbuf.height; y++)
        pixels.set(source.subarray(y * pixbuf.rowstride, y * pixbuf.rowstride + rowLength), y * rowLength);
    return pixels;
}

const title = 'NOVA maximized boundary test';
let windowProcess = null;
let keepAlive = 0;

function startTestWindow() {
    // Run a real GTK Wayland client in the isolated compositor.
    windowProcess = Gio.Subprocess.new(['gjs', '-c', `
        imports.gi.versions.Gtk = '4.0';
        const {Gtk} = imports.gi;
        const app = new Gtk.Application({application_id: 'org.gnome.Shell.Extensions'});
        app.connect('activate', () => {
            const window = new Gtk.ApplicationWindow({application: app, title: '${title}', decorated: false});
            const css = new Gtk.CssProvider();
            css.load_from_string('window { background-color: #26313d; }');
            Gtk.StyleContext.add_provider_for_display(window.get_display(), css, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
            window.maximize();
            window.present();
        });
        app.run([]);
    `], Gio.SubprocessFlags.NONE);
}

export function finish() {
    if (keepAlive)
        GLib.Source.remove(keepAlive);
    windowProcess?.force_exit();
}

export async function run() {
    // The Shell test harness expects its helper to stay on D-Bus until teardown.
    await waitTestWindows();
    keepAlive = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 5, () => {
        void waitTestWindows();
        return GLib.SOURCE_CONTINUE;
    });
    await until(() => Main.extensionManager.lookup(UUID)?.stateObj, 'extension');
    const extension = Main.extensionManager.lookup(UUID).stateObj;
    const settings = extension.getSettings();
    const directory = GLib.getenv('NOVA_TEST_SCREENSHOTS');
    const scales = (GLib.getenv('NOVA_SCALES') || '1,1.25,2').split(',').map(Number);
    const island = mode => find(mode === IslandShape.PILL ? Main.panel : Main.layoutManager.uiGroup,
        mode === IslandShape.PILL ? 'nova-island' : 'nova-island-notch');
    const preview = () => find(Main.layoutManager.uiGroup, 'nova-island-preview');
    const layer = () => find(Main.layoutManager.uiGroup, 'nova-meniscus');
    const calendar = Main.panel.statusArea.dateMenu;
    new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
    const seat = global.stage.get_context().get_backend().get_default_seat();
    const pointer = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    const move = (x, y) => pointer.notify_absolute_motion(GLib.get_monotonic_time(), x, y);
    const press = () => {
        pointer.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
        pointer.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
    };
    const proxy = Gio.DBusProxy.new_for_bus_sync(Gio.BusType.SESSION, Gio.DBusProxyFlags.NONE, null,
        'org.gnome.Mutter.DisplayConfig', '/org/gnome/Mutter/DisplayConfig', 'org.gnome.Mutter.DisplayConfig', null);
    const mutter = new Gio.Settings({schema_id: 'org.gnome.mutter'});
    if (mutter.settings_schema.has_key('experimental-features')) {
        mutter.set_strv('experimental-features', [...new Set([...mutter.get_strv('experimental-features'),
            'scale-monitor-framebuffer'])]);
    }
    await until(() => !Main.layoutManager._startingUp, 'Shell startup completed', 1800);
    Main.overview.hide();
    settings.set_boolean('hover-expand', false);
    settings.set_boolean('click-to-pin', true);
    settings.set_int('mouse-leave-delay', 300);
    settings.set_string('default-expanded-module', 'clock');
    await sleep(600);

    startTestWindow();
    const findWindow = () => global.get_window_actors().map(actor => actor.meta_window)
        .find(window => window?.get_title() === title);
    await until(() => findWindow()?.maximized_vertically, 'maximized GTK window', 600);
    const window = findWindow();
    for (const scale of scales) {
        settings.set_string('island-shape', IslandShape.PILL);
        const applied = await applyScale(proxy, scale);
        assert(!applied.skipped, `${scale}x unavailable: ${applied.skipped}`);
        Main.overview.hide();
        await until(() => !Main.overview.visible, 'desktop after scale change');
        move(5, 500);

        for (const mode of Object.values(IslandShape)) {
            settings.set_string('island-shape', mode);
            await until(() => {
                const control = island(mode);
                const shape = layer()?.novaShape;
                if (Main.overview.visible || !control?.mapped || !control.has_allocation() || !layer()?.visible ||
                    shape?.mode !== mode || layer().novaProgress !== 0)
                    return false;
                const [x] = control.get_transformed_position();
                const [width] = control.get_transformed_size();
                const monitor = Main.layoutManager.primaryMonitor;
                return Math.abs(x + width / 2 - monitor.x - monitor.width / 2) < 1 &&
                    Math.abs(x - shape.left) < 1;
            }, `reallocated compact ${mode} at ${scale}x`);
            const notch = mode === IslandShape.NOTCH;
            const [, panelY] = Main.panel.get_transformed_position();
            const line = panelY + Main.panel.get_transformed_size()[1];
            const [px, py] = island(mode).get_transformed_position();
            const [pw, ph] = island(mode).get_transformed_size();
            const shape = layer().novaShape;
            assert(notch ? shape.top === line && shape.bottom > line : shape.bottom <= line,
                `incorrect compact ${mode} placement at ${scale}x`);
            const safeTop = Math.ceil(notch ? shape.bottom : line);
            await until(() => window.get_frame_rect().y === safeTop, `${mode} maximized window boundary ${safeTop}`);
            await sleep(550);
            if (!notch) {
                const [glassWidth, glassHeight] = find(island(mode), 'nova-pill-glass').get_transformed_size();
                assert(Math.abs(glassWidth - pw) < 1 && Math.abs(glassHeight - ph) < 1,
                    `Pill glass ${glassWidth}×${glassHeight} must fill the ${pw}×${ph} compact control`);
            }
            const [, ly] = layer().get_transformed_position();
            assert(ly + layer().get_transformed_size()[1] <= safeTop + 0.01,
                `compact ${mode} actor reaches the maximized window`);

            // Align the capture to whole physical pixels for fractional scaling.
            const grid = [1, 2, 3, 4, 5, 6, 7, 8].find(k => Number.isInteger(k * scale)) ?? 1;
            const snap = value => Math.round(value / grid) * grid;
            const strip = [snap(px - 40), Math.ceil(safeTop / grid) * grid, snap(pw + 80), snap(24)];
            const withIsland = await shot(...strip);
            layer().hide();
            await sleep(80);
            const withoutLayer = await shot(...strip);
            layer().show();
            await sleep(80);
            const changed = withIsland.reduce((count, value, i) => count + Number(value !== withoutLayer[i]), 0);
            assert(withIsland.length === withoutLayer.length && changed === 0,
                `compact ${mode} changed ${changed} channels over the maximized window at ${scale}x`);
            const tag = `${mode}-${String(scale).replace('.', '_')}x`;
            if (directory)
                await shot(px - 90, panelY, pw + 180, safeTop - panelY + 34, `${directory}/${tag}-compact.png`);

            settings.set_boolean('hover-expand', true);
            move(px + pw / 2, py + ph / 2);
            await until(() => preview()?.mapped && layer().novaProgress > 0, `${mode} hover expansion`);
            if (notch)
                assert(layer().novaShape.top === line, 'notch seam moved during expansion');
            await until(() => layer().novaProgress === 1, `${mode} expansion settled`);
            const [bx, by] = preview().get_transformed_position();
            const [bw, bh] = preview().get_transformed_size();
            assert(notch ? by === line : by > line && by <= line + PILL_CLEARANCE * 2,
                `incorrect expanded ${mode} position ${by} vs panel line ${line}`);
            assert(layer().novaShape.radius > shape.radius && layer().novaShape.bottom >= by + bh - 1,
                `expanded ${mode} does not enclose its content`);

            const [cx, cy] = calendar.get_transformed_position();
            const [cw, ch] = calendar.get_transformed_size();
            const hit = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, cx + cw / 2, cy + ch / 2);
            assert(calendar.contains(hit), `calendar inaccessible during ${mode} expansion`);
            for (let y = py + ph / 2; y <= by + bh / 2; y += 4) {
                move(px + pw / 2, y);
                await sleep(8);
            }
            await sleep(350);
            assert(preview().mapped, `crossing into the ${mode} body collapsed it`);
            if (directory)
                await shot(bx - 36, panelY, bw + 72, by + bh - panelY + 27, `${directory}/${tag}-expanded.png`);

            move(cx + cw / 2, cy + ch / 2);
            await sleep(50);
            press();
            await until(() => calendar.menu.isOpen, 'calendar opens by pointer');
            calendar.menu.close();
            await until(() => !preview().visible && layer().novaProgress === 0, `collapse after opening calendar`);
            settings.set_boolean('hover-expand', false);
            move(5, 500);
            print(`PASS ${mode} ${scale}x (${applied.mode}): max-window boundary, expansion, pointer travel and calendar`);
        }
    }
    move(5, 500);
    settings.set_boolean('hover-expand', false);
    const click = mode => island(mode).emit('clicked', Clutter.BUTTON_PRIMARY);
    click(IslandShape.NOTCH);
    await until(() => layer().novaProgress > 0 && layer().novaProgress < 1, 'animated Notch opening');
    settings.set_string('island-shape', IslandShape.PILL);
    await until(() => preview().mapped && layer().novaShape.mode === IslandShape.PILL && layer().novaProgress === 1,
        'switch from Notch to Pill during expansion');
    settings.set_boolean('reduce-motion', true);
    click(IslandShape.PILL);
    assert(!preview().visible && layer().novaProgress === 0, 'Pill reduced motion did not collapse immediately');

    settings.set_string('theme', 'custom');
    settings.set_string('surface-color', '#552233');
    settings.set_string('accent-color', '#faaf83');
    settings.set_string('island-shape', IslandShape.NOTCH);
    await until(() => island(IslandShape.NOTCH).mapped && layer().novaShape.mode === IslandShape.NOTCH,
        'compact Notch ready for reduced motion');
    click(IslandShape.NOTCH);
    assert(preview().visible && layer().novaProgress === 1, 'Notch reduced motion did not settle immediately');
    settings.set_string('island-shape', IslandShape.PILL);
    await until(() => preview().mapped && layer().novaShape.mode === IslandShape.PILL && layer().novaProgress === 1,
        'live expanded Notch to Pill');
    settings.set_string('island-shape', IslandShape.NOTCH);
    await until(() => preview().mapped && layer().novaShape.mode === IslandShape.NOTCH && layer().novaProgress === 1 &&
        island(IslandShape.NOTCH).mapped, 'live expanded Pill to Notch');
    assert(settings.get_string('theme') === 'custom' && settings.get_string('surface-color') === '#552233' &&
        settings.get_string('accent-color') === '#faaf83', 'shape switching changed the custom theme');
    click(IslandShape.NOTCH);
    assert(!preview().visible && layer().novaProgress === 0, 'Notch reduced motion did not collapse immediately');

    const manager = Main.extensionManager;
    assert(manager.disableExtension(UUID), 'could not disable extension');
    const monitor = Main.layoutManager.primaryMonitor;
    await until(() => Main.layoutManager.getWorkAreaForMonitor(monitor.index).y === Main.panel.height,
        'Notch released work area on disable');
    assert(manager.enableExtension(UUID), 'could not re-enable extension');
    await until(() => island(IslandShape.NOTCH)?.mapped && layer().novaShape.mode === IslandShape.NOTCH,
        'persisted Notch after enable');
    assert(extension.getSettings().get_string('island-shape') === IslandShape.NOTCH, 'Notch selection was lost');
    print('PASS live shape switching while open, theme preservation, reduced motion and shape persistence after reload');
}
