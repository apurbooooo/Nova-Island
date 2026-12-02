// A UPower DisplayDevice on the session bus for the Shell battery tests.
// The extension reads it when the Shell runs with NOVA_UPOWER_BUS=session.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const XML = `<node><interface name="org.freedesktop.UPower.Device">
    <property name="IsPresent" type="b" access="read"/>
    <property name="Type" type="u" access="read"/>
    <property name="State" type="u" access="read"/>
    <property name="Percentage" type="d" access="read"/>
    <property name="TimeToFull" type="x" access="read"/>
</interface></node>`;
const TYPES = {IsPresent: 'b', Type: 'u', State: 'u', Percentage: 'd', TimeToFull: 'x'};
export const UPowerState = Object.freeze({UNKNOWN: 0, CHARGING: 1, DISCHARGING: 2, FULL: 4, PENDING: 5});

export function mockUPower(initial = {}) {
    const model = {IsPresent: true, Type: 2, State: UPowerState.DISCHARGING, Percentage: 78, TimeToFull: 0, ...initial};
    const target = {};
    for (const key of Object.keys(TYPES))
        Object.defineProperty(target, key, {get: () => model[key]});
    const device = Gio.DBusExportedObject.wrapJSObject(XML, target);
    const connection = Gio.DBus.session;
    device.export(connection, '/org/freedesktop/UPower/devices/DisplayDevice');
    let owner = 0;
    return {
        // One PropertiesChanged for all keys, as UPower sends them.
        set(values) {
            Object.assign(model, values);
            const changed = Object.fromEntries(Object.keys(values).map(key => [key, new GLib.Variant(TYPES[key], model[key])]));
            connection.emit_signal(null, '/org/freedesktop/UPower/devices/DisplayDevice',
                'org.freedesktop.DBus.Properties', 'PropertiesChanged',
                new GLib.Variant('(sa{sv}as)', ['org.freedesktop.UPower.Device', changed, []]));
        },
        own() {
            return new Promise(resolve => {
                owner = Gio.bus_own_name_on_connection(connection, 'org.freedesktop.UPower',
                    Gio.BusNameOwnerFlags.NONE, () => resolve(), null);
            });
        },
        unown() {
            if (owner)
                Gio.bus_unown_name(owner);
            owner = 0;
        },
        destroy() {
            this.unown();
            device.unexport();
        },
    };
}
