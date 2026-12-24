import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class TrayPreferences extends ExtensionPreferences {
    async fillPreferencesWindow(window: Adw.PreferencesWindow) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage({title: 'Tray', icon_name: 'view-grid-symbolic'});
        window.add(page);
        const layout = new Adw.PreferencesGroup({title: 'Layout'});
        page.add(layout);
        const mode = new Adw.ComboRow({
            title: 'Tray style',
            model: Gtk.StringList.new(['Horizontal', 'Popup grid']),
            selected: settings.get_string('layout') === 'horizontal' ? 0 : 1,
        });
        layout.add(mode);
        function spin(key: string, title: string, min: number, max: number) {
            const row = Adw.SpinRow.new_with_range(min, max, 1);
            row.title = title;
            settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
            layout.add(row);
            return row;
        }
        spin('icon-size', 'Icon size (px)', 12, 24);
        spin('spacing', 'Icon spacing (px)', 2, 20);
        const columns = spin('columns', 'Columns in the grid', 2, 8);
        const matchBar = new Adw.SwitchRow({
            title: 'Match bar color',
            subtitle: 'Follow the top bar background when the theme changes.',
        });
        settings.bind('match-bar-color', matchBar, 'active', Gio.SettingsBindFlags.DEFAULT);
        layout.add(matchBar);
        const colorRow = new Adw.ActionRow({title: 'Popup background'});
        const picker = new Gtk.ColorDialogButton({
            dialog: new Gtk.ColorDialog({title: 'Choose a popup background', with_alpha: false}),
            valign: Gtk.Align.CENTER,
            tooltip_text: 'Choose a background color',
        });
        const reset = new Gtk.Button({
            icon_name: 'edit-undo-symbolic', tooltip_text: 'Use the GNOME theme',
            valign: Gtk.Align.CENTER, css_classes: ['flat'],
        });
        colorRow.add_suffix(picker);
        colorRow.add_suffix(reset);
        colorRow.activatable_widget = picker;
        layout.add(colorRow);

        // A reset also changes the swatch. Don't write its preview back as a custom color.
        let syncing = false;
        const syncColor = () => {
            const value = settings.get_string('popup-color');
            const custom = /^#[0-9a-f]{6}$/i.test(value);
            const color = new Gdk.RGBA();
            color.parse(custom ? value : '#353538');
            syncing = true;
            picker.rgba = color;
            syncing = false;
            colorRow.subtitle = custom ? value.toUpperCase() : 'GNOME theme';
            reset.sensitive = custom;
        };
        syncColor();
        picker.connect('notify::rgba', () => {
            if (syncing) return;
            const {red, green, blue} = picker.rgba;
            const hex = [red, green, blue].map(channel =>
                Math.round(channel * 255).toString(16).padStart(2, '0')).join('');
            settings.set_string('popup-color', '#' + hex);
        });
        reset.connect('clicked', () => settings.reset('popup-color'));
        const colorId = settings.connect('changed::popup-color', syncColor);
        const visibility = new Adw.PreferencesGroup({title: 'Visibility'});
        page.add(visibility);
        function toggle(key: string, title: string, subtitle: string) {
            const row = new Adw.SwitchRow({title, subtitle});
            settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            visibility.add(row);
            return row;
        }
        const expanded = toggle('expanded', 'Expand the tray',
            'Click the panel arrow to change this. Tray remembers your choice.');
        toggle('show-passive', 'Show inactive apps', 'Include apps that report a passive status.');
        toggle('hide-empty', 'Hide the empty tray', 'Hide the arrow when there are no visible icons.');
        const sync = () => {
            const grid = settings.get_string('layout') === 'popup';
            mode.selected = grid ? 1 : 0;
            mode.subtitle = grid ? 'Open a grid below the panel arrow.' : 'Expand to the left along the panel.';
            columns.visible = grid;
            matchBar.visible = grid;
            colorRow.visible = grid && !matchBar.active;
            expanded.visible = !grid;
        };
        matchBar.connect('notify::active', sync);
        mode.connect('notify::selected', () =>
            settings.set_string('layout', mode.selected === 0 ? 'horizontal' : 'popup'));
        const id = settings.connect('changed::layout', sync);
        window.connect('close-request', () => {
            settings.disconnect(id);
            settings.disconnect(colorId);
            return false;
        });
        sync();
    }
}
