# NOVA Island 0.6.0 release validation

Version-name 0.6.0, extension version 14, GNOME Shell 51. Canonical branch claude/meniscus-nova-island-5a6bbd. Primary checkout branch main. Changes are uncommitted.

## Changes

Artwork is painted inside the shared Meniscus silhouette using a small cached Cairo image and a vertical alpha mask. Player and lyrics use the continuous surface. One 480 ms timeline blends artwork, edge reflection, play button, progress, artist accent, visualizers and lyrics badge. Interrupted transitions start from the current blend and reduced motion settles immediately. Missing and monochrome artwork retain the theme accent fallback.

NOVA's preview and drawing layer are mounted below the native MessageTray and above the panel. Notification tests verify ordering and native banner picking after appearance completes.

Invalid transformed panel coordinates during relayout could poison the saved expansion anchor and leave emoji cells overlapping. The controller now retains its last finite anchor and rejects invalid preview bounds. The existing emoji grid is retained. System Monitor recovery tests wait for allocation before comparing the same complete geometry. Responsive reflow explicitly invalidates the grid layout.

Clock tests need the bundled fonts installed in the isolated test profile. Baseline live updates and persistence passed once those fonts were available. Studio preview applies explicit Pango family attributes. Font tests retain their actual rendered-family assertions. Motion tests observe presented frames and peak indicator stretch to avoid missing an animation between timer callbacks. Monitor layout assertions follow the approved full-width processor row.

## Validation

GNOME Shell 51.1 in isolated headless Wayland sessions with software rendering. Passed JavaScript syntax and relative import path checks for 84 files, strict schema validation, Studio/preset unit tests, media unit tests, productivity unit tests, desktop tools unit tests, design tokens and Meniscus geometry.

Release-build Shell suites passed smoke, enhancements, motion, media, notifications, desktop tools, responsive monitor, Studio preview, Studio full-window capture, compact scrolling and productivity. Clock application tests passed all ten rendered families, live changes, default restoration and re-enable. Persistence passed two fresh Shell processes sharing an isolated profile. Boundary tests passed 1x, 1.25x and 2x at 2560x1440. Media compact, expanded, accent transitions and lyrics were captured and visually inspected.

Baseline reproduced emoji overlap with invalid allocations, missing-font live-update/persistence failures, and intermittent recovery geometry assertions. Baseline recovery failures occurred before allocation settled. Final suites retain geometry and rendered-family checks. Earlier motion and banner probes also failed when sampled before or after their intended presented frames and were corrected to observe their actual states.

## Limits

No physical GPU or active desktop testing occurred. The notification test checks native banner picking and existing notification lifecycle behavior. It does not automate every native action button. Rapid artwork interruption is handled in the timeline implementation, with visual transition captures and media unit coverage. Exhaustive remote-player and physical multi-monitor testing remains outside this headless validation.

Existing user settings, schema identity, extension UUID and bundled fonts remain compatible. No new schema migration is required. Original 0.6 redesign paths are present in Meniscus and were integrated without merging the original worktree.

## Install

From ~/Projects/Nova-Island run the following command.

```sh
gnome-extensions install --force ./dist/nova-island@fromapurbo-0.6.0.shell-extension.zip
```

Log out and log back in, then run the following commands.

```sh
gnome-extensions enable nova-island@fromapurbo
gnome-extensions prefs nova-island@fromapurbo
```

First-time clock font installation uses Preferences Install fonts followed by logout/login.

## Changed files

- `docs/meniscus/banner-overlap-current.png`
- `docs/meniscus/banner-overlap-proposed-restack.png`
- `docs/meniscus/boundary/boundary-1_25x-compact.png`
- `docs/meniscus/boundary/boundary-1_25x-expanded.png`
- `docs/meniscus/boundary/boundary-1x-compact.png`
- `docs/meniscus/boundary/boundary-1x-expanded.png`
- `docs/meniscus/boundary/boundary-2x-compact.png`
- `docs/meniscus/boundary/boundary-2x-expanded.png`
- `docs/meniscus/compare-clipboard.png`
- `docs/meniscus/compare-clock.png`
- `docs/meniscus/compare-emoji.png`
- `docs/meniscus/compare-lyrics.png`
- `docs/meniscus/compare-media-compact.png`
- `docs/meniscus/compare-media-expanded.png`
- `docs/meniscus/compare-notifications.png`
- `docs/meniscus/compare-productivity.png`
- `docs/meniscus/compare-quick-settings.png`
- `docs/meniscus/compare-screenshot.png`
- `docs/meniscus/compare-system-monitor.png`
- `docs/meniscus/frames-artwork-accent-after.png`
- `docs/meniscus/frames-artwork-accent-before.png`
- `docs/meniscus/frames-collapse.png`
- `docs/meniscus/frames-expand.png`
- `docs/meniscus/frames-reversal.png`
- `docs/meniscus/frames-switch.png`
- `docs/meniscus/meniscus-000.png`
- `docs/meniscus/meniscus-070.png`
- `docs/meniscus/meniscus-175.png`
- `docs/meniscus/meniscus-280.png`
- `docs/meniscus/studio-compact.png`
- `docs/meniscus/studio-expanded.png`
- `docs/meniscus/studio-motion-90.png`
- `docs/meniscus/studio-stale-theme.png`
- `docs/meniscus/studio/compare-studio-about.png`
- `docs/meniscus/studio/compare-studio-alerts.png`
- `docs/meniscus/studio/compare-studio-appearance.png`
- `docs/meniscus/studio/compare-studio-layout.png`
- `docs/meniscus/studio/compare-studio-media.png`
- `docs/meniscus/studio/compare-studio-modules.png`
- `docs/meniscus/studio/compare-studio-motion.png`
- `docs/meniscus/studio/compare-studio-presets.png`
- `docs/meniscus/studio/compare-studio-productivity.png`
- `docs/meniscus/studio/compare-studio-tools.png`
- `src/shared/meniscus.js`
- `src/shared/tokens.js`
- `src/shell/mediaGlass.js`
- `src/shell/meniscusLayer.js`
- `tests/designTokens.js`
- `tests/mediaShots.js`
- `tests/meniscus.js`
- `tests/motionFrames.js`
- `tests/motionSmoke.js`
- `tests/scaleBoundarySmoke.js`
- `tests/studioPreviewDriver.js`
- `tests/studioPreviewSmoke.js`
- `tests/studioWindowDriver.js`
- `tests/studioWindowSmoke.js`
- `INSTALL.txt`
- `README.md`
- `docs/ARCHITECTURE.md`
- `metadata.json`
- `prefs.js`
- `schemas/org.gnome.shell.extensions.nova-island.gschema.xml`
- `src/prefs/mediaControls.js`
- `src/prefs/preview.js`
- `src/shared/studio.js`
- `src/shell/animationEngine.js`
- `src/shell/islandController.js`
- `src/shell/settingsManager.js`
- `src/shell/themeManager.js`
- `src/shell/ui/kit.js`
- `src/shell/widgets/clipboard.js`
- `src/shell/widgets/clock.js`
- `src/shell/widgets/media.js`
- `src/shell/widgets/notifications.js`
- `src/shell/widgets/productivity.js`
- `src/shell/widgets/quickSettings.js`
- `src/shell/widgets/screenshot.js`
- `src/shell/widgets/systemMonitor.js`
- `stylesheet.css`
- `tests/clockFontPreferencesDriver.js`
- `tests/clockFontsPrefs.js`
- `tests/desktopToolsSmoke.js`
- `tests/enhancementsSmoke.js`
- `tests/mediaSmoke.js`
- `tests/notificationsSmoke.js`
- `tests/smoke.js`
