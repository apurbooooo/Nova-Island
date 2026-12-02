// The Emoji panel keeps one height: Recent (one row) opens as tall as a full category.
// Run through gnome-shell-test-tool like tests/smoke.js.
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {sleep} from 'resource:///org/gnome/shell/ui/scripting.js';

const UUID = 'nova-island@fromapurbo';
const assert = (ok, message) => {
    if (!ok)
        throw new Error(message);
};
const find = (actor, name) => actor?.name === name ? actor
    : (actor?.get_children() ?? []).reduce((found, child) => found ?? find(child, name), null);
async function until(condition, description, timeout = 5000) {
    const deadline = GLib.get_monotonic_time() + timeout * 1000;
    while (!condition()) {
        if (GLib.get_monotonic_time() > deadline)
            throw new Error(`Timed out: ${description}`);
        await sleep(20);
    }
}

export async function run() {
    await until(() => Main.extensionManager.lookup(UUID)?.stateObj, 'extension');
    const settings = Main.extensionManager.lookup(UUID).stateObj.getSettings();
    const preview = () => find(Main.layoutManager.uiGroup, 'nova-island-preview');
    const island = () => find(Main.panel, 'nova-island');
    Main.overview.hide();
    settings.set_boolean('reduce-motion', true);
    settings.set_boolean('hover-expand', false);
    settings.set_boolean('emoji-enabled', true);
    settings.set_string('default-expanded-module', 'emoji');
    settings.set_string('emoji-recent', JSON.stringify(['😭']));
    await until(() => island()?.mapped, 'panel');
    island().emit('clicked', 0);
    await until(() => find(preview(), 'nova-emoji-results')?.mapped, 'emoji panel');
    await sleep(400);
    const recentHeight = preview().height;
    assert(find(preview(), 'nova-emoji-results').get_children().filter(c => c.visible).length === 1, 'one recent emoji');

    const tabs = find(preview(), 'nova-emoji').get_children()[2].get_children();
    tabs[1].emit('clicked', 0);
    await sleep(500);
    const smileysHeight = preview().height;
    assert(find(preview(), 'nova-emoji-results').get_children().filter(c => c.visible).length > 20, 'full category');
    assert(Math.abs(recentHeight - smileysHeight) <= 1,
        `Emoji panel resized: Recent ${recentHeight}px vs Smileys ${smileysHeight}px`);
    tabs[0].emit('clicked', 0);
    await sleep(500);
    assert(Math.abs(preview().height - smileysHeight) <= 1, 'height stays when returning to Recent');
    print(`PASS Emoji panel keeps one height (${smileysHeight}px) from Recent to a full category and back`);
}
