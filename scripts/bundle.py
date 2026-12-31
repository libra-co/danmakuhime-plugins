"""Build the standalone public developer toolkit from the public repository."""
import argparse
from html.parser import HTMLParser
from urllib.parse import urlsplit
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import json
import os
import re
import subprocess
import tempfile
from zipfile import ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parent.parent
TARGET = ROOT / "DanmakuHime-Plugins.zip"
SITE = """README.md CONTRIBUTING.md LICENSE index.html app.mjs mark.svg style.css
    authors.html authors.mjs authors.css guide.mjs discover.mjs play.mjs ui.mjs debug.html debug.css debug.mjs desktop.mjs scripts/bundle.py""".split()
SDK = """README.md LICENSE COMPATIBILITY.md WORKFLOWS.md DEBUGGING.md PUBLISHING.md v2.md v3.md
    index.d.ts manifest.schema.json pack.mjs selector-file.mjs replay.mjs versions.mjs contract.mjs
    author.test.mjs lab.test.mjs author.mjs author-github.mjs submission.mjs publication.mjs
    lab.mjs market.mjs catalog.mjs scenario.mjs scenario.d.mts test.mjs wasm.mjs worker.mjs debug.mjs gateway-example.mjs
    budget.mjs meter/Cargo.toml meter/Cargo.lock meter/src/main.rs
    capabilities.json diagnose.mjs host-versions.json workflows.test.mjs starter/ideas.json starter/relay.json starter.mjs flow.json flow.mjs flow-view.mjs flow-view.d.mts flow-view.css display.d.mts display.mjs STUDIO.md studio.mjs studio.test.mjs discovery.mjs discovery.d.mts
    starter/clipdesk.json starter/watchdesk.json starter/loyalty.json starter/earpiece.json starter/stageclock.json starter/producer.json
    checkpoints.json starter/rundown-migration-failure.json starter/rundown.json starter/rundown-replay.json starter/rundown-state.json
    starter/README.md starter/avcheck.json starter/replay.json examples/replay.json
    examples/questions.wat examples/support.wat v3/replay.json""".split()
LEGACY = "aurora avatar beacon checkin director draw focus goal party questions rally support".split()
SAMPLES = "signals votegrid interpreter copilot backers".split()


def content(relative):
    path = ROOT / relative
    if path != path.resolve() or not path.is_file() or ROOT not in path.parents:
        raise ValueError(f"Missing file or symbolic link: {relative}")
    return path.read_bytes()


def includes():
    yield from SITE
    for key in SDK:
        yield f"sdk/{key}"
    for example in LEGACY:
        yield f"sdk/examples/{example}.json"
        yield f"sdk/examples/{example}.dhplugin"
    for example in SAMPLES:
        yield f"sdk/v3/{example}.json"
    yield "market/catalog.json"
    yield "market/registry.json"
    registry = json.loads(content("market/registry.json"))
    for row in registry["items"]:
        file = row["file"]
        if not re.fullmatch(r"packages/[a-z0-9.-]+\.dhplugin", file):
            raise ValueError(f"Invalid package name: {file}")
        yield f"market/{file}"
        plugin_id = json.loads(content("market/" + file))["id"]
        if not re.fullmatch(r"[a-z0-9.-]+", plugin_id):
            raise ValueError("Invalid plugin ID")
        replay = f"market/replays/{plugin_id}.json"
        if (ROOT / replay).exists():
            yield replay


class Page(HTMLParser):
    def __init__(self, allowed):
        super().__init__()
        self.allowed = allowed
        self.ids = set()
        self.links = set()

    def handle_starttag(self, tag, attrs):
        params = dict(attrs)
        key = params.get("id")
        if key:
            if key in self.ids:
                raise ValueError(f"Duplicate element id {key}")
            self.ids.add(key)
        for field in ("href", "src"):
            ref = params.get(field)
            if not ref:
                continue
            link = urlsplit(ref)
            if link.scheme or link.netloc:
                continue
            path = link.path.removeprefix("./")
            if path and path not in self.allowed:
                raise ValueError(f"Missing site asset {ref}")
            if not link.path and link.fragment and "/" not in link.fragment:
                self.links.add(link.fragment)


def check_site(files):
    allowed = set(files) | {TARGET.name}
    for name in files:
        if name.endswith(".html"):
            page = Page(allowed)
            page.feed(content(name).decode("utf8"))
            page.close()
            missing = page.links - page.ids
            if missing:
                raise ValueError(f"{name} missing anchors {missing}")
        if name.endswith(".mjs"):
            path = ROOT / name
            subprocess.run(["node", "--check", str(path)], check=True)
            for ref in re.findall(r"""(?:from\s+|import\s*\(?\s*)["'](\.[^"']+\.mjs)["']""", content(name).decode("utf8")):
                dependency = (path.parent / ref).resolve().relative_to(ROOT)
                if dependency.as_posix() not in allowed:
                    raise ValueError(f"{name} missing module {ref}")


def build():
    # No automatic directory traversal. Credentials, workspaces and submissions
    # are not part of a release. Uncompressed entries keep bytes reproducible.
    out = BytesIO()
    files = sorted(includes())
    check_site(files)
    if len(set(files)) != len(files):
        raise ValueError("Duplicate toolkit entry")
    with ZipFile(out, "w") as result:
        for name in files:
            payload = content(name)
            if re.search(rb"-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----", payload):
                raise ValueError("Check for private material: " + name)
            item = ZipInfo("DanmakuHime-Plugins/" + name, date_time=(2026, 1, 1, 0, 0, 0))
            item.create_system = 3
            item.external_attr = 0o100644 << 16
            result.writestr(item, payload)
    return out.getvalue(), len(files)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--check", nargs="?", const=TARGET, type=Path, metavar="ZIP",
        help="Compare against the repo ZIP or specify a downloaded archive",
    )
    args = parser.parse_args()
    subprocess.run(["node", "sdk/market.mjs", "verify", "market/catalog.json"], cwd=ROOT, check=True)
    subprocess.run(["node", "--test", "sdk/test.mjs"], cwd=ROOT, check=True)
    data, count = build()
    if args.check is not None:
        target = args.check
        if target == TARGET and not target.exists() and ROOT.name == TARGET.stem:
            target = ROOT.parent / TARGET.name
        if target.is_symlink() or not target.is_file():
            raise SystemExit("Archive not found. Supply --check PATH/TO/DanmakuHime-Plugins.zip")
        if data != target.read_bytes():
            raise SystemExit("Toolkit differs from its source. Rebuild or re-download the ZIP.")
    else:
        target = TARGET
        with tempfile.NamedTemporaryFile(dir=ROOT, delete=False) as f:
            f.write(data)
        os.replace(f.name, TARGET)
    print(f"{count} files • {sha256(data).hexdigest()}  {target.name}")


if __name__ == "__main__":
    main()
