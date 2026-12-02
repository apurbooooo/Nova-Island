// Battery indicator in the real Shell, driven by a mock UPower DisplayDevice.
// Run through gnome-shell-test-tool with NOVA_UPOWER_BUS=session in the Shell's
// environment. NOVA_SCALES (default 1) selects monitor scales; 2x needs a
// 2560x1440 virtual monitor. With NOVA_TEST_SCREENSHOTS=<dir>, writes state
// captures and the plug-in frame sequences.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {sleep} from 'resource:///org/gnome/shell/ui/scripting.js';

import {UPowerState, mockUPower} from './mockUPower.js';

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
async function until(condition, description, timeout = 5000) {
    const deadline = GLib.get_monotonic_time() + timeout * 1000;
    while (!condition()) {
        if (GLib.get_monotonic_time() > deadline)
            throw new Error(`Timed out: ${description}`);
        await sleep(15);
    }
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
    const [[connector], modes] = monitors[0];
    const mode = modes.find(([, , , , , , props]) => props['is-current']?.deepUnpack?.() ?? props['is-current']) ?? modes[0];
    const [modeId, width, height, , , supported] = mode;
    const chosen = supported.reduce((best, value) => Math.abs(value - scale) < Math.abs(best - scale) ? value : best);
    if (Math.abs(chosen - scale) > 0.02)
        return {skipped: `${width}x${height} offers ${supported.map(v => v.toFixed(2)).join(', ')}`};
    if (logical[0]?.[2] === chosen)
        return {chosen};
    const changed = new Promise(resolve => {
        const id = Main.layoutManager.connect('monitors-changed', () => {
            Main.layoutManager.disconnect(id);
            resolve();
        });
    });
    await call(proxy, 'ApplyMonitorsConfig', new GLib.Variant('(uua(iiduba(ssa{sv}))a{sv})', [serial, 1,
        [[0, 0, chosen, 0, true, [[connector, modeId, {}]]]], {}]));
    await changed;
    return {chosen};
}

export async function run() {
    const directory = GLib.getenv('NOVA_TEST_SCREENSHOTS');
    assert(GLib.getenv('NOVA_UPOWER_BUS') === 'session', 'run the Shell with NOVA_UPOWER_BUS=session');
    await until(() => Main.extensionManager.lookup(UUID)?.stateObj, 'extension');
    await until(() => !Main.layoutManager._startingUp, 'Shell startup', 30000);
    const settings = Main.extensionManager.lookup(UUID).stateObj.getSettings();
    Main.overview.hide();
    settings.set_boolean('hover-expand', false);
    settings.set_boolean('reduce-motion', false);
    settings.set_boolean('click-to-pin', true);
    settings.set_int('animation-speed', 100);
    settings.set_string('default-expanded-module', 'clock');
    settings.set_string('island-shape', 'pill');

    const pill = () => find(Main.panel, 'nova-island');
    const notch = () => find(Main.layoutManager.uiGroup, 'nova-island-notch');
    const island = () => settings.get_string('island-shape') === 'notch' ? notch() : pill();
    const preview = () => find(Main.layoutManager.uiGroup, 'nova-island-preview');
    const glyph = () => find(Main.layoutManager.uiGroup, 'nova-battery-glyph') ?? find(Main.panel, 'nova-battery-glyph');
    const compactView = () => glyph()?.get_parent().get_parent().get_parent();
    const named = name => find(compactView(), name);
    const percent = () => named('nova-battery-percent');
    const headline = () => named('nova-battery-headline');
    const level = () => named('nova-battery-level');
    const time = () => named('nova-clock-compact-time');
    const dot = () => compactView()?.get_child_at_index(0);
    const spoken = () => island().accessible_name ?? '';
    // Plugged in (coloured ring and bolt) vs unplugged (pearl ring), as announced to screen readers.
    const isRing = () => /, charging|fully charged|plugged in/.test(spoken());
    const announcing = () => headline().visible;

    const shot = async name => {
        if (!directory)
            return;
        const [x, y] = island().get_transformed_position();
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const margin = 60 * scale;
        const area = [Math.max(0, Math.round(x - margin)), 0, Math.round(island().width + 2 * margin),
            Math.round(y + island().height + 12 * scale)];
        const stream = Gio.File.new_for_path(`${directory}/${name}.png`).replace(null, false, Gio.FileCreateFlags.NONE, null);
        try {
            await new Shell.Screenshot().screenshot_area(...area, stream);
        } finally {
            stream.close(null);
        }
    };
    // Compositor frames sampled through Shell.Screenshot (~15-30 fps headless).
    const record = async (name, durationMs) => {
        if (!directory)
            return 0;
        const [x] = island().get_transformed_position();
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const area = [Math.max(0, Math.round(x - 120 * scale)), 0, Math.round(island().width + 240 * scale),
            Math.round(Main.panel.height + 20 * scale)];
        const start = GLib.get_monotonic_time();
        let index = 0;
        while ((GLib.get_monotonic_time() - start) / 1000 < durationMs) {
            const path = `${directory}/${name}-${String(index++).padStart(3, '0')}.png`;
            const stream = Gio.File.new_for_path(path).replace(null, false, Gio.FileCreateFlags.NONE, null);
            try {
                await new Shell.Screenshot().screenshot_area(...area, stream);
            } finally {
                stream.close(null);
            }
        }
        print(`FRAMES ${name} ${index}`);
        return index;
    };
    // Pill stays centred in the panel and the compact content never overlaps or spills.
    const assertLayout = label => {
        const actor = island();
        const [x] = actor.get_transformed_position();
        const [panelX] = Main.panel.get_transformed_position();
        if (actor === pill())
            assert(Math.abs(x + actor.width / 2 - (panelX + Main.panel.width / 2)) <= 1.5,
                `${label}: pill not centred (${x + actor.width / 2} vs ${panelX + Main.panel.width / 2}, width ${actor.width})`);
        const parts = [glyph(), percent(), headline(), level(), time()].filter(part => part.visible && part.mapped && part.width > 0)
            .map(part => {
                const [left] = part.get_transformed_position();
                return {left, right: left + part.width, name: part.name ?? part.style_class};
            });
        const right = parts.at(-1);
        assert(right && x + actor.width - right.right < 24 * St.ThemeContext.get_for_stage(global.stage).scale_factor,
            `${label}: trailing reading not at the right edge (island ${x}+${actor.width}, parts ${JSON.stringify(parts)}, compact ${compactView().x_align} ${compactView().width} chain ${[compactView().get_parent(), compactView().get_parent().get_parent()].map(a => `${a.constructor.name}:${a.width}:${a.x_align}:${a.get_theme_node?.().get_horizontal_padding?.()}`)})`);
        assert(parts[0].left - x < 24 * St.ThemeContext.get_for_stage(global.stage).scale_factor,
            `${label}: ring not at the left edge`);
        parts.forEach((part, index) => {
            assert(part.left >= x - 0.5 && part.right <= x + actor.width + 0.5, `${label}: ${part.name} spills out of the island`);
            if (index)
                assert(parts[index - 1].right <= part.left + 0.5, `${label}: ${parts[index - 1].name} overlaps ${part.name}`);
        });
    };
    const settle = async base => {
        await until(() => !announcing() && Math.abs(island().width - base) <= 1, 'announcement collapse', 6000);
        await sleep(120);
    };

    const ups = mockUPower();
    await until(() => pill()?.mapped && glyph(), 'island');
    await sleep(400);
    assert(dot().visible && !glyph().get_parent().get_parent().visible, 'no UPower: dot stays, no indicator');
    print('PASS no battery service: original dot, no indicator, no errors');

    await ups.own();
    await until(() => percent()?.mapped && percent().text === '78%', 'indicator after UPower appears');
    assert(!dot().visible && !isRing() && !announcing(), 'discharging shows the pearl ring, no announcement');
    assert(spoken().includes('Battery 78 percent, discharging'), `accessible: ${spoken()}`);
    await sleep(300);
    const base = island().width;
    assertLayout('discharging');
    await shot('discharging-78');
    print('PASS discharging: pearl battery and percentage replace the dot');

    // Charger connected: the island widens, announces and settles to the ring.
    const recording = record('plug-in-pill', 3600);
    ups.set({State: UPowerState.CHARGING, TimeToFull: 4800});
    let counted = new Set();
    await until(() => {
        if (level().visible)
            counted.add(level().text);
        return announcing() && headline().text === 'Charging · 1 h 20 min' && level().text === '78%';
    }, 'charging announcement with the level counted up');
    let widest = 0;
    await until(() => {
        widest = Math.max(widest, island().width);
        return widest > base + 40;
    }, 'island widens');
    assert(counted.size > 1, `level should count up: ${[...counted]}`);
    assertLayout('announcement');
    await settle(base);
    await recording;
    assert(isRing() && percent().text === '78%' && time().visible && time().opacity === 255, 'settles on ring, percentage and time');
    assert(spoken().includes('Battery 78 percent, charging, full in 1 h 20 min'), `accessible: ${spoken()}`);
    assertLayout('charging');
    await shot('charging-78');
    print(`PASS plug-in: announcement widened ${Math.round(widest - base)}px, settled back to ${Math.round(base)}px`);

    ups.set({Percentage: 79});
    await sleep(700);
    assert(!announcing() && Math.abs(island().width - base) <= 1 && percent().text === '79%', 'percentage update replays nothing');
    print('PASS percentage change: ring and label update, no replay');

    ups.set({State: UPowerState.DISCHARGING, TimeToFull: 0});
    await until(() => !isRing(), 'pearl ring after unplug');
    assert(!announcing() && Math.abs(island().width - base) <= 1, 'unplug is quiet');
    await until(() => glyph().opacity === 255, 'glyph fade-in');
    print('PASS unplug: ring gives way to the pearl battery without an announcement');

    ups.set({State: UPowerState.CHARGING});
    await until(() => announcing(), 'announcement');
    ups.set({State: UPowerState.DISCHARGING});
    await settle(base);
    assert(!isRing(), 'unplug during the announcement ends on the battery glyph');
    for (let i = 0; i < 6; i++) {
        ups.set({State: i % 2 ? UPowerState.DISCHARGING : UPowerState.CHARGING});
        await sleep(40);
    }
    await settle(base);
    await until(() => !isRing() && glyph().opacity === 255, 'rapid changes settle');
    print('PASS interruption: unplug mid-announcement and rapid toggling settle cleanly');

    ups.set({State: UPowerState.FULL, Percentage: 100});
    await until(() => announcing() && headline().text === 'Charged' && level().text === '100%', 'full announcement');
    await settle(base);
    assert(isRing() && percent().text === 'Charged' && spoken().includes('Battery fully charged'), `full: ${spoken()}`);
    await shot('full-100');
    ups.set({State: UPowerState.DISCHARGING, Percentage: 80});
    await until(() => !isRing(), 'unplugged');
    ups.set({State: UPowerState.PENDING});
    await until(() => announcing() && headline().text === 'Charging', 'pending announcement');
    await settle(base);
    assert(spoken().includes('Battery 80 percent, plugged in'), `pending: ${spoken()}`);
    await shot('pending-80');
    ups.set({State: UPowerState.UNKNOWN});
    await sleep(500);
    assert(!announcing() && !isRing() && /Battery 80 percent(?!,)/.test(spoken()), `unknown: ${spoken()}`);
    print('PASS fully charged, pending charge and unknown are distinct');

    for (const p of [5, 15, 30, 50, 70, 85, 100]) {
        ups.set({State: UPowerState.CHARGING, Percentage: p});
        await sleep(450);
        await settle(base);
        assert(percent().text === (p === 100 ? 'Charged' : `${p}%`) && isRing(), `charging ${p}%: ${percent().text}`);
        await shot(`charging-${p}`);
    }
    for (const p of [5, 15, 30, 50, 70, 85, 100]) {
        ups.set({State: UPowerState.DISCHARGING, Percentage: p});
        await sleep(450);
        assert(percent().text === `${p}%` && !isRing(), `discharging ${p}%`);
        await shot(`discharging-${p}`);
    }
    print('PASS levels: 5, 15, 30, 50, 70, 85, 100% charging and discharging');

    settings.set_boolean('battery-time-to-full', false);
    ups.set({State: UPowerState.CHARGING, Percentage: 50, TimeToFull: 3600});
    await until(() => announcing(), 'announcement');
    assert(headline().text === 'Charging', `time-to-full off: ${headline().text}`);
    await settle(base);
    settings.reset('battery-time-to-full');
    ups.set({State: UPowerState.DISCHARGING, TimeToFull: 0});
    await until(() => !isRing(), 'unplugged');
    print('PASS settings: time to full can be turned off');

    // Expanded and pinned: no borrowed slot, no width change, module kept.
    pill().emit('clicked', 0);
    await until(() => preview()?.visible && find(preview(), 'nova-clock-digits')?.mapped, 'expanded clock');
    ups.set({State: UPowerState.CHARGING});
    await sleep(1200);
    assert(preview().visible && find(preview(), 'nova-clock-digits').mapped, 'expanded module kept');
    assert(Math.abs(pill().width - base) <= 1, 'expanded island is not widened');
    assert(find(preview(), 'nova-clock-battery')?.mapped, 'expanded clock lists the battery');
    await shot('expanded-charging');
    pill().emit('clicked', 0);
    await until(() => !preview().visible, 'collapse');
    assert(!announcing(), 'no late announcement after collapse');
    ups.set({State: UPowerState.DISCHARGING});
    await until(() => !isRing(), 'unplugged');
    print('PASS pinned and expanded: module, pin and size untouched');

    settings.set_boolean('reduce-motion', true);
    ups.set({State: UPowerState.CHARGING});
    await until(() => isRing(), 'ring');
    await sleep(500);
    assert(!announcing() && Math.abs(island().width - base) <= 1, 'reduced motion shows state immediately');
    assert(spoken().includes('charging'), 'reduced motion keeps the description');
    ups.set({State: UPowerState.DISCHARGING});
    await until(() => !isRing(), 'unplugged');
    settings.reset('reduce-motion');
    settings.set_boolean('battery-animation', false);
    ups.set({State: UPowerState.CHARGING});
    await sleep(600);
    assert(isRing() && !announcing(), 'charging animation off');
    settings.reset('battery-animation');
    ups.set({State: UPowerState.DISCHARGING});
    await until(() => !isRing(), 'unplugged');
    print('PASS reduced motion and animation off: state shown immediately');

    settings.set_boolean('battery-percentage', false);
    await until(() => !percent().visible, 'percentage hidden');
    settings.set_boolean('battery-indicator', false);
    await until(() => dot().visible && !glyph().get_parent().get_parent().visible, 'indicator off restores the dot');
    settings.reset('battery-percentage');
    settings.reset('battery-indicator');
    await until(() => percent().visible && !dot().visible, 'indicator back');
    print('PASS settings: percentage and indicator toggles apply live');

    ups.unown();
    await until(() => dot().visible, 'service lost');
    ups.set({State: UPowerState.CHARGING});
    await ups.own();
    await until(() => !dot().visible && isRing(), 'service back');
    await sleep(500);
    assert(!announcing(), 'reconnection while charging does not replay');
    ups.set({IsPresent: false});
    await until(() => dot().visible, 'battery removed');
    ups.set({IsPresent: true, State: UPowerState.DISCHARGING});
    await until(() => !dot().visible && !isRing(), 'battery back');
    print('PASS service disconnect, reconnect and missing battery');

    // Notch.
    settings.set_string('island-shape', 'notch');
    await until(() => notch()?.mapped && glyph()?.mapped, 'notch');
    await sleep(500);
    const notchBase = notch().width;
    assertLayout('notch discharging');
    await shot('notch-discharging');
    const notchRecording = record('plug-in-notch', 3600);
    ups.set({State: UPowerState.CHARGING, TimeToFull: 4800});
    await until(() => announcing(), 'notch announcement');
    await until(() => notch().width > notchBase + 40, 'notch widens');
    await until(() => headline().opacity === 255, 'notch headline readable');
    await sleep(150);
    assertLayout('notch announcement');
    await settle(notchBase);
    await notchRecording;
    assertLayout('notch charging');
    await shot('notch-charging');
    ups.set({State: UPowerState.DISCHARGING, TimeToFull: 0});
    await until(() => !isRing(), 'unplugged');
    print('PASS notch: indicator, announcement and settle');

    // Scales.
    const proxy = Gio.DBusProxy.new_for_bus_sync(Gio.BusType.SESSION, Gio.DBusProxyFlags.NONE, null,
        'org.gnome.Mutter.DisplayConfig', '/org/gnome/Mutter/DisplayConfig', 'org.gnome.Mutter.DisplayConfig', null);
    const mutter = new Gio.Settings({schema_id: 'org.gnome.mutter'});
    if (mutter.settings_schema.has_key('experimental-features'))
        mutter.set_strv('experimental-features', [...new Set([...mutter.get_strv('experimental-features'),
        'scale-monitor-framebuffer'])]);
    for (const scale of (GLib.getenv('NOVA_SCALES') || '1').split(',').map(Number)) {
        const applied = await applyScale(proxy, scale);
        if (applied.skipped) {
            print(`SKIP ${scale}x: ${applied.skipped}`);
            continue;
        }
        Main.overview.hide();
        for (const shape of ['pill', 'notch']) {
            settings.set_string('island-shape', shape);
            await until(() => island()?.mapped && glyph()?.mapped, `${shape} at ${scale}x`);
            await sleep(600);
            const width = island().width;
            assertLayout(`${shape} ${scale}x discharging`);
            await shot(`${shape}-${scale}x-discharging`);
            ups.set({State: UPowerState.CHARGING});
            await until(() => announcing(), 'announcement');
            await until(() => island().width > width + 12, 'widens');
            await until(() => headline().opacity === 255, 'headline readable');
            await sleep(150);
            assertLayout(`${shape} ${scale}x announcement`);
            await shot(`${shape}-${scale}x-announcement`);
            await settle(width);
            assertLayout(`${shape} ${scale}x charging`);
            await shot(`${shape}-${scale}x-charging`);
            ups.set({State: UPowerState.DISCHARGING});
            await until(() => !isRing(), 'unplugged');
        }
        print(`PASS ${scale}x: pill and notch layouts stay centred, contained and non-overlapping`);
    }
    settings.set_string('island-shape', 'pill');

    await Main.extensionManager.disableExtension(UUID);
    await sleep(300);
    assert(!find(global.stage, 'nova-battery-glyph') && !find(global.stage, 'nova-island'), 'actors removed on disable');
    ups.set({State: UPowerState.CHARGING});
    await sleep(300);
    await Main.extensionManager.enableExtension(UUID);
    await until(() => glyph()?.mapped && isRing(), 're-enabled while charging');
    await sleep(600);
    assert(!announcing(), 'enable while charging does not replay');
    print('PASS disable leaves no actors or handlers; enable while charging is stable');
    ups.destroy();
}
