"""Recover a complete saved label snapshot without calling openFDA.

The published pointer pins one manifest; that manifest pins every compressed pack.
Only a complete, hash-checked dataset is installed. Interrupted stages are kept
and reused on a retry. A cache is an acceleration layer, not a substitute for
checking completeness. This module deliberately uses Python's standard library.
"""
from __future__ import annotations
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen

MAX_BYTES = 900_000_000
MAX_PACK_BYTES = 64_000_000
SHA = re.compile(r"^[0-9a-f]{64}$")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def safe_path(root, relative):
    if not isinstance(relative, str) or not re.fullmatch(r"[A-Za-z0-9_./-]+", relative):
        raise ValueError("Unsafe snapshot path")
    parts = PurePosixPath(relative)
    if parts.is_absolute() or not parts.parts or any(p in ("", ".", "..") for p in relative.split("/")):
        raise ValueError("Unsafe snapshot path")
    path = root.joinpath(*parts.parts)
    if not path.resolve().is_relative_to(root.resolve()):
        raise ValueError("Snapshot path escapes its directory")
    return path


def atomic(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)


def fetch(url, limit, attempts=5):
    """Bound downloads and retry transient failures; never accept an HTML error."""
    for attempt in range(attempts):
        try:
            with urlopen(Request(url, headers={"User-Agent": "DrugsDB-saved-snapshot/3"}), timeout=60) as response:
                if urlparse(response.url).netloc != urlparse(url).netloc:
                    raise ValueError("Snapshot request redirected to a different origin")
                result = bytearray()
                while chunk := response.read(min(1024 * 1024, limit + 1 - len(result))):
                    result.extend(chunk)
                    if len(result) > limit:
                        raise ValueError("Snapshot response exceeds its expected size")
                return bytes(result)
        except HTTPError as error:
            if error.code not in (408, 429, 500, 502, 503, 504) or attempt == attempts - 1:
                raise RuntimeError(f"Saved snapshot HTTP {error.code}: {url}") from None
            delay = min(15, 2 ** attempt)
            retry = error.headers.get("Retry-After", "") if error.headers else ""
            if retry.isdigit():
                delay = min(60, int(retry))
        except (URLError, OSError, TimeoutError) as error:
            if attempt == attempts - 1:
                raise RuntimeError(f"Saved snapshot download failed: {type(error).__name__}: {url}") from None
            delay = min(15, 2 ** attempt)
        time.sleep(delay)
    raise RuntimeError("Download retries exhausted")


def inspect(pointer_bytes, manifest_bytes):
    pointer = json.loads(pointer_bytes)
    if pointer.get("schema_version") != 2 or not SHA.fullmatch(str(pointer.get("manifest_sha256", ""))):
        raise ValueError("Unsupported or invalid snapshot pointer")
    if digest(manifest_bytes) != pointer["manifest_sha256"]:
        raise ValueError("Snapshot manifest SHA-256 mismatch")
    manifest = json.loads(manifest_bytes)
    sid = manifest.get("snapshot_id", "")
    if not re.fullmatch(r"[A-Za-z0-9_.-]{1,150}", sid) or pointer.get("snapshot_id") != sid:
        raise ValueError("Snapshot IDs do not match")
    if pointer.get("manifest") != f"snapshots/{sid}/manifest.json" or manifest.get("schema_version") != 2:
        raise ValueError("Invalid manifest location or schema")
    count = manifest.get("total_records")
    validation = manifest.get("validation", {})
    sources = manifest.get("sources", [])
    if type(count) is not int or count <= 0 or validation.get("all_records_roundtrip_verified") != count:
        raise ValueError("Snapshot does not assert whole-catalog source validation")
    if validation.get("all_zip_crc_verified") is not True or validation.get("all_partition_counts_match") is not True:
        raise ValueError("Snapshot is missing source-partition validation")
    if not sources or any(type(s.get("records")) is not int or s["records"] <= 0 for s in sources):
        raise ValueError("Invalid source partition counts")
    if len({s["partition"] for s in sources}) != len(sources) or sum(s["records"] for s in sources) != count:
        raise ValueError("Source partition coverage mismatch")
    descriptors = []
    for kind in ("index", "records", "objects", "locations"):
        group = manifest.get(kind)
        if not group or not isinstance(group, list if kind == "index" else dict):
            raise ValueError(f"Missing {kind} packs")
        for item in group if kind == "index" else group.values():
            relative = item.get("path", "")
            safe_path(Path("."), relative)
            if not relative.startswith(kind + "/") or item.get("encoding") not in ("gzip", "br"):
                raise ValueError("Invalid compressed pack descriptor")
            if not SHA.fullmatch(str(item.get("sha256", ""))) or type(item.get("bytes")) is not int or not 0 < item["bytes"] <= MAX_PACK_BYTES:
                raise ValueError("Invalid pack size or SHA-256")
            if type(item.get("uncompressed_bytes")) is not int or not 0 < item["uncompressed_bytes"] <= 512_000_000:
                raise ValueError("Invalid uncompressed pack size")
            descriptors.append(item)
    if len(descriptors) > 50_000 or len({d["path"] for d in descriptors}) != len(descriptors):
        raise ValueError("Duplicate or excessive pack paths")
    total = sum(d["bytes"] for d in descriptors)
    if total != manifest.get("data_bytes") or total > MAX_BYTES:
        raise ValueError("Incomplete or oversized saved snapshot")
    return pointer, manifest, descriptors


def local_metadata(root):
    raw = (root / "current.json").read_bytes()
    pointer = json.loads(raw)
    manifest_path = safe_path(root, pointer["manifest"])
    manifest_raw = manifest_path.read_bytes()
    return raw, manifest_raw, inspect(raw, manifest_raw)


def checked_file(path, descriptor):
    try:
        return path.is_file() and not path.is_symlink() and path.stat().st_size == descriptor["bytes"] and digest(path.read_bytes()) == descriptor["sha256"]
    except OSError:
        return False


def install(stage, destination):
    """Promote a complete build directory, with rollback if the rename fails."""
    if destination.is_symlink():
        raise ValueError("Refusing a symlink as the snapshot destination")
    previous = destination.with_name(destination.name + ".previous")
    if previous.exists():
        raise RuntimeError(f"Recovery backup exists at {previous}; inspect it before retrying")
    existed = destination.exists()
    if existed:
        os.replace(destination, previous)
    try:
        os.replace(stage, destination)
    except BaseException:
        if existed:
            os.replace(previous, destination)
        raise
    if existed:
        shutil.rmtree(previous)


def restore(output, base_url, cache=None, source=None, workers=8, populate_cache=False, offline=False, backup=None):
    if Path(output).is_symlink() or cache and Path(cache).is_symlink():
        raise ValueError("Snapshot output/cache must not be symlinks")
    output = Path(output).resolve()
    cache = Path(cache).resolve() if cache else None
    source = Path(source).resolve() if source else None
    backup = Path(backup).resolve() if backup else None
    if cache and (cache == output or cache.is_relative_to(output) or output.is_relative_to(cache)):
        raise ValueError("Cache and output must be different directories")
    if not 1 <= workers <= 16:
        raise ValueError("Use 1 to 16 download workers")
    parsed = urlparse(base_url)
    if parsed.scheme != "https" and not (parsed.scheme == "http" and parsed.hostname in ("127.0.0.1", "localhost")):
        raise ValueError("Saved-site origin must be HTTPS")
    if parsed.query or parsed.fragment or parsed.username or parsed.password:
        raise ValueError("Saved-site URL must not contain credentials, query or fragment")
    base_url = base_url.rstrip("/") + "/"
    choice = None
    candidates = [("explicit source", source)] if source else [("staged repository", output), ("cache", cache), ("previous Pages artifact", backup)]
    for label, folder in candidates:
        if folder is None or not (folder / "current.json").exists():
            continue
        try:
            pointer_raw, manifest_raw, info = local_metadata(folder)
            choice = label, folder, pointer_raw, manifest_raw, info
            break
        except (OSError, ValueError, KeyError, TypeError) as error:
            if source:
                raise RuntimeError(f"Explicit source is invalid: {error}") from None
            print(f"Ignoring invalid {label} metadata: {error}", flush=True)
    if not choice:
        if source:
            raise RuntimeError("Explicit source has no complete snapshot pointer")
        if offline:
            raise RuntimeError("No local saved snapshot metadata; offline restoration cannot start")
        pointer_raw = fetch(urljoin(base_url, "current.json"), 64_000)
        pointer = json.loads(pointer_raw)
        safe_path(Path("."), pointer["manifest"])
        manifest_raw = fetch(urljoin(base_url, pointer["manifest"]), 8_000_000)
        choice = "published website", None, pointer_raw, manifest_raw, inspect(pointer_raw, manifest_raw)
    label, chosen_root, pointer_raw, manifest_raw, (pointer, manifest, descriptors) = choice
    print(f"Reusing {label}: {manifest['snapshot_id']} / {manifest['total_records']:,} label records", flush=True)
    manifest_relative = PurePosixPath(pointer["manifest"]).parent
    stage = output.with_name(output.name + ".restore-" + pointer["manifest_sha256"][:12])
    if stage.is_symlink():
        raise ValueError("Snapshot stage must not be a symlink")
    stage.mkdir(parents=True, exist_ok=True)
    stage_base = safe_path(stage, str(manifest_relative))
    source_roots = [p for p in (chosen_root, output, cache, backup) if p is not None]

    def obtain(descriptor):
        relative = str(manifest_relative / descriptor["path"])
        target = safe_path(stage, relative)
        if checked_file(target, descriptor):
            return "resumed"
        for folder in source_roots:
            local = safe_path(folder, relative)
            if checked_file(local, descriptor):
                target.parent.mkdir(parents=True, exist_ok=True)
                tmp = target.with_name(target.name + ".tmp")
                shutil.copyfile(local, tmp)
                if not checked_file(tmp, descriptor):
                    raise ValueError("Local pack changed while being copied")
                os.replace(tmp, target)
                return "local"
        if offline:
            raise RuntimeError("Missing or corrupt local pack: " + relative)
        last = ""
        for attempt in range(3):
            raw = fetch(urljoin(base_url, relative), descriptor["bytes"])
            if len(raw) == descriptor["bytes"] and digest(raw) == descriptor["sha256"]:
                atomic(target, raw)
                return "downloaded"
            last = "Saved pack size or SHA-256 mismatch: " + relative
            if attempt < 2:
                time.sleep(1 + attempt)
        raise RuntimeError(last)

    totals = {"resumed": 0, "local": 0, "downloaded": 0}
    with ThreadPoolExecutor(max_workers=workers) as executor:
        futures = [executor.submit(obtain, item) for item in descriptors]
        try:
            for n, future in enumerate(as_completed(futures), 1):
                totals[future.result()] += 1
                if n % 250 == 0 or n == len(descriptors):
                    print(f"  {n:,}/{len(descriptors):,} compressed packs hash-checked", flush=True)
        except BaseException:
            for pending in futures:
                pending.cancel()
            raise
    atomic(stage_base / "manifest.json", manifest_raw)
    atomic(stage / "current.json", pointer_raw)
    install(stage, output)
    if populate_cache:
        if cache is None:
            raise ValueError("--populate-cache requires --cache")
        cache_stage = cache.with_name(cache.name + ".new")
        if cache_stage.exists():
            shutil.rmtree(cache_stage)
        shutil.copytree(output, cache_stage)
        install(cache_stage, cache)
    report = {"run_at": datetime.now(timezone.utc).isoformat(), "source": label,
              "snapshot_id": manifest["snapshot_id"], "source_export_date": manifest["source_export_date"],
              "records": manifest["total_records"], "packs_verified": len(descriptors),
              "compressed_data_bytes": manifest["data_bytes"], "manifest_sha256": pointer["manifest_sha256"],
              "openfda_requests": 0, **totals}
    print(json.dumps(report, indent=2), flush=True)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--base-url", default="https://rradjon.github.io/DrugsDB/data/labels/")
    parser.add_argument("--cache", type=Path)
    parser.add_argument("--backup", type=Path, help="Labels recovered from a previous Pages artifact")
    parser.add_argument("--source", type=Path, help="Explicitly choose an already built complete local snapshot")
    parser.add_argument("--workers", type=int, default=8)
    parser.add_argument("--populate-cache", action="store_true")
    parser.add_argument("--offline", action="store_true", help="Reject every network access")
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    result = restore(args.output, args.base_url, args.cache, args.source, args.workers, args.populate_cache, args.offline, args.backup)
    if args.report:
        atomic(args.report, (json.dumps(result, indent=2) + "\n").encode())


if __name__ == "__main__":
    main()
