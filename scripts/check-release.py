"""Smoke-test the same downloads and public URLs that a plugin author uses."""
from hashlib import sha256
from pathlib import Path
import json
import re
import subprocess
import tarfile
from tempfile import TemporaryDirectory
from urllib.parse import unquote, urlsplit
from zipfile import ZipFile

from bundle import HERE, ROOT, SAMPLES, TARBALL, TARGET, content, includes, public_modules

PAGES = ROOT / "pages"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def check_docs(root, paths):
    for doc in paths:
        for ref in re.findall(r"\]\(([^)]+)\)", doc.read_text(encoding="utf-8")):
            link = urlsplit(ref)
            if link.scheme or link.netloc:
                continue
            dest = (doc.parent / unquote(link.path)).resolve() if link.path else doc
            require(dest.exists() and root in dest.parents, f"{doc.name}: missing {ref}")
            if link.fragment and dest.suffix == ".md":
                headings = re.findall(r"^#+ (.*)$", dest.read_text(encoding="utf-8"), re.M)
                slugs = {re.sub(r"[^\w -]", "", h.lower()).strip().replace(" ", "-")
                         for h in headings}
                require(unquote(link.fragment) in slugs, f"{doc.name}: missing {ref}")


def check_site():
    expected = {name for name in includes() if not name.startswith(("scripts/", "sdk/meter/"))
                and not name.endswith("test.mjs")}
    expected.update({"sdk/v2.md", "sdk/v3.md", "sdk/v3/replay.json", "version.json", TARGET.name})
    expected.update(f"sdk/v3/{name}.json" for name in SAMPLES)
    actual = set()
    for path in PAGES.rglob("*"):
        require(not path.is_symlink(), f"Unexpected symlink {path}")
        if path.is_file():
            actual.add(path.relative_to(PAGES).as_posix())
    require(expected == actual, f"Unreviewed Pages contents: {expected ^ actual}")
    for name in (TARGET.name, TARBALL):
        payload = content(name)
        require((PAGES / name).read_bytes() == payload, f"Wrong Pages download {name}")
        checks = (PAGES / "SHA256SUMS.txt").read_text().splitlines()
        require(f"{sha256(payload).hexdigest()}  {name}" in checks, f"Wrong checksum {name}")
    for name in ("market/catalog.json", "market/registry.json"):
        require((PAGES / name).read_bytes() == (HERE / name).read_bytes(), name)
    version = json.loads((PAGES / "version.json").read_bytes())["sdkVersion"]
    require(version == json.loads(content("sdk/capabilities.json"))["sdkVersion"], "SDK version")
    check_docs(HERE, [HERE / "README.md", HERE / "CONTRIBUTING.md", HERE / "docs/architecture.md"])
    check_docs(PAGES, (PAGES / "sdk").rglob("*.md"))


def check_tarball():
    names = {*public_modules(), "sdk/package.json", "sdk/LICENSE",
             "sdk/capabilities.json", "sdk/manifest.schema.json"}
    with tarfile.open(ROOT / TARBALL, "r:gz") as tgz:
        require(len(tgz.getmembers()) == len(names), "Unexpected package contents")
        for item in tgz:
            name = "sdk/" + item.name.removeprefix("package/")
            require(item.isfile() and item.name.startswith("package/") and name in names, name)
            require(tgz.extractfile(item).read() == content(name), f"Package mismatch {name}")
            names.remove(name)
    require(not names, f"Missing SDK modules: {names}")


def check_offline():
    with TemporaryDirectory(prefix="dh-offline-") as tmp, ZipFile(TARGET) as kit:
        folder = Path(tmp).resolve() / TARGET.stem
        allowed = {f"{TARGET.stem}/{name}" for name in includes()}
        require(len(kit.namelist()) == len(allowed) and set(kit.namelist()) == allowed,
                "Unexpected toolkit paths")
        for entry in kit.infolist():
            require(entry.external_attr >> 16 == 0o100644, entry.filename)
        kit.extractall(tmp)
        check_docs(folder, folder.rglob("*.md"))

        def cli(*args):
            return subprocess.check_output(
                ["node", "sdk/pack.mjs", *args], cwd=folder, text=True,
            )

        cli("init", "blank", "dev.example.first", "Studio", "project", "--ts")
        cli("build", "project/manifest.json", "first.dhplugin")
        report = json.loads(cli("doctor", "first.dhplugin", "--host", "0.5.4"))
        require(report["ok"] and report["sdkVersion"].startswith("1."), "doctor failed")
        result = json.loads(cli("replay", "first.dhplugin", "project/replay.json"))
        require(result["cards"][0]["value"] == 1, "Unexpected first run")
        require((folder / TARBALL).read_bytes() == content(TARBALL), "SDK not bundled")


if __name__ == "__main__":
    check_site()
    check_tarball()
    check_offline()
    print("Pages, documentation links, standalone SDK and clean ZIP installation passed.")
