chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "TEST_AI") {
    testAIConnection()
      .then((info) => sendResponse({ success: true, ...info }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (request.action === "SOLVE_QUESTION") {
    solveSingleQuestion(request.question, request.options, request.isMultiple)
      .then((indices) => sendResponse({ success: true, indices }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (request.action === "SOLVE_QUIZ_BATCH") {
    solveQuizBatch(request.questions)
      .then((answers) => sendResponse({ success: true, answers }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (request.action === "GET_CSRF_TOKEN") {
    chrome.cookies
      .get({ url: "https://www.coursera.org", name: "CSRF3-Token" })
      .then((cookie) => sendResponse({ success: true, token: cookie?.value || "" }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }
});

async function getAIConfig() {
  const config = await chrome.storage.local.get(["aiBaseUrl", "aiApiKey", "aiModel"]);
  const baseUrl = (config.aiBaseUrl || "https://ai.servernusa.com/v1").replace(/\/+$/, "");
  const apiKey = (config.aiApiKey || "").trim();
  const model = (config.aiModel || "nusa/claude-fable-5").trim();

  if (!apiKey) {
    throw new Error("API Key belum diisi di popup ekstensi.");
  }

  return { baseUrl, apiKey, model };
}

async function callChatCompletion(messages, maxTokens = 500) {
  const { baseUrl, apiKey, model } = await getAIConfig();
  const startedAt = Date.now();

  console.log(`[AI Worker] POST ${baseUrl}/chat/completions (model: ${model})`);

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.1,
      max_tokens: maxTokens,
    }),
  });

  const latencyMs = Date.now() - startedAt;

  if (!response.ok) {
    const errText = await response.text();
    console.error(`[AI Worker] HTTP ${response.status} (${latencyMs}ms):`, errText);
    throw new Error(`HTTP ${response.status}: ${errText.slice(0, 180)}`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content?.trim() || "";
  console.log(`[AI Worker] OK (${latencyMs}ms):`, content);

  return { content, model, latencyMs };
}

async function testAIConnection() {
  const { content, model, latencyMs } = await callChatCompletion(
    [
      { role: "system", content: "Reply only with [0]." },
      { role: "user", content: "Ping test. Reply [0]." },
    ],
    20
  );
  return { reply: content, model, latencyMs };
}

async function solveSingleQuestion(question, options, isMultiple) {
  const optionsText = options.map((opt, idx) => `${idx}. ${opt}`).join("\n");
  const prompt = `Jawab pertanyaan kursus berikut ini.
Tipe: ${isMultiple ? "Pilihan ganda (bisa lebih dari satu jawaban benar)" : "Pilihan tunggal (hanya satu jawaban benar)"}.

Pertanyaan:
${question}

Pilihan:
${optionsText}

INSTRUKSI PENTING:
Balas HANYA dengan array JSON berisi angka indeks jawaban yang benar (dimulai dari 0). Jangan beri penjelasan atau teks lain. Contoh: [1, 3] atau [0].`;

  const { content } = await callChatCompletion([
    {
      role: "system",
      content:
        "Kamu adalah asisten ahli IT, Software Engineering, & Data. Balas hanya dengan array JSON berisi indeks angka yang benar.",
    },
    { role: "user", content: prompt },
  ]);

  const match = content.match(/\[\s*\d+(?:\s*,\s*\d+)*\s*\]/);
  if (!match) {
    throw new Error(`Format jawaban AI tidak valid: ${content.slice(0, 120)}`);
  }

  return JSON.parse(match[0]);
}

async function solveQuizBatch(questions) {
  // questions: [{ id, type: "single" | "multiple" | "text" | "essay", question, options: [] }]
  const hasEssay = questions.some((q) => q.type === "essay");

  const formatted = questions
    .map((q) => {
      if (q.type === "essay") {
        return `ID: "${q.id}"\nTipe: ESSAY / URAIAN TERBUKA (dinilai oleh AI berdasarkan kelengkapan semua poin)\nInstruksi Soal:\n${q.question}`;
      }
      if (q.type === "text") {
        return `ID: "${q.id}"\nTipe: Isian singkat / angka\nPertanyaan: ${q.question}`;
      }
      const opts = q.options.map((opt, i) => `  ${i}. ${opt}`).join("\n");
      return `ID: "${q.id}"\nTipe: ${
        q.type === "multiple" ? "Checkbox (bisa pilih >= 1)" : "Radio (pilih tepat 1)"
      }\nPertanyaan: ${q.question}\nPilihan:\n${opts}`;
    })
    .join("\n\n---\n\n");

  const prompt = `Selesaikan daftar soal kuis/tugas Coursera berikut secara akurat dan lengkap.

${formatted}

INSTRUKSI OUTPUT WAJIB:
Balas HANYA dengan JSON object valid tanpa markdown/penjelasan di luar JSON, memetakan setiap ID soal ke jawabannya:
- Untuk Radio / Checkbox: array angka indeks 0-based, misal [2] atau [0, 3].
- Untuk Isian singkat / angka: string jawaban singkat, misal "42" atau "SELECT".
- Untuk ESSAY / URAIAN TERBUKA: string jawaban lengkap, konkret, dan terstruktur yang menjawab SEMUA poin/bagian yang diminta pada soal (bahasa mengikuti bahasa soal, gunakan \\n untuk baris baru, dan gunakan tanda kutip tunggal (') jika menulis kode/kutipan agar JSON selalu valid).
Contoh format:
{"q0":[1],"q1":[0,2],"q2":"128","q3":"1. Tugas berulang...\\n2. Cara Python membantu..."}`;

  const { content } = await callChatCompletion(
    [
      {
        role: "system",
        content:
          "Kamu adalah asisten ahli kursus universitas, Python, & IT. Balas HANYA dengan satu JSON object valid. Pastikan semua tanda kutip ganda dan baris baru di dalam string ter-escape dengan benar.",
      },
      { role: "user", content: prompt },
    ],
    hasEssay ? 2400 : 1200
  );

  return parseQuizBatchJSON(content);
}

function parseQuizBatchJSON(rawContent) {
  const cleaned = String(rawContent || "")
    .replace(/```(?:json)?/gi, "")
    .replace(/```/g, "")
    .trim();

  const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
  const candidate = jsonMatch ? jsonMatch[0] : cleaned;

  // 1. Coba parse JSON standar dulu
  try {
    return JSON.parse(candidate);
  } catch (_) {}

  // 2. Perbaiki kesalahan umum LLM: trailing comma & newline mentah di dalam string
  try {
    const repaired = candidate
      .replace(/,\s*([}\]])/g, "$1")
      .replace(/\r?\n/g, "\\n");
    return JSON.parse(repaired);
  } catch (_) {}

  // 3. Fallback extractor per kunci "q0", "q1", ... (tahan terhadap tanda kutip ganda di dalam kode Python/Essay)
  const result = {};
  const keyRegex = /"(q\d+)"\s*:\s*/g;
  const matches = [];
  let m;
  while ((m = keyRegex.exec(candidate)) !== null) {
    matches.push({ key: m[1], valStart: m.index + m[0].length, keyStart: m.index });
  }

  for (let i = 0; i < matches.length; i++) {
    const { key, valStart } = matches[i];
    const nextStart = i + 1 < matches.length ? matches[i + 1].keyStart : candidate.lastIndexOf("}");
    let rawVal = candidate
      .slice(valStart, nextStart > valStart ? nextStart : candidate.length)
      .trim()
      .replace(/,\s*$/, "");

    if (rawVal.startsWith("[")) {
      const arrMatch = rawVal.match(/\[\s*\d+(?:\s*,\s*\d+)*\s*\]/);
      if (arrMatch) {
        result[key] = JSON.parse(arrMatch[0]);
      }
    } else if (rawVal.startsWith('"')) {
      // Ambil isi string di antara kutip pembuka & penutup terakhir
      const lastQuote = rawVal.lastIndexOf('"');
      const inner = lastQuote > 0 ? rawVal.slice(1, lastQuote) : rawVal.slice(1);
      result[key] = inner.replace(/\\n/g, "\n").replace(/\\"/g, '"');
    } else if (/^-?\d+(\.\d+)?$/.test(rawVal)) {
      result[key] = rawVal;
    }
  }

  if (Object.keys(result).length > 0) {
    console.log("[AI Worker] JSON dipulihkan via fallback parser:", result);
    return result;
  }

  throw new Error(`Format batch JSON AI tidak valid: ${candidate.slice(0, 140)}`);
}
