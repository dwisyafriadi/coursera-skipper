const toggleBtn = document.getElementById("toggleBtn");
const saveBtn = document.getElementById("saveBtn");
const testBtn = document.getElementById("testBtn");
const statusText = document.getElementById("statusText");
const baseUrlInput = document.getElementById("baseUrl");
const apiKeyInput = document.getElementById("apiKey");
const modelIdInput = document.getElementById("modelId");

let activeTabId = null;
let tabRunning = false;

function setStatus(msg, color = "#a1a1aa") {
  statusText.textContent = msg;
  statusText.style.color = color;
}

function updateUI(isRunning, lastStep = "") {
  tabRunning = isRunning;
  if (isRunning) {
    toggleBtn.textContent = "Hentikan Tab Ini";
    toggleBtn.className = "stop";
    setStatus(lastStep ? `Tab Aktif: ${lastStep}` : "Tab Ini: Berjalan (Independen)...", "#4ade80");
  } else {
    toggleBtn.textContent = "Mulai di Tab Ini";
    toggleBtn.className = "start";
    setStatus(lastStep ? `Tab Nonaktif (${lastStep})` : "Tab Ini: Nonaktif", "#a1a1aa");
  }
}

function saveConfig(callback) {
  chrome.storage.local.set(
    {
      aiBaseUrl: baseUrlInput.value.trim(),
      aiApiKey: apiKeyInput.value.trim(),
      aiModel: modelIdInput.value.trim(),
    },
    callback
  );
}

// Muat konfigurasi AI bersama (berlaku untuk semua tab)
chrome.storage.local.get(["aiBaseUrl", "aiApiKey", "aiModel"], (res) => {
  baseUrlInput.value = res.aiBaseUrl || "https://ai.servernusa.com/v1";
  apiKeyInput.value = res.aiApiKey || "";
  modelIdInput.value = res.aiModel || "nusa/claude-fable-5";
});

// Cek status khusus tab Coursera yang sedang aktif dilihat
chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const tab = tabs?.[0];
  if (!tab || !tab.url || !tab.url.includes("coursera.org")) {
    toggleBtn.disabled = true;
    setStatus("Buka tab coursera.org untuk menjalankan di tab ini.", "#fbbf24");
    return;
  }

  activeTabId = tab.id;
  chrome.tabs.sendMessage(activeTabId, { action: "GET_TAB_STATUS" }, (res) => {
    if (chrome.runtime.lastError || !res) {
      toggleBtn.disabled = true;
      setStatus("Tekan F5 (Refresh) di tab Coursera ini terlebih dahulu.", "#fbbf24");
      return;
    }
    updateUI(!!res.active, res.status || "");
  });
});

saveBtn.addEventListener("click", () => {
  saveConfig(() => setStatus("✅ Konfigurasi AI tersimpan (berlaku semua tab)!", "#4ade80"));
});

testBtn.addEventListener("click", () => {
  testBtn.disabled = true;
  setStatus("⏳ Menguji koneksi AI Gateway...", "#fbbf24");

  saveConfig(() => {
    chrome.runtime.sendMessage({ action: "TEST_AI" }, (res) => {
      testBtn.disabled = false;
      if (chrome.runtime.lastError) {
        setStatus(`❌ Runtime Error: ${chrome.runtime.lastError.message}`, "#f87171");
        return;
      }
      if (res && res.success) {
        setStatus(`✅ AI OK (${res.latencyMs}ms) — Model: ${res.model}`, "#4ade80");
      } else {
        setStatus(`❌ Gagal: ${res?.error || "Unknown error"}`, "#f87171");
      }
    });
  });
});

toggleBtn.addEventListener("click", () => {
  if (activeTabId === null) return;
  const nextState = !tabRunning;
  chrome.tabs.sendMessage(
    activeTabId,
    { action: "SET_TAB_ACTIVE", active: nextState },
    (res) => {
      if (chrome.runtime.lastError || !res) {
        setStatus("⚠️ Tab tidak merespons. Refresh (F5) tab Coursera.", "#f87171");
        return;
      }
      updateUI(!!res.active, res.status || "");
    }
  );
});
