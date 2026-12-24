import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as Popup from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Watcher, Indicator} from './watcher.js';
import {paint} from './icons.js';
import {readMenu, addEntries} from './menu.js';

const buttons = St.ButtonMask.PRIMARY | St.ButtonMask.MIDDLE | St.ButtonMask.SECONDARY;

class Tray {
    private panel = new PanelMenu.Button(0.5, 'Tray', true);
    private strip = new St.BoxLayout({clip_to_allocation: true});
    private arrow = new St.Icon({icon_size: 16});
    private toggle = new St.Button({child: this.arrow, style_class: 'tray-toggle',
        button_mask: buttons, can_focus: true, track_hover: true});
    private popup = new Popup.PopupMenu(this.toggle, 0.5, St.Side.TOP);
    private manager = new Popup.PopupMenuManager(this.panel);
    private items = new Set<Indicator>();
    private shown = new Set<Indicator>();
    private icons = new Map<Indicator, St.Icon>();
    private watcher: Watcher;
    private signal: number;
    private panelStyleSignal: number;
    private message = '';
    // A dismissed popup must not reopen when an old D-Bus request finishes.
    private generation = 0;
    private showingGrid = false;
    private gridTint?: number;
    private label = new St.Label({style_class: 'tray-tooltip', visible: false});
    private hoverTimer = 0;

    constructor(private settings: Gio.Settings, private preferences: () => void) {
        this.panel.set_style_class_name('tray-panel');
        this.panel.can_focus = false;
        this.panel.track_hover = false;
        const row = new St.BoxLayout();
        row.add_child(this.strip);
        row.add_child(this.toggle);
        this.panel.add_child(row);
        Main.panel.addToStatusArea('tray@tatuvesa.github.io', this.panel, 0, 'right');
        Main.uiGroup.add_child(this.popup.actor);
        this.popup.actor.hide();
        Main.layoutManager.addTopChrome(this.label);
        this.popup.actor.add_style_class_name('panel-menu');
        this.manager.addMenu(this.popup);
        this.popup.connect('open-state-changed', (_, open) => {
            this.hideLabel();
            if (!open) {
                this.showingGrid = false;
                this.generation++;
                if (this.grid) this.icons.clear();
            }
            this.updateArrow();
        });
        this.toggle.connect('clicked', (_, button) => {
            if (button === 3) this.preferences();
            else if (this.popup.isOpen) this.popup.close();
            else if (this.grid || this.message || !this.shown.size) this.openGrid();
            else settings.set_boolean('expanded', !this.expanded);
        });
        const refreshColor = () => {
            if (!this.showingGrid) return;
            this.applyGridColor();
            for (const [item, icon] of this.icons) this.updateIcon(icon, item);
        };
        this.panelStyleSignal = Main.panel.connect('style-changed', () => {
            if (this.showingGrid && settings.get_boolean('match-bar-color')) refreshColor();
        });
        this.signal = settings.connect('changed', (_, key) => {
            if (key === 'popup-color' || key === 'match-bar-color') {
                refreshColor();
                return;
            }
            if (key === 'expanded' && !this.grid) this.expand(true);
            else this.rebuild();
        });
        this.rebuild();
        this.watcher = new Watcher((item, removed) => {
            if (removed) this.items.delete(item);
            else this.items.add(item);
            if (this.shown.has(item) !== (!removed && this.shouldShow(item))) {
                this.rebuild();
            } else {
                const icon = this.icons.get(item);
                if (icon) this.updateIcon(icon, item);
            }
        }, message => {
            this.message = message;
            this.rebuild();
        });
    }

    private get expanded() { return this.settings.get_boolean('expanded'); }
    private get grid() { return this.settings.get_string('layout') === 'popup'; }
    private shouldShow(item: Indicator) {
        return item.status !== 'Passive' || this.settings.get_boolean('show-passive');
    }

    private updateArrow() {
        this.arrow.icon_name = this.message ? 'dialog-warning-symbolic'
            : this.grid ? (this.popup.isOpen ? 'go-up-symbolic' : 'go-down-symbolic')
            : this.expanded ? 'go-next-symbolic' : 'go-previous-symbolic';
        this.toggle.accessible_name = this.message || (this.grid ? 'Application tray'
            : this.expanded ? 'Collapse tray' : 'Expand tray');
    }

    private rebuild() {
        this.generation++;
        this.hideLabel();
        this.popup.close();
        this.icons.clear();
        this.strip.remove_all_transitions();
        this.strip.destroy_all_children();
        this.shown = new Set([...this.items].filter(item => this.shouldShow(item)));
        const items = [...this.shown];
        this.panel.container.visible = !!this.message || items.length > 0 ||
            !this.settings.get_boolean('hide-empty');
        if (!this.grid) {
            for (const item of items) this.strip.add_child(this.button(item));
        }
        this.expand(false);
    }

    private expand(animate: boolean) {
        const show = !this.grid && this.expanded;
        this.hideLabel();
        this.updateArrow();
        this.strip.remove_all_transitions();
        const from = this.strip.visible ? this.strip.width : 0;
        this.strip.width = -1;
        if (!animate) {
            this.strip.visible = show;
            this.strip.opacity = 255;
            return;
        }
        this.strip.show();
        const [, width] = this.strip.get_preferred_width(-1);
        this.strip.width = from;
        this.strip.ease({
            width: show ? width : 0, opacity: show ? 255 : 0,
            duration: 180, mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
            onComplete: () => {
                this.strip.visible = show;
                this.strip.width = -1;
            },
        });
    }

    private updateIcon(icon: St.Icon, item: Indicator) {
        const parent = icon.get_parent() as St.Button;
        parent.accessible_name = item.title;
        if (item.status === 'NeedsAttention') parent.add_style_class_name('tray-attention');
        else parent.remove_style_class_name('tray-attention');
        paint(icon, item, this.settings.get_int('icon-size'), this.grid ? this.gridTint : undefined);
    }

    private hideLabel() {
        if (this.hoverTimer) GLib.Source.remove(this.hoverTimer);
        this.hoverTimer = 0;
        this.label.hide();
    }

    private hover(button: St.Button, item: Indicator) {
        this.hideLabel();
        if (!button.hover) return;
        this.hoverTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => {
            this.hoverTimer = 0;
            if (!button.mapped) return GLib.SOURCE_REMOVE;
            const [x, y] = button.get_transformed_position();
            const monitor = Main.layoutManager.primaryMonitor;
            if (!monitor) return GLib.SOURCE_REMOVE;
            this.label.text = item.title;
            this.label.show();
            const [, width] = this.label.get_preferred_width(-1);
            const left = Math.min(x + (button.width - width) / 2, monitor.x + monitor.width - width - 6);
            this.label.set_position(Math.round(Math.max(monitor.x + 6, left)), y + button.height + 6);
            return GLib.SOURCE_REMOVE;
        });
    }

    private button(item: Indicator) {
        const size = this.settings.get_int('icon-size');
        const gap = this.settings.get_int('spacing');
        const icon = new St.Icon();
        const side = size + gap + (this.grid ? 16 : 0);
        const button = new St.Button({child: icon, button_mask: buttons, can_focus: true,
            track_hover: true, style_class: this.grid ? 'tray-cell' : 'tray-icon',
            style: `width: ${side}px;` + (this.grid ? `height: ${side}px;` : '')});
        this.icons.set(item, icon);
        this.updateIcon(icon, item);
        button.connect('notify::hover', () => this.hover(button, item));
        button.connect('clicked', (_, number) => {
            this.hideLabel();
            this.activate(item, number).catch(error => console.warn('Tray activation failed', error));
        });
        button.connect('scroll-event', (_, event) => {
            const direction = event.get_scroll_direction();
            const d = Clutter.ScrollDirection;
            const [dx, dy] = direction === d.SMOOTH ? event.get_scroll_delta() :
                [direction === d.LEFT ? -1 : direction === d.RIGHT ? 1 : 0,
                    direction === d.UP ? -1 : direction === d.DOWN ? 1 : 0];
            const vertical = Math.abs(dy) >= Math.abs(dx);
            const delta = Math.round((vertical ? -dy : dx) * 120);
            if (delta) item.call('Scroll', new GLib.Variant('(is)', [delta,
                vertical ? 'vertical' : 'horizontal'])).catch(() => {});
            return Clutter.EVENT_STOP;
        });
        return button;
    }

    private applyGridColor() {
        this.gridTint = undefined;
        let color = this.settings.get_string('popup-color');
        if (this.grid && this.settings.get_boolean('match-bar-color')) {
            // Read the panel's computed style, including Shell theme overrides.
            // With a transparent panel there is no solid color to sample.
            const bar = Main.panel.get_theme_node().get_background_color();
            const rgb = [bar.get_red(), bar.get_green(), bar.get_blue()];
            color = bar.get_alpha() === 0 ? '' : '#' + rgb.map(channel =>
                Math.round(channel * 255).toString(16).padStart(2, '0')).join('');
        }
        if (!this.grid || !/^#[0-9a-f]{6}$/i.test(color)) {
            this.popup.box.style = '';
            return;
        }

        // Pick the higher contrast of black and white using relative sRGB luminance.
        const linear = (offset: number) => {
            const c = parseInt(color.slice(offset, offset + 2), 16) / 255;
            return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        const luminance = 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5);
        this.gridTint = luminance > 0.179 ? 0 : 255;
        const foreground = this.gridTint === 0 ? '#000000' : '#ffffff';
        this.popup.box.style = `background-color: ${color}; color: ${foreground};`;
    }

    private openGrid() {
        this.showingGrid = true;
        this.applyGridColor();
        this.popup.removeAll();
        const items = [...this.shown];
        if (this.message || !items.length) {
            this.popup.addMenuItem(new Popup.PopupMenuItem(this.message || 'No active applications',
                {reactive: false, can_focus: false}));
        } else {
            const columns = this.settings.get_int('columns');
            for (let i = 0; i < items.length; i += columns) {
                const row = new Popup.PopupMenuItem('', {activate: false, hover: false, can_focus: false});
                row.label.hide();
                row.remove_style_class_name('popup-inactive-menu-item');
                row.add_style_class_name('tray-grid-row');
                const group = new St.BoxLayout({x_expand: true, x_align: Clutter.ActorAlign.CENTER});
                const cells = items.slice(i, i + columns);
                for (const item of cells) group.add_child(this.button(item));
                // Keep the last row aligned to the same columns as the first.
                for (let j = cells.length; j < Math.min(items.length, columns); j++)
                    group.add_child(new St.Widget({style: (group.get_first_child() as St.Button).style}));
                row.add_child(group);
                this.popup.addMenuItem(row);
            }
        }
        this.popup.addMenuItem(new Popup.PopupSeparatorMenuItem());
        this.popup.addAction('Tray Settings', this.preferences, Gio.ThemedIcon.new('preferences-system-symbolic'));
        this.popup.open();
    }

    private async activate(item: Indicator, button: number) {
        const [x, y] = global.get_pointer();
        const coords = new GLib.Variant('(ii)', [x, y]);
        const path = String(item.properties.Menu?.deepUnpack() ?? '');
        const hasMenu = path.startsWith('/') && path !== '/NO_DBUSMENU';
        const menu = button === 3 || (button !== 2 && item.properties.ItemIsMenu?.deepUnpack());
        let current = ++this.generation;
        if (!menu || !hasMenu) {
            this.popup.close();
            current = this.generation;
            const action = menu ? 'ContextMenu' : button === 2 ? 'SecondaryActivate' : 'Activate';
            try {
                await item.call(action, coords);
                return;
            } catch {
                if (!hasMenu || button === 2 || current !== this.generation) return;
            }
        }
        try {
            const entries = await readMenu(item, path);
            if (current !== this.generation) return;
            this.hideLabel();
            if (this.grid) this.icons.clear();
            this.showingGrid = false;
            this.popup.box.style = '';
            this.popup.removeAll();
            this.popup.addMenuItem(new Popup.PopupSeparatorMenuItem(item.title));
            addEntries(this.popup, entries, item, path);
            if (!this.popup.isEmpty()) this.popup.open();
            else this.popup.close();
        } catch (error) {
            if (current !== this.generation) return;
            this.popup.close();
            item.call('ContextMenu', coords).catch(() => console.warn('Tray menu unavailable', error));
        }
    }

    destroy() {
        this.generation++;
        Main.panel.disconnect(this.panelStyleSignal);
        this.settings.disconnect(this.signal);
        this.watcher.destroy();
        this.popup.close();
        this.manager.removeMenu(this.popup);
        this.popup.destroy();
        this.hideLabel();
        Main.layoutManager.removeChrome(this.label);
        this.label.destroy();
        this.panel.destroy();
        this.icons.clear();
        this.items.clear();
        this.shown.clear();
    }
}

export default class TrayExtension extends Extension {
    private tray?: Tray;
    enable() {
        this.tray = new Tray(this.getSettings(), () => this.openPreferences());
    }
    disable() {
        this.tray?.destroy();
        this.tray = undefined;
    }
}
