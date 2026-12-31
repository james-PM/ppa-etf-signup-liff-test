import { exchangeLineCode, loadMemberInfo, loadOpenSessions, loadSignupCount, submitRegistration } from "./api-client.js?v=1231d";
import { EVENT } from "./event-config.js?v=1231d";

const LINE_HOST_ALLOWLIST = new Set(["r.botbonnie.com", "line.me"]);
const DONE_KEY = "ppa_signup_done";
// KOL 分潤歸因：首次點 KOL 連結就記住 30 天，之後直接回來報名也算該 KOL（先點先算）
const KOL_KEY = "ppa_kol_ref";
const KOL_DAYS = 30;
// LINE Developers 登記的 Callback URL 要跟這個完全一致
const LINE_CALLBACK = `${location.origin}${location.pathname}`;
const TEST = new URLSearchParams(location.search).get("test") === "1";
const MOBILE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
// FB／IG／Threads 內建瀏覽器叫不起 LINE App，網頁版 LINE 登入只能輸入帳密或掃 QR，多數人會卡住；改開 LINE App 裡的 LIFF 頁完成授權
const IN_APP = /FBAN|FBAV|FB_IAB|Instagram|Barcelona/i.test(navigator.userAgent) || new URLSearchParams(location.search).get("inapp") === "1";

const qs = (selector, scope = document) => scope.querySelector(selector);
const qsa = (selector, scope = document) => [...scope.querySelectorAll(selector)];

const state = { sessions: [], selectedId: null };

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function readJson(storage, key) {
  try { return JSON.parse(storage.getItem(key)); } catch { return null; }
}

function writeJson(storage, key, value) {
  try { storage.setItem(key, JSON.stringify(value)); } catch { /* 無痕模式等不能寫入時略過 */ }
}

function kolRef() {
  const params = new URLSearchParams(location.search);
  let saved = readJson(localStorage, KOL_KEY);
  if (saved && Date.now() - saved.t > KOL_DAYS * 864e5) saved = null;
  // 課程團隊的 KOL 連結是 utm_medium=KOL、utm_campaign=KOL 代號，沒有 kol= 也要認得
  const kol = params.get("kol") || (/^kol$/i.test(params.get("utm_medium") || "") ? params.get("utm_campaign") : "");
  if (!saved && /^[a-z0-9_-]{2,32}$/i.test(kol || "")) {
    saved = { kol: kol.toLowerCase(), utm_source: params.get("utm_source"), utm_medium: params.get("utm_medium"), utm_campaign: params.get("utm_campaign"), t: Date.now() };
    writeJson(localStorage, KOL_KEY, saved);
  }
  return saved;
}

function safeLineUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && LINE_HOST_ALLOWLIST.has(url.hostname) ? url.href : "";
  } catch {
    return "";
  }
}

function taipeiParts(date) {
  const parts = new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei", month: "numeric", day: "numeric", weekday: "narrow", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value ?? "";
  return { md: `${get("month")}/${get("day")}`, weekday: get("weekday"), hm: `${get("hour")}:${get("minute")}` };
}

function toSession(raw) {
  const startsAt = new Date(raw.start);
  const start = taipeiParts(startsAt);
  const end = taipeiParts(new Date(startsAt.getTime() + EVENT.durationMinutes * 60e3));
  return {
    id: raw.id,
    startsAt,
    md: start.md,
    weekday: start.weekday,
    date: `${start.md}（${start.weekday}）`,
    time: `${start.hm}–${end.hm}`,
    deadline: `${start.md}（${start.weekday}）${start.hm}`,
    lineUrl: safeLineUrl(raw.line),
  };
}

// 開放期間、最多 2 場、遞補規則跟 Apps Script openSessions 一致；test 場只有網址帶 ?test=1 才看得到
function pickSessions({ source, sessions }) {
  const now = Date.now();
  return sessions
    .filter((raw) => /^s\d{4}$/.test(raw?.id || "") && !Number.isNaN(new Date(raw.start).getTime()))
    .filter((raw) => source === "sheet" || (!raw.test === !TEST && new Date(`${raw.open}T00:00:00+08:00`).getTime() <= now))
    .filter((raw) => now < new Date(raw.start).getTime())
    .sort((a, b) => new Date(a.start) - new Date(b.start))
    .slice(0, EVENT.maxSessions)
    .map(toSession);
}

function selectedSession() {
  return state.sessions.find((session) => session.id === state.selectedId) ?? null;
}

function renderSessionsEmpty() {
  qs("[data-sessions]").innerHTML = '<div class="hts-state"><b>目前沒有開放報名的場次</b>新場次公布後會在這裡開放報名，請稍後再回來看看。</div>';
  qs("[data-form-body]").hidden = true;
  qs("[data-countdown-row]").hidden = true;
  qs("[data-next-session]").textContent = "即將公布";
}

function renderSessionsError() {
  qs("[data-sessions]").innerHTML = '<div class="hts-state"><b>場次載入失敗</b>請檢查網路後再試一次。<br><button class="ds-btn ds-btn-outline ds-btn-md" type="button" data-retry>重新載入</button></div>';
  qs("[data-form-body]").hidden = true;
  qs("[data-next-session]").textContent = "—";
  qs("[data-retry]").addEventListener("click", () => loadEvent());
}

function renderSessions() {
  qs("[data-sessions]").innerHTML = state.sessions.map((session) => {
    const checked = session.id === state.selectedId;
    return `<button type="button" class="hts-session" role="radio" aria-checked="${checked}" tabindex="${checked ? 0 : -1}" data-session-id="${escapeHtml(session.id)}">
      <span class="hts-day"><b>${escapeHtml(session.md)}</b><small>週${escapeHtml(session.weekday)}</small></span>
      <span class="hts-time"><b>${escapeHtml(session.time)}</b><span>線上直播 ${EVENT.durationMinutes} 分鐘</span></span><i class="hts-pick" aria-hidden="true"></i></button>`;
  }).join("");

  const session = selectedSession();
  const items = [`日期：${session.date}`, `時間：${session.time}`, ...EVENT.highlights];
  qs("[data-session-info]").innerHTML = `<h3>【${escapeHtml(EVENT.course)}】${escapeHtml(session.date)}直播體驗課</h3><ul>${
    items.map((text) => `<li><span class="icon_check" aria-hidden="true"></span>${escapeHtml(text)}</li>`).join("")
  }</ul>`;
  qs("[data-deadline]").textContent = `報名截止：${session.deadline}`;
}

async function loadEvent() {
  qs("[data-sessions]").innerHTML = '<div class="hts-session-skel" aria-label="載入場次中"></div>';
  try {
    state.sessions = pickSessions(await loadOpenSessions({ sessionsUrl: EVENT.sessionsUrl, sheetUrl: EVENT.sheetUrl, test: TEST }));
  } catch {
    return renderSessionsError();
  }
  if (!state.sessions.length) return renderSessionsEmpty();
  state.selectedId = state.sessions[0].id;
  const first = state.sessions[0];
  qs("[data-next-session]").textContent = `${first.date} ${first.time}`;
  qs("[data-list-price]").textContent = `NT$${EVENT.listPrice.toLocaleString("zh-TW")}`;
  qs("[data-countdown-row]").hidden = false;
  renderSessions();
  qs("[data-form-body]").hidden = false;
  tick();
}

function tick() {
  const first = state.sessions[0];
  if (!first) return;
  const pad = (n) => String(n).padStart(2, "0");
  const s = Math.max(0, Math.floor((first.startsAt - Date.now()) / 1000));
  const d = Math.floor(s / 86400);
  qs("[data-countdown]").textContent = `${d ? `${d} 天 ` : ""}${pad(Math.floor((s % 86400) / 3600))} : ${pad(Math.floor((s % 3600) / 60))} : ${pad(s % 60)}`;
}

async function renderSignupCount() {
  const count = await loadSignupCount(EVENT.sheetUrl);
  if (!(count > 0)) return;
  qs("[data-joined-count]").textContent = count.toLocaleString("zh-TW");
  qs("[data-joined]").hidden = false;
}

function setupSessionPicker() {
  const container = qs("[data-sessions]");
  const choose = (id, focus) => {
    state.selectedId = id;
    renderSessions();
    if (focus) qs(`[data-session-id="${CSS.escape(id)}"]`, container)?.focus();
  };
  container.addEventListener("click", (event) => {
    const button = event.target.closest("[data-session-id]");
    if (button) choose(button.dataset.sessionId, true);
  });
  container.addEventListener("keydown", (event) => {
    if (!["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"].includes(event.key) || !state.sessions.length) return;
    event.preventDefault();
    const ids = state.sessions.map((session) => session.id);
    const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : -1;
    choose(ids[(ids.indexOf(state.selectedId) + step + ids.length) % ids.length], true);
  });
}

function validate(form) {
  const rules = {
    name: () => form.name.value.trim().length > 0,
    // 台灣手機須 09 開頭共 10 碼（選了 +886 可省略開頭 0）；其他國碼 6–11 碼
    phone: () => (form.cc.value === "+886" ? /^0?9\d{8}$/ : /^\d{6,11}$/).test(form.phone.value.replace(/[\s-]/g, "")),
    email: () => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.value.trim()),
  };
  let ok = true;
  for (const [key, rule] of Object.entries(rules)) {
    const invalid = !rule();
    form[key].closest(".hts-field").classList.toggle("is-invalid", invalid);
    form[key].setAttribute("aria-invalid", String(invalid));
    ok &&= !invalid;
  }
  return ok;
}

function setupForm() {
  const form = qs("[data-form]");
  const submitButton = qs("[data-submit]");
  const submitError = qs("[data-submit-error]");
  const resetButton = () => {
    submitButton.disabled = false;
    submitButton.textContent = "立即免費報名";
  };

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    submitError.hidden = true;
    if (!validate(form)) return qs(".is-invalid input", form)?.focus();
    const session = selectedSession();
    if (!session) return;
    // 隱藏欄位只有機器人會填：假裝成功但不寫入
    if (form.website.value) return showDone({ text: "報名完成！", lineUrl: session.lineUrl });

    const params = new URLSearchParams(location.search);
    const kol = kolRef();
    submitButton.disabled = true;
    submitButton.textContent = "報名中…";
    let result;
    try {
      result = await submitRegistration(EVENT.sheetUrl, {
        sessionId: session.id,
        sessionLabel: `${session.date} ${session.time}`,
        name: form.name.value.trim(),
        cc: form.cc.value,
        phone: form.phone.value.replace(/[\s-]/g, ""),
        email: form.email.value.trim(),
        agree: true,
        website: form.website.value,
        utm_source: params.get("utm_source") || "",
        utm_medium: params.get("utm_medium") || "",
        utm_campaign: params.get("utm_campaign") || "",
        utm_content: params.get("utm_content") || "",
        kol: kol?.kol || "",
        page: location.href,
      });
    } catch {
      submitError.textContent = "報名沒有送出成功，請稍後再試一次。";
      submitError.hidden = false;
      return resetButton();
    }

    const text = `你已報名 ${session.date} ${session.time}，專屬直播連結會傳到 LINE。`;
    if (!result.duplicate) await trackSignup(session);
    if (!result.token) return showDone({ text, lineUrl: session.lineUrl });

    writeJson(sessionStorage, DONE_KEY, { text, lineUrl: session.lineUrl });
    if (EVENT.liffId && IN_APP && MOBILE) return showOpenLine(result.token);
    // LINE 登入＋加好友（bot_prompt），回到本頁時用 state 對回這筆報名；LINE 不允許被嵌入，要整頁跳
    submitButton.textContent = "前往 LINE 領取直播連結…";
    location.href = lineAuthUrl(result.token);
  });
}

function lineAuthUrl(token) {
  const auth = new URLSearchParams({
    response_type: "code",
    client_id: EVENT.lineLoginChannelId,
    redirect_uri: LINE_CALLBACK,
    state: token,
    scope: "profile openid",
    bot_prompt: "aggressive",
  });
  return `https://access.line.me/oauth2/v2.1/authorize?${auth}`;
}

// 內建瀏覽器：要學員親手點按鈕才叫得起 LINE App（自動跳轉會被擋）；LINE App 裡打開 LIFF 頁再走同一套 LINE 登入，已登入所以不用帳密
function showOpenLine(token) {
  showDone({ text: "", lineUrl: "" });
  qs("[data-done-title]").textContent = "最後一步：前往 LINE 領取直播連結";
  qs("[data-done-text]").textContent = "點下方按鈕會打開 LINE，按「許可」並加入好友，專屬直播連結就會傳到你的 LINE。";
  qsa("[data-line-link]").forEach((link) => {
    link.href = `line://app/${EVENT.liffId}?t=${encodeURIComponent(token)}`;
    link.target = "_self";
    link.textContent = "前往 LINE 領取直播連結";
  });
  const fallback = document.createElement("a");
  fallback.className = "hts-line-fallback";
  fallback.href = lineAuthUrl(token);
  fallback.textContent = "沒有打開 LINE？改用網頁登入 LINE";
  qs(".hts-done").append(fallback);
}

// LIFF 頁（LINE App 內）：帶著報名 token 直接走 LINE 登入；LIFF 第一次轉址會把 ?t= 包在 liff.state 裡
function liffToken() {
  const params = new URLSearchParams(location.search);
  if (params.has("state")) return "";
  let token = params.get("t");
  const liffState = params.get("liff.state");
  if (!token && liffState) token = new URLSearchParams(liffState.slice(liffState.indexOf("?") + 1)).get("t");
  return /^[0-9a-f-]{36}$/i.test(token || "") ? token : "";
}

// GTM 依此事件送 Meta Pixel webinar_signup；等 tag 跑完再跳轉，免得請求被中斷。只帶課程與場次，不帶個資
function trackSignup(session) {
  if (!window.google_tag_manager) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 1500);
    window.dataLayer.push({
      event: "webinar_signup",
      webinar_course: EVENT.courseKey,
      webinar_session: session.id,
      eventCallback: () => { clearTimeout(timer); resolve(); },
      eventTimeout: 1500,
    });
  });
}

function setLineLinks(href) {
  qsa("[data-line-link]").forEach((link) => { link.href = href || EVENT.lineOaUrl; });
}

function showDone({ text, lineUrl }) {
  qs("[data-done-text]").textContent = text;
  setLineLinks(lineUrl);
  qs("[data-form]").hidden = true;
  qs("[data-done]").hidden = false;
  qsa("[data-m-pre]").forEach((element) => { element.hidden = true; });
  qs("[data-m-post]").hidden = false;
}

// LINE 登入回來：Apps Script 用授權碼換 userId、寫 BotBonnie 參數並推送帶專屬連結的訊息
async function handleLineCallback() {
  const params = new URLSearchParams(location.search);
  if (!params.has("state")) return;
  const saved = readJson(sessionStorage, DONE_KEY) || {};
  showDone({ text: saved.text || "報名完成！", lineUrl: saved.lineUrl });
  history.replaceState(null, "", LINE_CALLBACK + location.hash);
  qs("#hts-signup-anchor").scrollIntoView();
  if (!params.has("code")) return; // 學員取消 LINE 授權：報名已成立，留在完成畫面讓他手動加好友

  const lineButton = qs(".hts-done [data-line-link]");
  const stickyButton = qs("[data-m-post]");
  qs("[data-done-title]").textContent = "正在傳送專屬直播連結";
  qs("[data-done-text]").textContent = "約需 5 秒，完成後會自動打開 LINE 聊天室。";
  lineButton.hidden = true;
  // 換 userId＋推送要 5～6 秒：手機要把面板打開才看得到進度；底部按鈕先藏起來，免得學員點到 BB 好友連結又收到一則
  stickyButton.hidden = true;
  if (sheetQuery.matches) setSheet(true);
  let result = { pushed: false, line: "" };
  try {
    result = await exchangeLineCode(EVENT.sheetUrl, { code: params.get("code"), state: params.get("state"), redirectUri: LINE_CALLBACK });
  } catch { /* 換不到就走加好友連結 */ }

  if (result.pushed) {
    qs("[data-done-title]").textContent = "直播連結已送出";
    qs("[data-done-text]").textContent = "專屬直播連結已傳到你的 LINE，請打開 LINE 查看。";
    [lineButton, stickyButton].forEach((link) => { link.textContent = "打開 LINE 查看直播連結"; link.target = MOBILE ? "_self" : "_blank"; link.hidden = false; });
    setLineLinks(EVENT.lineChatUrl);
    if (MOBILE) location.href = EVENT.lineChatUrl; // 已是好友，直接開聊天室
    return;
  }
  stickyButton.hidden = false;
  // 推不到（沒加好友或封鎖）：改走 BotBonnie 好友連結，加好友後會收到帶連結的訊息；電腦版點了會出現 QR code
  setLineLinks(safeLineUrl(result.line) || saved.lineUrl);
  qs("[data-done-title]").textContent = "最後一步：加入官方 LINE";
  qs("[data-done-text]").textContent = "加入官方 LINE 好友，就會收到你的專屬直播連結。";
  lineButton.hidden = false;
}

const sheetQuery = matchMedia("(max-width: 991.98px)");

function setSheet(open) {
  document.body.classList.toggle("hts-sheet-open", open);
  if (open) qs(".hts-sheet-close").focus();
}

function setupNavigation() {
  qsa("[data-go-signup]").forEach((button) => button.addEventListener("click", () => {
    if (sheetQuery.matches) return setSheet(true);
    qs("#hts-signup-anchor").scrollIntoView({ behavior: "smooth", block: "start" });
  }));
  qsa("[data-sheet-close]").forEach((element) => element.addEventListener("click", () => setSheet(false)));

  qsa(".hts-tabbar .ds-tab").forEach((tab) => tab.addEventListener("click", () => {
    qsa(".hts-tabbar .ds-tab").forEach((item) => item.classList.toggle("is-active", item === tab));
    document.getElementById(tab.dataset.jump).scrollIntoView({ behavior: "smooth" });
  }));

  const pageUrl = `${location.origin}${location.pathname}`;
  qs("[data-share-line]").href = `https://social-plugins.line.me/lineit/share?url=${encodeURIComponent(pageUrl)}`;
  qs("[data-share-fb]").href = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(pageUrl)}`;
  qs("[data-share-copy]").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    await navigator.clipboard.writeText(pageUrl);
    button.textContent = "已複製";
  });
}

function getLoginHref() {
  return `https://www.pressplay.cc/member/login?next_url=${encodeURIComponent(location.href)}`;
}

function setMemberState({ authenticated, member }) {
  document.body.classList.remove("is-member-loading");
  qsa("[data-login-link]").forEach((link) => { link.href = getLoginHref(); });
  qsa("[data-guest-only]").forEach((element) => { element.hidden = authenticated; });
  qsa("[data-member-only]").forEach((element) => { element.hidden = !authenticated; });

  if (!authenticated || !member) return;
  qsa("[data-member-name]").forEach((element) => { element.textContent = member.name; });
  if (member.avatar) {
    qsa("[data-member-avatar]").forEach((image) => {
      image.src = member.avatar;
      image.alt = `${member.name}的會員頭像`;
    });
  }
}

function setupDropdowns() {
  qsa("[data-dropdown-button]").forEach((button) => {
    const container = button.closest(".header-drop-down");
    button.addEventListener("click", () => {
      const open = !container.classList.contains("show");
      container.classList.toggle("show", open);
      button.setAttribute("aria-expanded", String(open));
    });
  });
  document.addEventListener("click", (event) => {
    qsa(".header-drop-down.show").forEach((container) => {
      if (container.contains(event.target)) return;
      container.classList.remove("show");
      qs("[data-dropdown-button]", container).setAttribute("aria-expanded", "false");
    });
  });
}

function setupDrawer() {
  const button = qs("[data-drawer-toggle]");
  const drawer = qs("#pp-mobile-drawer");
  const setOpen = (open) => {
    drawer.hidden = !open;
    drawer.classList.toggle("is-open", open);
    button.setAttribute("aria-expanded", String(open));
    button.setAttribute("aria-label", open ? "關閉選單" : "開啟選單");
    qs("[data-menu-icon]", button).className = open ? "icon_x" : "icon_list";
  };
  button.addEventListener("click", () => setOpen(drawer.hidden));
  qs("[data-drawer-close]", drawer).addEventListener("click", () => setOpen(false));
  return setOpen;
}

function setupEscape(closeDrawer) {
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    setSheet(false);
    closeDrawer(false);
    qsa(".header-drop-down.show").forEach((container) => container.classList.remove("show"));
  });
}

async function initialize() {
  const token = liffToken();
  if (token) return location.replace(lineAuthUrl(token));
  setupDropdowns();
  setupEscape(setupDrawer());
  setupNavigation();
  setupSessionPicker();
  setupForm();
  kolRef();
  await handleLineCallback();
  loadEvent();
  renderSignupCount();
  setInterval(tick, 1000);
  setMemberState(await loadMemberInfo());
}

initialize();
