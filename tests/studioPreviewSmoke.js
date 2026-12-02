// Runs tests/studioPreviewDriver.js (GTK) inside the isolated GNOME Shell
// compositor; run through gnome-shell-test-tool like tests/smoke.js.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {sleep} from 'resource:///org/gnome/shell/ui/scripting.js';

const UUID = 'nova-island@fromapurbo';

export async function run() {
    for (let i = 0; i < 300 && !Main.extensionManager.lookup(UUID)?.stateObj; i++)
        await sleep(20);
    const extension = Main.extensionManager.lookup(UUID);
    Main.overview.hide();
    const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE});
    launcher.setenv('GSETTINGS_SCHEMA_DIR', extension.dir.get_child('schemas').get_path(), true);
    const screenshots = GLib.getenv('NOVA_TEST_SCREENSHOTS');
    if (screenshots)
        launcher.setenv('NOVA_TEST_SCREENSHOTS', screenshots, true);
    const driverPath = Gio.File.new_for_uri(import.meta.url).get_parent().get_child('studioPreviewDriver.js').get_path();
    const driver = launcher.spawnv(['gjs', '-m', driverPath]);
    const [, output, errors] = await new Promise((resolve, reject) => driver.communicate_utf8_async(null, null,
        (process, result) => {
            try {
                resolve(process.communicate_utf8_finish(result));
            } catch (error) {
                reject(error);
            }
        }));
    print(output.trim());
    if (!driver.get_successful() || errors.includes('JS ERROR'))
        throw new Error(`GTK driver failed: ${errors}`);
}
