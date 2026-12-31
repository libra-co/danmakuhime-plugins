"""Stage compiled files, then assemble two downloads and a Pages artifact."""
from gzip import GzipFile
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import shutil
import subprocess
import tarfile

from bundle import (
    HERE, ROOT, SAMPLES, SITE, TARBALL, TARGET, build, content, includes,
    public_modules,
)


def copy(source: Path, dest: Path):
    if not source.is_file() or source != source.resolve() or HERE not in source.parents:
        raise ValueError(f"Missing source or symbolic link: {source}")
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, dest)


def source_for(name):
    if name == "sdk/examples/marker.ts":
        return HERE / "src" / name
    if name == "README.md":
        return HERE / "docs/TOOLKIT.md"
    if name.endswith((".mjs", ".js", ".d.mts", ".d.ts")):
        return HERE / ".build" / name
    if name in SITE and name.endswith((".html", ".css", ".svg")):
        return HERE / "web" / name
    return HERE / name


def stage():
    # dist is reserved for generated files. Do not follow a redirected path.
    if ROOT != HERE / "dist" or ROOT.is_symlink():
        raise ValueError("Expected a local dist directory")
    if ROOT.exists():
        shutil.rmtree(ROOT)
    for name in includes(HERE):
        copy(source_for(name), ROOT / name)
        if name.endswith(".html"):
            # A ZIP cannot contain itself. Its offline site links back to the
            # public download. The hosted site keeps relative download URLs.
            page = ROOT / name
            text = page.read_text(encoding="utf-8").replace(
                f'href="{TARGET.name}"',
                f'href="https://libra-co.github.io/danmakuhime-plugins/{TARGET.name}"',
            )
            page.write_text(text, encoding="utf-8")
    # Maintainer tools stay outside the public site and the downloadable ZIP.
    for key in ("review-submission", "review-submission.test", "sdk.test"):
        name = f"scripts/{key}.mjs"
        copy(source_for(name), ROOT / name)


def sdk_archive():
    names = [
        *public_modules(), "sdk/package.json", "sdk/LICENSE",
        "sdk/manifest.schema.json", "sdk/capabilities.json",
    ]
    # A plain local npm install, no registry publish or installation hooks.
    result = BytesIO()
    with GzipFile(fileobj=result, mode="wb", mtime=0) as gz:
        with tarfile.open(mode="w", fileobj=gz, format=tarfile.USTAR_FORMAT) as tar:
            for name in sorted(names):
                data = content(name)
                item = tarfile.TarInfo("package/" + name.removeprefix("sdk/"))
                item.size = len(data)
                item.mode = 0o644
                tar.addfile(item, BytesIO(data))
    return result.getvalue()


def publish():
    sdk = sdk_archive()
    (ROOT / TARBALL).write_bytes(sdk)
    (ROOT / "SHA256SUMS.txt").write_text(
        f"{sha256(sdk).hexdigest()}  {TARBALL}\n", encoding="ascii"
    )
    data, count = build()
    TARGET.write_bytes(data)
    pages = ROOT / "pages"
    for name in includes():
        if name.startswith(("scripts/", "sdk/meter/")) or name.endswith("test.mjs"):
            continue
        source = source_for(name) if name.endswith(".html") else ROOT / name
        copy(source, pages / name)

    # Old documentation links and saved recipe URLs remain usable by old kits.
    for old, current in (("v2", "RULES"), ("v3", "API")):
        copy(ROOT / f"sdk/{current}.md", pages / f"sdk/{old}.md")
    copy(ROOT / "sdk/recipes/replay.json", pages / "sdk/v3/replay.json")
    for name in SAMPLES:
        obj = json.loads(content(f"sdk/recipes/{name}.json"))
        if obj.pop("sdk") != 1:
            raise ValueError(f"Unexpected SDK in recipe {name}")
        obj["api"] = 3
        (pages / f"sdk/v3/{name}.json").write_text(
            json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )

    meta = json.loads(content("sdk/package.json"))
    (pages / "version.json").write_text(
        json.dumps({"sdkVersion": meta["version"]}) + "\n", encoding="utf-8"
    )
    downloads = {TARGET.name: data, TARBALL: sdk}
    checks = []
    for name, payload in downloads.items():
        (pages / name).write_bytes(payload)
        checks.append(f"{sha256(payload).hexdigest()}  {name}\n")
    (pages / "SHA256SUMS.txt").write_text("".join(checks), encoding="ascii")
    print(f"SDK {meta['version']} • {count} files • dist/pages")
    print("".join(checks), end="")


if __name__ == "__main__":
    stage()
    subprocess.run(
        ["node", "sdk/market.mjs", "verify", "market/catalog.json"],
        cwd=ROOT, check=True,
    )
    publish()
