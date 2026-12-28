#!/usr/bin/env bash
set -euo pipefail

v="${1:-}"
if [[ ! "$v" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]; then
  echo "Usage: $0 <semver> (e.g. 1.15.2)" >&2
  exit 1
fi

tmpdir="$(mktemp -d)"
cleanup() {
  rm -rf "$tmpdir"
}
trap cleanup EXIT

meta_file="$tmpdir/meta.json"
tarball_file="$tmpdir/pkg.tgz"

curl -fsSL "https://registry.npmjs.org/@foxreis%2ftizentube/$v" -o "$meta_file"

python3 - "$meta_file" "$tarball_file" "$tmpdir" "$v" <<'PY'
import base64
import hashlib
import json
import pathlib
import sys
import tarfile
import urllib.request

meta_path, tarball_path, tmpdir, version = sys.argv[1:5]
meta = json.loads(pathlib.Path(meta_path).read_text(encoding="utf-8"))

dist = meta.get("dist") or {}
tarball_url = dist.get("tarball", "")
integrity = dist.get("integrity", "")

if not tarball_url.startswith("https://registry.npmjs.org/"):
    raise SystemExit(f"Refusing untrusted tarball URL: {tarball_url}")
if not integrity.startswith("sha512-"):
    raise SystemExit("Missing sha512 dist.integrity in npm registry metadata")

expected_b64 = integrity[len("sha512-"):]
with urllib.request.urlopen(tarball_url, timeout=30) as resp:
    data = resp.read()

actual_b64 = base64.b64encode(hashlib.sha512(data).digest()).decode("ascii")
if actual_b64 != expected_b64:
    raise SystemExit(f"SHA-512 integrity mismatch! expected={expected_b64} actual={actual_b64}")

pathlib.Path(tarball_path).write_bytes(data)

with tarfile.open(tarball_path, "r:gz") as tf:
    member = tf.getmember("package/dist/userScript.js")
    extracted = tf.extractfile(member)
    if extracted is None:
        raise SystemExit("package/dist/userScript.js not found in verified tarball")
    script_text = extracted.read().decode("utf-8")

sha256_hex = hashlib.sha256(script_text.encode("utf-8")).hexdigest()
out = (
    f"// Verified via npm registry SHA-512 SRI ({integrity})\n"
    f"// Version: {version} | SHA-256: {sha256_hex}\n"
    f"export const TIZENTUBE_SCRIPT_SHA256 = '{sha256_hex}';\n"
    f"export const TIZENTUBE_SCRIPT: string = {json.dumps(script_text)};\n"
)
pathlib.Path("vega-app/src/tizenTubeScript.ts").write_text(out, encoding="utf-8")
pathlib.Path("vega-app/tizentube.version").write_text(f"{version}\n", encoding="utf-8")
print(f"Verified & updated TizenTube {version} (sha256={sha256_hex})")
PY
