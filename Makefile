.PHONY: package check
check:
	./node_modules/.bin/tsc --noEmit
	glib-compile-schemas --strict --dry-run schemas

package:
	mkdir -p build/extension dist
	rm -f build/extension/*.js
	./node_modules/.bin/tsc
	cp metadata.json stylesheet.css build/extension/
	mkdir -p build/extension/schemas
	cp schemas/*.xml build/extension/schemas/
	glib-compile-schemas --strict build/extension/schemas
	gnome-extensions pack --force --out-dir=dist --extra-source=watcher.js --extra-source=icons.js --extra-source=menu.js build/extension

.PHONY: test
test: package
	dbus-run-session -- env GIO_USE_VFS=local TRAY_PRIVATE_TEST_BUS=1 gjs -m tests/watcher.js
