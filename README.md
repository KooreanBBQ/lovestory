# 情書 Love Letter（廣東話線上多人版）

呢個係完全免費、由伺服器端驗證手牌同牌庫嘅《情書》線上對戰專案（Node.js + Express + Socket.io）。所有隱藏手牌只會喺伺服器處理，其他玩家絕對偷睇唔到！

---

## 1. 本機免費試玩（同屋企人 / 朋友連同一個 Wi-Fi）

1. 安裝 [Node.js](https://nodejs.org/)（18 或以上版本，免費）。
2. 喺專案資料夾開終端機執行：
   ```bash
   npm install
   npm start
   ```
3. 瀏覽器打開 `http://localhost:3000` 就可以玩！

---

## 2. 免費放上網同朋友遠距離對戰（Render.com 免費方案）

1. 將呢個資料夾上傳去免費嘅 **GitHub** repository。
2. 去 [Render.com](https://render.com/) 免費註冊帳號，揀 **New +** -> **Web Service**。
3. 連接你嘅 GitHub repository，填寫以下設定：
   - **Runtime:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** `Free`（$0/月）
4. 按 **Create Web Service**，等大約 1–2 分鐘部署完成後，Render 會畀一條免費網址（例如 `https://love-letter-xxx.onrender.com`）。
5. 將條網址傳畀朋友，大家一齊開房輸入 6 位房間代碼就可以免費連線對戰！

> **小貼士：** Render 免費方案喺無流量 15 分鐘後會自動休眠，下次打開時大約需等 30 秒喚醒，之後就會順暢連線。
