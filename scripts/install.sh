#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd -- "$(dirname -- "\${BASH_SOURCE[0]}")/.." && pwd)"
UUID="nova-island@fromapurbo"
SCHEMA_ID="org.gnome.shell.extensions.nova-island"

for command_name in gnome-extensions glib-compile-schemas zip unzip install; do
  if ! command -v "$command_name" >/dev/null 2>&1; then
    printf 'Missing required command: %s\n' "$command_name" >&2
    exit 1
  fi
done

if [[ ! -f "$ROOT/metadata.json" || ! -f "$ROOT/schemas/$SCHEMA_ID.gschema.xml" ]]; then
  printf 'Run this script from a complete NOVA Island source checkout.\n' >&2
  exit 1
fi

cd "$ROOT"

tmp_dir="$(mktemp -d "\${TMPDIR:-/tmp}/nova-island-install.XXXXXX")"
trap 'rm -rf "$tmp_dir"' EXIT

schema_stage="$tmp_dir/schema-entry/schemas"
mkdir -p "$schema_stage"

printf 'Compiling the current GSettings schema...\n'
glib-compile-schemas --strict --targetdir="$schema_stage" "$ROOT/schemas"

printf 'Building the GNOME extension bundle...\n'
gnome-extensions pack --force \
  --extra-source=src \
  --extra-source=applications \
  --extra-source=LICENSE \
  --extra-source=fonts \
  --extra-source=tools \
  --extra-source=INSTALL.txt \
  --out-dir="$tmp_dir" \
  .

bundle="$tmp_dir/$UUID.shell-extension.zip"
if [[ ! -f "$bundle" ]]; then
  printf 'GNOME pack did not produce the expected bundle: %s\n' "$bundle" >&2
  exit 1
fi

# Some pack-tool versions omit the compiled schema. Add the freshly compiled
# file only when it is not already present, avoiding duplicate ZIP entries.
entries="$(unzip -Z1 "$bundle")"
if ! printf '%s\n' "$entries" | grep -Fxq 'schemas/gschemas.compiled'; then
  (
    cd "$tmp_dir/schema-entry"
    zip -q "$bundle" schemas/gschemas.compiled
  )
fi

printf 'Checking bundle integrity...\n'
unzip -tq "$bundle"
entries="$(unzip -Z1 "$bundle")"
if ! printf '%s\n' "$entries" | grep -Fxq 'schemas/gschemas.compiled'; then
  printf 'The bundle is missing schemas/gschemas.compiled.\n' >&2
  exit 1
fi

printf 'Installing %s...\n' "$UUID"
gnome-extensions install --force "$bundle"

data_home="\${XDG_DATA_HOME:-$HOME/.local/share}"
launcher="$ROOT/applications/nova-island-settings.desktop"
if [[ -f "$launcher" ]]; then
  install -Dm644 "$launcher" "$data_home/applications/nova-island-settings.desktop"
fi

version="$(sed -n 's/^[[:space:]]*"version-name":[[:space:]]*"\([^"]*\)".*/\1/p' "$ROOT/metadata.json" | head -n 1)"
printf '\nNOVA Island %s is installed.\n' "\${version:-from source}"
printf 'On Wayland, log out and back in to load updated extension code.\n'
printf 'Then run:\n'
printf '  gnome-extensions enable %s\n' "$UUID"
printf '  gnome-extensions prefs %s\n' "$UUID"
