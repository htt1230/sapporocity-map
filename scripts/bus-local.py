"""Start both apps and the vehicle watcher. No files are copied into this map."""
import os
from pathlib import Path
import subprocess

if __name__ == '__main__':
    root = Path(__file__).resolve().parents[1]
    vehicles = Path(os.environ.get('CHUO_BUS_VEHICLE', root.parent / 'chuo-bus-vehicle'))
    env = {**os.environ, 'SAPPOROCITY_MAP': str(root), 'CHUO_MAP_DRAFTS': '1'}
    raise SystemExit(subprocess.call(['node', 'scripts/vehicle-link.cjs', 'watch'], cwd=vehicles, env=env))
