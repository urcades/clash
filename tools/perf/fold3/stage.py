#!/usr/bin/env python3
"""Build a throwaway Clash workspace with a local patch to the locked Fold3.

Requires a fetched Cargo cache, Python 3.11+, GNU patch and symlink support.
This leaves Cargo's checkout and the game's manifests and lockfile untouched.
Use a fresh destination outside the checkout. Run Cargo from DEST/project.
"""

import argparse
import json
from pathlib import Path
import shutil
import subprocess
import tomllib

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
URL = "https://github.com/flowercomputers/bog"
REV = "81cc0704ad7f4d69d1255e05b4145428697577b7"
SOURCE = f"git+{URL}?rev={REV}#{REV}"
PATCHES = {
    "control": (),
    "sorted-edits": ("sorted-edits",),
    "single-run": ("single-run",),
    "count": ("count",),
    "skip-empty": ("skip-empty",),
    "skip-unused": ("skip-empty", "skip-unused"),
    "checkpoint-seek": ("checkpoint-seek",),
    "seek-audit": ("checkpoint-seek", "seek-audit"),
}


def local_lock(text):
    packages = tomllib.loads(text)["package"]
    replaced = sorted(p["name"] for p in packages if p.get("source") == SOURCE)
    if replaced != ["fold3", "fold3-derive"]:
        raise ValueError("Expected both Fold3 packages at the tested revision")
    return text.replace(f'source = "{SOURCE}"\n', "")


def stage(dest, variant):
    if dest.is_relative_to(ROOT):
        raise ValueError("Choose a new directory outside the Clash checkout")
    lock = local_lock((ROOT / "Cargo.lock").read_text())
    meta = json.loads(subprocess.check_output(
        ["cargo", "metadata", "--locked", "--offline", "--format-version", "1"], cwd=ROOT
    ))
    package, = (p for p in meta["packages"] if p["source"] == SOURCE and p["name"] == "fold3")
    src = Path(package["manifest_path"]).parent
    dest.mkdir(parents=True)
    engine = dest / "engine"
    project = dest / "project"
    shutil.copytree(src, engine, ignore=shutil.ignore_patterns(".git", "target", ".cargo-ok"))
    for name in PATCHES[variant]:
        subprocess.run(["patch", "--batch", "--fuzz=0", "-p1", "-i", str(HERE / f"{name}.patch")],
                       cwd=engine, check=True)
    project.mkdir()
    (project / "crates").symlink_to(ROOT / "crates", target_is_directory=True)
    if variant == "sorted-edits":
        # Only this scratch build calls the experimental Fold3 API.
        shutil.copytree(ROOT / "game", project / "game", ignore=shutil.ignore_patterns("target"))
        subprocess.run(["patch", "--batch", "--fuzz=0", "-p1", "-i", str(HERE / "sorted-tissue.patch")],
                       cwd=project, check=True)
    else:
        (project / "game").symlink_to(ROOT / "game", target_is_directory=True)
    patch = f'\n[patch."{URL}"]\nfold3 = {{ path = "../engine" }}\n'
    (project / "Cargo.toml").write_text((ROOT / "Cargo.toml").read_text() + patch)
    (project / "Cargo.lock").write_text(lock)
    subprocess.run(["cargo", "metadata", "--locked", "--offline", "--format-version", "1"],
                   cwd=project, check=True, stdout=subprocess.DEVNULL)
    print(project)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("variant", choices=PATCHES)
    parser.add_argument("dest", type=Path)
    args = parser.parse_args()
    stage(args.dest.resolve(), args.variant)
