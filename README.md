<div align="center">

# NOVA Island

**A fluid, customizable Dynamic Island for GNOME Shell.**

A clock, battery companion, media player and desktop toolkit — brought together in one carefully animated surface.

[![Version](https://img.shields.io/badge/version-0.6.1-73E8DD?style=flat-square)](docs/RELEASE-0.6.1.md)
[![GNOME Shell](https://img.shields.io/badge/GNOME%20Shell-51-4A86CF?style=flat-square&logo=gnome&logoColor=white)](docs/COMPATIBILITY.md)
[![Wayland](https://img.shields.io/badge/session-Wayland-565CA4?style=flat-square)](docs/COMPATIBILITY.md)
[![License](https://img.shields.io/badge/license-GPL--2.0--or--later-ECF6F6?style=flat-square)](LICENSE)

[Features](#what-is-included) · [Screenshots](#screenshots) · [Install](#get-started) · [Usage](#using-nova) · [Documentation](#documentation)

</div>

---

## Meet NOVA

NOVA Island is a **native GNOME Shell extension** for GNOME Shell 51 on Wayland. Its Meniscus surface can take two shapes: a floating **Pill** or a panel-attached **Notch**. It expands into the module you need, then settles back into a compact clock and status area.

The project is built with GJS, St, Clutter, Cairo, GTK4 and Libadwaita. It does not run a browser window or a separate web app over your desktop.

<div align="center">
  <img src="docs/meniscus/shapes/pill-1x-compact.png" alt="NOVA Island Pill shape in its compact state" width="46%">
  <img src="docs/meniscus/shapes/pill-1x-expanded.png" alt="NOVA Island Pill expanded into the Meniscus surface" width="46%">
  <br>
  <sub><b>Pill</b> — compact capsule → expanded glass surface</sub>
</div>

## Choose your shape

Pick either shape in **Preferences → Appearance → Island Shape**. The choice updates the Shell and Studio preview immediately and is saved independently of your theme.

<table>
  <tr>
    <td width="50%" align="center">
      <b>Pill</b><br>
      <img src="docs/meniscus/shapes/pill-1x-compact.png" alt="Pill compact" width="100%"><br>
      <img src="docs/meniscus/shapes/pill-1x-expanded.png" alt="Pill expanded" width="100%"><br>
      <sub>A rounded capsule that opens into a floating surface.</sub>
    </td>
    <td width="50%" align="center">
      <b>Notch</b><br>
      <img src="docs/meniscus/shapes/notch-1x-compact.png" alt="Notch compact" width="100%"><br>
      <img src="docs/meniscus/shapes/notch-1x-expanded.png" alt="Notch expanded" width="100%"><br>
      <sub>A panel-attached shape that grows down from the top bar.</sub>
    </td>
  </tr>
</table>

## What is included

| Area | What NOVA does |
| --- | --- |
| **Clock & Island** | Centered clock, hover preview, click-to-pin, keyboard access, Pill and Notch shapes, fluid expansion and collapse. |
| **Battery** | Live circular battery ring, percentage, charging bolt, colour that follows battery level, plug-in animation and fully charged state. Uses UPower. |
| **Navigation** | Scroll over the Island to move through enabled modules. The default sequence starts **Clock → Quick Settings → Media Player**. |
| **Media Player** | MPRIS player discovery, playback controls, seek, artwork, track information and playback visualizer. |
| **Lyrics** | Timed, word-synced and plain lyrics through LRCLIB, with manual navigation and a Current action. |
| **Notifications** | Optional in-session history, previews, Focus and Do Not Disturb controls. Native GNOME notification policy remains in charge. |
| **Productivity** | Calendar view, world clocks, stopwatch, countdown and Pomodoro focus sessions. |
| **Desktop Tools** | Clipboard manager, emoji picker, Screenshot Studio, System Monitor and Quick Settings. |
| **Customization Studio** | Themes, accent and surface styling, typography, layout, motion, module settings, presets and live shape preview. |

### Screenshots

<div align="center">
  <img src="docs/meniscus/compare-clock.png" alt="NOVA Clock module" width="48%">
  <img src="docs/meniscus/compare-media-expanded.png" alt="NOVA Media Player" width="48%">
  <img src="docs/meniscus/compare-lyrics.png" alt="NOVA Lyrics view" width="48%">
  <img src="docs/meniscus/compare-system-monitor.png" alt="NOVA System Monitor" width="48%">
  <img src="docs/meniscus/studio/compare-studio-appearance.png" alt="NOVA Customization Studio appearance page" width="70%">
</div>

More captures, scale checks and motion frames are in [docs/meniscus/](docs/meniscus/).

## Get started

### Requirements

- GNOME Shell **51**
- Wayland session
- \`gnome-extensions\`, \`glib-compile-schemas\`, \`zip\` and \`unzip\`
- Bash

GJS, Gio, St, Clutter, GTK4 and Libadwaita are provided by the GNOME desktop. Battery information comes from UPower. Media lyrics use LRCLIB and need network access; NOVA does not require an account or a NOVA-hosted service.

### Install from source

The simplest route is to clone the repository and run the included installer. It builds a bundle, strictly compiles the current GSettings schema, adds \`schemas/gschemas.compiled\`, checks the archive and installs the extension for your user.

\`\`\`bash
git clone https://github.com/apurbooooo/Nova-Island.git
cd Nova-Island
bash scripts/install.sh
\`\`\`

On Wayland, **log out and back in** so GNOME Shell loads the newly installed JavaScript. Then enable NOVA and open its settings:

\`\`\`bash
gnome-extensions enable nova-island@fromapurbo
gnome-extensions prefs nova-island@fromapurbo
\`\`\`

You can also open Preferences from GNOME Extensions or the optional NOVA Island Settings launcher installed by the script.

> **Already have NOVA installed?** The extension keeps the same UUID and GSettings schema, so your saved preferences are retained when updating. Run the installer again, then log out and back in.

For step-by-step instructions, update/uninstall guidance and troubleshooting, see the **[Installation guide](docs/INSTALLATION.md)**.

## Using NOVA

- **Hover** over the compact Island to preview it.
- **Click** to pin or unpin the expanded Island.
- **Mouse wheel:** scroll over the Island to move to the next or previous enabled module.
- **Keyboard:** use \`Ctrl+Alt+Tab\` to focus NOVA, \`Enter\` or \`Space\` to activate, \`Down\` to reach preview controls and \`Escape\` to collapse.
- **Calendar:** the calendar control opens GNOME's native calendar and notifications menu.
- **Battery:** configure the indicator, percentage, charging animation and time-to-full under **Preferences → Modules → Battery**.
- **Shape:** switch between Pill and Notch under **Preferences → Appearance → Island Shape**.

Scrollable areas, buttons, search fields and sliders keep their own input; wheel navigation is handled by the Island's eligible surfaces.

## Privacy and platform notes

- Battery values are read locally from UPower over the system bus. There is no battery polling loop or network upload.
- Clipboard capture is opt-in and stays in memory; it is cleared on lock, capture-off, module disable or extension teardown. Secret detection is heuristic, not a guarantee.
- Notification history is optional, session-local and cleared on lock or disable. NOVA does not replace GNOME's native notification policy.
- Media discovery uses MPRIS on the session D-Bus. Artwork follows player-provided URLs when remote artwork is enabled.
- Lyrics lookup uses LRCLIB when the Lyrics feature is enabled.
- System metrics depend on sensors and kernel interfaces available on the machine. Unsupported values are omitted rather than invented.
- Reduced-motion settings are respected.

## Documentation

| Guide | Contents |
| --- | --- |
| [Installation](docs/INSTALLATION.md) | Requirements, install, update, uninstall and troubleshooting. |
| [Release 0.6.1](docs/RELEASE-0.6.1.md) | Battery feature, implementation notes, verification and limitations. |
| [Architecture](docs/ARCHITECTURE.md) | Runtime boundaries, Shell integration, settings and module architecture. |
| [Compatibility](docs/COMPATIBILITY.md) | GNOME 51 compatibility, test evidence and known unverified paths. |
| [Roadmap](docs/ROADMAP.md) | Completed foundations and remaining verification work. |
| [Testing](docs/TESTING.md) | Unit, battery, motion, scale and GNOME Shell test procedures. |
| [License](LICENSE) | GNU General Public License, version 2 or later. |

## Development and tests

NOVA's test suite includes pure GJS tests, mock D-Bus providers and isolated GNOME Shell 51.1 Wayland smoke tests. Start with the basic checks below; see the [Testing guide](docs/TESTING.md) for unit, Shell, battery, motion and screenshot procedures, and [Compatibility](docs/COMPATIBILITY.md) for recorded evidence and limitations.

\`\`\`bash
node --check extension.js
node --check prefs.js
find src tests -name '*.js' -exec node --check {} +
glib-compile-schemas --strict --dry-run schemas
gjs -m tests/battery.js
gjs -m tests/meniscus.js
gjs -m tests/designTokens.js
\`\`\`

The full Shell tests require an isolated GNOME Shell 51.1 Wayland compositor. Headless results are not a substitute for testing on physical GPUs, real notification actions, assistive technologies and different hardware.

## License

NOVA Island is distributed under **GNU GPL-2.0-or-later**. You may use, study, modify and redistribute it under the terms in [LICENSE](LICENSE).
