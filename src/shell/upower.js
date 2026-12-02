import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {batteryStatus} from '../shared/battery.js';

const NAME = 'org.freedesktop.UPower';
const PATH = '/org/freedesktop/UPower/devices/DisplayDevice';
const INTERFACE = 'org.freedesktop.UPower.Device';
const PROPERTIES = ['IsPresent', 'Type', 'State', 'Percentage', 'TimeToFull'];

// Follows UPower's aggregate DisplayDevice (every battery combined) through
// PropertiesChanged; no polling. `onStatus(status | null)` runs on every
// change, with null while the service is gone or no battery is present.
// GDBusProxy reloads every property when the service reappears.
export function watchBattery(lifecycle, onStatus) {
    const cancellable = new Gio.Cancellable();
    let proxy = null;
    lifecycle.add(() => {
        cancellable.cancel();
        proxy = null;
    });
    const read = () => {
        if (!proxy?.g_name_owner)
            return null;
        const props = Object.fromEntries(PROPERTIES.map(key => [key, proxy.get_cached_property(key)?.deepUnpack()]));
        return batteryStatus(props);
    };
    // Test seam: the Shell tests export a mock DisplayDevice on the session bus.
    const bus = GLib.getenv('NOVA_UPOWER_BUS') === 'session' ? Gio.BusType.SESSION : Gio.BusType.SYSTEM;
    Gio.DBusProxy.new_for_bus(bus, Gio.DBusProxyFlags.DO_NOT_AUTO_START, null, NAME, PATH, INTERFACE,
        cancellable, (_source, result) => {
            try {
                proxy = Gio.DBusProxy.new_for_bus_finish(result);
            } catch (error) {
                if (!error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    console.warn('[NOVA Island] UPower is unavailable; the battery indicator stays hidden', error.message);
                return;
            }
            lifecycle.connect(proxy, 'g-properties-changed', () => onStatus(read()));
            lifecycle.connect(proxy, 'notify::g-name-owner', () => onStatus(read()));
            onStatus(read());
        });
}
