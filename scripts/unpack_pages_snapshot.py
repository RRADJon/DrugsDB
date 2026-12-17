"""Extract only saved-label files from a previous GitHub Pages artifact tar.

Tar paths, file types, sizes, duplicates and total bytes are constrained. The
separate restoration and audit scripts still verify every content hash afterwards.
"""
import argparse
from pathlib import Path
import shutil
import tarfile
from restore_snapshot import safe_path


def unpack(archive, output):
    output = Path(output)
    if output.exists():
        raise ValueError('Use a fresh output directory for artifact extraction')
    output.mkdir(parents=True)
    seen = set(); total = 0
    with tarfile.open(archive, 'r:*') as tar:
        for member in tar:
            name = member.name
            while name.startswith('./'):
                name = name[2:]
            if not name.startswith('data/labels/'):
                continue
            relative = name[len('data/labels/'):].rstrip('/')
            if not relative:
                continue
            target = safe_path(output, relative)
            if member.isdir():
                target.mkdir(parents=True, exist_ok=True)
                continue
            if not member.isfile() or member.size < 0 or member.size > 64_000_000:
                raise ValueError('Unsafe file type or size in previous Pages artifact')
            if relative in seen:
                raise ValueError('Duplicate file in previous Pages artifact')
            seen.add(relative); total += member.size
            if total > 1_000_000_000 or len(seen) > 50_000:
                raise ValueError('Previous Pages label data is too large')
            target.parent.mkdir(parents=True, exist_ok=True)
            with tar.extractfile(member) as source, target.open('wb') as destination:
                shutil.copyfileobj(source, destination)
            if target.stat().st_size != member.size:
                raise ValueError('Truncated previous Pages artifact member')
    if not (output / 'current.json').is_file():
        raise ValueError('Previous artifact has no saved label snapshot')
    return len(seen)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--archive', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    print('Extracted saved-label files:', unpack(args.archive, args.output))
