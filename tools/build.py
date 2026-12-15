"""Build a router archive from tracked source. No device configuration is read."""
import argparse
import gzip
import hashlib
import io
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ("install.sh", "uninstall.sh", "remove-extension.sh", "head-hook.ut", "menu-hook.js", "capture.uc")


def binary(module, arch, target):
    env = dict(os.environ, CGO_ENABLED="0", GOOS="linux", GOARCH=arch,
               GOTOOLCHAIN="local", GOPROXY="off", GOWORK="off")
    subprocess.run(["go", "build", "-trimpath", "-buildvcs=false",
                    "-ldflags=-s -w -buildid=", "-o", str(target), "."],
                   cwd=ROOT / module, env=env, check=True)


def release(arch):
    output = ROOT / "dist"
    output.mkdir(exist_ok=True)
    name = f"MashiroWrt-linux-{arch}.tar.gz"
    with tempfile.TemporaryDirectory(dir=output) as tmp:
        helper = Path(tmp) / "mashiro-measure"
        binary("measure", arch, helper)
        members = {n: (ROOT / n).read_bytes() for n in SCRIPTS}
        for path in sorted((ROOT / "root").rglob("*")):
            if path.is_symlink() or path.name.startswith("."):
                raise ValueError(f"Unexpected file: {path.name}")
            if path.is_file():
                members[path.relative_to(ROOT).as_posix()] = path.read_bytes()
        members["root/usr/libexec/mashiro-measure"] = helper.read_bytes()
        members["ARCH"] = (arch+"\n").encode()
        members["LICENSE"] = (ROOT / "LICENSE").read_bytes()
        archive = Path(tmp) / name
        with archive.open("wb") as stream, gzip.GzipFile(filename="", mode="wb", fileobj=stream, mtime=0) as gz:
            with tarfile.open(fileobj=gz, mode="w") as out:
                for path, data in sorted(members.items()):
                    info = tarfile.TarInfo(path)
                    executable = path.endswith(".sh") or path.startswith(("root/usr/libexec/", "root/etc/init.d/"))
                    info.mode = 0o755 if executable else 0o644
                    info.size = len(data)
                    out.addfile(info, io.BytesIO(data))
        with tarfile.open(archive) as check:
            for path, data in members.items():
                if check.extractfile(path).read() != data:
                    raise ValueError(path)
        archive.replace(output / name)
    return f"{hashlib.sha256((output / name).read_bytes()).hexdigest()}  {name}"


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("arch", choices=["arm64", "amd64", "all"], default="all", nargs="?")
    target = parser.parse_args().arch
    hashes = [release(a) for a in (["arm64", "amd64"] if target == "all" else [target])]
    (ROOT / "dist/SHA256SUMS").write_text("\n".join(hashes)+"\n", encoding="ascii", newline="\n")
    print(*hashes, sep="\n")
