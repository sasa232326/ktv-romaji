# KTV 羅馬拼音

手機網頁：搜尋日文歌 → 羅馬拼音歌詞自動捲動 → 點正在唱的那句對齊。

- 本機預覽：`node server.js`，開 http://localhost:5180
- 同一個 Wi-Fi 的手機試用：`node server.js --lan`，用手機開印出來的網址
- 測試：`node test.js`
- 放上網：把 `public/` 整個資料夾放到任何 HTTPS 靜態網站。螢幕不休眠、離線使用都需要 HTTPS。

聽音開始（實驗）：在歌曲畫面按「聽音」匯入原曲，歌快開始時按「聽音開始」，手機認出前奏位置就自動起跑，之後不再校正。比對核心在 `public/listen.js`，只存特徵、不存也不上傳音檔。

歌詞即時取自 LRCLIB（lrclib.net），專案裡不含歌詞；開過的歌只存在自己的手機。
斷詞：kuromoji.js 0.1.2（Apache-2.0，授權檔在 `public/vendor`）。
字典會唸錯的詞加在 `public/romaji.js` 的 `EXTRA`。
