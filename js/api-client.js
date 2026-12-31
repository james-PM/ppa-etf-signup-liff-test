const MEMBER_INFO_PATH = "/member/info";
const APPROVED_GATEWAY_ORIGINS = new Set([
  "http://127.0.0.1:8787",
  "https://event-gate.pressplay.cc",
]);
const APPROVED_SERVICE_PREFIXES = new Set(["/og"]);
const MEMBER_IMAGE_HOST_ALLOWLIST = new Set(["media.pressplay.cc", "static.pressplay.cc"]);
const REQUEST_TIMEOUT_MS = 8000;

const deviceId = globalThis.crypto?.randomUUID?.() ?? `sandbox-${Date.now().toString(36)}`;

function createPressPlayHeaders() {
  return {
    Accept: "application/json, text/plain, */*",
    "X-Requested-With": "XMLHttpRequest",
    "PP-APP-VER": "1.0",
    "PP-DEVICE-ID": deviceId,
    "PP-LOCALE": "zh-TW",
    "PP-OS": "Web",
    "PP-OS-VER": "1.0",
    "PP-REGION": "TW",
    "PP-TIMEZONE": "Asia/Taipei",
    "PP-TIMEZONE-OFFSET": "-480",
  };
}

function getRuntimeConfig() {
  const config = globalThis.PPA_RUNTIME_CONFIG;
  if (!config || typeof config !== "object") {
    throw new Error("PPA runtime config is missing");
  }
  if (!new Set(["development", "production"]).has(config.environment)) {
    throw new Error(`Unsupported deployment origin: ${location.origin}`);
  }
  if (config.environment === "production" && location.protocol !== "https:") {
    throw new Error("Production API requests require HTTPS");
  }
  return config;
}

function getGatewayRoute(service) {
  const config = getRuntimeConfig();
  const origin = new URL(config.gatewayOrigin).origin;
  const prefix = config.servicePrefixes?.[service];
  if (origin !== config.gatewayOrigin || !APPROVED_GATEWAY_ORIGINS.has(origin)) {
    throw new Error("Unapproved gateway origin");
  }
  if (typeof prefix !== "string" || !APPROVED_SERVICE_PREFIXES.has(prefix)) {
    throw new Error(`Unapproved gateway service: ${service}`);
  }
  return { origin, prefix };
}

function getPageCookieName() {
  const pageKey = `${location.origin}${location.pathname}`;
  let hash = 0;
  for (let index = 0; index < pageKey.length; index += 1) {
    hash = ((hash << 5) - hash + pageKey.charCodeAt(index)) | 0;
  }
  return `pp_dev_cookie_${Math.abs(hash)}`;
}

function readPageCookie() {
  const name = `${getPageCookieName()}=`;
  const pair = document.cookie.split("; ").find((item) => item.startsWith(name));
  return pair ? decodeURIComponent(pair.slice(name.length)) : null;
}

function writePageCookie(value) {
  document.cookie = `${getPageCookieName()}=${encodeURIComponent(value)}; Path=/; SameSite=Strict`;
  if (readPageCookie() !== value) {
    throw new Error("目前瀏覽器不允許此頁面寫入暫存 Cookie，請使用 localhost 預覽");
  }
}

let developmentCookiePrompted = false;

function getDevelopmentCookie() {
  const storedCookie = readPageCookie();
  if (storedCookie) return storedCookie;
  if (developmentCookiePrompted) return "";
  developmentCookiePrompted = true;

  const input = window.prompt(
    "目前是本機測試環境。若要預覽會員 Header，請貼上 PressPlay Cookie；只看訪客版可取消。Cookie 只保留在此頁面的暫存 Cookie。",
  );
  const cookie = input?.trim() || "";
  if (cookie) writePageCookie(cookie);
  return cookie;
}

function buildRequestUrl(service, path) {
  if (!path.startsWith("/")) throw new Error("PressPlay API path must be relative");
  const gateway = getGatewayRoute(service);
  return `${gateway.origin}${gateway.prefix}${path}`;
}

async function requestPressPlay(service, path, { signal } = {}) {
  const headers = createPressPlayHeaders();
  const config = getRuntimeConfig();
  const production = config.environment === "production";

  if (!production) {
    const cookie = getDevelopmentCookie();
    if (cookie) headers["X-PressPlay-Cookie"] = cookie;
  }

  const response = await fetch(buildRequestUrl(service, path), {
    credentials: production ? "include" : "omit",
    headers,
    signal,
  });

  if (!response.ok) throw new Error(`PressPlay API returned ${response.status}`);

  try {
    return await response.json();
  } catch {
    throw new Error("PressPlay API returned invalid JSON");
  }
}

function safeUrl(value, allowedHosts) {
  if (typeof value !== "string" || value === "") return "";
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !allowedHosts.has(url.hostname)) return "";
    return url.href;
  } catch {
    return "";
  }
}

// 只取暱稱與頭像；Email 等其他會員欄位不讀、不顯示
function mapMember(member) {
  if (!member || typeof member !== "object") return null;
  const hasMemberIdentity = [member.member_id, member.nickname, member.head_photo]
    .some((value) => (typeof value === "string" && value !== "") || typeof value === "number");
  if (!hasMemberIdentity) return null;

  return {
    name: typeof member.nickname === "string" && member.nickname.trim() ? member.nickname.trim() : "PressPlay 會員",
    avatar: safeUrl(member.head_photo, MEMBER_IMAGE_HOST_ALLOWLIST),
  };
}

export async function loadMemberInfo() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const payload = await requestPressPlay("member", MEMBER_INFO_PATH, { signal: controller.signal });
    const member = mapMember(payload?.memberInfo);
    return { authenticated: Boolean(member), member };
  } catch {
    return { authenticated: false, member: null };
  } finally {
    clearTimeout(timeout);
  }
}

const SHEET_HOST_ALLOWLIST = new Set(["script.google.com"]);
const SESSIONS_HOST_ALLOWLIST = new Set(["james-pm.github.io"]);

async function fetchJson(url, init = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

function sheetEndpoint(sheetUrl) {
  const url = safeUrl(sheetUrl, SHEET_HOST_ALLOWLIST);
  if (!url) throw new Error("Unapproved Apps Script endpoint");
  return url;
}

// Apps Script 不回應 OPTIONS，用 text/plain 送 JSON 字串避開 CORS preflight
function postSheet(sheetUrl, body) {
  return fetchJson(sheetEndpoint(sheetUrl), {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(body),
  });
}

// 寫入課程團隊 Google Sheet 並向 WebinarJam 註冊；token 用來在 LINE 登入回來後對回這筆報名
export async function submitRegistration(sheetUrl, input) {
  const payload = await postSheet(sheetUrl, input);
  if (!payload?.ok) throw new Error(payload?.error || "Registration was not saved");
  return { duplicate: payload.dup === true, token: typeof payload.token === "string" ? payload.token : "" };
}

// LINE 授權碼交給 Apps Script 換 userId、寫 BotBonnie 參數並推送專屬直播連結
export async function exchangeLineCode(sheetUrl, { code, state, redirectUri }) {
  const payload = await postSheet(sheetUrl, { action: "line", code, state, redirect_uri: redirectUri });
  return { pushed: payload?.pushed === true, line: typeof payload?.line === "string" ? payload.line : "" };
}

// 開放中的場次：先讀 GitHub Pages 靜態檔（快），失敗才問 Apps Script（冷啟動可能要 10 秒）
export async function loadOpenSessions({ sessionsUrl, sheetUrl, test }) {
  try {
    const url = safeUrl(sessionsUrl, SESSIONS_HOST_ALLOWLIST);
    if (!url) throw new Error("Unapproved sessions endpoint");
    const payload = await fetchJson(url, { cache: "no-cache" }, 8000);
    if (!Array.isArray(payload?.sessions)) throw new Error("Invalid sessions file");
    return { source: "static", sessions: payload.sessions };
  } catch {
    const payload = await fetchJson(`${sheetEndpoint(sheetUrl)}?action=sessions${test ? "&test=1" : ""}`);
    return { source: "sheet", sessions: Array.isArray(payload?.sessions) ? payload.sessions : [] };
  }
}

// 累計報名人數（不分場次、同 Email 算一人）；讀不到回 0
export async function loadSignupCount(sheetUrl) {
  try {
    const payload = await fetchJson(`${sheetEndpoint(sheetUrl)}?action=count`, {}, 10000);
    return Number.isFinite(payload?.count) ? payload.count : 0;
  } catch {
    return 0;
  }
}
