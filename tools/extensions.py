"""Prepare source-matched LuCI / OpenClash patches on the operator's PC."""
import argparse
import hashlib
import io
from pathlib import Path
import re
import subprocess
import sys
import tarfile
import tempfile

from build import binary, ROOT
from feature_cache import patched

sys.path.insert(0, str(ROOT / "subguard"))
from native_patch import PATCHES

PROBES = "/usr/share/rpcd/ucode/luci"
HELPER = "/usr/libexec/mashiro-subguard"
ADAPTER = "/usr/lib/lua/luci/model/openclash_subguard.lua"


def render(kind, files, arch):
    changes = {}
    if kind == "features":
        changes[PROBES] = patched(files[PROBES].decode())
    else:
        for path, (_, transform) in PATCHES.items():
            try:
                changes[path] = transform(files[path].decode())
            except (ValueError, UnicodeError) as exc:
                raise SystemExit(f"Unsupported OpenClash source at {path}. No changes made.") from exc
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "guard"
            binary("subguard", arch, dest)
            changes[HELPER] = dest.read_bytes()
        changes[ADAPTER] = (ROOT / "subguard/native_quota.lua").read_bytes()
    return {path: value.encode() if isinstance(value, str) else value for path,value in changes.items()}


def make_package(kind, files, arch):
    changes = render(kind, files, arch)
    manifest = []
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf,mode="w:gz") as archive:
        def put(path, data):
            item = tarfile.TarInfo(path)
            item.size = len(data)
            archive.addfile(item, io.BytesIO(data))

        for index, (path, data) in enumerate(changes.items()):
            old = hashlib.sha256(files[path]).hexdigest() if path in files else "absent"
            digest = hashlib.sha256(data).hexdigest()
            mode = 755 if path.endswith(".sh") or path in (HELPER,"/etc/init.d/openclash") else 644
            manifest.append(f"{index} {mode} {old} {digest} {path}\n")
            put(str(index), data)
        put("manifest","".join(manifest).encode())
        put("apply.sh",(ROOT / "tools/apply-extension.sh").read_bytes())
    return buf.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kind",choices=["features","subscriptions"])
    parser.add_argument("host",help="SSH host or user@host")
    parser.add_argument("--apply",action="store_true",help="install after checking the source version")
    args=parser.parse_args()
    if not re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.@:-]*",args.host):
        parser.error("Use a hostname or an SSH config alias")

    def ssh(cmd, data=None):
        return subprocess.run(["ssh",args.host,cmd],input=data,stdout=subprocess.PIPE,check=True).stdout

    machine=ssh("uname -m").decode().strip()
    arch={"aarch64":"arm64","arm64":"arm64","x86_64":"amd64"}.get(machine)
    if not arch:
        raise SystemExit("Only arm64 and amd64 have been packaged")
    paths = [PROBES] if args.kind=="features" else list(PATCHES)
    bundle=ssh("tar -cf - -C / "+" ".join(p[1:] for p in paths))
    with tarfile.open(fileobj=io.BytesIO(bundle)) as archive:
        files={p:archive.extractfile(p[1:]).read() for p in paths}
    payload=make_package(args.kind, files, arch)
    print("Source matched:",len(files),"files on",machine)
    if not args.apply:
        print("Dry run complete. Add --apply to install.")
        return
    cmd="""set -eu
umask 077
d=$(mktemp -d /tmp/mashiro-extension.XXXXXX)
trap 'rm -rf "$d"' EXIT
cd "$d"
tar -xzf -
sh apply.sh """ + args.kind
    print(ssh(cmd,payload).decode())


if __name__=="__main__":
    main()
