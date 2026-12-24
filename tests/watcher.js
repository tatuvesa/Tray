// Run through make test on a private session bus.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {Watcher} from '../build/extension/watcher.js';

if (!GLib.getenv('TRAY_PRIVATE_TEST_BUS'))
    throw new Error('Use make test');

const loop = new GLib.MainLoop(null, false);
const service = 'org.kde.StatusNotifierWatcher';
let failure = 'Timed out waiting for indicator removal';
let registrations = 0;
let client;
const watcher = new Watcher((item, removed) => {
    if (removed) {
        if (registrations === 1 && watcher.RegisteredStatusNotifierItems.length === 0)
            failure = '';
        loop.quit();
        return;
    }
    if (item.title !== 'Example' || item.status !== 'Active') {
        failure = 'Incorrect indicator properties';
        loop.quit();
        return;
    }
    registrations++;
    client.close(null, null);
}, message => {
    if (message) {
        failure = message;
        loop.quit();
    }
});

const object = Gio.DBusExportedObject.wrapJSObject(`<node>
  <interface name="org.kde.StatusNotifierItem">
    <property name="Title" type="s" access="read"/>
    <property name="Status" type="s" access="read"/>
  </interface>
</node>`, {Title: 'Example', Status: 'Active'});
client = Gio.DBusConnection.new_for_address_sync(GLib.getenv('DBUS_SESSION_BUS_ADDRESS'),
    Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION,
    null, null);
object.export(client, '/Example');
const id = Gio.bus_watch_name_on_connection(client, service, Gio.BusNameWatcherFlags.NONE, () => {
    client.call(service, '/StatusNotifierWatcher', service, 'RegisterStatusNotifierItem',
        new GLib.Variant('(s)', ['/Example']), null, 0, 2000, null,
        (bus, result) => bus.call_finish(result));
}, null);
GLib.timeout_add(GLib.PRIORITY_DEFAULT, 5000, () => {
    loop.quit();
    return GLib.SOURCE_REMOVE;
});
loop.run();
Gio.bus_unwatch_name(id);
watcher.destroy();
if (failure) throw new Error(failure);
print('Registration, property loading and automatic removal passed');
