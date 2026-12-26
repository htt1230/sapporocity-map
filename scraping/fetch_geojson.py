"""Cache and merge the selected GSI vector tiles."""

import argparse
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import time
import urllib.request


BASE = Path(__file__).resolve().parent
DEFAULT_BBOX = (141.350, 43.135, 141.380, 43.155)
ZOOM = 16
LAYERS = ("rdcl", "rdED", "bldg", "railcl", "anno")


def lonlat_to_tile(lon, lat, z):
    n = 2 ** z
    return (int((lon + 180) / 360 * n),
            int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) * n / 2))


def tile_targets(bbox, layers):
    west, south, east, north = bbox
    x0, y1 = lonlat_to_tile(west, south, ZOOM)
    x1, y0 = lonlat_to_tile(east, north, ZOOM)
    for layer in layers:
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                yield layer, x, y


def read_features(data):
    features = data.get("features")
    if data.get("type") != "FeatureCollection" or not isinstance(features, list):
        raise ValueError("Expected GeoJSON FeatureCollection")
    return features


def load_tile(path, url, *, offline, refresh):
    cached, metadata = None, None
    if path.is_file():
        try:
            cached = read_features(json.loads(path.read_bytes()))
            metadata = {"cachedAt": datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).isoformat()}
            try:
                metadata.update(json.loads(path.with_suffix(".source.json").read_bytes()))
            except (OSError, ValueError):
                pass
        except (OSError, ValueError):
            pass
    if cached is not None and not refresh:
        return cached, metadata, True, None
    if offline:
        return [], {}, False, "offline-cache-miss"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "sapporocity-map/1.0"})
        with urllib.request.urlopen(req, timeout=10) as response:
            data = json.loads(response.read())
        features = read_features(data)
        details = {"retrievedAt": datetime.now(timezone.utc).isoformat()}
        temp = path.with_suffix(".tmp")
        temp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        temp.replace(path)
        path.with_suffix(".source.json").write_text(json.dumps(details), encoding="utf-8")
        time.sleep(.2)
        return features, details, False, None
    except (OSError, ValueError) as exc:
        return cached or [], metadata or {}, cached is not None, str(exc)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bbox", type=float, nargs=4, default=DEFAULT_BBOX,
                        metavar=("WEST", "SOUTH", "EAST", "NORTH"))
    parser.add_argument("--layers", choices=LAYERS, nargs="+", default=LAYERS)
    parser.add_argument("--cache", type=Path, default=BASE / "geojson_tiles")
    parser.add_argument("--output", type=Path, default=BASE / "kita_ward_merged.geojson")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--offline", action="store_true")
    mode.add_argument("--refresh", action="store_true")
    args = parser.parse_args()
    west, south, east, north = args.bbox
    if not (-180 <= west < east < 180 and -85 < south < north < 85):
        parser.error("Invalid bounding box")
    args.cache.mkdir(parents=True, exist_ok=True)
    features, tiles = [], []
    missing = 0
    for layer, x, y in tile_targets(args.bbox, args.layers):
        url = f"https://cyberjapandata.gsi.go.jp/xyz/experimental_{layer}/{ZOOM}/{x}/{y}.geojson"
        path = args.cache / f"{layer}_{ZOOM}_{x}_{y}.geojson"
        rows, metadata, reused, error = load_tile(path, url, offline=args.offline, refresh=args.refresh)
        available = reused or error is None
        missing += not available
        tiles.append({"layer": layer, "tile": [ZOOM, x, y], "source": url, **metadata,
                      "available": available, "reused": reused, "error": error})
        for row in rows:
            properties = {**(row.get("properties") or {}), "_layer": layer}
            features.append({**row, "properties": properties})
    if not features:
        parser.exit(1, "No GeoJSON features available from selected tiles.\n")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps({"type": "FeatureCollection", "features": features},
                                      ensure_ascii=False), encoding="utf-8")
    manifest = args.output.with_suffix(".sources.json")
    manifest.write_text(json.dumps({"bbox": args.bbox, "tiles": tiles}, ensure_ascii=False), encoding="utf-8")
    print(json.dumps({"features": len(features), "tiles": len(tiles), "missingTiles": missing, "sources": str(manifest)}))


if __name__ == "__main__":
    main()
