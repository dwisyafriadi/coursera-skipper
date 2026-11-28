// ============================================================================
// Course Auto-Skipper + AI Solver (content.js)
// Fitur: Live Debug HUD, Video 16x, Auto-Check Reading (+ API Fallback),
//        In-Video Question AI, Practice/Graded Quiz AI, Auto-Stop Lab.
// ============================================================================

let loopTimer = null;
let isBusyAsync = false;
let isRunningState = false;

// State per navigasi URL agar tidak double-next atau terjebak loop
let currentItemKey = "";
let itemTicks = 0;
let lastNextUrl = "";
let lastNextAt = 0;

const completedSupplements = new Set();
const readingClickTick = new Map();
const quizAttemptsByPath = new Map();
const answeredQuizSignatures = new Set();
const apiCache = { userId: null, courses: {} };

const MAX_QUIZ_ATTEMPTS = 3;
const stats = { videos: 0, readings: 0, aiSolved: 0, nextClicks: 0 };
let countedVideoUrl = "";
const instantSkipAttempted = new Set();
const instantSkipFallback16x = new Set();
const videoApiCompleted = new Set();
let videoSpeedSample = { key: "", time: 0, at: 0 };
let lastQuizActionAt = 0;

// ============================================================================
// 1. FLOATING DEBUG HUD & STRUCTURED LOGGER
// ============================================================================
let lastStepText = "";
let lastLogMessage = "";

function ensureDebugHUD() {
  if (document.getElementById("cs-debug-hud") || !document.body) return;

  const minimized = sessionStorage.getItem("cs_hud_min") === "1";
  const hud = document.createElement("div");
  hud.id = "cs-debug-hud";
  hud.innerHTML = `
    <style>
      #cs-debug-hud {
        position: fixed;
        right: 16px;
        bottom: 16px;
        width: 330px;
        z-index: 2147483647;
        background: rgba(24, 24, 27, 0.95);
        color: #f4f4f5;
        border: 1px solid #3f3f46;
        border-radius: 10px;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
        font-family: ui-monospace, SFMono-Regular, Consolas, system-ui, sans-serif;
        font-size: 11px;
        line-height: 1.4;
        overflow: hidden;
        backdrop-filter: blur(6px);
      }
      #cs-debug-hud * { box-sizing: border-box; }
      .cs-hdr {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 7px 10px;
        background: #27272a;
        border-bottom: 1px solid #3f3f46;
        user-select: none;
      }
      .cs-title { font-weight: 700; font-size: 11.5px; display: flex; align-items: center; gap: 6px; }
      .cs-badge {
        padding: 1px 6px;
        border-radius: 99px;
        font-size: 10px;
        font-weight: 700;
        background: #52525b;
        color: #fff;
      }
      .cs-badge.on { background: #16a34a; }
      .cs-badge.warn { background: #d97706; }
      .cs-actions { display: flex; gap: 4px; }
      .cs-btn {
        background: #3f3f46;
        color: #e4e4e7;
        border: none;
        border-radius: 4px;
        padding: 2px 6px;
        font-size: 10px;
        cursor: pointer;
        font-weight: 600;
      }
      .cs-btn:hover { background: #52525b; }
      .cs-btn.toggle-on { background: #dc2626; color: #fff; }
      .cs-btn.toggle-off { background: #2563eb; color: #fff; }
      .cs-body { padding: 8px 10px; }
      #cs-debug-hud.min .cs-body { display: none; }
      .cs-step {
        padding: 5px 7px;
        background: #1f1f23;
        border: 1px solid #3f3f46;
        border-radius: 5px;
        color: #93c5fd;
        margin-bottom: 6px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .cs-stats {
        display: flex;
        justify-content: space-between;
        color: #a1a1aa;
        font-size: 10.5px;
        margin-bottom: 6px;
        padding: 0 2px;
      }
      .cs-logs {
        max-height: 145px;
        overflow-y: auto;
        background: #09090b;
        border: 1px solid #27272a;
        border-radius: 5px;
        padding: 5px 6px;
      }
      .cs-log-line { margin-bottom: 2px; word-break: break-word; }
      .cs-log-info { color: #d4d4d8; }
      .cs-log-ok { color: #4ade80; }
      .cs-log-warn { color: #fbbf24; }
      .cs-log-err { color: #f87171; }
      .cs-ts { color: #71717a; margin-right: 4px; }
    </style>
    <div class="cs-hdr">
      <div class="cs-title">
        <span>⚡ Auto-Skip</span>
        <span id="cs-hud-badge" class="cs-badge">OFF</span>
      </div>
      <div class="cs-actions">
        <button id="cs-hud-toggle" class="cs-btn toggle-off">Start</button>
        <button id="cs-hud-clear" class="cs-btn" title="Bersihkan log">Clear</button>
        <button id="cs-hud-min" class="cs-btn" title="Minimize/Expand">${minimized ? "+" : "—"}</button>
      </div>
    </div>
    <div class="cs-body">
      <div id="cs-hud-step" class="cs-step">Menunggu instruksi...</div>
      <div id="cs-hud-stats" class="cs-stats">🎬 0 | 📖 0 | 🤖 0 | ⏭ 0</div>
      <div id="cs-hud-logs" class="cs-logs"></div>
    </div>
  `;

  if (minimized) hud.classList.add("min");
  document.body.appendChild(hud);

  hud.querySelector("#cs-hud-toggle").addEventListener("click", () => {
    if (isRunningState) {
      stopLoop();
    } else {
      startLoop();
    }
  });

  hud.querySelector("#cs-hud-clear").addEventListener("click", () => {
    const logsEl = document.getElementById("cs-hud-logs");
    if (logsEl) logsEl.innerHTML = "";
    lastLogMessage = "";
  });

  hud.querySelector("#cs-hud-min").addEventListener("click", (e) => {
    const isMin = hud.classList.toggle("min");
    sessionStorage.setItem("cs_hud_min", isMin ? "1" : "0");
    e.currentTarget.textContent = isMin ? "+" : "—";
  });

  syncHUDState();
}

function syncHUDState(warnBadgeText = "") {
  ensureDebugHUD();
  const badge = document.getElementById("cs-hud-badge");
  const toggle = document.getElementById("cs-hud-toggle");
  const statsEl = document.getElementById("cs-hud-stats");
  if (!badge || !toggle || !statsEl) return;

  if (warnBadgeText) {
    badge.textContent = warnBadgeText;
    badge.className = "cs-badge warn";
  } else if (isRunningState) {
    badge.textContent = "AKTIF";
    badge.className = "cs-badge on";
  } else {
    badge.textContent = "OFF";
    badge.className = "cs-badge";
  }

  toggle.textContent = isRunningState ? "Stop" : "Start";
  toggle.className = isRunningState ? "cs-btn toggle-on" : "cs-btn toggle-off";
  statsEl.textContent = `🎬 Video: ${stats.videos} | 📖 Bacaan: ${stats.readings} | 🤖 AI: ${stats.aiSolved} | ⏭ Next: ${stats.nextClicks}`;
}

function setStepStatus(stepText) {
  ensureDebugHUD();
  const stepEl = document.getElementById("cs-hud-step");
  if (stepEl) {
    stepEl.textContent = stepText;
    stepEl.title = stepText;
  }
  lastStepText = stepText;
}

function debugLog(level, message) {
  ensureDebugHUD();
  const prefix = `[Auto-Skipper][${level.toUpperCase()}]`;
  // Pakai console.log agar log status/warn di HUD tidak membanjiri kartu 'Errors' di chrome://extensions
  console.log(prefix, message);

  // Hindari spam baris identik berturut-turut di panel HUD
  if (message === lastLogMessage) return;
  lastLogMessage = message;

  const logsEl = document.getElementById("cs-hud-logs");
  if (!logsEl) return;

  const now = new Date().toTimeString().slice(0, 8);
  const row = document.createElement("div");
  row.className = `cs-log-line cs-log-${level}`;
  const tsSpan = document.createElement("span");
  tsSpan.className = "cs-ts";
  tsSpan.textContent = `[${now}]`;
  row.appendChild(tsSpan);
  row.appendChild(document.createTextNode(message));
  logsEl.appendChild(row);

  while (logsEl.children.length > 50) {
    logsEl.removeChild(logsEl.firstChild);
  }
  logsEl.scrollTop = logsEl.scrollHeight;
  syncHUDState();
}

// ============================================================================
// 2. DOM & REACT INTERACTION HELPERS
// ============================================================================
function isInsideIgnoredUI(el) {
  if (!el) return true;
  if (el.closest("#cs-debug-hud")) return true;
  // Jangan klik/baca status "Completed" dari daftar modul sidebar kiri Coursera
  if (
    el.closest(
      'nav[aria-label*="Course"], nav[aria-label*="Kursus"], [data-testid*="sidebar"], [class*="ItemNavigation"], [class*="rc-LessonCollection"]'
    )
  ) {
    return true;
  }
  return false;
}

function isVisible(el) {
  if (!el || el.closest("#cs-debug-hud")) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  const style = window.getComputedStyle(el);
  return style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0";
}

function isDisabled(el) {
  if (!el) return true;
  return (
    el.disabled === true ||
    el.getAttribute("aria-disabled") === "true" ||
    el.classList.contains("cds-button-disabled") ||
    el.classList.contains("is-disabled")
  );
}

function normalizeText(el) {
  return ((el?.textContent || "") + " " + (el?.getAttribute?.("aria-label") || ""))
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function smartClick(el) {
  if (!el) return false;
  try {
    el.scrollIntoView({ block: "center", inline: "nearest" });
  } catch (_) {}

  ["mouseover", "mousedown", "mouseup"].forEach((type) => {
    el.dispatchEvent(
      new MouseEvent(type, { view: window, bubbles: true, cancelable: true, buttons: 1 })
    );
  });
  el.click();
  return true;
}

function setNativeInputValue(el, value) {
  el.focus?.();
  const proto =
    el.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
  if (descriptor && descriptor.set) {
    descriptor.set.call(el, String(value));
  } else {
    el.value = String(value);
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  el.dispatchEvent(new Event("blur", { bubbles: true }));
}

function fillEssayEditor(el, text) {
  if (!el) return false;
  const val = String(text || "").trim();
  if (!val) return false;

  if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") {
    setNativeInputValue(el, val);
    return true;
  }

  // Rich Text Editor Coursera (Slate.js / ProseMirror / Draft.js / contenteditable)
  try {
    el.focus();
    const sel = window.getSelection?.();
    if (sel && document.createRange) {
      const range = document.createRange();
      range.selectNodeContents(el);
      sel.removeAllRanges();
      sel.addRange(range);
    }
    if (typeof document.execCommand === "function") {
      document.execCommand("insertText", false, val);
    }
  } catch (_) {}

  // Fallback jika execCommand tidak mengisi DOM
  const currentText = (el.innerText || el.textContent || "").trim();
  if (currentText.length < Math.min(10, val.length)) {
    el.innerText = val;
    try {
      el.dispatchEvent(
        new InputEvent("input", { bubbles: true, inputType: "insertText", data: val })
      );
    } catch (_) {
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }
  el.dispatchEvent(new Event("blur", { bubbles: true }));
  return true;
}

function getEditableTextValue(el) {
  if (!el) return "";
  if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") {
    return (el.value || "").trim();
  }
  return (el.innerText || el.textContent || "").trim();
}

function isExtensionContextAlive() {
  try {
    return Boolean(chrome?.runtime?.id);
  } catch (_) {
    return false;
  }
}

function handleContextInvalidated() {
  isRunningState = false;
  if (loopTimer) {
    clearInterval(loopTimer);
    loopTimer = null;
  }
  setStepStatus("🔄 Ekstensi baru di-reload — tekan F5 di tab ini!");
  debugLog("warn", "Ekstensi diperbarui. Tekan F5 (Refresh) pada tab Coursera ini untuk melanjutkan.");
  syncHUDState("REFRESH F5");
}

function sendRuntimeMessage(payload) {
  return new Promise((resolve, reject) => {
    if (!isExtensionContextAlive()) {
      handleContextInvalidated();
      reject(new Error("Ekstensi baru di-reload — tekan F5 di tab ini."));
      return;
    }
    try {
      chrome.runtime.sendMessage(payload, (response) => {
        if (chrome.runtime.lastError) {
          const msg = chrome.runtime.lastError.message || "";
          if (msg.includes("Extension context invalidated")) {
            handleContextInvalidated();
          }
          reject(new Error(msg));
        } else {
          resolve(response);
        }
      });
    } catch (err) {
      if (String(err?.message || "").includes("Extension context invalidated")) {
        handleContextInvalidated();
      }
      reject(err);
    }
  });
}

function pauseForManualWork(reason) {
  stopLoop();
  setStepStatus(`🛑 Berhenti: ${reason}`);
  debugLog("warn", `Auto-Stop (tab ini saja) — ${reason} Silakan kerjakan bagian ini.`);
  syncHUDState("LAB/MANUAL");
}

// ============================================================================
// 3. COURSERA SUPPLEMENT COMPLETION (DOM + INTERNAL API FALLBACK)
// ============================================================================
async function getCsrfToken() {
  const cookieMatch = document.cookie.match(/(?:^|;\s*)CSRF3-Token=([^;]+)/);
  if (cookieMatch) return decodeURIComponent(cookieMatch[1]);
  try {
    const res = await sendRuntimeMessage({ action: "GET_CSRF_TOKEN" });
    return res?.token || "";
  } catch (_) {
    return "";
  }
}

async function ensureCourseraUserId() {
  if (apiCache.userId) return apiCache.userId;
  const userRes = await fetch("https://www.coursera.org/api/adminUserPermissions.v1?q=my", {
    credentials: "include",
  });
  if (userRes.ok) {
    const userData = await userRes.json();
    apiCache.userId = userData?.elements?.[0]?.id || null;
  }
  return apiCache.userId;
}

async function completeLectureViaAPI(url) {
  const match = url.match(/\/learn\/([^/?#]+)\/lecture\/([^/?#]+)/);
  if (!match) return false;

  const [, courseSlug, itemId] = match;
  try {
    const [csrfToken, userId] = await Promise.all([getCsrfToken(), ensureCourseraUserId()]);
    if (!userId) return false;

    const endpoint = `https://www.coursera.org/api/opencourse.v1/user/${userId}/course/${encodeURIComponent(
      courseSlug
    )}/item/${encodeURIComponent(itemId)}/lecture/videoEvents/ended?autoEnroll=false`;

    const res = await fetch(endpoint, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json; charset=UTF-8",
        "X-CSRF3-Token": csrfToken,
        "CSRF3-Token": csrfToken,
      },
      body: JSON.stringify({ contentRequestBody: {} }),
    });

    if (res.ok) {
      debugLog("ok", `Event selesai video terkirim ke API Coursera (${itemId}).`);
      return true;
    }
    return false;
  } catch (_) {
    return false;
  }
}

async function completeSupplementViaAPI(url) {
  const match = url.match(/\/learn\/([^/?#]+)\/supplement\/([^/?#]+)/);
  if (!match) return false;

  const [, courseSlug, itemId] = match;
  try {
    const csrfToken = await getCsrfToken();
    const userId = await ensureCourseraUserId();

    if (!apiCache.courses[courseSlug]) {
      const courseRes = await fetch(
        `https://www.coursera.org/api/onDemandCourses.v1?q=slug&slug=${encodeURIComponent(courseSlug)}`,
        { credentials: "include" }
      );
      if (courseRes.ok) {
        const courseData = await courseRes.json();
        apiCache.courses[courseSlug] = courseData?.elements?.[0]?.id || null;
      }
    }

    const courseId = apiCache.courses[courseSlug];
    if (!userId || !courseId) {
      debugLog("warn", `API Fallback: userId/courseId tidak ditemukan (${courseSlug}).`);
      return false;
    }

    const postRes = await fetch("https://www.coursera.org/api/onDemandSupplementCompletions.v1", {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json; charset=UTF-8",
        "X-CSRF3-Token": csrfToken,
        "CSRF3-Token": csrfToken,
      },
      body: JSON.stringify({
        userId: Number(userId),
        courseId,
        itemId,
      }),
    });

    if (postRes.ok) {
      debugLog("ok", `Bacaan ditandai selesai via API Coursera (${itemId}).`);
      return true;
    }

    debugLog("warn", `API Fallback HTTP ${postRes.status} untuk item ${itemId}.`);
    return false;
  } catch (err) {
    debugLog("err", `API Fallback gagal: ${err.message}`);
    return false;
  }
}

function autoScrollReadingToBottom() {
  const candidates = document.querySelectorAll(
    '[data-testid="reading-content"], .rc-Supplement, .rc-CML, main, [role="main"], #main-container, .item-page-content'
  );
  candidates.forEach((el) => {
    if (el.scrollHeight > el.clientHeight + 20) {
      el.scrollTop = el.scrollHeight;
      el.dispatchEvent(new Event("scroll", { bubbles: true }));
    }
  });
  window.scrollTo(0, document.body.scrollHeight);
  window.dispatchEvent(new Event("scroll"));
}

function findReadingButtons() {
  const buttons = Array.from(
    document.querySelectorAll('button, [role="button"]')
  ).filter((el) => isVisible(el) && !isInsideIgnoredUI(el));

  let markBtn =
    document.querySelector(
      'button[data-testid="mark-complete"], button[data-testid="mark-as-completed-button"]'
    ) || null;

  if (markBtn && !isVisible(markBtn)) markBtn = null;

  let completedIndicator =
    document.querySelector(
      '[data-testid="completed-button"], [data-testid="mark-complete-completed"]'
    ) || null;

  for (const btn of buttons) {
    const rawTxt = (btn.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
    const fullTxt = normalizeText(btn);

    if (
      !markBtn &&
      (fullTxt.includes("mark as complete") ||
        fullTxt.includes("mark complete") ||
        fullTxt.includes("tandai sebagai selesai") ||
        fullTxt.includes("tandai selesai"))
    ) {
      markBtn = btn;
    }

    if (
      !completedIndicator &&
      (rawTxt === "completed" ||
        rawTxt === "selesai" ||
        rawTxt === "✓ completed" ||
        rawTxt === "✓ selesai")
    ) {
      completedIndicator = btn;
    }
  }

  return { markBtn, completedIndicator };
}

async function handleReadingPage(url) {
  const isSupplementUrl = url.includes("/supplement/");
  const { markBtn, completedIndicator } = findReadingButtons();

  // Bukan halaman bacaan dan tidak ada tombol mark-complete
  if (!isSupplementUrl && !markBtn) return false;

  if (completedSupplements.has(currentItemKey) || (completedIndicator && !markBtn)) {
    if (!completedSupplements.has(currentItemKey)) {
      completedSupplements.add(currentItemKey);
      stats.readings++;
      debugLog("ok", "Bacaan terkonfirmasi selesai (Completed).");
    }
    return false; // Izinkan lanjut ke klik tombol Next
  }

  // Scroll otomatis ke bawah agar timer/scroll-lock Coursera terbuka
  autoScrollReadingToBottom();

  // Jika tombol aktif & siap diklik
  if (markBtn && !isDisabled(markBtn)) {
    const prevClickTick = readingClickTick.get(currentItemKey) || 0;
    if (prevClickTick === 0 || itemTicks - prevClickTick >= 2) {
      readingClickTick.set(currentItemKey, itemTicks);
      setStepStatus("📖 Mengeklik 'Tandai sebagai selesai'...");
      smartClick(markBtn);
      debugLog("info", "Klik tombol 'Tandai sebagai selesai' pada bacaan.");

      // Jika sudah klik 2x tapi UI belum berubah ke Completed, dorong pakai API juga
      if (prevClickTick > 0) {
        isBusyAsync = true;
        try {
          const ok = await completeSupplementViaAPI(url);
          if (ok) {
            completedSupplements.add(currentItemKey);
            stats.readings++;
            return false;
          }
        } finally {
          isBusyAsync = false;
        }
      }
      return true; // Tunggu 1 siklus (2 dtk) untuk verifikasi status berubah
    }

    setStepStatus("📖 Memverifikasi status selesai bacaan...");
    return true;
  }

  // Jika di halaman /supplement/, JANGAN lompat ke Next dulu! Tunggu render/scroll atau API fallback
  if (itemTicks <= 2) {
    setStepStatus(`📖 Bacaan: auto-scroll & tunggu tombol aktif (${itemTicks}/3)...`);
    return true;
  }

  // Setelah >= 3 siklus (~6 detik) tombol masih disabled / tidak muncul -> Force Click + API Fallback
  setStepStatus("📖 Bacaan: menjalankan fallback API Coursera...");
  if (markBtn) {
    markBtn.removeAttribute("disabled");
    markBtn.disabled = false;
    markBtn.setAttribute("aria-disabled", "false");
    smartClick(markBtn);
    debugLog("warn", "Tombol bacaan disabled — mencoba force-enable & API fallback...");
  } else {
    debugLog("warn", "Tombol bacaan belum muncul — menjalankan API fallback Coursera...");
  }

  let apiOk = false;
  isBusyAsync = true;
  try {
    apiOk = await completeSupplementViaAPI(url);
  } finally {
    isBusyAsync = false;
  }

  if (apiOk || itemTicks >= 5) {
    completedSupplements.add(currentItemKey);
    stats.readings++;
    if (!apiOk) {
      debugLog("warn", "Batas tunggu bacaan tercapai, lanjut ke item berikutnya.");
    }
    return false; // Lanjut ke Next
  }

  return true;
}

// ============================================================================
// 4. IN-VIDEO POP-UP QUESTION SOLVER
// ============================================================================
async function handleInVideoQuestion() {
  // Hanya jalankan untuk halaman non-quiz (misal di atas player video)
  const url = window.location.href;
  if (url.includes("/exam/") || url.includes("/quiz/") || url.includes("/assignment-submission/")) {
    return false;
  }

  // Cek tombol lanjut/skip/coba lagi pada overlay video setelah submit soal
  const overlayActionBtn = Array.from(document.querySelectorAll("button")).find((btn) => {
    if (!isVisible(btn) || isDisabled(btn) || isInsideIgnoredUI(btn)) return false;
    const txt = (btn.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
    return [
      "lanjutkan",
      "continue",
      "resume",
      "lanjutkan video",
      "continue video",
      "skip",
      "lewati",
    ].includes(txt);
  });

  const submitBtn = Array.from(document.querySelectorAll("button")).find((btn) => {
    if (!isVisible(btn) || isInsideIgnoredUI(btn)) return false;
    const txt = (btn.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
    return txt === "kirim" || txt === "submit";
  });

  if (!submitBtn) {
    if (overlayActionBtn) {
      smartClick(overlayActionBtn);
      debugLog("info", `Klik tombol overlay video: '${overlayActionBtn.textContent.trim()}'`);
      return true;
    }
    return false;
  }

  const container =
    submitBtn.closest('[role="dialog"]') ||
    submitBtn.closest("form") ||
    submitBtn.parentElement?.parentElement?.parentElement ||
    document.body;

  const inputs = deduplicateChoiceInputs(
    Array.from(
      container.querySelectorAll(
        'input[type="checkbox"], input[type="radio"], [role="checkbox"], [role="radio"]'
      )
    ).filter((el) => {
      const wrapper = el.closest("label") || el.parentElement;
      if (!wrapper) return false;
      const rect = wrapper.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    })
  );

  if (inputs.length === 0) {
    if (overlayActionBtn) {
      smartClick(overlayActionBtn);
      return true;
    }
    return false;
  }

  const options = inputs.map((input) => getOptionLabelText(input));
  const fullText = container.innerText || "";
  const questionText = fullText
    .split("\n")
    .map((s) => s.trim())
    .filter((s) => s.length > 8 && !options.includes(s))
    .slice(0, 4)
    .join(" ");

  const isMultiple =
    inputs[0].type === "checkbox" || inputs[0].getAttribute("role") === "checkbox";

  setStepStatus("🤖 Menjawab pertanyaan in-video dengan AI...");
  debugLog("info", `Soal in-video terdeteksi (${options.length} opsi). Meminta jawaban AI...`);

  isBusyAsync = true;
  try {
    const res = await sendRuntimeMessage({
      action: "SOLVE_QUESTION",
      question: questionText,
      options,
      isMultiple,
    });

    if (!res || !res.success || !Array.isArray(res.indices)) {
      throw new Error(res?.error || "Respons AI kosong");
    }

    debugLog("ok", `Jawaban AI in-video: indeks [${res.indices.join(", ")}]`);
    applyChoiceSelection(inputs, res.indices, isMultiple);
    stats.aiSolved++;

    await delay(700);
    if (!isDisabled(submitBtn)) {
      smartClick(submitBtn);
      debugLog("ok", "Tombol Submit soal in-video diklik.");
    }
    await delay(1500);
  } catch (err) {
    debugLog("err", `Gagal jawab soal in-video: ${err.message}`);
  } finally {
    isBusyAsync = false;
  }

  return true;
}

// ============================================================================
// 5. PRACTICE QUIZ & GRADED QUIZ AI SOLVER
// ============================================================================
function deduplicateChoiceInputs(rawInputs) {
  // Hindari mendeteksi <input> DAN wrapper [role="radio"] milik opsi yang sama dua kali
  const seenLabels = new Set();
  const result = [];
  for (const el of rawInputs) {
    const key = el.closest("label") || el;
    if (!seenLabels.has(key)) {
      seenLabels.add(key);
      result.push(el);
    }
  }
  return result;
}

function getOptionLabelText(input) {
  const label =
    input.closest("label") ||
    (input.id ? document.querySelector(`label[for="${CSS.escape(input.id)}"]`) : null) ||
    input.parentElement?.parentElement ||
    input.parentElement;
  return (label?.innerText || "").replace(/\s+/g, " ").trim();
}

function isOptionChecked(el) {
  return el.checked === true || el.getAttribute("aria-checked") === "true";
}

function applyChoiceSelection(inputs, targetIndices, isMultiple) {
  const targetSet = new Set(targetIndices.map((n) => Number(n)));

  inputs.forEach((input, idx) => {
    const shouldCheck = targetSet.has(idx);
    const currentlyChecked = isOptionChecked(input);

    if (isMultiple) {
      if (shouldCheck !== currentlyChecked) {
        const clickTarget = input.closest("label") || input;
        smartClick(clickTarget);
      }
    } else if (shouldCheck && !currentlyChecked) {
      const clickTarget = input.closest("label") || input;
      smartClick(clickTarget);
    }
  });
}

function isHonorCodeElement(el) {
  const container = el.closest("label") || el.parentElement?.parentElement || el.parentElement;
  const txt = (container?.innerText || "").toLowerCase();
  const idAndTestId = `${el.id || ""} ${el.getAttribute("data-testid") || ""} ${
    container?.getAttribute?.("data-testid") || ""
  }`.toLowerCase();

  return (
    idAndTestId.includes("agreement") ||
    idAndTestId.includes("honor") ||
    txt.includes("honor code") ||
    txt.includes("kode kehormatan") ||
    txt.includes("understand that submitting") ||
    txt.includes("memahami bahwa mengirimkan") ||
    txt.includes("my own work") ||
    txt.includes("karya saya sendiri") ||
    txt.includes("saya berjanji")
  );
}

function isFeedbackOrSearchField(el) {
  const info = `${el.name || ""} ${el.id || ""} ${el.getAttribute("placeholder") || ""} ${
    el.getAttribute("aria-label") || ""
  }`.toLowerCase();
  return (
    info.includes("search") ||
    info.includes("cari") ||
    info.includes("feedback") ||
    info.includes("umpan balik") ||
    info.includes("report") ||
    info.includes("laporkan")
  );
}

function extractActiveQuizQuestions() {
  // Cari blok soal Coursera (CDS / FormParts / Essay)
  let rawBlocks = Array.from(
    document.querySelectorAll('[data-testid*="part-Submission_"], .rc-FormPartsQuestion')
  );

  // Fallback jika Coursera merender soal dengan [role="radiogroup"] / [role="group"] tanpa class lama
  if (rawBlocks.length === 0) {
    rawBlocks = Array.from(document.querySelectorAll('[role="radiogroup"], [role="group"]'))
      .map((g) => g.parentElement || g)
      .filter(Boolean);
  }

  // Buang blok parent jika di dalamnya sudah ada sub-blok soal agar tidak duplikat
  const blocks = rawBlocks.filter(
    (b) => !rawBlocks.some((other) => other !== b && b.contains(other)) && !isInsideIgnoredUI(b)
  );

  const parsed = [];
  const seenEditors = new Set();

  blocks.forEach((block, index) => {
    const rawChoiceInputs = Array.from(
      block.querySelectorAll(
        'input[type="radio"], input[type="checkbox"], [role="radio"], [role="checkbox"]'
      )
    ).filter((el) => {
      if (isHonorCodeElement(el)) return false;
      const wrapper = el.closest("label") || el.parentElement;
      if (!wrapper) return false;
      const rect = wrapper.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });

    const choiceInputs = deduplicateChoiceInputs(rawChoiceInputs);

    if (choiceInputs.length >= 2) {
      // Jika semua input disabled, berarti ini halaman review hasil quiz (bukan attempt aktif)
      if (choiceInputs.every((el) => isDisabled(el))) return;

      const options = choiceInputs.map((el) => getOptionLabelText(el));
      const isMultiple =
        choiceInputs[0].type === "checkbox" ||
        choiceInputs[0].getAttribute("role") === "checkbox";

      const answered = choiceInputs.some((el) => isOptionChecked(el));
      const questionText = extractQuestionPrompt(block, options, false);

      parsed.push({
        id: `q${parsed.length}`,
        type: isMultiple ? "multiple" : "single",
        question: questionText,
        options,
        inputs: choiceInputs,
        answered,
      });
      return;
    }

    // Cek soal ESSAY (textarea atau rich text contenteditable / role="textbox")
    const essayEditor = block.querySelector(
      'textarea:not([disabled]):not([readonly]), [contenteditable="true"], [role="textbox"]:not([aria-readonly="true"])'
    );
    if (
      essayEditor &&
      isVisible(essayEditor) &&
      !isDisabled(essayEditor) &&
      !isHonorCodeElement(essayEditor) &&
      !isFeedbackOrSearchField(essayEditor)
    ) {
      seenEditors.add(essayEditor);
      const answered = getEditableTextValue(essayEditor).length >= 15;
      const questionText = extractQuestionPrompt(block, [], true);
      parsed.push({
        id: `q${parsed.length}`,
        type: "essay",
        question: questionText,
        options: [],
        textInput: essayEditor,
        answered,
      });
      return;
    }

    // Cek soal isian teks singkat / angka
    const textInput = block.querySelector(
      'input[type="text"]:not([disabled]):not([readonly]), input[type="number"]:not([disabled]):not([readonly])'
    );
    if (
      textInput &&
      isVisible(textInput) &&
      !isHonorCodeElement(textInput) &&
      !isFeedbackOrSearchField(textInput)
    ) {
      seenEditors.add(textInput);
      const answered = getEditableTextValue(textInput).length > 0;
      const questionText = extractQuestionPrompt(block, [], false);
      parsed.push({
        id: `q${parsed.length}`,
        type: "text",
        question: questionText,
        options: [],
        textInput,
        answered,
      });
    }
  });

  // Fallback khusus halaman Essay AI-Graded Coursera yang editornya tidak memakai wrapper FormPartsQuestion
  const mainArea =
    document.querySelector('main, [role="main"], #rendered-content') || document.body;
  const standaloneEditors = Array.from(
    mainArea.querySelectorAll(
      'textarea:not([disabled]):not([readonly]), [contenteditable="true"], [role="textbox"]:not([aria-readonly="true"])'
    )
  ).filter(
    (el) =>
      !seenEditors.has(el) &&
      isVisible(el) &&
      !isDisabled(el) &&
      !isInsideIgnoredUI(el) &&
      !isHonorCodeElement(el) &&
      !isFeedbackOrSearchField(el)
  );

  for (const editor of standaloneEditors) {
    const promptContainer =
      editor.closest('[data-testid*="question"], [data-testid*="prompt"], form, section') ||
      mainArea;
    const answered = getEditableTextValue(editor).length >= 15;
    const questionText = extractQuestionPrompt(promptContainer, [], true);
    parsed.push({
      id: `q${parsed.length}`,
      type: "essay",
      question: questionText,
      options: [],
      textInput: editor,
      answered,
    });
  }

  return parsed;
}

function extractQuestionPrompt(block, options, isEssay = false) {
  const optionSet = new Set(options.map((o) => o.toLowerCase()));
  const lines = (block.innerText || "")
    .split("\n")
    .map((s) => s.trim())
    .filter((s) => {
      if (!s) return false;
      const low = s.toLowerCase();
      if (optionSet.has(low)) return false;
      if (/^\d+\s*(point|points|poin|titik)$/i.test(s)) return false;
      return true;
    });

  if (isEssay) {
    return lines.slice(0, 40).join("\n").slice(0, 2600);
  }
  return lines.slice(0, 10).join(" ").slice(0, 800);
}

function checkHonorCodeIfPresent() {
  const checkboxes = Array.from(
    document.querySelectorAll('input[type="checkbox"], [role="checkbox"]')
  ).filter((el) => !isInsideIgnoredUI(el) && isHonorCodeElement(el));

  let clicked = false;
  for (const cb of checkboxes) {
    if (!isOptionChecked(cb)) {
      const target = cb.closest("label") || cb;
      smartClick(target);
      clicked = true;
    }
  }
  if (clicked) {
    debugLog("info", "Ceklis otomatis persetujuan Honor Code pada quiz.");
  }
  return clicked;
}

function isQuizPassedOnScreen() {
  // Jika masih ada tombol Start/Mulai/Resume kuis awal, berarti belum selesai/lulus
  const hasInitialStartBtn = Array.from(document.querySelectorAll("button, a")).some((el) => {
    if (!isVisible(el) || isDisabled(el) || isInsideIgnoredUI(el)) return false;
    const txt = (el.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
    return [
      "start",
      "mulai",
      "start assignment",
      "mulai tugas",
      "start quiz",
      "mulai kuis",
      "resume",
    ].includes(txt);
  });
  if (hasInitialStartBtn) return false;

  const mainArea =
    document.querySelector('main, [role="main"], #rendered-content') || document.body;
  const rawText = mainArea.innerText || "";
  const text = rawText.toLowerCase();

  const hasFailPhrase =
    text.includes("didn't pass") ||
    text.includes("did not pass") ||
    text.includes("belum lulus") ||
    text.includes("tidak lulus");
  if (hasFailPhrase) return false;

  // Hindari false-positive dari kalimat syarat kelulusan ("Untuk lulus: 80% atau lebih tinggi")
  const lines = rawText
    .split("\n")
    .map((l) => l.trim().toLowerCase())
    .filter(Boolean);

  return (
    text.includes("congratulations! you passed") ||
    text.includes("you passed!") ||
    text.includes("selamat! anda lulus") ||
    text.includes("anda lulus") ||
    lines.includes("passed") ||
    lines.includes("lulus")
  );
}

function findQuizStartOrRetryButton() {
  const byTestId = document.querySelector(
    'button[data-testid="start-button"], a[data-testid="start-button"], button[data-testid="retry-button"], a[data-testid="retry-button"]'
  );
  if (byTestId && isVisible(byTestId) && !isDisabled(byTestId)) return byTestId;

  return Array.from(document.querySelectorAll("button, a")).find((el) => {
    if (!isVisible(el) || isDisabled(el) || isInsideIgnoredUI(el)) return false;
    const txt = (el.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
    if (!txt || txt.includes("bantu saya berlatih") || txt.includes("help me practice")) {
      return false;
    }
    return [
      "start",
      "mulai",
      "start assignment",
      "mulai tugas",
      "start quiz",
      "mulai kuis",
      "resume",
      "lanjutkan tugas",
      "resume assignment",
      "try again",
      "coba lagi",
      "retake",
      "ulangi",
    ].some((kw) => txt === kw || txt.startsWith(kw + " "));
  });
}

async function handleQuizPage(url) {
  const isQuizUrl =
    url.includes("/exam/") ||
    url.includes("/quiz/") ||
    url.includes("/assignment-submission/") ||
    url.includes("/practice/");

  const activeQuestions = extractActiveQuizQuestions();
  const startOrRetryBtn = findQuizStartOrRetryButton();

  // Deteksi halaman Quiz/Tugas Latihan baik dari URL maupun dari elemen DOM (misal tombol "Mulai tugas")
  if (!isQuizUrl && activeQuestions.length === 0 && !startOrRetryBtn) {
    return false;
  }

  // Beri jeda tunggu setelah klik "Mulai tugas" / "Coba lagi" / "Submit" agar layar quiz selesai render
  if (Date.now() - lastQuizActionAt < 3500) {
    setStepStatus("⏳ Menunggu layar Quiz selesai dimuat...");
    return true;
  }

  // Normalisasi path agar /exam/xyz dan /exam/xyz/attempt memakai counter percobaan yang sama
  const quizKey = window.location.pathname.replace(/\/(attempt|view-feedback).*$/, "");

  // 1. Cek jika ada modal konfirmasi terbuka (role="dialog", role="alertdialog", atau aria-modal="true")
  const visibleDialog = Array.from(
    document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')
  ).find((d) => isVisible(d) && !isInsideIgnoredUI(d));

  if (visibleDialog) {
    const confirmBtn = Array.from(visibleDialog.querySelectorAll("button, a")).find((btn) => {
      if (!isVisible(btn) || isDisabled(btn)) return false;
      const txt = (btn.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
      if (
        !txt ||
        txt.includes("batal") ||
        txt.includes("cancel") ||
        txt.includes("tutup") ||
        txt.includes("close") ||
        txt === "tidak" ||
        txt === "no"
      ) {
        return false;
      }
      return [
        "start",
        "mulai",
        "submit",
        "kirim",
        "tetap kirim",
        "konfirmasi",
        "confirm",
        "ya",
        "yes",
        "continue",
        "lanjutkan",
        "next item",
        "item berikutnya",
        "go to next item",
        "pergi ke item berikutnya",
        "keep learning",
      ].some((kw) => txt === kw || txt.includes(kw));
    });

    if (confirmBtn) {
      const label = confirmBtn.textContent.trim();
      lastQuizActionAt = Date.now();
      smartClick(confirmBtn);
      debugLog("ok", `Klik konfirmasi modal quiz: '${label}'`);
      return true;
    }
  }

  // 2. Cek apakah sedang di dalam form pengerjaan soal aktif (Pilihan Ganda / Isian / Essay)
  if (activeQuestions.length > 0) {
    const unanswered = activeQuestions.filter((q) => !q.answered);
    const attemptNo = Math.max(1, quizAttemptsByPath.get(quizKey) || 1);
    const signature = `${quizKey}::${activeQuestions.length}::${attemptNo}`;

    if (unanswered.length > 0 && !answeredQuizSignatures.has(signature)) {
      const hasEssay = unanswered.some((q) => q.type === "essay");
      setStepStatus(
        hasEssay
          ? `✍️ Quiz AI: menyusun jawaban Essay (${unanswered.length} soal)...`
          : `🤖 Quiz AI: menyelesaikan ${unanswered.length} soal...`
      );
      debugLog(
        "info",
        `Quiz aktif (${activeQuestions.length} soal, ${unanswered.length} belum dijawab${
          hasEssay ? ", termasuk Essay" : ""
        }). Memanggil AI...`
      );

      isBusyAsync = true;
      try {
        const payload = unanswered.map((q) => ({
          id: q.id,
          type: q.type,
          question: q.question,
          options: q.options,
        }));

        const res = await sendRuntimeMessage({
          action: "SOLVE_QUIZ_BATCH",
          questions: payload,
        });

        if (!res || !res.success || !res.answers) {
          throw new Error(res?.error || "Respons batch AI gagal");
        }

        let filledCount = 0;
        for (const q of unanswered) {
          const ans = res.answers[q.id];
          if (ans === undefined || ans === null) continue;

          if (q.type === "essay" && q.textInput) {
            const essayText = Array.isArray(ans) ? ans.join("\n") : String(ans);
            if (fillEssayEditor(q.textInput, essayText)) filledCount++;
          } else if (q.type === "text" && q.textInput) {
            const textVal = Array.isArray(ans) ? ans[0] : ans;
            setNativeInputValue(q.textInput, textVal);
            filledCount++;
          } else if (Array.isArray(ans) && q.inputs) {
            applyChoiceSelection(q.inputs, ans, q.type === "multiple");
            filledCount++;
          }
          await delay(200);
        }

        if (filledCount > 0) {
          answeredQuizSignatures.add(signature);
          stats.aiSolved += filledCount;
          debugLog("ok", `Quiz AI selesai mengisi ${filledCount}/${unanswered.length} soal.`);
        } else {
          debugLog("warn", "Jawaban AI belum berhasil diisikan ke editor soal, akan dicoba ulang.");
          isBusyAsync = false;
          return true;
        }
      } catch (err) {
        debugLog("err", `Gagal menjawab batch quiz AI: ${err.message}`);
        isBusyAsync = false;
        return true;
      }
      isBusyAsync = false;
      await delay(700);
    }

    // Proteksi: JANGAN klik Submit jika masih ada soal Essay / Isian yang masih kosong!
    const stillEmptyEssay = extractActiveQuizQuestions().some(
      (q) => (q.type === "essay" || q.type === "text") && !q.answered
    );
    if (stillEmptyEssay) {
      debugLog("warn", "Menahan Submit karena kolom Essay/Isian masih terdeteksi kosong.");
      answeredQuizSignatures.delete(signature);
      return true;
    }

    // Ceklis Honor Code bila ada
    checkHonorCodeIfPresent();

    // Cari tombol Submit Quiz (atau Next Question bila kuis bertahap per halaman)
    const quizButtons = Array.from(document.querySelectorAll("button")).filter(
      (btn) => isVisible(btn) && !isInsideIgnoredUI(btn)
    );

    const submitQuizBtn =
      document.querySelector('button[data-testid="submit-button"]') ||
      quizButtons.find((btn) => {
        const txt = (btn.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
        return [
          "submit",
          "kirim",
          "submit quiz",
          "kirim kuis",
          "submit assignment",
          "kirim tugas",
        ].includes(txt);
      });

    if (submitQuizBtn && !isDisabled(submitQuizBtn)) {
      lastQuizActionAt = Date.now();
      setStepStatus("📤 Mengirim jawaban Quiz (Submit)...");
      smartClick(submitQuizBtn);
      debugLog("ok", "Tombol Submit Quiz diklik!");
      return true;
    }

    const nextQuestionBtn = quizButtons.find((btn) => {
      const txt = (btn.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
      return txt === "next question" || txt === "pertanyaan berikutnya";
    });

    if (nextQuestionBtn && !isDisabled(nextQuestionBtn)) {
      lastQuizActionAt = Date.now();
      smartClick(nextQuestionBtn);
      debugLog("info", "Pindah ke pertanyaan quiz berikutnya...");
      return true;
    }

    setStepStatus("⏳ Menunggu tombol Submit Quiz siap...");
    return true;
  }

  // 3. Cek jika halaman /assignment-submission/ ternyata tugas Upload File manual (bukan quiz)
  const fileUpload = document.querySelector('input[type="file"]');
  if (fileUpload && !isInsideIgnoredUI(fileUpload)) {
    pauseForManualWork("Ditemukan Tugas Upload File / Proyek Manual.");
    return true;
  }

  // 4. Halaman Overview / Hasil Quiz: cek apakah sudah LULUS -> langsung lanjut materi berikutnya!
  if (isQuizPassedOnScreen()) {
    setStepStatus("🎉 Quiz Lulus! Pindah ke materi berikutnya...");
    debugLog("ok", "Quiz berstatus LULUS (Passed). Melanjutkan kursus...");

    const hasNext = Boolean(findNextItemButton());
    if (!hasNext) {
      const backOrContinueBtn = Array.from(document.querySelectorAll("button, a")).find((el) => {
        if (!isVisible(el) || isDisabled(el) || isInsideIgnoredUI(el)) return false;
        const txt = (el.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
        return (
          txt === "continue" ||
          txt === "lanjutkan" ||
          txt === "back" ||
          txt === "kembali" ||
          txt.includes("keep learning")
        );
      });
      if (backOrContinueBtn) {
        lastQuizActionAt = Date.now();
        smartClick(backOrContinueBtn);
        return true;
      }
    }
    return false; // Biarkan step 6 klik Next Item
  }

  // 5. Klik tombol Mulai tugas / Start / Resume / Coba lagi (Try again) sampai lulus (maks 3x)
  if (startOrRetryBtn) {
    const btnTxt = (startOrRetryBtn.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
    const isRetry = ["try again", "coba lagi", "retake", "ulangi"].some((k) =>
      btnTxt.includes(k)
    );
    const attemptsSoFar = quizAttemptsByPath.get(quizKey) || 0;

    if (attemptsSoFar >= MAX_QUIZ_ATTEMPTS) {
      pauseForManualWork(
        `Quiz belum lulus setelah ${MAX_QUIZ_ATTEMPTS}x percobaan AI.`
      );
      return true;
    }

    quizAttemptsByPath.set(quizKey, attemptsSoFar + 1);
    lastQuizActionAt = Date.now();
    setStepStatus(
      isRetry
        ? `🔄 Mengulang Quiz (${attemptsSoFar + 1}/${MAX_QUIZ_ATTEMPTS})...`
        : `📝 Membuka Quiz ('${startOrRetryBtn.textContent.trim()}')...`
    );
    debugLog(
      "info",
      `Klik '${startOrRetryBtn.textContent.trim()}' (percobaan ${attemptsSoFar + 1}/${MAX_QUIZ_ATTEMPTS}), menunggu layar soal...`
    );
    smartClick(startOrRetryBtn);
    return true;
  }

  // Jika di halaman quiz tapi hasil/tombol belum selesai render, tahan dulu (maks 5 siklus)
  if (isQuizUrl && itemTicks <= 5) {
    setStepStatus("⏳ Memuat halaman Quiz / hasil penilaian...");
    return true;
  }

  return false;
}

// ============================================================================
// 6. INSTANT VIDEO SKIP + TRUE 16X ANTI-RESET LOCK & NEXT ITEM NAVIGATION
// ============================================================================
function attachTrue16xLock(video) {
  if (!video || video.dataset?.csSpeedLocked === "1") return;
  if (video.dataset) video.dataset.csSpeedLocked = "1";

  const enforceSpeed = () => {
    if (!isRunningState) return;
    if (video.playbackRate < 16) {
      try {
        video.playbackRate = 16;
      } catch (_) {
        video.playbackRate = 4;
      }
    }
  };

  video.addEventListener("ratechange", enforceSpeed);
  video.addEventListener("playing", enforceSpeed);
  enforceSpeed();
}

async function handleVideoPlayback(url) {
  const isLectureUrl = url.includes("/lecture/");
  const video = document.querySelector("video");

  if (video && video.duration && !isNaN(video.duration) && video.duration > 0) {
    video.muted = true;
    attachTrue16xLock(video);

    if (!video.ended && video.currentTime < video.duration - 0.5) {
      // Tahap 1: Coba Instant Skip (seek ke ujung + kirim event API ended) sekali per video
      if (!instantSkipAttempted.has(currentItemKey)) {
        instantSkipAttempted.add(currentItemKey);
        const keyAtStart = currentItemKey;
        const targetTime = Math.max(0, video.duration - 1.5);
        setStepStatus(`⚡ Instant Skip video (${Math.floor(video.duration)}s)...`);
        debugLog("info", `Instant Skip video ke ${Math.floor(targetTime)}s/${Math.floor(video.duration)}s + API ended...`);

        try {
          video.currentTime = targetTime;
        } catch (_) {}
        if (video.paused) video.play().catch(() => {});

        // Kirim sinyal selesai ke API Coursera secara paralel (juga membantu saat tab di background)
        completeLectureViaAPI(url).then((ok) => {
          if (ok) videoApiCompleted.add(keyAtStart);
        });
        return true;
      }

      // Jika tab ada di background (Chrome mem-pause <video>) namun API ended sudah sukses -> lanjut Next!
      if (document.hidden && videoApiCompleted.has(currentItemKey)) {
        if (countedVideoUrl !== currentItemKey) {
          countedVideoUrl = currentItemKey;
          stats.videos++;
          setStepStatus("✅ Video selesai via API (background tab)!");
          debugLog("ok", "Video selesai via API di background tab. Lanjut ke item berikutnya...");
        }
        return false;
      }

      // Tahap 2: Jika Coursera menarik currentTime mundur (blokir seek), otomatis fallback ke True 16x Lock!
      if (
        !instantSkipFallback16x.has(currentItemKey) &&
        video.currentTime < video.duration - 5
      ) {
        instantSkipFallback16x.add(currentItemKey);
        debugLog("warn", "Seek video ditahan player — lanjut dengan True 16x Lock (anti-reset).");
      }

      try {
        if (video.playbackRate < 16) video.playbackRate = 16;
      } catch (_) {
        video.playbackRate = 4;
      }
      if (video.paused) {
        video.play().catch(() => {});
      }

      // Hitung kecepatan efektif nyata (real speed) agar status HUD transparan
      const now = Date.now();
      let realSpeedLabel = "";
      if (videoSpeedSample.key === currentItemKey && now - videoSpeedSample.at >= 1000) {
        const deltaVid = video.currentTime - videoSpeedSample.time;
        const deltaReal = (now - videoSpeedSample.at) / 1000;
        if (deltaVid > 0 && deltaReal > 0) {
          realSpeedLabel = ` | real ~${(deltaVid / deltaReal).toFixed(1)}x`;
        }
      }
      videoSpeedSample = { key: currentItemKey, time: video.currentTime, at: now };

      const cur = Math.floor(video.currentTime);
      const dur = Math.floor(video.duration);
      setStepStatus(`🎬 Video ${video.playbackRate}x${realSpeedLabel} (${cur}s / ${dur}s)`);
      return true;
    }

    // Video sudah mencapai akhir -> beri 1 jeda singkat agar telemetry Coursera terkirim, lalu lanjut Next
    if (countedVideoUrl !== currentItemKey) {
      countedVideoUrl = currentItemKey;
      stats.videos++;
      const modeLabel = instantSkipFallback16x.has(currentItemKey) ? "True 16x" : "Instant Skip";
      setStepStatus(`✅ Video selesai (${modeLabel})! Menyimpan progres...`);
      debugLog("ok", `Video selesai (${modeLabel}). Menunggu sinkronisasi progres...`);
      return true;
    }
    return false;
  }

  // Jika URL adalah /lecture/ tapi elemen <video> masih buffering metadata di awal, jangan lompat Next dulu!
  if (isLectureUrl && itemTicks <= 4) {
    setStepStatus(`🎬 Memuat player video (${itemTicks}/4)...`);
    return true;
  }

  return false;
}

// ============================================================================
// 6B. SMART SIDEBAR NAVIGATION (LONCAT LANGSUNG KE ITEM BELUM CEKLIS HIJAU)
// ============================================================================
function getSidebarLessonItems() {
  const sidebarLinks = Array.from(
    document.querySelectorAll(
      'nav a[href*="/learn/"], aside a[href*="/learn/"], [data-testid*="sidebar"] a[href*="/learn/"], [class*="ItemNavigation"] a[href*="/learn/"], [class*="rc-LessonCollection"] a[href*="/learn/"]'
    )
  ).filter((a) => {
    if (!a.href || a.closest("#cs-debug-hud")) return false;
    return /\/(lecture|supplement|exam|quiz|assignment-submission|practice|ungradedLab|programming)\//.test(
      a.href
    );
  });

  // Deduplikasi berdasarkan pathname
  const seen = new Set();
  const items = [];
  for (const a of sidebarLinks) {
    let pathname = "";
    try {
      pathname = new URL(a.href, window.location.origin).pathname;
    } catch (_) {
      continue;
    }
    if (seen.has(pathname)) continue;
    seen.add(pathname);

    const row = a.closest("li") || a.parentElement || a;
    const isCurrent =
      pathname === window.location.pathname ||
      a.getAttribute("aria-current") === "page" ||
      row.getAttribute("aria-current") === "page";

    const isCompleted = isSidebarItemCompleted(row, a);
    const isLocked = isSidebarItemLocked(row, a);

    items.push({ link: a, row, pathname, isCurrent, isCompleted, isLocked });
  }
  return items;
}

function isSidebarItemCompleted(row, link) {
  const checkAttr = (el) => {
    if (!el) return false;
    const combined = `${el.getAttribute?.("aria-label") || ""} ${
      el.getAttribute?.("data-testid") || ""
    } ${el.getAttribute?.("title") || ""}`.toLowerCase();
    return (
      combined.includes("completed") ||
      combined.includes("selesai") ||
      combined.includes("passed") ||
      combined.includes("lulus") ||
      combined.includes("checkmark") ||
      combined.includes("success")
    );
  };

  if (checkAttr(link) || checkAttr(row)) return true;

  const icons = row.querySelectorAll("svg, span, div");
  for (const el of icons) {
    if (checkAttr(el)) return true;
    const svgTitle = el.tagName === "SVG" ? (el.querySelector("title")?.textContent || "").toLowerCase() : "";
    if (
      svgTitle.includes("completed") ||
      svgTitle.includes("selesai") ||
      svgTitle.includes("passed") ||
      svgTitle.includes("lulus")
    ) {
      return true;
    }
    // Cek atribut warna hijau khas ikon ceklis Coursera CDS (color="success" / fill hijau)
    const colorAttr = (el.getAttribute?.("color") || el.getAttribute?.("fill") || "").toLowerCase();
    if (colorAttr === "success" || colorAttr === "#0e811c" || colorAttr === "#1d7c50") {
      return true;
    }
  }

  return false;
}

function isSidebarItemLocked(row, link) {
  if (link.getAttribute("aria-disabled") === "true") return true;
  const txt = `${link.getAttribute("aria-label") || ""} ${row.textContent || ""}`.toLowerCase();
  return txt.includes("locked") || txt.includes("terkunci");
}

function isCurrentItemCompletedInSidebar() {
  const items = getSidebarLessonItems();
  const current = items.find((it) => it.isCurrent);
  return Boolean(current && current.isCompleted);
}

function findNextUncompletedSidebarItem() {
  const items = getSidebarLessonItems();
  if (items.length === 0) return null;

  const currentIdx = items.findIndex((it) => it.isCurrent);
  const candidatesAfter = currentIdx >= 0 ? items.slice(currentIdx + 1) : items;
  const candidatesBefore = currentIdx > 0 ? items.slice(0, currentIdx) : [];

  // Prioritas 1: item belum ceklis hijau yang berada SETELAH posisi sekarang
  const nextUncompleted = candidatesAfter.find((it) => !it.isCompleted && !it.isLocked);
  if (nextUncompleted) return nextUncompleted;

  // Prioritas 2: item belum ceklis hijau yang terlewat di bagian atas modul ini
  const missedEarlier = candidatesBefore.find((it) => !it.isCompleted && !it.isLocked);
  if (missedEarlier) return missedEarlier;

  return null;
}

function findNextItemButton() {
  const byAria = document.querySelector(
    'button[aria-label="Go to next item"], a[aria-label="Go to next item"], button[aria-label="Pergi ke item berikutnya"], a[aria-label="Pergi ke item berikutnya"], [data-testid="next-item"]'
  );
  if (byAria && isVisible(byAria) && !isDisabled(byAria)) return byAria;

  return Array.from(document.querySelectorAll("button, a")).find((el) => {
    if (!isVisible(el) || isDisabled(el) || isInsideIgnoredUI(el)) return false;
    const txt = (el.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
    return (
      txt.includes("pergi ke item berikutnya") ||
      txt.includes("go to next item") ||
      txt === "next item" ||
      txt === "item berikutnya" ||
      txt === "next" ||
      txt === "berikutnya"
    );
  });
}

function detectHandsOnLab(url) {
  if (
    url.includes("/ungradedLab/") ||
    url.includes("/programming/") ||
    url.includes("/peer/") ||
    url.includes("/staff-graded/") ||
    url.includes("/workspace/")
  ) {
    return "Halaman Lab / Programming / Peer Assignment terdeteksi dari URL.";
  }

  const labBtn = Array.from(document.querySelectorAll("button, a")).find((el) => {
    if (!isVisible(el) || isInsideIgnoredUI(el)) return false;
    const txt = (el.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
    return [
      "launch app",
      "open tool",
      "launch lab",
      "open lab",
      "open notebook",
      "launch notebook",
      "buka aplikasi",
      "buka alat",
      "buka lab",
    ].includes(txt);
  });

  if (labBtn) {
    return `Tombol praktek '${labBtn.textContent.trim()}' ditemukan.`;
  }

  return "";
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ============================================================================
// 7. MAIN POLLING LOOP
// ============================================================================
async function runSkipperStep() {
  if (!isExtensionContextAlive()) {
    handleContextInvalidated();
    return;
  }
  ensureDebugHUD();
  if (!isRunningState || isBusyAsync) return;

  const url = window.location.href;
  const pageKey = window.location.pathname + window.location.search;
  if (pageKey !== currentItemKey) {
    currentItemKey = pageKey;
    itemTicks = 1;
    debugLog("info", `Navigasi aktif: ${window.location.pathname}`);
  } else {
    itemTicks++;
  }

  // 0. Jika materi yang sedang dibuka SUDAH ceklis hijau di sidebar -> langsung loncat ke materi belum selesai!
  if (isCurrentItemCompletedInSidebar()) {
    const now = Date.now();
    if (lastNextUrl !== pageKey || now - lastNextAt >= 4500) {
      const targetUncompleted = findNextUncompletedSidebarItem();
      if (targetUncompleted) {
        lastNextUrl = pageKey;
        lastNextAt = now;
        stats.nextClicks++;
        const title = (targetUncompleted.link.textContent || "").replace(/\s+/g, " ").trim().slice(0, 45);
        setStepStatus(`⏩ Lewati item sudah hijau → ${title || "item belum selesai"}`);
        debugLog("info", `Item ini sudah ceklis hijau — loncat ke: '${title || targetUncompleted.pathname}'`);
        smartClick(targetUncompleted.link);
        return;
      }
    }
  }

  // 1. Deteksi Hands-on Lab / Programming Assignment -> Berhenti Otomatis
  const labReason = detectHandsOnLab(url);
  if (labReason) {
    pauseForManualWork(labReason);
    return;
  }

  // 2. Deteksi & selesaikan Practice Quiz / Graded Quiz dengan AI
  if (await handleQuizPage(url)) {
    return;
  }

  // 3. Deteksi & selesaikan pertanyaan pop-up di dalam video dengan AI
  if (await handleInVideoQuestion()) {
    return;
  }

  // 4. Selesaikan video (Instant Skip + fallback True 16x Lock)
  if (await handleVideoPlayback(url)) {
    return;
  }

  // 5. Selesaikan halaman Bacaan (/supplement/) + verifikasi sebelum Next
  if (await handleReadingPage(url)) {
    return;
  }

  // 6. Navigasi: utamakan loncat langsung ke item sidebar yang BELUM ceklis hijau; jika modul habis, klik Next Item
  const now = Date.now();
  if (lastNextUrl === pageKey && now - lastNextAt < 4500) {
    setStepStatus("⏭ Menunggu halaman berikutnya terbuka...");
    return;
  }

  const nextUncompleted = findNextUncompletedSidebarItem();
  if (nextUncompleted) {
    lastNextUrl = pageKey;
    lastNextAt = now;
    stats.nextClicks++;
    const title = (nextUncompleted.link.textContent || "").replace(/\s+/g, " ").trim().slice(0, 45);
    setStepStatus(`⏩ Loncat ke item belum selesai: ${title || "..."}`);
    debugLog("info", `Loncat langsung ke item belum ceklis hijau: '${title || nextUncompleted.pathname}'`);
    smartClick(nextUncompleted.link);
    return;
  }

  const nextBtn = findNextItemButton();
  if (nextBtn) {
    lastNextUrl = pageKey;
    lastNextAt = now;
    stats.nextClicks++;
    setStepStatus("⏭ Modul selesai, pindah ke materi berikutnya...");
    debugLog("info", `Klik navigasi lanjut: '${nextBtn.textContent.trim() || "Next Item"}'`);
    smartClick(nextBtn);
  } else {
    setStepStatus("🔍 Menunggu elemen materi / navigasi...");
  }
}

function startLoop() {
  isRunningState = true;
  try {
    sessionStorage.setItem("cs_tab_active", "1");
  } catch (_) {}
  ensureDebugHUD();
  syncHUDState();
  if (loopTimer) return;
  debugLog("ok", "Auto-Skipper dimulai khusus tab ini (Multi-Tab Independen).");
  runSkipperStep();
  loopTimer = setInterval(runSkipperStep, 2000);
}

function stopLoop() {
  isRunningState = false;
  try {
    sessionStorage.setItem("cs_tab_active", "0");
  } catch (_) {}
  if (loopTimer) {
    clearInterval(loopTimer);
    loopTimer = null;
    debugLog("info", "Auto-Skipper dihentikan untuk tab ini.");
  }
  syncHUDState();
}

// Terima perintah kontrol per-tab dari Popup ekstensi
if (chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((req, _sender, sendResponse) => {
    if (req.action === "GET_TAB_STATUS") {
      sendResponse({
        active: isRunningState,
        status: lastStepText || (isRunningState ? "Berjalan..." : "Nonaktif"),
        stats,
      });
      return;
    }
    if (req.action === "SET_TAB_ACTIVE") {
      if (req.active) startLoop();
      else stopLoop();
      sendResponse({
        active: isRunningState,
        status: lastStepText || (isRunningState ? "Berjalan..." : "Nonaktif"),
        stats,
      });
    }
  });
}

// Inisialisasi per-tab menggunakan sessionStorage (independen antar tab!)
ensureDebugHUD();
let savedTabActive = false;
try {
  savedTabActive = sessionStorage.getItem("cs_tab_active") === "1";
} catch (_) {}

if (savedTabActive) {
  startLoop();
} else {
  syncHUDState();
}
