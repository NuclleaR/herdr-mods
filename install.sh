#!/usr/bin/env bash
# Bootstrap: puts the hm CLI into ~/.local/bin, then adds the mods named, if any.
#   curl -fsSL https://github.com/NuclleaR/herdr-mods/releases/latest/download/install.sh | bash
#   curl -fsSL …/install.sh | bash -s -- quick-open preview
set -euo pipefail

RELEASES="${HM_RELEASES:-https://github.com/NuclleaR/herdr-mods/releases}"
BIN_DIR="${HM_BIN_DIR:-$HOME/.local/bin}"

main() {
    local tool tmp
    for tool in curl jq tar herdr-app; do
        command -v "$tool" >/dev/null || { echo "✗ hm needs $tool" >&2; exit 1; }
    done

    tmp="$(mktemp)"
    curl -fsSL "$RELEASES/latest/download/hm" -o "$tmp"
    mkdir -p "$BIN_DIR"
    install -m 755 "$tmp" "$BIN_DIR/hm"
    rm -f "$tmp"
    echo "✓ hm installed in $BIN_DIR"
    case ":$PATH:" in
        *":$BIN_DIR:"*) ;;
        *) echo "! $BIN_DIR is not on PATH, add it to your shell's config" >&2 ;;
    esac

    if [[ $# -gt 0 ]]; then
        "$BIN_DIR/hm" add "$@"
    else
        "$BIN_DIR/hm" list
        echo "Next: hm add <mod>…"
    fi
}

# Piped into bash there is no script path: BASH_SOURCE[0] is empty
if [[ -z "${BASH_SOURCE[0]:-}" || "${BASH_SOURCE[0]}" == "$0" ]]; then
    main "$@"
fi
