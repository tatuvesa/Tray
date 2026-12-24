import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const WATCHER = 'org.kde.StatusNotifierWatcher';
const ITEM = 'org.kde.StatusNotifierItem';
const PATH = '/StatusNotifierWatcher';
const XML = `<node><interface name="${WATCHER}">
  <method name="RegisterStatusNotifierItem"><arg type="s" direction="in"/></method>
  <method name="RegisterStatusNotifierHost"><arg type="s" direction="in"/></method>
  <property name="RegisteredStatusNotifierItems" type="as" access="read"/>
  <property name="IsStatusNotifierHostRegistered" type="b" access="read"/>
  <property name="ProtocolVersion" type="i" access="read"/>
  <signal name="StatusNotifierItemRegistered"><arg type="s"/></signal>
  <signal name="StatusNotifierItemUnregistered"><arg type="s"/></signal>
  <signal name="StatusNotifierHostRegistered"/>
</interface></node>`;

export type Properties = Record<string, GLib.Variant>;
export type Change = (item: Indicator, removed: boolean) => void;

export class Indicator {
    properties: Properties = {};
    private cancel = new Gio.Cancellable();
    private subscriptions: number[] = [];
    private timer = 0;
    private reading = false;
    private dirty = false;
    private watch: number;

    constructor(private bus: Gio.DBusConnection, readonly name: string, readonly path: string,
        private changed: Change, gone: () => void) {
        this.watch = Gio.bus_watch_name_on_connection(bus, name, Gio.BusNameWatcherFlags.NONE, null, gone);
        for (const iface of [ITEM, 'org.freedesktop.DBus.Properties']) {
            this.subscriptions.push(bus.signal_subscribe(name, iface, null, path, null,
                Gio.DBusSignalFlags.NONE, () => this.schedule()));
        }
        this.refresh();
    }

    get title(): string {
        const p = this.properties;
        const tip = p.ToolTip?.deepUnpack() as unknown[] | undefined;
        return String(p.Title?.deepUnpack() || tip?.[2] || p.Id?.deepUnpack() || 'Application');
    }

    get status(): string {
        return String(this.properties.Status?.deepUnpack() ?? 'Active');
    }

    call(method: string, params: GLib.Variant, menuPath?: string): Promise<GLib.Variant> {
        const iface = menuPath ? 'com.canonical.dbusmenu'
            : method === 'GetAll' ? 'org.freedesktop.DBus.Properties' : ITEM;
        return new Promise((resolve, reject) => {
            this.bus.call(this.name, menuPath ?? this.path, iface, method, params, null,
                Gio.DBusCallFlags.NO_AUTO_START, 3000, this.cancel, (_, result) => {
                    try {
                        resolve(this.bus.call_finish(result));
                    } catch (error) {
                        reject(error);
                    }
                });
        });
    }

    // Merge bursts of NewIcon, NewStatus and PropertiesChanged into a single read.
    schedule() {
        if (this.cancel.is_cancelled() || this.timer) return;
        if (this.reading) {
            this.dirty = true;
            return;
        }
        this.timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 60, () => {
            this.timer = 0;
            this.refresh();
            return GLib.SOURCE_REMOVE;
        });
    }

    private async refresh() {
        this.reading = true;
        try {
            const reply = await this.call('GetAll', new GLib.Variant('(s)', [ITEM]));
            if (this.cancel.is_cancelled()) return;
            [this.properties] = reply.deepUnpack() as [Properties];
            this.changed(this, false);
        } catch (error) {
            if (!this.cancel.is_cancelled()) console.warn('Tray indicator refresh failed', error);
        } finally {
            this.reading = false;
            if (this.dirty) {
                this.dirty = false;
                this.schedule();
            }
        }
    }

    destroy() {
        this.cancel.cancel();
        if (this.timer) GLib.Source.remove(this.timer);
        Gio.bus_unwatch_name(this.watch);
        for (const id of this.subscriptions) this.bus.signal_unsubscribe(id);
    }
}

export class Watcher {
    private bus?: Gio.DBusConnection;
    private exported?: Gio.DBusExportedObject;
    private owner = 0;
    private cancel = new Gio.Cancellable();
    private items = new Map<string, Indicator>();

    constructor(private changed: Change, private state: (message: string) => void) {
        // A separate connection avoids sharing Shell's bus name with another tray provider.
        const flags = Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT |
            Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION;
        Gio.DBusConnection.new_for_address(GLib.getenv('DBUS_SESSION_BUS_ADDRESS')!,
            flags, null, this.cancel, (_, result) => {
                try {
                    const bus = Gio.DBusConnection.new_for_address_finish(result);
                    if (this.cancel.is_cancelled()) {
                        bus.close(null, null);
                        return;
                    }
                    this.bus = bus;
                    // Export first. Clients can call us as soon as the bus publishes the name.
                    this.exported = Gio.DBusExportedObject.wrapJSObject(XML, this);
                    this.exported.export(bus, PATH);
                    this.owner = Gio.bus_own_name_on_connection(bus, WATCHER,
                        Gio.BusNameOwnerFlags.NONE, () => this.acquired(),
                        () => {
                            if (!this.cancel.is_cancelled())
                                this.state('Turn off AppIndicator or the other tray provider to use Tray.');
                        });
                } catch (error) {
                    if (!this.cancel.is_cancelled()) this.state(String(error));
                }
            });
    }

    private acquired() {
        if (this.cancel.is_cancelled()) return;
        this.exported?.emit_signal('StatusNotifierHostRegistered', new GLib.Variant('()', []));
        this.state('');
    }

    get RegisteredStatusNotifierItems() { return Array.from(this.items.keys()); }
    get IsStatusNotifierHostRegistered() { return true; }
    get ProtocolVersion() { return 0; }

    RegisterStatusNotifierHost() {}

    RegisterStatusNotifierItemAsync([service]: [string], invocation: Gio.DBusMethodInvocation) {
        const slash = service.indexOf('/');
        const name = slash === 0 ? invocation.get_sender()! : service.split('/')[0];
        const path = slash < 0 ? '/StatusNotifierItem' : service.slice(slash);
        if (!Gio.dbus_is_name(name) || !GLib.Variant.is_object_path(path)) {
            invocation.return_dbus_error('org.freedesktop.DBus.Error.InvalidArgs', 'Invalid indicator address');
            return;
        }
        const key = name + path;
        const existing = this.items.get(key);
        if (existing) {
            existing.schedule();
        } else {
            const item = new Indicator(this.bus!, name, path, this.changed, () => {
                if (!this.items.delete(key)) return;
                item.destroy();
                this.changed(item, true);
                this.announce('Unregistered', key);
            });
            this.items.set(key, item);
            this.announce('Registered', key);
        }
        invocation.return_value(null);
    }

    private announce(action: string, key: string) {
        this.exported?.emit_property_changed('RegisteredStatusNotifierItems',
            new GLib.Variant('as', this.RegisteredStatusNotifierItems));
        this.exported?.emit_signal('StatusNotifierItem' + action, new GLib.Variant('(s)', [key]));
    }

    destroy() {
        this.cancel.cancel();
        if (this.owner) Gio.bus_unown_name(this.owner);
        this.exported?.unexport();
        for (const item of this.items.values()) item.destroy();
        this.items.clear();
        this.bus?.close(null, null);
    }
}
