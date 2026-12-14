# 噗噗來了 🚛♪

打開就知道附近的台北市垃圾車幾點來。純靜態網頁（PWA），放在 GitHub Pages，不需要伺服器。

畫面是「附近小鎮」：用 3D 方塊街景呈現住處附近的清運點、路線與卡車（照時刻表推算的位置）。
3D 素材來自 [台股小鎮 StockTown Asset Kit](vendor/town-kit.js)（CC0，作者 kendevchen），另外加了幾個匯出；
Three.js 由 CDN 載入。街道是示意的棋盤街廓，不是真實街道；清運點與路線位置是真的。
測試用網址參數：`?t=17:02` 假裝現在時間、`?period=day|dusk|night` 指定日夜。
舊的可愛 SVG 版本留在 `legacy-svg/`。

- 資料：臺北市政府資料開放平台「垃圾車清運點」（4,000 多個點，含經緯度與排定時間）
- 更新：GitHub Actions 每週自動抓一次（`.github/workflows/update-data.yml`），也可以在 Actions 頁手動執行
- 本機預覽：`python -m http.server 8000`，打開 http://localhost:8000
- 手機安裝：iPhone 用 Safari「分享 → 加入主畫面」；Android 用 Chrome「安裝應用程式」

## 上線到 GitHub Pages
1. 建一個公開 repo，把這個資料夾推上去
2. Settings → Pages → Source 選 `Deploy from a branch`，分支 `main`、資料夾 `/ (root)`
3. Settings → Actions → General → Workflow permissions 選 `Read and write`（讓資料能自動更新）

時間是排定時段，台北市沒有公開的垃圾車即時 GPS，實際可能早晚幾分鐘。

超商標誌（`icons/brands/`）取自維基共享資源，標示為公有領域；商標屬各公司所有，本站與其無關。
萊爾富沒有可用的標誌檔，以品牌色加字代替。

資料涵蓋臺北市（data.taipei）與新北市（data.ntpc.gov.tw）。新北市只提供抵達時間，離開時間以抵達後 2 分鐘估計；
收運星期（一般垃圾、資源回收、廚餘）依每個清運點各自判斷。
