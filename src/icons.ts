import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import type {Indicator} from './watcher.js';

type Pixmap = [number, number, Uint8Array];

export function pixmapIcon(images: Pixmap[], size: number, tint?: number): Gio.Icon | null {
    const valid = images.filter(([w, h, data]) =>
        w > 0 && h > 0 && w <= 1024 && h <= 1024 && data.length === w * h * 4);
    valid.sort(([w], [v]) => w - v);
    const image = valid.find(([w]) => w >= size) ?? valid.at(-1);
    if (!image) return null;
    const [width, height, argb] = image;
    const rgba = new Uint8Array(argb.length);
    for (let i = 0; i < argb.length; i += 4) {
        rgba[i] = tint ?? argb[i + 1];
        rgba[i + 1] = tint ?? argb[i + 2];
        rgba[i + 2] = tint ?? argb[i + 3];
        rgba[i + 3] = argb[i];
    }
    return GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(rgba), GdkPixbuf.Colorspace.RGB,
        true, 8, width, height, width * 4);
}

export function paint(icon: St.Icon, item: Indicator, size: number, tint?: number) {
    const p = item.properties;
    const attention = item.status === 'NeedsAttention' &&
        (p.AttentionIconName?.deepUnpack() || p.AttentionIconPixmap?.n_children());
    const prefix = attention ? 'AttentionIcon' : 'Icon';
    const name = String(p[prefix + 'Name']?.deepUnpack() || '');
    const theme = String(p.IconThemePath?.deepUnpack() || '');
    icon.icon_size = size;
    icon.fallback_icon_name = 'application-x-executable-symbolic';
    if (name.startsWith('/')) {
        icon.gicon = new Gio.FileIcon({file: Gio.File.new_for_path(name)});
    } else if (name && theme.startsWith('/') && !name.includes('/')) {
        const file = Gio.File.new_for_path(theme).get_child(/\.(png|svg|xpm)$/i.test(name) ? name : name + '.png');
        icon.gicon = new Gio.FileIcon({file});
        icon.fallback_icon_name = name;
    } else {
        const images = p[prefix + 'Pixmap']?.deepUnpack() as Pixmap[] | undefined;
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        // Pre-rendered symbolic icons don't inherit the CSS foreground from St.
        const pixels = images && pixmapIcon(images, size * scale,
            name.endsWith('-symbolic') ? tint : undefined);
        if (pixels) icon.gicon = pixels;
        else icon.icon_name = name || 'application-x-executable-symbolic';
    }
}
