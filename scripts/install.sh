#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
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

tmp_dir="$(mktemp -d "${TMPDIR:-/tmp}/nova-island-install.XXXXXX")"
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
  "$ROOT"

bundle="$tmp_dir/$UUID.shell-extension.zip"
if [[ ! -f "$bundle" ]]; then
  printf 'GNOME pack did not produce the expected bundle: %s\n' "$bundle" >&2
  exit 1
fi

# The GNOME pack command includes the XML schema; add the freshly compiled
# schema at the exact path expected by GNOME Shell.
(
  cd "$tmp_dir/schema-entry"
  zip -q "$bundle" schemas/gschemas.compiled
)

printf 'Checking bundle integrity...\n'
unzip -tq "$bundle"

printf 'Installing %s...\n' "$UUID"
gnome-extensions install --force "$bundle"

data_home="${XDG_DATA_HOME:-$HOME/.local/share}"
launcher="$ROOT/applications/nova-island-settings.desktop"
if [[ -f "$launcher" ]]; then
  install -Dm644 "$launcher" "$data_home/applications/nova-island-settings.desktop"
fi

version="$(sed -n 's/^[[:space:]]*"version-name":[[:space:]]*"\([^"]*\)".*/\1/p' "$ROOT/metadata.json" | head -n 1)"
printf '\nNOVA Island %s is installed.\n' "${version:-from source}"
printf 'On Wayland, log out and back in to load updated extension code.\n'
printf 'Then run:\n'
printf '  gnome-extensions enable %s\n' "$UUID"
printf '  gnome-extensions prefs %s\n' "$UUID"
