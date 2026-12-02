// The Meniscus panel boundary at each monitor scale in NOVA_SCALES (default
// "1,1.25,2"): the compact island paints nothing below the panel (pixel
// comparison), the expanded body hangs from the panel line, the pointer can
// cross pill -> body without collapsing, and the GNOME calendar shortcut stays
// reachable during expansion and by a real pointer click.
// Run through gnome-shell-test-tool; for 2x use a 2560x1440 virtual monitor
// (the fixed 1280x720 one only offers scales up to 1.25 or 1.5).
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GdkPixbuf from 'gi://GdkPixbuf';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {sleep} from 'resource:///org/gnome/shell/ui/scripting.js';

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
    const [serial, monitors] = await call(proxy, 'GetCurrentState', null);
    const [[connector, , , ], modes] = monitors[0];
    const mode = modes.find(([, , , , , , props]) => props['is-current']?.deepUnpack?.() ?? props['is-current']) ?? modes[0];
    const [modeId, width, height, , , supported] = mode;
    const chosen = supported.reduce((best, value) => Math.abs(value - scale) < Math.abs(best - scale) ? value : best);
    if (Math.abs(chosen - scale) > 0.02)
        return {skipped: `${width}x${height} offers ${supported.map(v => v.toFixed(2)).join(', ')}`};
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

async function shot(stage, x, y, width, height, path = null) {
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
    return GdkPixbuf.Pixbuf.new_from_stream(Gio.MemoryInputStream.new_from_bytes(bytes), null)
        .get_pixels();
}

export async function run() {
    await until(() => Main.extensionManager.lookup(UUID)?.stateObj, 'extension');
    const settings = Main.extensionManager.lookup(UUID).stateObj.getSettings();
    const directory = GLib.getenv('NOVA_TEST_SCREENSHOTS');
    const scales = (GLib.getenv('NOVA_SCALES') || '1,1.25,2').split(',').map(Number);
    const island = () => find(Main.panel, 'nova-island');
    const preview = () => find(Main.layoutManager.uiGroup, 'nova-island-preview');
    const layer = () => find(Main.layoutManager.uiGroup, 'nova-meniscus');
    const calendar = () => Main.panel.statusArea.dateMenu;
    const seat = global.stage.get_context().get_backend().get_default_seat();
    new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
    const pointer = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    const move = (x, y) => pointer.notify_absolute_motion(GLib.get_monotonic_time(), x, y);
    const press = () => {
        pointer.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
        pointer.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
    };
    const proxy = Gio.DBusProxy.new_for_bus_sync(Gio.BusType.SESSION, Gio.DBusProxyFlags.NONE, null,
        'org.gnome.Mutter.DisplayConfig', '/org/gnome/Mutter/DisplayConfig', 'org.gnome.Mutter.DisplayConfig', null);
    // Older Mutter gates fractional scales behind framebuffer scaling.
    const mutter = new Gio.Settings({schema_id: 'org.gnome.mutter'});
    if (mutter.settings_schema.has_key('experimental-features')) {
        mutter.set_strv('experimental-features', [...new Set([...mutter.get_strv('experimental-features'),
            'scale-monitor-framebuffer'])]);
    }
    Main.overview.hide();
    settings.set_boolean('hover-expand', true);
    settings.set_boolean('click-to-pin', true);
    settings.set_int('mouse-leave-delay', 300);
    settings.set_string('default-expanded-module', 'clock');
    await sleep(600);

    for (const scale of scales) {
        const applied = await applyScale(proxy, scale);
        if (applied.skipped) {
            print(`SKIP ${scale}x: ${applied.skipped}`);
            continue;
        }
        move(5, 600);
        await until(() => island()?.mapped && island().has_allocation() && layer()?.visible, `island at ${scale}x`);
        await sleep(600);
        const [, panelY] = Main.panel.get_transformed_position();
        const line = panelY + Main.panel.get_transformed_size()[1];
        const [px, py] = island().get_transformed_position();
        const [pw, ph] = island().get_transformed_size();
        const tag = `${String(scale).replace('.', '_')}x`;

        // 1. Compact: the resting surface ends at the panel line, and the
        // pixels below the panel are identical with and without the island.
        const [, ly] = layer().get_transformed_position();
        const [, lh] = layer().get_transformed_size();
        assert(ly + lh <= line + 0.01, `${scale}x: resting surface reaches ${ly + lh - line}px below the panel`);
        assert(py + ph <= line + 0.01, `${scale}x: pill extends below the panel`);
        // Whole physical pixels on every edge: a fractional edge column is
        // resampled differently from capture to capture.
        const grid = [1, 2, 3, 4, 5, 6, 7, 8].find(k => Number.isInteger(k * scale)) ?? 1;
        const snap = value => Math.round(value / grid) * grid;
        const strip = [snap(px - 40), line, snap(pw + 80), snap(24)];
        const withIsland = await shot(global.stage, ...strip);
        layer().opacity = 0;
        const withoutLayer = await shot(global.stage, ...strip);
        layer().opacity = 255;
        const differing = withIsland.findIndex((v, i) => v !== withoutLayer[i]);
        if (differing >= 0) {
            const rows = Math.round(strip[3] * scale);
            const stride = withIsland.length / rows;
            const spots = [];
            for (let i = 0; i < withIsland.length; i += 4) {
                if ([0, 1, 2, 3].some(k => withIsland[i + k] !== withoutLayer[i + k]))
                    spots.push(`${(i % stride) / 4},${Math.floor(i / stride)}`);
            }
            print(`DIFF ${scale}x ${spots.length} px of ${withIsland.length / 4} (stride ${stride}): ${spots.slice(0, 30).join(' ')}`);
        }
        assert(withIsland.length === withoutLayer.length && differing < 0,
            `${scale}x: the compact island changed pixels below the panel`);
        if (directory)
            await shot(global.stage, px - 60, panelY, pw + 120, line - panelY + 30, `${directory}/boundary-${tag}-compact.png`);

        // 2. Hover expands; the body hangs from the panel line.
        move(px + pw / 2, py + ph / 2);
        await until(() => preview()?.mapped && layer().novaProgress === 1, `${scale}x hover expansion`);
        assert(Math.abs(preview().get_transformed_position()[1] - line) <= 1,
            `${scale}x: body top ${preview().get_transformed_position()[1]} vs panel line ${line}`);

        // 3. Calendar reachable while the island is open: pick and hover.
        const [cx, cy] = calendar().get_transformed_position();
        const [cw, ch] = calendar().get_transformed_size();
        for (const [x, y] of [[cx + cw / 2, cy + ch / 2], [cx + 1, cy + ch - 1]]) {
            const hit = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x, y);
            assert(calendar().contains(hit), `${scale}x: calendar at ${x},${y} picked ${hit}`);
        }

        // 4. Pointer crosses the pill/panel boundary into the body in small
        // steps (including the panel line itself) without collapsing.
        const [bx, by] = preview().get_transformed_position();
        const [bw, bh] = preview().get_transformed_size();
        for (let y = py + ph / 2; y <= by + bh / 2; y += Math.max(1, scale)) {
            move(px + pw / 2, y);
            await sleep(8);
        }
        for (const x of [bx + 4, bx + bw - 4, bx + bw / 2]) {
            move(x, by + bh / 2);
            await sleep(60);
        }
        await sleep(700);
        assert(preview().mapped && layer().novaProgress === 1, `${scale}x: crossing the boundary collapsed the island`);
        if (directory)
            await shot(global.stage, bx - 40, panelY, bw + 80, by + bh - panelY + 30, `${directory}/boundary-${tag}-expanded.png`);

        // 5. A real pointer click on the calendar while expanded opens GNOME's menu.
        move(cx + cw / 2, cy + ch / 2);
        await sleep(50);
        press();
        await until(() => calendar().menu.isOpen, `${scale}x: calendar menu opens from a pointer click`);
        calendar().menu.close();
        await until(() => !calendar().menu.isOpen, 'calendar closes');
        move(5, 600);
        await until(() => !preview().visible && layer().novaProgress === 0, `${scale}x collapse after leaving`);
        const [, ry] = layer().get_transformed_position();
        assert(ry + layer().get_transformed_size()[1] <= line + 0.01, `${scale}x: surface did not return to rest size`);
        print(`PASS ${scale}x (${applied.mode}): compact paints nothing below the panel, body hangs from the line, ` +
            'pointer crosses the boundary without collapse, calendar picks and opens by pointer during expansion');
    }
}
