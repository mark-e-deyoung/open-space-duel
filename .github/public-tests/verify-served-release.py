"""Verify served bytes against the already-qualified public build, never a rebuild."""
import hashlib
import json
import pathlib
import sys
import tarfile
import urllib.parse
import urllib.request

BASE = "https://mark-e-deyoung.github.io/open-space-duel/"
BUNDLE_SHA = "1e0e56b20c3a61ad04e15250abcd33928191225a1b435695ffe7f0e0789897f7"

def digest(data):
    return hashlib.sha256(data).hexdigest()

def expected_files(archive):
    if digest(pathlib.Path(archive).read_bytes()) != BUNDLE_SHA:
        raise ValueError("Wrong canonical bundle SHA-256")
    files = {}
    with tarfile.open(archive, "r:gz") as bundle:
        for member in bundle:
            if member.isdir():
                continue
            name = member.name.removeprefix("./")
            parts = name.split("/")
            if not member.isfile() or any(p in ("", ".", "..") for p in parts) or name in files:
                raise ValueError(f"Unsafe or duplicate archive member: {name}")
            with bundle.extractfile(member) as source:
                data = source.read()
            files[name] = (len(data), digest(data))
    if not {"index.html", "404.html", "version.json", ".nojekyll"} <= files.keys():
        raise ValueError("Missing required canonical payloads")
    # .nojekyll is a Pages publishing sentinel, not an HTTP asset contract.
    files.pop(".nojekyll")
    return files

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def fetch(url, max_bytes):
    opener = urllib.request.build_opener(NoRedirect)
    request = urllib.request.Request(url, headers={
        "Cache-Control": "no-cache", "Accept-Encoding": "identity",
        "User-Agent": "OSD-public-exact-asset-check/1",
    })
    with opener.open(request, timeout=30) as response:
        if response.status != 200 or response.geturl() != url:
            raise ValueError(f"Unexpected response: {url}")
        if response.headers.get("Content-Encoding", "identity") != "identity":
            raise ValueError(f"Unexpected content encoding: {url}")
        return response.read(max_bytes + 1)

def verify(files, read=fetch):
    targets = dict(files)
    targets[""] = files["index.html"]
    for name, (size, expected) in sorted(targets.items()):
        url = BASE + urllib.parse.quote(name, safe="/")
        data = read(url, size)
        actual = digest(data)
        if len(data) != size or actual != expected:
            raise ValueError(f"Served bytes differ: {name or '/'}")
        print(json.dumps({"path": name or "/", "bytes": size, "sha256": actual}))

def self_test():
    sample = b"exact"
    files = {"index.html": (len(sample), digest(sample))}
    verify(files, lambda url, size: sample)
    for bad in (b"wrong", b"exact!", b""):
        try:
            verify(files, lambda url, size: bad)
        except ValueError:
            continue
        raise AssertionError("Accepted nonmatching response")
    print("Synthetic served-byte checks: 4/4 PASS")

if __name__ == "__main__":
    if len(sys.argv) == 2 and sys.argv[1] == "--self-test":
        self_test()
    elif len(sys.argv) == 3 and sys.argv[1] in ("--manifest", "--served"):
        files = expected_files(sys.argv[2])
        if sys.argv[1] == "--manifest":
            print(json.dumps(files, indent=2, sort_keys=True))
        else:
            verify(files)
    else:
        sys.exit("Usage: verify-served-release.py --self-test | --manifest ARCHIVE | --served ARCHIVE")
