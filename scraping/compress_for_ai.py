import json
import math
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
INPUT_PATH = BASE_DIR / "kita_ward_merged.geojson"
OUTPUT_PATH = BASE_DIR / "for_ai_compact.json"

# 切り抜きたい詳細範囲（例）
MIN_LON, MIN_LAT = 141.358, 43.140
MAX_LON, MAX_LAT = 141.370, 43.148

# 緯度43度付近の1度あたりのメートル換算係数
M_PER_LAT = 111090.0
M_PER_LON = 111320.0 * math.cos(math.radians(MIN_LAT))

def to_local_xy(lon, lat):
    x = round((lon - MIN_LON) * M_PER_LON)
    y = round((lat - MIN_LAT) * M_PER_LAT)
    return [x, y]

def in_bbox(lon, lat):
    return MIN_LON <= lon <= MAX_LON and MIN_LAT <= lat <= MAX_LAT

def convert_coords(coords):
    if isinstance(coords[0], (int, float)):
        return to_local_xy(coords[0], coords[1])
    return [convert_coords(c) for c in coords]

def main():
    data = json.loads(INPUT_PATH.read_text(encoding="utf-8"))
    compact = []

    for feat in data.get("features", []):
        geom = feat.get("geometry")
        props = feat.get("properties", {})
        if not geom or not geom.get("coordinates"):
            continue

        # 最初の座標でざっくり範囲判定（必要に応じて全頂点判定に拡張可能）
        sample = geom["coordinates"]
        while isinstance(sample[0], list):
            sample = sample[0]
        if not in_bbox(sample[0], sample[1]):
            continue

        item = {
            "layer": props.get("_layer"),
            "type": geom["type"],
            "coords": convert_coords(geom["coordinates"]),
        }
        # 道路種別や名前があれば残す
        for key in ["type", "rnkWidth", "name"]:
            if key in props and props[key]:
                item[key] = props[key]

        compact.append(item)

    OUTPUT_PATH.write_text(json.dumps(compact, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    size_kb = OUTPUT_PATH.stat().st_size / 1024
    print(f"完了: {OUTPUT_PATH} ({len(compact)} 件 / {size_kb:.1f} KB)")

if __name__ == "__main__":
    main()