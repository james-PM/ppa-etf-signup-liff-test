// 股魚 ETF 體驗課。場次不寫在這裡：由課程團隊的 Apps Script 管理，發佈成 GitHub Pages 的 sessions.json（改場次不用改這個模組）
export const EVENT = Object.freeze({
  course: "股魚的 ETF 攻守配置法",
  courseKey: "etf_allocation",
  listPrice: 500,
  durationMinutes: 90,
  maxSessions: 2,
  // 報名寫入課程團隊的 Google Sheet、LINE 授權碼交換與推送、累計報名人數（股魚專用，與占星分開）
  sheetUrl: "https://script.google.com/macros/s/AKfycbwEyoRZ2rgInpunHQHlWki9o715D5JiYzjtSz48Cu8Ri-1rUKtqbulJP6SiMnIgW9V_Pg/exec",
  // 開放中的場次；讀不到時改問 sheetUrl?action=sessions
  sessionsUrl: "https://james-pm.github.io/ppa-high-ticket-sessions/sessions.json",
  lineOaUrl: "https://line.me/R/ti/p/@984oroir",
  lineChatUrl: "https://line.me/R/oaMessage/@984oroir/",
  lineLoginChannelId: "2013129796",
  // FB／IG 內建瀏覽器改開 LINE App 裡的 LIFF 頁授權；空字串＝不啟用，維持網頁版 LINE 登入
  liffId: "2013129796-8RZGgkd5",
  highlights: Object.freeze([
    "為什麼持續投入，資產成長仍不如預期",
    "如何為資產築起護城河，面對波動也能穩穩前進",
    "如何運用五大財富槓桿，找到讓資產加速成長的關鍵",
    "參加即可獲得：股魚的 ETF 用途地圖",
  ]),
});
