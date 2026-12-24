# Tray

Tray groups application indicators into one GNOME Shell 51 panel entry. It starts expanded, with 16 px icons and 8 px spacing. Each icon has the same amount of space, even when apps supply different image sizes.

- **Horizontal** — Click the arrow to collapse the strip or expand it to the left. Tray remembers the last position.
- **Popup grid** — Click the arrow to show a grid below the panel. Set the number of columns from 2 to 8. The grid adds extra padding for larger click targets.
- **Match bar color** — Enable this in Popup grid mode to follow the top bar's actual background color. Tray uses the solid RGB color for a translucent panel and the GNOME popup theme for a fully transparent panel. Turning matching off restores your previous selection.
- **Popup background** — Select Popup grid in settings and click the color swatch. Tray chooses a light or dark foreground for the label and symbolic icons. The reset arrow restores the GNOME theme. The panel and app menus keep their own colors.
- **Settings** — Right-click the arrow, choose Tray Settings in the grid, or use GNOME Extensions. Change icon size (12–24 px), spacing (2–20 px), whether inactive apps appear, and whether an empty tray stays visible.

Hover over an icon to see its name. Click to activate the app and right-click to open its menu. Middle-click and scrolling are forwarded when the app supports them.

## Install

Use GNOME Shell 51. From the repository root, install the built archive with

```sh
gnome-extensions install dist/tray@tatuvesa.github.io.shell-extension.zip
```

Sign out and back in so GNOME Shell discovers the extension. Turn off other tray providers before enabling Tray. If you use AppIndicator, the commands are

```sh
gnome-extensions disable appindicatorsupport@rgcjonas.gmail.com
gnome-extensions enable tray@tatuvesa.github.io
gnome-extensions prefs tray@tatuvesa.github.io
```

Tray waits if another application owns the watcher service. A warning icon explains the conflict. If an app misses the switch, restart that app so it registers again. With no visible apps the arrow hides by default.

To switch back to AppIndicator, run

```sh
gnome-extensions disable tray@tatuvesa.github.io
gnome-extensions enable appindicatorsupport@rgcjonas.gmail.com
```

## Build and test

Development requires Node.js, pnpm, GNU Make, GLib tools, GJS, D-Bus and gnome-extensions. TypeScript and GNOME bindings are development dependencies. The installed extension runs directly in GJS.

```sh
pnpm install --frozen-lockfile
make test
```

This compiles TypeScript, validates schemas, packages the ZIP in `dist/`, and tests registration, property loading and automatic removal on a private D-Bus session. Use `make check` to check types and schemas only.

## Compatibility

This build handles StatusNotifierItem and AppIndicator clients using the KDE watcher interface and common D-Bus menus. It leaves GNOME Shell extension buttons and Quick Settings alone. Legacy XEmbed icons are unsupported. Menus are loaded on opening, so changes while a menu is open or submenus populated on demand may require reopening it.
