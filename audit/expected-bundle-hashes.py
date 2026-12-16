"""Compute exact expected hashes after Tauri's package-type marker patch.

Tauri bundler patches the first __TAURI_BUNDLE_TYPE_VAR_UNK marker in the
unsigned executable, bundles it, then restores the original executable.
Source: https://github.com/tauri-apps/tauri/blob/dev/crates/tauri-bundler/src/bundle.rs
No arbitrary byte masking or acceptance of unexpected differences.
"""
import hashlib
import json
import sys
from pathlib import Path

TOKEN = b"__TAURI_BUNDLE_TYPE_VAR_UNK"
REPLACEMENTS = {
    "nsis": b"__TAURI_BUNDLE_TYPE_VAR_NSS",
    "msi": b"__TAURI_BUNDLE_TYPE_VAR_MSI",
}

def expected_hashes(data: bytes):
    if not data.startswith(b"MZ"):
        raise ValueError("Expected Windows PE executable")
    pos = data.find(TOKEN)
    if pos < 0:
        raise ValueError("Missing original Tauri bundle type marker")
    def digest(b):
        return hashlib.sha256(b).hexdigest()
    result = {"raw": digest(data), "marker_offset": pos}
    for kind, marker in REPLACEMENTS.items():
        if len(marker) != len(TOKEN):
            raise ValueError("Unexpected marker size")
        result[kind] = digest(data[:pos] + marker + data[pos + len(TOKEN):])
    return result

if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: expected-bundle-hashes.py <raw-exe>")
    print(json.dumps(expected_hashes(Path(sys.argv[1]).read_bytes())))
