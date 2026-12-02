// Records frame sequences of NOVA motion from the real compositor: expansion
// from the pill, a module switch with the dock indicator, and the collapse.
// Run through gnome-shell-test-tool with NOVA_TEST_SCREENSHOTS=<existing dir>;
// frames are written as <sequence>-NN.png in capture order. The capture rate is
// limited by Shell.Screenshot (roughly 15–30 frames per second headless), so
// frames sample the motion rather than reproduce every compositor frame.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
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
    const directory = GLib.getenv('NOVA_TEST_SCREENSHOTS');
    assert(directory, 'NOVA_TEST_SCREENSHOTS is required');
    await until(() => Main.extensionManager.lookup(UUID)?.stateObj, 'extension');
    const settings = Main.extensionManager.lookup(UUID).stateObj.getSettings();
    const preview = () => find(Main.layoutManager.uiGroup, 'nova-island-preview');
    const island = () => find(Main.panel, 'nova-island');
    Main.overview.hide();
    settings.set_boolean('hover-expand', false);
    settings.set_boolean('reduce-motion', false);
    settings.set_int('mouse-leave-delay', 2000);
    settings.set_string('default-expanded-module', 'clock');
    // Slow the island down 3× so the sampled frames show the shape change.
    settings.set_int('animation-speed', Number(GLib.getenv('NOVA_TEST_SPEED') ?? 34));
    for (const id of ['notifications', 'clipboard', 'emoji', 'system-monitor', 'quick-settings'])
        settings.set_boolean(`${id}-enabled`, true);
    await until(() => island()?.mapped, 'panel');
    await sleep(500);

    const area = [340, 0, 600, 360];
    const record = async (name, durationMs) => {
        const start = GLib.get_monotonic_time();
        let index = 0;
        while ((GLib.get_monotonic_time() - start) / 1000 < durationMs) {
            const path = `${directory}/${name}-${String(index++).padStart(2, '0')}.png`;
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

    island().emit('clicked', 0);
    assert(await record('expand', 1100) > 5, 'too few expansion frames');
    await until(() => find(preview(), 'nova-module-system-monitor')?.mapped, 'dock');
    find(preview(), 'nova-module-system-monitor').emit('clicked', 0);
    await record('switch', 900);
    find(preview(), 'nova-module-notifications').emit('clicked', 0);
    await record('switch-back', 900);
    island().emit('clicked', 0);
    await record('collapse', 1000);
    // Pointer reversal: open, collapse mid-way, reopen mid-way; the shape
    // must turn around from where it is each time.
    island().emit('clicked', 0);
    const reversal = record('reversal', 1600);
    await sleep(380);
    island().emit('clicked', 0);
    await sleep(220);
    island().emit('clicked', 0);
    await reversal;
    settings.set_int('animation-speed', 100);
    print('PASS motion frame sequences recorded');
}
