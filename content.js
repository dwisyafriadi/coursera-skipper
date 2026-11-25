let loopTimer = null;
let isSolvingAI = false;

function stopExtensionWithAlert(reason) {
  chrome.storage.local.set({ autoSkipActive: false }, () => {
    clearInterval(loopTimer);
    loopTimer = null;
    alert(`🛑 Auto-Skip Berhenti!\nAlasan: ${reason}\nSilakan kerjakan bagian ini.`);
  });
}

function handleInVideoQuestion() {
  // Cari tombol KIRIM / Submit
  const submitBtn = Array.from(document.querySelectorAll("button")).find((btn) => {
    const txt = (btn.textContent || "").trim().toLowerCase();
    return txt === "kirim" || txt === "submit";
  });

  if (!submitBtn) return false;

  // Cari kontainer pop-up pertanyaan terdekat
  const container =
    submitBtn.closest('[role="dialog"]') ||
    submitBtn.closest("form") ||
    submitBtn.parentElement?.parentElement?.parentElement ||
    document.body;

  // Ambil semua opsi: baik <input> standar maupun custom [role="checkbox" / "radio"]
  const inputs = Array.from(
    container.querySelectorAll(
      'input[type="checkbox"], input[type="radio"], [role="checkbox"], [role="radio"]'
    )
  ).filter((el) => {
    const wrapper = el.closest("label") || el.parentElement;
    if (!wrapper) return false;
    const rect = wrapper.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });

  if (inputs.length === 0) {
    console.log("[AI Solver] Tombol KIRIM ketemu, tapi opsi checkbox tidak terbaca.");
    return false;
  }

  if (isSolvingAI) return true;

  // Ambil teks tiap pilihan jawaban
  const options = inputs.map((input) => {
    const label = input.closest("label") || input.parentElement?.parentElement;
    return label ? label.innerText.trim() : "";
  });

  // Ambil teks pertanyaan
  const fullText = container.innerText || "";
  const questionText = fullText
    .split("\n")
    .map((s) => s.trim())
    .filter((s) => s.length > 10 && !options.includes(s))
    .slice(0, 3)
    .join(" ");

  const isMultiple =
    inputs[0].type === "checkbox" || inputs[0].getAttribute("role") === "checkbox";

  isSolvingAI = true;
  console.log("[AI Solver] Mengirim ke AI...", { questionText, options });

  chrome.runtime.sendMessage(
    {
      action: "SOLVE_QUESTION",
      question: questionText,
      options: options,
      isMultiple: isMultiple,
    },
    (response) => {
      if (chrome.runtime.lastError) {
        console.error("[AI Solver] Runtime Error:", chrome.runtime.lastError.message);
        isSolvingAI = false;
        return;
      }

      if (response && response.success && Array.isArray(response.indices)) {
        console.log("[AI Solver] Jawaban AI (indeks):", response.indices);

        // Klik label/elemen pilihan
        response.indices.forEach((idx) => {
          const target = inputs[idx];
          if (target) {
            const label = target.closest("label");
            if (label) {
              label.click();
            } else {
              target.click();
            }
          }
        });

        // Klik tombol KIRIM setelah pilihan tercentang
        setTimeout(() => {
          if (!submitBtn.disabled) {
            submitBtn.click();
            console.log("[AI Solver] Tombol KIRIM diklik.");
          } else {
            console.warn("[AI Solver] Tombol KIRIM masih disabled.");
          }
          setTimeout(() => {
            isSolvingAI = false;
          }, 2500);
        }, 1000);
      } else {
        console.error("[AI Solver] Gagal dari API:", response?.error);
        isSolvingAI = false;
      }
    }
  );

  return true;
}

function runSkipperStep() {
  if (isSolvingAI) return;

  const url = window.location.href;
  const bodyText = document.body.innerText;

  // 1. Deteksi Quiz Besar, Exam, Assignment, atau Lab Praktek -> STOP OTOMATIS
  const isQuizOrLab =
    url.includes("/exam/") ||
    url.includes("/quiz/") ||
    url.includes("/assignment-submission/") ||
    url.includes("/ungradedLab/") ||
    url.includes("/programming/") ||
    document.querySelector('button[data-testid="start-button"]') !== null ||
    bodyText.includes("Launch App") ||
    bodyText.includes("Open Tool") ||
    bodyText.includes("Start Assignment");

  if (isQuizOrLab) {
    stopExtensionWithAlert("Ditemukan Quiz / Tugas / Lab Praktek.");
    return;
  }

  // 2. Cek pertanyaan di dalam/akhir video -> Jawab pakai AI
  if (handleInVideoQuestion()) {
    return;
  }

  // 3. Klik tombol Lanjutkan / Continue / Resume setelah pertanyaan dijawab
  const continueBtn = Array.from(document.querySelectorAll("button")).find((btn) =>
    ["lanjutkan", "continue", "resume"].includes((btn.textContent || "").trim().toLowerCase())
  );
  if (continueBtn && !continueBtn.disabled) {
    const rect = continueBtn.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      continueBtn.click();
      return;
    }
  }

  // 4. Putar video 16x
  const video = document.querySelector("video");
  if (video && video.duration && !isNaN(video.duration)) {
    if (!video.ended && video.currentTime < video.duration - 0.5) {
      video.muted = true;
      try {
        video.playbackRate = 16;
      } catch (e) {
        video.playbackRate = 4;
      }
      if (video.paused) video.play().catch(() => {});
      return;
    }
  }

  // 5. Tandai Reading selesai
  const markCompleteBtn = Array.from(document.querySelectorAll("button")).find((btn) =>
    ["mark as completed", "tandai sebagai selesai"].includes(
      (btn.textContent || "").trim().toLowerCase()
    )
  );
  if (markCompleteBtn && !markCompleteBtn.disabled) {
    markCompleteBtn.click();
    return;
  }

  // 6. Klik tombol Next / Pergi ke item berikutnya
  const nextBtn =
    document.querySelector('button[aria-label="Go to next item"]') ||
    Array.from(document.querySelectorAll("button, a")).find((el) => {
      const txt = (el.textContent || "").trim().toLowerCase();
      return (
        txt.includes("pergi ke item berikutnya") ||
        txt.includes("go to next item") ||
        txt === "next" ||
        txt === "berikutnya"
      );
    });

  if (nextBtn && !nextBtn.disabled) {
    nextBtn.click();
  }
}

function startLoop() {
  if (loopTimer) return;
  console.log("[Auto-Skipper] Loop dimulai!");
  loopTimer = setInterval(runSkipperStep, 2000);
}

function stopLoop() {
  if (loopTimer) {
    clearInterval(loopTimer);
    loopTimer = null;
    console.log("[Auto-Skipper] Loop dihentikan.");
  }
}

chrome.storage.local.get(["autoSkipActive"], (res) => {
  if (res.autoSkipActive) startLoop();
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes.autoSkipActive) {
    changes.autoSkipActive.newValue ? startLoop() : stopLoop();
  }
});