from concurrent.futures import ThreadPoolExecutor, as_completed
import csv
import math
import os
import time
import requests

# --- 設定 ---
ZOOM = 18  # 17にする場合はここを17に変更
SAVE_DIR = f"gsi_kitaku_dataset_z{ZOOM}"

# 札幌市北区の範囲
LAT_MIN, LAT_MAX = 43.07, 43.19
LON_MIN, LON_MAX = 141.30, 141.42

# 同時に取得するレイヤー定義 (保存フォルダ名: (レイヤーID, 拡張子))
LAYERS = {
    "photo_2020": ("nendophoto2020", "png"),  # 航空写真（2020年）
    "map_std": ("std", "png"),  # 標準地図（道路・建物・地名）
    "map_pale": ("pale", "png"),  # 淡色地図（不要ならこの行をコメントアウト）
}

MAX_WORKERS = 4
SLEEP_SEC = 0.05


def latlon_to_tile(lat, lon, zoom):
  lat_rad = math.radians(lat)
  n = 2.0**zoom
  x = int((lon + 180.0) / 360.0 * n)
  y = int(
      (1.0 - math.log(math.tan(lat_rad) + (1 / math.cos(lat_rad))) / math.pi)
      / 2.0
      * n
  )
  return x, y


def tile_to_latlon_bounds(x, y, zoom):
  """タイルの四隅（北西端・南東端）の緯度・経度を返す"""
  n = 2.0**zoom
  lon_west = x / n * 360.0 - 180.0
  lon_east = (x + 1) / n * 360.0 - 180.0
  lat_north = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / n))))
  lat_south = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + 1) / n))))
  return lat_north, lat_south, lon_west, lon_east


x_min, y_min = latlon_to_tile(LAT_MAX, LON_MIN, ZOOM)
x_max, y_max = latlon_to_tile(LAT_MIN, LON_MAX, ZOOM)

os.makedirs(SAVE_DIR, exist_ok=True)

# 1. 座標対応表（index.csv）を出力
csv_path = os.path.join(SAVE_DIR, "index.csv")
with open(csv_path, "w", newline="", encoding="utf-8") as f:
  writer = csv.writer(f)
  writer.writerow([
      "z",
      "x",
      "y",
      "lat_north",
      "lat_south",
      "lon_west",
      "lon_east",
      "rel_path",
  ])
  for x in range(x_min, x_max + 1):
    for y in range(y_min, y_max + 1):
      lat_n, lat_s, lon_w, lon_e = tile_to_latlon_bounds(x, y, ZOOM)
      writer.writerow([
          ZOOM,
          x,
          y,
          f"{lat_n:.7f}",
          f"{lat_s:.7f}",
          f"{lon_w:.7f}",
          f"{lon_e:.7f}",
          f"{ZOOM}/{x}/{y}.png",
      ])
print(f"座標リストを出力しました: {csv_path}")

# 2. ダウンロードタスクを作成
tasks = []
for folder_name, (layer_id, ext) in LAYERS.items():
  for x in range(x_min, x_max + 1):
    dir_path = os.path.join(SAVE_DIR, folder_name, str(ZOOM), str(x))
    os.makedirs(dir_path, exist_ok=True)
    for y in range(y_min, y_max + 1):
      file_path = os.path.join(dir_path, f"{y}.{ext}")
      if not os.path.exists(file_path):
        url = f"https://maps.gsi.go.jp/xyz/{layer_id}/{ZOOM}/{x}/{y}.{ext}"
        tasks.append((url, file_path))

print(f"未取得ファイル合計: {len(tasks)} 枚")
if not tasks:
  print("すべて完了しています。")
  exit()

ans = input("ダウンロードを開始しますか？ (y/n): ")
if ans.lower() != "y":
  exit()

session = requests.Session()
session.headers.update({"User-Agent": "SapporoKitakuDataset/1.0"})


def download_tile(url, file_path):
  try:
    res = session.get(url, timeout=10)
    if res.status_code == 200:
      with open(file_path, "wb") as f:
        f.write(res.content)
      time.sleep(SLEEP_SEC)
      return "ok"
    elif res.status_code == 404:
      return "404"
    return f"err_{res.status_code}"
  except Exception as e:
    return f"exc_{e}"


done, ok_count, not_found = 0, 0, 0
start_time = time.time()

with ThreadPoolExecutor(max_workers=MAX_WORKERS) as executor:
  futures = [executor.submit(download_tile, u, p) for u, p in tasks]
  for future in as_completed(futures):
    done += 1
    res = future.result()
    if res == "ok":
      ok_count += 1
    elif res == "404":
      not_found += 1
    else:
      print(f"警告: {res}")

    if done % 300 == 0 or done == len(tasks):
      elapsed = time.time() - start_time
      print(
          f"進捗: {done}/{len(tasks)} ({done/len(tasks)*100:.1f}%) | "
          f"保存: {ok_count} / 404: {not_found} | 経過: {elapsed:.1f}秒"
      )

print("完了しました！")