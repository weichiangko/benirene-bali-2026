# 離線地圖 `dist/offline/bali-map.bin`

「離線瀏覽」存到手機裡的地圖。線上地圖（Esri 圖磚）的條款不允許整批下載，所以離線時改用這份自己做的向量地圖，由 `dist/offline-map.mjs` 直接畫在畫布上。

- 範圍：整個峇里島與佩尼達島（經度 114.43–115.74、緯度 -8.93–-8.04）；其他地方只有海岸線。
- 內容：道路與路名、水域、綠地、村鎮名稱，以及診所、藥局、警察、銀行與提款機、超商、加油站、景點、餐廳、住宿（只放可信度較高的）。
- 資料：[Overture Maps](https://overturemaps.org) 2026-12-16.0。道路、水域、土地來自 OpenStreetMap 貢獻者（ODbL 1.0）；地點為 CDLA Permissive 2.0 等授權；遠處海岸線為 Natural Earth（公有領域）。使用離線地圖時，右下角會顯示出處。`bali-map.bin` 屬於 ODbL 的衍生資料庫，以相同授權提供。

重做一次（換目的地時改 `get.py`、`build.py` 的範圍，以及 `dist/app.js` 的 `OFF_BOX`；檔案內容有變就把 `OFF_VER` 加一號，已存過的裝置才會換新）：

```sh
pip install pyarrow shapely numpy
python3 get.py division water land land_use place segment   # 從 Overture 的公開 S3 下載
node world.cjs                                              # 需要 npm 的 world-atlas@2、topojson-client@3
python3 build.py . ../../dist/offline/bali-map.bin
```
