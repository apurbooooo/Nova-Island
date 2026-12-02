// Verify the shared expanded Notch inset in a real Shell session.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {sleep, waitTestWindows} from 'resource:///org/gnome/shell/ui/scripting.js';
import {mockPlayer} from './mockMpris.js';

const UUID = 'nova-island@fromapurbo';
const IDS = ['clock', 'media', 'notifications', 'productivity', 'clipboard', 'emoji',
    'screenshot', 'system-monitor', 'quick-settings'];
const assert = (ok, message) => { if (!ok) throw new Error(message); };
let keepAlive = 0;

export function finish() {
    if (keepAlive)
        GLib.Source.remove(keepAlive);
}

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

async function until(condition, description) {
    for (let i = 0; i < 300; i++) {
        if (condition())
            return;
        await sleep(20);
    }
    throw new Error(`Timed out: ${description}`);
}

export async function run() {
    await waitTestWindows();
    keepAlive = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 5, () => {
        void waitTestWindows();
        return GLib.SOURCE_CONTINUE;
    });
    await until(() => Main.extensionManager.lookup(UUID)?.stateObj, 'extension');
    const settings = Main.extensionManager.lookup(UUID).stateObj.getSettings();
    await until(() => !Main.layoutManager._startingUp, 'Shell startup');
    Main.overview.hide();
    settings.set_boolean('hover-expand', false);
    settings.set_string('island-shape', 'notch');
    for (const id of IDS)
        settings.set_boolean(`${id}-enabled`, true);
    const player = await mockPlayer('NovaNotchSpacing', 'Notch spacing fixture', {playing: true});
    await until(() => find(Main.layoutManager.uiGroup, 'nova-module-media')?.visible, 'Media module');
    settings.set_string('default-expanded-module', 'screenshot');
    await until(() => find(Main.layoutManager.uiGroup, 'nova-island-notch')?.mapped, 'compact Notch');
    const notch = find(Main.layoutManager.uiGroup, 'nova-island-notch');
    notch.emit('clicked', Clutter.BUTTON_PRIMARY);
    const preview = find(Main.layoutManager.uiGroup, 'nova-island-preview');
    await until(() => preview?.mapped && preview.width >= 456, 'expanded Screenshot Studio');
    await sleep(350);
    const host = preview.get_child().get_first_child();
    const inset = 8;
    assert(host.has_style_class_name('nova-frame-content-notch'), 'Notch inset class missing');
    const checked = [];
    for (const id of IDS) {
        const tab = find(preview, `nova-module-${id}`);
        if (!tab?.visible)
            continue;
        tab.emit('clicked', Clutter.BUTTON_PRIMARY);
        await until(() => tab.has_style_class_name('nova-media-selected') &&
            host.get_children().some(child => child.visible),
            `${id} selection`);
        await sleep(280);
        const widget = host.get_children().find(child => child.visible);
        const [hx] = host.get_transformed_position();
        const [wx] = widget.get_transformed_position();
        const [ww] = widget.get_transformed_size();
        const left = wx - hx;
        const right = hx + host.get_transformed_size()[0] - wx - ww;
        assert(left >= inset - 1 && right >= inset - 1,
            `${id} crossed the Notch inset: left=${left}, right=${right}`);
        assert(Math.abs(left - right) <= 1,
            `${id} has uneven Notch spacing: left=${left}, right=${right}`);
        checked.push(id);
    }
    assert(checked.includes('screenshot') && checked.length >= 5,
        `too few expanded modules checked: ${checked}`);
    print(`PASS equal Notch insets for ${checked.join(', ')}`);

    const screenshot = find(preview, 'nova-module-screenshot');
    screenshot.emit('clicked', Clutter.BUTTON_PRIMARY);
    await until(() => screenshot.has_style_class_name('nova-media-selected'), 'Screenshot Studio selected');
    await sleep(280);
    const output = GLib.getenv('NOVA_TEST_SCREENSHOTS');
    if (output) {
        GLib.mkdir_with_parents(output, 0o755);
        const file = Gio.File.new_for_path(`${output}/notch-spacing-expanded.png`);
        const stream = file.replace(null, false, Gio.FileCreateFlags.NONE, null);
        try {
            await new Shell.Screenshot().screenshot_area(Math.round(preview.x - 40), 0,
                Math.round(preview.width + 80), Math.round(preview.y + preview.height + 24), stream);
        } finally {
            stream.close(null);
        }
    }
    settings.set_string('island-shape', 'pill');
    await until(() => !host.has_style_class_name('nova-frame-content-notch') &&
        find(Main.panel, 'nova-island')?.mapped, 'Pill spacing restored');
    settings.set_string('island-shape', 'notch');
    await until(() => host.has_style_class_name('nova-frame-content-notch') && notch.mapped,
        'Notch spacing restored');
    print('PASS live shape switching applies the inset only to Notch');
    await player.close();
}
