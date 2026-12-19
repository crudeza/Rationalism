#!/usr/bin/env python3
"""RESONANCE 3D asset size gate (3D lines only; audio is a fixed, non-negotiable background).

Counts the committed `resonance/` subtree and enforces the caps in resonance/ASSET_BUDGET.md:
  profiles/hd   <= 20.0 MB
  profiles/lite <=  8.0 MB
  sky textures  <=  0.8 MB   (profiles/hd/sky + profiles/lite/sky, counted inside profiles/*)
  3D total      <= 28.8 MB   (profiles/hd + profiles/lite)
  resonance/    <= 50.0 MB   (whole committed subtree, docs and code included)

1 MB = 1,000,000 bytes (decimal, stricter than MiB). Stdlib only, Python 3.8+.
Usage:  python resonance/scripts/size_gate.py [--json]
Exit code 0 = all caps hold, 1 = at least one cap is exceeded.
"""
import json
import os
import sys

MB = 1000000.0
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # .../resonance

CAPS = {
    "hd": 20.0 * MB,
    "lite": 8.0 * MB,
    "sky": 0.8 * MB,
    "total_3d": 28.8 * MB,
    "resonance": 50.0 * MB,
}
# Fixed background: audio bytes are never a 3D lever and never part of the 3D caps.
FIXED_DIRS = ("audio/",)
SKY_DIRS = ("profiles/hd/sky/", "profiles/lite/sky/")
THREE_D = ("profiles/hd/", "profiles/lite/")


def walk(root):
    out = []
    for base, _dirs, files in os.walk(root):
        for name in files:
            path = os.path.join(base, name)
            rel = os.path.relpath(path, root).replace("\\", "/")
            out.append((rel, os.path.getsize(path)))
    return out


def measure(root):
    files = walk(root)
    m = {"hd": 0, "lite": 0, "sky": 0, "total_3d": 0, "audio": 0, "other": 0, "resonance": 0, "files": len(files)}
    biggest = []
    for rel, size in files:
        m["resonance"] += size
        if rel.startswith(FIXED_DIRS):
            m["audio"] += size
        elif rel.startswith("profiles/hd/"):
            m["hd"] += size
            m["total_3d"] += size
            biggest.append((size, rel))
        elif rel.startswith("profiles/lite/"):
            m["lite"] += size
            m["total_3d"] += size
            biggest.append((size, rel))
        else:
            m["other"] += size
        if rel.startswith(SKY_DIRS):
            m["sky"] += size
    m["biggest"] = [(s, r) for s, r in sorted(biggest, reverse=True)[:12]]
    return m


def check(m):
    fails = []
    for key in ("hd", "lite", "sky", "total_3d", "resonance"):
        if m[key] > CAPS[key]:
            fails.append("%s: %.2f MB > cap %.2f MB (over by %.2f MB)" % (key, m[key] / MB, CAPS[key] / MB, (m[key] - CAPS[key]) / MB))
    return fails


def main(argv):
    m = measure(ROOT)
    fails = check(m)
    if "--json" in argv:
        print(json.dumps({"bytes": {k: v for k, v in m.items() if k not in ("biggest",)}, "caps": CAPS, "ok": not fails, "fails": fails}, indent=1))
        return 0 if not fails else 1
    print("RESONANCE size gate  (%s)" % ROOT)
    print("  %-14s %10s %10s   %s" % ("line", "MB", "cap MB", "status"))
    rows = [
        ("profiles/hd", m["hd"], CAPS["hd"]),
        ("profiles/lite", m["lite"], CAPS["lite"]),
        ("sky (sub)", m["sky"], CAPS["sky"]),
        ("3D total", m["total_3d"], CAPS["total_3d"]),
        ("resonance/", m["resonance"], CAPS["resonance"]),
    ]
    for label, val, cap in rows:
        print("  %-14s %10.2f %10.2f   %s" % (label, val / MB, cap / MB, "ok" if val <= cap else "OVER by %.2f MB" % ((val - cap) / MB)))
    print("  fixed background (not a 3D lever): audio %.2f MB | code+docs+manifests %.2f MB" % (m["audio"] / MB, m["other"] / MB))
    print("  headroom: hd %.2f MB | lite %.2f MB | 3D total %.2f MB | resonance/ %.2f MB" % (
        (CAPS["hd"] - m["hd"]) / MB, (CAPS["lite"] - m["lite"]) / MB, (CAPS["total_3d"] - m["total_3d"]) / MB, (CAPS["resonance"] - m["resonance"]) / MB))
    print("  biggest 3D files:")
    for s, r in m["biggest"]:
        print("    %8.1f KB  %s" % (s / 1024.0, r))
    if fails:
        print("FAIL:")
        for f in fails:
            print("  - " + f)
        print("Cut order when a phase overshoots: tower texture res -> ship normal/ORM res -> HDRI res -> bevel tris.")
    else:
        print("PASS")
    return 0 if not fails else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
