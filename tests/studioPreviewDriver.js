// GTK side of tests/studioPreviewSmoke.js: builds the Studio preview and theme
// gallery, checks the theme caption never claims colours that are not in
// effect, and writes PNGs of the real GTK rendering to NOVA_TEST_SCREENSHOTS.
import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import System from 'system';

import {createPreview, createThemeGallery} from '../src/prefs/preview.js';
import {DEFAULT_THEME, THEMES} from '../src/shared/studio.js';

Adw.init();
const directory = GLib.getenv('NOVA_TEST_SCREENSHOTS');
const schema = Gio.SettingsSchemaSource.new_from_directory(GLib.getenv('GSETTINGS_SCHEMA_DIR'),
    Gio.SettingsSchemaSource.get_default(), false).lookup('org.gnome.shell.extensions.nova-island', false);
const settings = new Gio.Settings({settings_schema: schema});
const assert = (ok, message) => {
    if (!ok)
        throw new Error(message);
};
const descendants = widget => {
    const all = [widget];
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling())
        all.push(...descendants(child));
    return all;
};
const wait = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));

function save(widget, name) {
    if (!directory)
        return;
    const width = widget.get_width();
    const height = widget.get_height();
    const snapshot = Gtk.Snapshot.new();
    new Gtk.WidgetPaintable({widget}).snapshot(snapshot, width, height);
    const texture = widget.get_native().get_renderer().render_texture(snapshot.to_node(), null);
    texture.save_to_png(GLib.build_filenamev([directory, `${name}.png`]));
    print(`SHOT ${name} ${width}x${height}`);
}

const app = new Adw.Application({application_id: 'org.gnome.Shell.Extensions'});
app.connect('activate', async () => {
    let failed = null;
    try {
        for (const key of schema.list_keys())
            settings.reset(key);
        const window = new Adw.PreferencesWindow({application: app, default_width: 760, default_height: 900});
        const page = new Adw.PreferencesPage({title: 'Appearance'});
        const group = new Adw.PreferencesGroup();
        const gallery = new Adw.PreferencesGroup({title: 'Theme'});
        page.add(group);
        page.add(gallery);
        window.add(page);
        createPreview(group, settings, window);
        createThemeGallery(gallery, settings, window);
        window.present();
        await wait(800);
        const labels = () => descendants(window).filter(widget => widget instanceof Gtk.Label).map(label => label.label);
        const stage = descendants(window).find(widget => widget.has_css_class?.('nova-stage'));
        assert(stage, 'stage missing');
        assert(labels().some(text => text === 'Meniscus theme · Clock module'), `default caption: ${labels()}`);
        // The sample clock labels follow the selected clock font.
        const family = label => label.get_layout().get_iter().get_run_readonly().item.analysis.font.describe().get_family();
        const clockLabels = descendants(window).filter(widget => widget instanceof Gtk.Label &&
            (widget.has_css_class('nova-sample-compact-time') || widget.has_css_class('nova-sample-clock')));
        settings.set_string('clock-font', 'Inter');
        await wait(150);
        print(`FONTS ${clockLabels.map(family)}`);
        assert(clockLabels.length === 2 && clockLabels.every(label => family(label) === 'Inter'),
            `sample clock fonts: ${clockLabels.map(family)}`);
        settings.reset('clock-font');
        await wait(100);
        save(stage, 'studio-expanded');
        save(window, 'studio-window');

        // Compact, then a replay sampled mid-motion.
        const toggle = descendants(window).find(widget => widget instanceof Gtk.ToggleButton && widget.label === 'Compact');
        toggle.active = true;
        await wait(500);
        save(stage, 'studio-compact');
        descendants(window).find(widget => widget instanceof Gtk.ToggleButton && widget.label === 'Expanded').active = true;
        await wait(500);
        const replay = descendants(window).find(widget => widget.tooltip_text?.startsWith('Replay'));
        replay.emit('clicked');
        let elapsed = 0;
        for (const ms of [90, 180, 330]) {
            await wait(ms - elapsed);
            elapsed = ms;
            save(stage, `studio-motion-${ms}`);
        }
        await wait(1600);

        // An older saved theme name whose colours are no longer in effect must
        // not be presented as that theme, and nothing is rewritten.
        settings.set_string('theme', 'nova-dark');
        await wait(200);
        assert(settings.get_string('surface-color') === DEFAULT_THEME['surface-color'], 'colours were rewritten');
        assert(labels().some(text => text.includes('saved theme “NOVA Dark” no longer matches')),
            `stale theme caption: ${labels()}`);
        const check = name => descendants(window).find(widget => widget instanceof Gtk.Button &&
            widget.has_css_class('nova-theme-card') && widget.tooltip_text === `Apply ${name}`);
        assert(!check('NOVA Dark').has_css_class('selected'), 'NOVA Dark shown as selected with other colours');
        save(stage, 'studio-stale-theme');
        // Applying it by choice writes its colours and selects it honestly.
        check('NOVA Dark').emit('clicked');
        await wait(300);
        assert(settings.get_string('surface-color') === THEMES['nova-dark'][1]['surface-color'] &&
            check('NOVA Dark').has_css_class('selected'), 'explicit theme choice did not apply');
        save(stage, 'studio-nova-dark');
        check('Meniscus').emit('clicked');
        await wait(300);
        print('PASS Studio preview draws the Meniscus silhouette, compact/expanded and replay; stale themes read as Custom');
        window.close();
    } catch (error) {
        failed = error;
        printerr(`JS ERROR ${error.message}\n${error.stack}`);
    }
    app.quit();
    if (failed)
        System.exit(1);
});
app.run([]);
