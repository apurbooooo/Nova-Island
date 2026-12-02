// GTK side of tests/studioWindowSmoke.js: builds the real NOVA preferences
// window from NOVA_ROOT/prefs.js (so the same driver captures any build) and
// writes every page at full length to NOVA_TEST_SCREENSHOTS.
import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import System from 'system';

// ExtensionPreferences lives in the Extensions app's resource bundle.
Gio.Resource.load('/usr/share/gnome-shell/org.gnome.Shell.Extensions.src.gresource')._register();
Adw.init();
const root = GLib.getenv('NOVA_ROOT');
const directory = GLib.getenv('NOVA_TEST_SCREENSHOTS');
const prefix = GLib.getenv('NOVA_SHOT_PREFIX') ?? 'studio';
const metadata = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(`${root}/metadata.json`)[1]));
const wait = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));
const descendants = widget => {
    const all = [widget];
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling())
        all.push(...descendants(child));
    return all;
};

function save(widget, name) {
    const snapshot = Gtk.Snapshot.new();
    new Gtk.WidgetPaintable({widget}).snapshot(snapshot, widget.get_width(), widget.get_height());
    const texture = widget.get_native().get_renderer().render_texture(snapshot.to_node(), null);
    texture.save_to_png(`${directory}/${name}.png`);
    print(`SHOT ${name}`);
}

const app = new Adw.Application({application_id: 'org.gnome.Shell.Extensions'});
app.connect('activate', async () => {
    // The window is created after an await; keep the app alive until then.
    app.hold();
    let failed = false;
    try {
        const {default: Preferences} = await import(`file://${root}/prefs.js`);
        const prefs = new Preferences({...metadata, path: root, dir: Gio.File.new_for_path(root)});
        for (const key of prefs.getSettings().settings_schema.list_keys())
            prefs.getSettings().reset(key);
        const window = new Adw.PreferencesWindow({application: app});
        await prefs.fillPreferencesWindow(window);
        window.present();
        await wait(1200);
        const pages = descendants(window).filter(widget => widget instanceof Adw.PreferencesPage);
        for (const page of pages) {
            window.visible_page = page;
            await wait(500);
            // Every part of the page: step its scroller one viewport at a time.
            const scroller = descendants(page).find(widget => widget instanceof Gtk.ScrolledWindow);
            const adjustment = scroller.vadjustment;
            const name = `${prefix}-${page.title.toLowerCase().replaceAll(' ', '-')}`;
            let index = 0;
            for (let value = 0; ; value += adjustment.page_size * 0.92) {
                adjustment.value = Math.min(value, adjustment.upper - adjustment.page_size);
                await wait(250);
                save(window, `${name}-${++index}`);
                if (value + adjustment.page_size >= adjustment.upper)
                    break;
            }
        }
        window.close();
    } catch (error) {
        failed = true;
        printerr(`JS ERROR ${error.message}\n${error.stack}`);
    }
    app.release();
    app.quit();
    if (failed)
        System.exit(1);
});
app.run([]);
