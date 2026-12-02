# Install NOVA Island

NOVA Island is a native GNOME Shell extension. The supported target in this repository is GNOME Shell 51 on Wayland.

## Requirements

- GNOME Shell 51 (Wayland)
- The GNOME Extensions command-line tool: `gnome-extensions`
- GLib schema compiler: `glib-compile-schemas`
- `zip` and `unzip`
- Bash

GJS, Gio, St, Clutter, GTK4, Libadwaita, and the GNOME introspection libraries are supplied by the GNOME desktop. Media lyrics require network access to LRCLIB; the rest of the core interface does not require an account or a NOVA server.

## 1. Get the source

```bash
git clone https://github.com/apurbooooo/Nova-Island.git
cd Nova-Island
```

## 2. Build and install

Run the installer from the repository root:

```bash
chmod +x scripts/install.sh
./scripts/install.sh
```

The installer:

1. Compiles the current GSettings XML schema with strict validation in a temporary directory.
2. Builds the extension using GNOME's pack tool.
3. Adds the compiled schema at `schemas/gschemas.compiled` in the bundle.
4. Checks the ZIP archive.
5. Installs the extension for the current user.
6. Installs the optional NOVA Settings desktop launcher.

It does not change your source files or Git index. The generated bundle and temporary schema are kept outside the repository.

## 3. Start NOVA

On Wayland, log out of GNOME and log back in so the Shell loads the updated JavaScript. Then run:

```bash
gnome-extensions enable nova-island@fromapurbo
gnome-extensions prefs nova-island@fromapurbo
```

You can also open Preferences from GNOME Extensions or the NOVA Settings launcher. If the extension is already enabled, the session restart is still needed after replacing its code.

Check the installation:

```bash
gnome-extensions info nova-island@fromapurbo
```

## Update

From your checkout, pull the latest changes and run the installer again:

```bash
git pull --ff-only
./scripts/install.sh
```

Then log out and back in. Your existing GSettings preferences are kept because the extension UUID and schema ID remain stable.

## Uninstall

```bash
gnome-extensions disable nova-island@fromapurbo
gnome-extensions uninstall nova-island@fromapurbo
```

The optional launcher can be removed with:

```bash
rm -f "${XDG_DATA_HOME:-$HOME/.local/share}/applications/nova-island-settings.desktop"
```

Uninstalling the extension does not intentionally reset your saved desktop preferences.

## Troubleshooting

### NOVA does not appear after installation

Log out and back in, then check:

```bash
gnome-extensions info nova-island@fromapurbo
journalctl --user -b --grep '\\[NOVA Island\\]'
```

Confirm that the reported version and state are what you expect.

### Battery indicator is absent

The battery indicator uses UPower's aggregate DisplayDevice. It is hidden gracefully when the device has no battery or UPower reports no present battery. Check:

```bash
upower -i /org/freedesktop/UPower/devices/DisplayDevice
```

### Media or lyrics are unavailable

A media application must publish an MPRIS player on the session D-Bus. Lyrics are looked up from LRCLIB and therefore require network access and a matching entry.

### The compact island is unavailable

NOVA yields to GNOME's stock clock when the panel's center slot is unavailable or too crowded. See **Panel placement → Floating fallback** in Preferences if you want a floating fallback while the stock clock remains visible.

## More help

- [Project README](../README.md)
- [Release 0.6.1 notes](RELEASE-0.6.1.md)
- [GNOME 51 compatibility and test results](COMPATIBILITY.md)
- [Architecture](ARCHITECTURE.md)
- [Roadmap](ROADMAP.md)
