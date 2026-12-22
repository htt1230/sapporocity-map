import json
import math
import time
import urllib.request
from pathlib import Path

# 対象エリア（例：札幌市北区・拓北7条2丁目周辺）
# 必要に応じて範囲を広げてください
MIN_LON, MIN_LAT = 141.350, 43.135
MAX_LON, MAX_LAT = 141.380, 43.155
ZOOM = 16

BASE_DIR = Path(__file__).resolve().parent
OUT_DIR = BASE_DIR / "geojson_tiles"
OUT_DIR.mkdir(parents=True, exist_ok=True)
MERGED_PATH = BASE_DIR / "kita_ward_merged.geojson"

# 国土地理院 実験的ベクトルタイル（GeoJSON形式）
# 道路中心線: rdcl / 建物: bldg など
LAYERS = ["rdcl", "bldg"]

def lonlat_to_tile(lon, lat, z):
    n = 2.0 ** z
    x = int((lon + 180.0) / 360.0 * n)
    lat_rad = math.radians(lat)
    y = int((1.0 - math.log(math.tan(lat_rad) + 1.0 / math.cos(lat_rad)) / math.pi) / 2.0 * n)
    return x, y

def main():
    x_min, y_max = lonlat_to_tile(MIN_LON, MIN_LAT, ZOOM)
    x_max, y_min = lonlat_to_tile(MAX_LON, MAX_LAT, ZOOM)

    features = []
    headers = {"User-Agent": "Mozilla/5.0"}

    for layer in LAYERS:
        for x in range(x_min, x_max + 1):
            for y in range(y_min, y_max + 1):
                url = f"https://cyberjapandata.gsi.go.jp/xyz/experimental_{layer}/{ZOOM}/{x}/{y}.geojson"
                out_file = OUT_DIR / f"{layer}_{ZOOM}_{x}_{y}.geojson"

                try:
                    req = urllib.request.Request(url, headers=headers)
                    with urllib.request.urlopen(req, timeout=10) as res:
                        data = json.loads(res.read().decode("utf-8"))
                        out_file.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")

                        for feat in data.get("features", []):
                            feat.setdefault("properties", {})["_layer"] = layer
                            features.append(feat)
                        print(f"OK: {layer}/{ZOOM}/{x}/{y} ({len(data.get('features', []))}件)")
                except Exception as e:
                    # タイルが存在しない場所（404）はスキップ
                    print(f"SKIP: {layer}/{ZOOM}/{x}/{y} ({e})")

                time.sleep(0.2)

    merged = {"type": "FeatureCollection", "features": features}
    MERGED_PATH.write_text(json.dumps(merged, ensure_ascii=False), encoding="utf-8")
    print(f"\n完了: {MERGED_PATH} に合計 {len(features)} 件を保存しました。")

if __name__ == "__main__":
    main()