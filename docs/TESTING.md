# Testing NOVA Island

NOVA has pure GJS tests and integration tests that run inside an isolated GNOME Shell 51.1 Wayland compositor.

## Quick checks

Run these from the repository root:

\`\`\`bash
node --check extension.js
node --check prefs.js
find src tests -name '*.js' -exec node --check {} +
glib-compile-schemas --strict --dry-run schemas
gjs -m tests/studio.js
gjs -m tests/media.js
gjs -m tests/enhancements.js
gjs -m tests/designTokens.js
gjs -m tests/meniscus.js
gjs -m tests/battery.js
gjs -m tests/productivity.js
gjs -m tests/desktopTools.js
\`\`\`

Some tests need a D-Bus session:

\`\`\`bash
dbus-run-session -- gjs -m tests/media.js
\`\`\`

## Battery tests

- \`gjs -m tests/battery.js\` covers battery states, colour interpolation, ring drawing and geometry.
- \`tests/batterySmoke.js\` runs against a mock UPower DisplayDevice on the test session bus. Set \`NOVA_UPOWER_BUS=session\` in the environment passed to \`dbus-run-session\`.
- It covers charging, pending charge, discharging, fully charged, unknown/no battery, plug/unplug transitions, interrupted animation, both Island shapes, reduced motion, settings, service loss and teardown.
- \`NOVA_SCALES\` selects monitor scales. A 2× virtual monitor needs 2560×1440.

Example:

\`\`\`bash
NOVA_UPOWER_BUS=session dbus-run-session -- gjs -m tests/batterySmoke.js
\`\`\`

## Meniscus, motion and shape tests

\`\`\`bash
gjs -m tests/meniscus.js
\`\`\`

Run the following from a GNOME Shell test session:

- \`tests/motionSmoke.js\` — expansion, reversal, ripple, module switching, dock indicator and reduced motion.
- \`tests/scaleBoundarySmoke.js\` — Pill and Notch geometry, maximized-window clearance, pointer travel, shape switching and scale boundaries.
- \`tests/studioPreviewSmoke.js\` — GTK shape picker, persistence and preview.
- \`tests/compactScrollSmoke.js\` — wheel navigation and module order.

## Headless GNOME Shell smoke test

The exact environment depends on the installed GNOME Shell test tool. The project README contains the full CachyOS/Mutter test-tool invocation. In general, the test needs:

- An isolated D-Bus session
- An isolated XDG config/data/cache directory
- A private Wayland runtime directory/socket
- A compiled GSettings schema
- A packaged extension
- A background image installed on the host

The standard entry point is \`tests/smoke.js\`. Other Shell suites include \`batterySmoke.js\`, \`mediaSmoke.js\`, \`notificationsSmoke.js\`, \`productivitySmoke.js\`, \`desktopToolsSmoke.js\`, \`motionSmoke.js\`, \`scaleBoundarySmoke.js\` and \`studioPreviewSmoke.js\`.

## Screenshot and motion captures

Set \`NOVA_TEST_SCREENSHOTS\` to an existing output directory.

- \`tests/mediaShots.js\` captures Media, artwork accent transitions and Lyrics.
- \`tests/studioWindowSmoke.js\` captures each real GTK preferences page.
- \`tests/motionFrames.js\` records expand, switch, collapse and reversal frames.
- \`tests/designShots.js\` captures the redesigned modules.
- \`tests/batterySmoke.js\` captures battery states and plug-in animation frames.

Some capture scripts accept \`NOVA_TEST_MODULES\` to restrict the selected modules. Check each test's source for the exact environment options.

## Font tests

The live font tests inspect the font resolved by Pango, not merely the preference value. Install the bundled fonts into the isolated test profile before launching the Shell/GTK processes. Persistence checks need two Shell processes sharing the same isolated settings profile.

## Interpreting results

A passing headless test confirms the tested code path in the isolated software-rendered compositor. It does not prove physical-GPU frame pacing, every hardware sensor, every native notification action, screen-reader behavior, monitor hotplug or all desktop environments. Those still need real-machine verification.

See [Compatibility](COMPATIBILITY.md) for the recorded test evidence and known unverified paths.
