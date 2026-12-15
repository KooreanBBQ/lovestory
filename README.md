# 情書 Love Letter（廣東話 2019 修訂版）

呢個係廣東話《情書》2019 修訂版（21 張牌、2–6 人）網頁版專案，支援「線上好友對戰」同「單人對戰 AI」。

---

## 1. 免費部署到 Render.com（配合 GitHub）

1. 解壓縮後，將資料夾入面嘅所有檔案（`package.json`、`server.js`、`public/`、`README.md`）上傳去一個免費 **GitHub** repository。
2. 登入 [Render.com](https://render.com/)，按 **New +** -> **Web Service**。
3. 連接你嘅 GitHub repository，填寫以下設定：
   - **Runtime:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** `Free`（$0/月）
4. 按 **Create Web Service**，部署完成後 Render 會提供專屬網址（例如 `https://love-letter-xxx.onrender.com`）。
5. 分享網址畀朋友，就可以喺瀏覽器開房連線對戰！

---

## 2. 本機試玩

```bash
npm install
npm start
```
之後打開 `http://localhost:3000` 即可遊玩。
