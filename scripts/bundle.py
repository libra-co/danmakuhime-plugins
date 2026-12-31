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

# The source repository stores TypeScript. The ZIP is self-contained and
# reuses this exact verifier, without requiring npm or a network connection.
HERE = Path(__file__).resolve().parent.parent
ROOT = HERE / "dist" if (HERE / "src/sdk/index.ts").is_file() else HERE
TARGET = ROOT / "DanmakuHime-Plugins.zip"
TARBALL = "danmakuhime-sdk-v1.tgz"
SITE = """README.md CONTRIBUTING.md LICENSE index.html mark.svg style.css
    market.css developer.css authors.html authors.css debug.html debug.css scripts/bundle.py""".split()
WEB = "app authors guide discover play ui debug desktop panels sdk".split()
PUBLIC = """catalog contract debug diagnose lab replay scenario values
    version versions wasm worker""".split()
TOOLS = """author author-github budget discovery display flow flow-view
    gateway-example market pack project publication selector-file source starter
    studio submission""".split()
TESTS = "test author.test lab.test studio.test workflows.test v1.test".split()
SDK = """README.md LICENSE COMPATIBILITY.md WORKFLOWS.md DEBUGGING.md
    PUBLISHING.md API.md RULES.md TYPESCRIPT.md STUDIO.md package.json
    manifest.schema.json capabilities.json host-versions.json
    meter/Cargo.toml meter/Cargo.lock meter/src/main.rs
    flow.json flow-view.css checkpoints.json
    starter/ideas.json starter/relay.json starter/clipdesk.json
    starter/watchdesk.json starter/loyalty.json starter/earpiece.json
    starter/stageclock.json starter/producer.json starter/README.md
    starter/avcheck.json starter/replay.json starter/rundown.json
    starter/rundown-migration-failure.json starter/rundown-replay.json
    starter/rundown-state.json examples/replay.json
    examples/marker.ts examples/marker.js examples/questions.wat examples/support.wat recipes/replay.json""".split()
LEGACY = "aurora avatar beacon checkin director draw focus goal party questions rally support".split()
SAMPLES = "signals votegrid interpreter copilot backers".split()


def content(relative, root=ROOT):
    path = root / relative
    if path != path.resolve() or not path.is_file() or root not in path.parents:
        raise ValueError(f"Missing file or symbolic link: {relative}")
    return path.read_bytes()


def public_modules():
    for name in PUBLIC:
        yield f"sdk/{name}.mjs"
        yield f"sdk/{name}.d.mts"
    for name in ("index", "result", "types"):
        yield f"sdk/{name}.js"
        yield f"sdk/{name}.d.ts"


def registry_package(file):
    if not re.fullmatch(r"packages/[a-z0-9.-]+\.dhplugin", file):
        raise ValueError(f"Invalid package name: {file}")
    return f"market/{file}"


def registry_replay(package, root):
    plugin_id = json.loads(content(package, root))["id"]
    if not re.fullmatch(r"[a-z0-9.-]+", plugin_id):
        raise ValueError("Invalid plugin ID")
    return f"market/replays/{plugin_id}.json"


def includes(root=ROOT):
    if root == ROOT:
        yield TARBALL
        yield "SHA256SUMS.txt"
    yield from SITE
    yield from public_modules()
    for name in WEB:
        yield f"web/{name}.js"
    for name in TOOLS + TESTS:
        yield f"sdk/{name}.mjs"
    for name in TOOLS:
        yield f"sdk/{name}.d.mts"
    for key in SDK:
        yield f"sdk/{key}"
    for example in LEGACY:
        yield f"sdk/examples/{example}.json"
        yield f"sdk/examples/{example}.dhplugin"
    for example in SAMPLES:
        yield f"sdk/recipes/{example}.json"
    yield "market/catalog.json"
    yield "market/registry.json"
    registry = json.loads(content("market/registry.json", root))
    for row in registry["items"]:
        package = registry_package(row["file"])
        yield package
        replay = registry_replay(package, root)
        if (root / replay).exists():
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
    allowed = set(files) | {TARGET.name, TARBALL, "SHA256SUMS.txt"}
    for name in files:
        if name.endswith(".html"):
            page = Page(allowed)
            page.feed(content(name).decode("utf8"))
            page.close()
            missing = page.links - page.ids
            if missing:
                raise ValueError(f"{name} missing anchors {missing}")
        if name.endswith((".mjs", ".js", ".d.mts", ".d.ts")):
            path = ROOT / name
            data = content(name)
            if name.endswith((".mjs", ".js")):
                subprocess.run(
                    ["node", "--input-type=module", "--check"],
                    input=data, check=True,
                )
            pattern = r"""(?m)(?:^(?:import|export)\s+(?:[^;"\x27]*?from\s+)?|import\s*\(\s*|new URL\(\s*)["'](\.[^"']+\.m?js)["']"""
            for ref in re.findall(pattern, data.decode("utf8")):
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
    if not (ROOT / "sdk/pack.mjs").is_file():
        raise SystemExit("Build the TypeScript sources first with npm run build.")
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
