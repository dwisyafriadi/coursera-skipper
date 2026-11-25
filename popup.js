const toggleBtn = document.getElementById("toggleBtn");
const saveBtn = document.getElementById("saveBtn");
const statusText = document.getElementById("statusText");
const baseUrlInput = document.getElementById("baseUrl");
const apiKeyInput = document.getElementById("apiKey");
const modelIdInput = document.getElementById("modelId");

function updateUI(isRunning) {
  if (isRunning) {
    toggleBtn.textContent = "Hentikan Auto-Skip";
    toggleBtn.className = "stop";
    statusText.textContent = "Status: Berjalan (16x + AI)...";
    statusText.style.color = "#4ade80";
  } else {
    toggleBtn.textContent = "Mulai Auto-Skip";
    toggleBtn.className = "start";
    statusText.textContent = "Status: Nonaktif";
    statusText.style.color = "#a1a1aa";
  }
}

// Muat konfigurasi tersimpan saat popup dibuka
chrome.storage.local.get(["autoSkipActive", "aiBaseUrl", "aiApiKey", "aiModel"], (res) => {
  updateUI(!!res.autoSkipActive);
  baseUrlInput.value = res.aiBaseUrl || "https://ai.servernusa.com/v1";
  apiKeyInput.value = res.aiApiKey || "";
  modelIdInput.value = res.aiModel || "nusa/claude-fable-5";
});

// Simpan konfigurasi AI
saveBtn.addEventListener("click", () => {
  chrome.storage.local.set(
    {
      aiBaseUrl: baseUrlInput.value.trim(),
      aiApiKey: apiKeyInput.value.trim(),
      aiModel: modelIdInput.value.trim(),
    },
    () => {
      statusText.textContent = "✅ Konfigurasi AI tersimpan!";
      statusText.style.color = "#4ade80";
    }
  );
});

// Start / Stop Auto-Skip
toggleBtn.addEventListener("click", () => {
  chrome.storage.local.get(["autoSkipActive"], (res) => {
    const newState = !res.autoSkipActive;
    chrome.storage.local.set({ autoSkipActive: newState }, () => {
      updateUI(newState);
    });
  });
});