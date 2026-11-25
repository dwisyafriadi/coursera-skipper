chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "SOLVE_QUESTION") {
    solveWithAI(request.question, request.options, request.isMultiple)
      .then((indices) => sendResponse({ success: true, indices }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true; // Wajib true untuk async sendResponse
  }
});

async function solveWithAI(question, options, isMultiple) {
  const config = await chrome.storage.local.get(["aiBaseUrl", "aiApiKey", "aiModel"]);
  const baseUrl = (config.aiBaseUrl || "https://ai.servernusa.com/v1").replace(/\/+$/, "");
  const apiKey = config.aiApiKey;
  const model = config.aiModel || "nusa/claude-fable-5";

  if (!apiKey) {
    throw new Error("API Key belum diisi di popup ekstensi.");
  }

  const optionsText = options.map((opt, idx) => `${idx}. ${opt}`).join("\n");
  const prompt = `Jawab pertanyaan kursus berikut ini.
Tipe: ${isMultiple ? "Pilihan ganda (bisa lebih dari satu jawaban benar)" : "Pilihan tunggal (hanya satu jawaban benar)"}.

Pertanyaan:
${question}

Pilihan:
${optionsText}

INSTRUKSI PENTING:
Balas HANYA dengan array JSON berisi angka indeks jawaban yang benar (dimulai dari 0). Jangan beri penjelasan atau teks lain. Contoh: [1, 3] atau [0].`;

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: model,
      messages: [
        { role: "system", content: "Kamu adalah asisten ahli IT & Data Engineering. Balas hanya dengan array JSON berisi indeks angka." },
        { role: "user", content: prompt },
      ],
      temperature: 0.1,
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`HTTP ${response.status}: ${errText}`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content?.trim() || "[]";

  // Ekstrak array JSON [0, 2] meskipun AI tidak sengaja membungkusnya dengan markdown
  const match = content.match(/\[[\d,\s]+\]/);
  if (!match) {
    throw new Error(`Format jawaban AI tidak valid: ${content}`);
  }

  return JSON.parse(match[0]);
}