# NOVA Island 0.6.1 release validation

Version-name 0.6.1, extension version 15, GNOME Shell 51. Patch release on top of 0.6.0: a battery indicator replaces the compact clock's dot. The 0.6.0 bundles are unchanged.

## Battery experience

The compact clock becomes `[ring  level] …… [time]`. The ring sits at the leading end with its inset matching the pill's vertical margin, wider in Notch to clear the shoulder flare. The time sits at the trailing end.

- **Unplugged (discharging or unknown):** a pearl ring filled to the level, with the percentage.
- **Charging:** the ring and bolt take one colour that runs continuously from red (10%) through orange, amber and lime to green (90%). The arc has rounded ends and fills clockwise from 12 o'clock.
- **Plugged in at 100%:** a complete green ring, and the level reads **Charged**.
- **Pending charge** (plugged in, held by a charge limit): a dimmed ring and an outlined bolt, still labelled **Charging**.
- **No battery or no UPower:** the original dot and layout return.
- **Plug-in** (all timings scale with Animation speed):
  - 0–120 ms: a pulse leaves the ring, which pops with a spring overshoot. One cyan-green glint travels along the glass edge. The level and time fade and drift away.
  - 120–420 ms: the island widens with ease-in-out. **Charging · 1 h 20 min** (or **Charged** at 100%) slides in on the left once the growth slows. On the right, the level counts up in the battery colour.
  - Over 640 ms: the colour flows in from pearl while the arc draws clockwise. The bolt springs in and one light sweep follows.
  - After a 2.2 s hold, the island collapses over 240 ms back to the readings.
  - The time to full appears only when UPower reports a positive estimate under 24 h.
- **Unplug:** over 380 ms the colour drains to pearl, the bolt fades and the ring dips slightly, with no announcement.
- **Level changes:** ease over 420 ms and never replay the announcement.
- **Expanded or pinned island:** keeps its module, its pin and its size. Only the edge glint shows, and the expanded clock lists the battery.
- **Reduced motion** (GNOME's or NOVA's) **or Charging animation off:** states apply at once.

The Pill's glass is now drawn from its slot's live box at paint time. While the island resizes, the glass edge stays in step with the content instead of lagging a layout pass behind.

## Data

One `Gio.DBusProxy` follows UPower's DisplayDevice on the system bus through PropertiesChanged and name-owner changes. There is no polling and no subprocess, and nothing is sent anywhere. Startup, reconnection, resume through an unknown state, and level updates never count as a plug-in. Disable cancels the proxy and timelines and removes the timers.

## Settings

**Modules → Battery** adds four settings, all on by default: `battery-indicator`, `battery-percentage`, `battery-animation` and `battery-time-to-full`. These are additive keys, so no migration is needed.

## Results

GNOME Shell 51.1, isolated headless Wayland, software rendering.

- Unit: syntax checks, strict schema, Studio, media, enhancements, design tokens, Meniscus, productivity and desktop tools pass. `tests/battery.js` covers states, transitions, the colour scale, text and ring pixel geometry at 5–100%.
- Shell, `tests/batterySmoke.js` with a mock DisplayDevice: all 18 groups pass, including both shapes at 1×, 1.25× and 2× on 2560×1440 and disable/re-enable.
- Shell regression: smoke (16), motion, notifications, notch spacing, compact scroll, media, productivity, desktop tools, responsive monitor and scale boundary (1×, 1.25×, 2×) pass.
- `enhancementsSmoke` fails with "Roboto resolved to Noto Sans" on this build and on unmodified 0.6.0 HEAD. The bundled clock fonts are not installed in the test profile (see README).
- Real hardware: the provider reads this laptop's DisplayDevice as fully charged, 100%.

## Limitations

States were driven through the mock on the session bus. No physical charger was plugged in during testing. The capture tool samples compositor frames with Shell.Screenshot, so frame pacing in the recordings is approximate.
