"""Refresh the copy of the Fund Pitch site kept in this repository (fundpitch/web/).

The Fund Pitch site (https://gallon00920.github.io/fund-pitch/) lives in its own repository,
Gallon00920/fund-pitch, where its admins save new funds (data/funds.json) and its code changes.
The portal serves that site at /fund-pitch/, fetched live from the repository (see
fundpitch_files in panel/backend/server.py), so the portal and github.io always show the same
funds. This copy is only what the portal falls back on when GitHub cannot be reached, and what
the GitHub Pages build of the portal would read. Run this to bring it up to date:

    python fundpitch/sync.py

Only the files the investor page needs are copied: index.html and the css/, js/, assets/ and
data/ folders (the admin tools' scripts and the site's own server are left out).
"""
from __future__ import annotations

import json
import shutil
import sys
import urllib.request
from pathlib import Path

REPO = "Gallon00920/fund-pitch"
BRANCH = "main"
KEEP_DIRS = ("css/", "js/", "assets/", "data/")
OUT = Path(__file__).resolve().parent / "web"


def _open(url: str):
    try:
        import truststore  # type: ignore  (TLS-inspecting corporate proxies)

        truststore.inject_into_ssl()
    except Exception:
        pass
    req = urllib.request.Request(url, headers={"User-Agent": "research-portal-sync", "Accept": "application/vnd.github+json"})
    return urllib.request.urlopen(req, timeout=60)


def files() -> list[str]:
    with _open(f"https://api.github.com/repos/{REPO}/git/trees/{BRANCH}?recursive=1") as r:
        tree = json.load(r)
    return sorted(t["path"] for t in tree.get("tree", []) if t.get("type") == "blob"
                  and (t["path"] == "index.html" or t["path"].startswith(KEEP_DIRS)))


def main() -> int:
    paths = files()
    if "index.html" not in paths:
        print("index.html not found in the repository: nothing changed", file=sys.stderr)
        return 1
    tmp = OUT.with_name("web.new")
    shutil.rmtree(tmp, ignore_errors=True)
    for p in paths:
        with _open(f"https://raw.githubusercontent.com/{REPO}/{BRANCH}/{p}") as r:
            data = r.read()
        dest = tmp / p
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
    shutil.rmtree(OUT, ignore_errors=True)
    tmp.rename(OUT)
    print(f"{len(paths)} files copied from {REPO}@{BRANCH} to {OUT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
