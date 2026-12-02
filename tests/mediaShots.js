// Visual capture of Media, the artwork-derived accent and word-synced Lyrics
// with a mock MPRIS player and a stubbed LRCLIB response. Works against any
// NOVA build (it uses only stable actor names), so the same script captures
// before/after. Run through gnome-shell-test-tool with
// NOVA_TEST_SCREENSHOTS=<existing dir>.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GdkPixbuf from 'gi://GdkPixbuf';
import Shell from 'gi://Shell';
import {ExtensionState} from 'resource:///org/gnome/shell/misc/extensionUtils.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {sleep} from 'resource:///org/gnome/shell/ui/scripting.js';

import {mockPlayer} from './mockMpris.js';

const UUID = 'nova-island@fromapurbo';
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
    for (let i = 0; i < 400; i++) {
        if (condition())
            return;
        await sleep(20);
    }
    throw new Error(`Timed out: ${description}`);
}

// A 256 px cover: vertical gradient between two colours with a bright disc.
function cover(top, bottom, disc) {
    const size = 256;
    const pixbuf = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, false, 8, size, size);
    const pixels = new Uint8Array(size * pixbuf.rowstride);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const t = y / size;
            const inDisc = (x - 128) ** 2 + (y - 96) ** 2 < 34 ** 2;
            const color = inDisc ? disc : top.map((value, i) => value + (bottom[i] - value) * t);
            pixels.set(color.map(Math.round), y * pixbuf.rowstride + x * 3);
        }
    }
    const filled = GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(pixels), GdkPixbuf.Colorspace.RGB, false, 8,
        size, size, pixbuf.rowstride);
    const [descriptor, path] = GLib.file_open_tmp('nova-shot-cover-XXXXXX.png');
    GLib.close(descriptor);
    filled.savev(path, 'png', [], []);
    return Gio.File.new_for_path(path).get_uri();
}

export async function run() {
    const directory = GLib.getenv('NOVA_TEST_SCREENSHOTS');
    await until(() => Main.extensionManager.lookup(UUID)?.state === ExtensionState.ACTIVE, 'extension');
    const extension = Main.extensionManager.lookup(UUID);
    const settings = extension.stateObj.getSettings();
    const island = () => find(Main.panel, 'nova-island');
    const preview = () => find(Main.uiGroup, 'nova-island-preview');
    const inPreview = name => find(preview(), `nova-media-${name}`);
    const shoot = async (name, wide = false) => {
        const {width} = Main.layoutManager.primaryMonitor;
        const w = wide ? 760 : 600;
        const h = wide ? 640 : 420;
        const stream = Gio.File.new_for_path(`${directory}/${name}.png`).replace(null, false,
            Gio.FileCreateFlags.NONE, null);
        try {
            await new Shell.Screenshot().screenshot_area(Math.floor(width / 2 - w / 2), 0, w, h, stream);
        } finally {
            stream.close(null);
        }
        print(`SHOT ${name}`);
    };

    Main.overview.hide();
    await until(() => island()?.mapped, 'island');
    settings.set_boolean('hover-expand', false);
    settings.set_boolean('reduce-motion', true);
    settings.set_boolean('track-previews', false);
    settings.set_int('mouse-leave-delay', 2000);
    settings.set_string('default-expanded-module', 'media');

    const ocean = cover([28, 72, 98], [8, 26, 40], [236, 240, 226]);
    const flower = cover([214, 92, 52], [92, 30, 44], [255, 214, 120]);
    const player = await mockPlayer('NovaShots', 'NOVA Two', {playing: true, artwork: ocean});
    const metadata = (title, art) => ({
        'mpris:trackid': new GLib.Variant('o', `/track/${title.length}${art.length}`),
        'mpris:length': new GLib.Variant('x', 236000000),
        'mpris:artUrl': new GLib.Variant('s', art),
        'xesam:title': new GLib.Variant('s', title),
        'xesam:artist': new GLib.Variant('as', ['NOVA Two']),
        'xesam:album': new GLib.Variant('s', 'Meniscus'),
    });
    try {
        player.set('Metadata', metadata('Evening Sky', ocean));
        player.seekTo(88000000);
        await until(() => find(island(), 'nova-media-mini-title')?.text === 'Evening Sky', 'compact media');
        await sleep(400);
        await shoot('media-compact');
        island().emit('clicked', 0);
        await until(() => preview()?.mapped && inPreview('title')?.mapped && inPreview('title').text === 'Evening Sky',
            'expanded media');
        await sleep(1200);
        await shoot('media-expanded');

        // Artwork-derived accent: new art, motion on, frames across 480 ms.
        settings.set_boolean('reduce-motion', false);
        await sleep(200);
        player.set('Metadata', metadata('Evening Sky', flower));
        const start = GLib.get_monotonic_time();
        for (const ms of [0, 160, 320, 480, 900]) {
            const wait = ms - (GLib.get_monotonic_time() - start) / 1000;
            if (wait > 0)
                await sleep(wait);
            await shoot(`media-accent-${String(ms).padStart(3, '0')}`);
        }
        settings.set_boolean('reduce-motion', true);

        // Word-synced lyrics from a stubbed LRCLIB answer.
        const {HttpClient} = await import(extension.dir.get_child('src/media/network.js').get_uri());
        const lines = ['Before the dawn', 'Under the evening sky', 'One light stays on', 'Across the water']
            .map((text, i) => ({text, start_ms: i * 6000,
                words: text.split(' ').map((part, j) => ({text: part, start_ms: i * 6000 + j * 1200}))}));
        HttpClient.prototype.get = async () => new TextEncoder().encode(JSON.stringify({
            hasWordSync: true, lyricsfile: JSON.stringify({lines}),
        }));
        settings.set_string('lyrics-mode', 'auto');
        settings.set_boolean('lyrics-enabled', true);
        player.set('Metadata', metadata('Evening Sky (lyrics)', flower));
        await sleep(300);
        player.seekTo(8500000);
        await until(() => inPreview('lyrics')?.mapped, 'lyrics button');
        inPreview('lyrics').emit('clicked', 0);
        await until(() => inPreview('lyric-text')?.mapped && inPreview('lyric-text').text === lines[1].text,
            'word-synced lyric line');
        await sleep(900);
        await shoot('lyrics', true);
        print('PASS media, artwork accent and lyrics captured');
    } finally {
        await player.close();
    }
}
