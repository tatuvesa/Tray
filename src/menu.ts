import GLib from 'gi://GLib';
import * as Popup from 'resource:///org/gnome/shell/ui/popupMenu.js';
import type {Indicator, Properties} from './watcher.js';

type Layout = [number, Properties, GLib.Variant[]];

export async function readMenu(item: Indicator, path: string) {
    // Some applications populate their menu only after this notification.
    await item.call('AboutToShow', new GLib.Variant('(i)', [0]), path).catch(() => {});
    const result = await item.call('GetLayout', new GLib.Variant('(iias)', [0, 5, []]), path);
    const [, root] = result.deepUnpack() as [number, Layout];
    return root[2];
}

export function addEntries(menu: Popup.PopupMenuBase, entries: GLib.Variant[],
    item: Indicator, path: string, depth = 0) {
    for (const entry of entries.slice(0, 100)) {
        const [id, props, children] = entry.deepUnpack() as Layout;
        if (props.visible?.deepUnpack() === false) continue;
        if (props.type?.deepUnpack() === 'separator') {
            menu.addMenuItem(new Popup.PopupSeparatorMenuItem());
            continue;
        }
        const label = String(props.label?.deepUnpack() || '').replace(/_(_?)/g, '$1');
        if (!label) continue;
        const row = children.length && depth < 5
            ? new Popup.PopupSubMenuMenuItem(label) : new Popup.PopupMenuItem(label);
        menu.addMenuItem(row);
        row.setSensitive(props.enabled?.deepUnpack() !== false);
        if (props['toggle-state']?.deepUnpack() === 1)
            row.setOrnament(props['toggle-type']?.deepUnpack() === 'radio'
                ? Popup.Ornament.DOT : Popup.Ornament.CHECK);
        if (row instanceof Popup.PopupSubMenuMenuItem) {
            addEntries(row.menu, children, item, path, depth + 1);
        } else {
            row.connect('activate', () => {
                const args = new GLib.Variant('(isvu)', [id, 'clicked', new GLib.Variant('i', 0),
                    global.get_current_time()]);
                item.call('Event', args, path).catch(error => console.warn('Tray menu action failed', error));
            });
        }
    }
}
