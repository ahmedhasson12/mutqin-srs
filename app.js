(function () {
  "use strict";

  /* ==================== 1. SRS & STREAK ENGINE ==================== */
  const STORAGE_KEY = "mutqin_srs_cards_v1";
  const STREAK_KEY = "mutqin_srs_streak_v1";
  const DAY_MS = 24 * 60 * 60 * 1000;
  let simulatedOffsetDays = 0;

  function getDateKey(ts) {
    const d = new Date(ts);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  const MutqinStreak = {
    load: () => {
      try {
        const raw = localStorage.getItem(STREAK_KEY);
        return raw ? JSON.parse(raw) : { count: 0, lastDate: null };
      } catch (e) { return { count: 0, lastDate: null }; }
    },
    recordActivity: (nowTs) => {
      const data = MutqinStreak.load();
      const today = getDateKey(nowTs);
      const yesterday = getDateKey(nowTs - DAY_MS);
      if (data.lastDate === today) return data.count;
      const nextCount = data.lastDate === yesterday ? (data.count || 0) + 1 : 1;
      try {
        localStorage.setItem(STREAK_KEY, JSON.stringify({ count: nextCount, lastDate: today }));
      } catch (e) {}
      return nextCount;
    },
    getCurrent: (nowTs) => {
      const data = MutqinStreak.load();
      const today = getDateKey(nowTs);
      const yesterday = getDateKey(nowTs - DAY_MS);
      if (data.lastDate === today || data.lastDate === yesterday) return data.count || 0;
      return 0;
    }
  };

  const MutqinSRS = {
    getVirtualNow: () => Date.now() + simulatedOffsetDays * DAY_MS,
    getOffsetDays: () => simulatedOffsetDays,
    advanceDays: (days) => { simulatedOffsetDays += Number(days) || 0; return simulatedOffsetDays; },
    resetDays: () => { simulatedOffsetDays = 0; return 0; },
    loadCards: () => {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      } catch (e) { return []; }
    },
    saveCards: (cards) => {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(cards)); } catch (e) {}
    },
    detectContentType: (text) => {
      const cleaned = (text || "").trim();
      const words = cleaned.split(/\s+/).filter(Boolean);
      return words.length > 1 || /[.!?؟،,]/.test(cleaned) ? "sentence" : "word";
    },
    calculateSchedule: (rating, currentEasyStreak = 0, baseTimestamp = MutqinSRS.getVirtualNow()) => {
      if (rating === "mastered") {
        return { status: "mastered", intervalDays: 0, easyStreak: currentEasyStreak, dueAt: null, masteredAt: baseTimestamp };
      }
      if (rating === "hard") {
        return { status: "hard", intervalDays: 2, easyStreak: 0, dueAt: baseTimestamp + 2 * DAY_MS, masteredAt: null };
      }
      if (rating === "medium") {
        return { status: "medium", intervalDays: 3, easyStreak: 0, dueAt: baseTimestamp + 3 * DAY_MS, masteredAt: null };
      }
      const nextEasyStreak = (currentEasyStreak || 0) + 1;
      const interval = nextEasyStreak >= 2 ? 10 : 5;
      return { status: "easy", intervalDays: interval, easyStreak: nextEasyStreak, dueAt: baseTimestamp + interval * DAY_MS, masteredAt: null };
    },
    createCard: ({ english, arabic, note = "", initialRating = "hard" }) => {
      const now = MutqinSRS.getVirtualNow();
      const schedule = MutqinSRS.calculateSchedule(initialRating, 0, now);
      MutqinStreak.recordActivity(now);
      return {
        id: "card_" + now + "_" + Math.random().toString(36).slice(2, 7),
        english: english.trim(),
        arabic: arabic.trim(),
        note: note.trim(),
        type: MutqinSRS.detectContentType(english),
        status: schedule.status,
        intervalDays: schedule.intervalDays,
        easyStreak: schedule.easyStreak,
        createdAt: now,
        dueAt: schedule.dueAt,
        masteredAt: schedule.masteredAt,
        reviewCount: 0
      };
    },
    reviewCard: (card, rating) => {
      const now = MutqinSRS.getVirtualNow();
      const schedule = MutqinSRS.calculateSchedule(rating, card.easyStreak || 0, now);
      MutqinStreak.recordActivity(now);
      return {
        ...card,
        status: schedule.status,
        intervalDays: schedule.intervalDays,
        easyStreak: schedule.easyStreak,
        dueAt: schedule.dueAt,
        masteredAt: schedule.masteredAt,
        reviewCount: (card.reviewCount || 0) + 1
      };
    },
    isCardDue: (card) => card.status !== "mastered" && Boolean(card.dueAt) && card.dueAt <= MutqinSRS.getVirtualNow(),
    getDaysRemaining: (card) => {
      if (card.status === "mastered" || !card.dueAt) return 0;
      const diff = card.dueAt - MutqinSRS.getVirtualNow();
      return diff <= 0 ? 0 : Math.ceil(diff / DAY_MS);
    }
  };

  /* ==================== 2. SPEECH & TRANSLATOR ==================== */
  let speechRate = 1.0;
  let autoSpeakEnabled = localStorage.getItem("mutqin_autospeak") === "1";
  let cachedVoices = [];

  function refreshVoices() {
    if ("speechSynthesis" in window) {
      cachedVoices = window.speechSynthesis.getVoices() || [];
    }
  }
  if ("speechSynthesis" in window) {
    refreshVoices();
    window.speechSynthesis.onvoiceschanged = refreshVoices;
  }

  const MutqinSpeech = {
    toggleRate: () => { speechRate = speechRate === 1.0 ? 0.75 : 1.0; return speechRate; },
    speak: (text, accent = "US", onEndCallback = null) => {
      const cleanText = (text || "").trim();
      if (!cleanText || !("speechSynthesis" in window)) return false;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(cleanText);
      const lang = accent === "UK" ? "en-GB" : "en-US";
      utterance.lang = lang;
      utterance.rate = speechRate;
      if (!cachedVoices.length) refreshVoices();
      const exact = cachedVoices.find((v) => v.lang && v.lang.toLowerCase() === lang.toLowerCase());
      const fallback = cachedVoices.find((v) => v.lang && v.lang.toLowerCase().startsWith("en"));
      if (exact || fallback) utterance.voice = exact || fallback;
      if (typeof onEndCallback === "function") {
        utterance.onend = onEndCallback;
        utterance.onerror = onEndCallback;
      }
      window.speechSynthesis.speak(utterance);
      return true;
    },
    stopSpeech: () => { if ("speechSynthesis" in window) window.speechSynthesis.cancel(); },
    translateEnToAr: async (englishText) => {
      const query = (englishText || "").trim();
      if (!query) throw new Error("EMPTY");
      const url = "https://api.mymemory.translated.net/get?q=" + encodeURIComponent(query) + "&langpair=en|ar";
      const response = await fetch(url);
      if (!response.ok) throw new Error("NET");
      const data = await response.json();
      const translated = data && data.responseData && data.responseData.translatedText;
      if (!translated) throw new Error("NONE");
      return translated.trim();
    }
  };

  /* ==================== 3. UI CONTROLLER ==================== */
  let cards = MutqinSRS.loadCards();
  let activeTab = "review";
  let reviewMode = "flashcard";
  let isAnswerRevealed = false;
  let lastSpokenCardId = null;
  let spellingResult = null;
  let masteredFilter = "all";
  let libraryFilter = "all";
  let drillActive = false;
  let drillIndex = 0;
  let drillAutoplaying = false;

  const reviewStage = document.getElementById("review-stage");
  const masteredContainer = document.getElementById("mastered-list-container");
  const libraryContainer = document.getElementById("library-list-container");
  const toastContainer = document.getElementById("toast-container");

  function showToast(message) {
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = message;
    toastContainer.appendChild(el);
    setTimeout(() => el.remove(), 2900);
  }

  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str || "";
    return div.innerHTML;
  }

  function normalizeAnswer(str) {
    return (str || "")
      .toLowerCase()
      .replace(/[.,!?;:'"’“”\-]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function persist() {
    MutqinSRS.saveCards(cards);
    updateCounters();
  }

  function updateCounters() {
    const dueCount = cards.filter(MutqinSRS.isCardDue).length;
    const masteredCount = cards.filter((c) => c.status === "mastered").length;
    const learningCount = cards.length - masteredCount;
    const streakCount = MutqinStreak.getCurrent(MutqinSRS.getVirtualNow());

    document.getElementById("badge-review").textContent = dueCount;
    document.getElementById("badge-mastered").textContent = masteredCount;
    document.getElementById("badge-all").textContent = cards.length;
    document.getElementById("mob-badge-review").textContent = dueCount;
    document.getElementById("mob-badge-mastered").textContent = masteredCount;
    document.getElementById("kpi-due").textContent = dueCount;
    document.getElementById("kpi-learning").textContent = learningCount;
    document.getElementById("kpi-mastered").textContent = masteredCount;
    document.getElementById("kpi-streak").textContent = streakCount + (streakCount === 1 ? " يوم" : " أيام");

    const offset = MutqinSRS.getOffsetDays();
    const simBanner = document.getElementById("sim-banner");
    if (offset > 0) {
      const simDate = new Date(MutqinSRS.getVirtualNow()).toLocaleDateString("ar-IQ", {
        weekday: "long", year: "numeric", month: "short", day: "numeric"
      });
      document.getElementById("sim-date-text").textContent = simDate;
      document.getElementById("sim-offset-days").textContent = offset;
      simBanner.classList.remove("hidden");
    } else {
      simBanner.classList.add("hidden");
    }
  }

  function switchTab(tabName) {
    activeTab = tabName;
    stopDrillAutoplay();
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.classList.toggle("hidden", panel.id !== "tab-" + tabName);
    });
    document.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tabName);
    });
    renderActiveTab();
  }

  function renderActiveTab() {
    updateCounters();
    if (activeTab === "review") renderReviewStage();
    if (activeTab === "mastered") renderMasteredList();
    if (activeTab === "library") renderLibraryList();
  }

  /* ==================== 1. DAILY REVIEW (3 MODES) ==================== */
  function renderReviewStage() {
    const dueCards = cards.filter(MutqinSRS.isCardDue);
    const modeWrap = document.getElementById("review-mode-wrap");

    if (cards.length === 0) {
      modeWrap.classList.add("hidden");
      reviewStage.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          </div>
          <h3 class="empty-title">قائمتك فارغة حالياً — ابدأ بإضافة كلماتك</h3>
          <p class="empty-desc">التطبيق يعرض الكلمات والجمل التي تضيفها أنت فقط. أضف أول كلمة أو جملة وسنبدأ بجدولتها ونطقها لك فوراً.</p>
          <button type="button" class="btn-primary" id="empty-go-add-btn">إضافة أول كلمة أو جملة</button>
        </div>
      `;
      document.getElementById("empty-go-add-btn").addEventListener("click", () => switchTab("add"));
      return;
    }

    if (dueCards.length === 0) {
      modeWrap.classList.add("hidden");
      const learningCards = cards.filter((c) => c.status !== "mastered");
      let nextMsg = "جميع كلماتك الحالية انتقلت إلى جدول الكلمات المحفوظة!";
      if (learningCards.length > 0) {
        const minDays = Math.min(...learningCards.map(MutqinSRS.getDaysRemaining));
        nextMsg = `أحسنت! لا توجد بطاقات مستحقة اليوم. أقرب مراجعة قادمة بعد ${minDays} ${minDays === 1 ? "يوم" : "أيام"}.`;
      }

      reviewStage.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
          </div>
          <h3 class="empty-title">أتممت مراجعة اليوم بنجاح</h3>
          <p class="empty-desc">${escapeHtml(nextMsg)}</p>
          <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:10px;">
            <button type="button" class="btn-primary" id="done-go-add-btn">إضافة كلمات جديدة</button>
            <button type="button" class="btn-secondary" id="done-go-mastered-btn">جدول الكلمات المحفوظة</button>
          </div>
        </div>
      `;
      document.getElementById("done-go-add-btn").addEventListener("click", () => switchTab("add"));
      document.getElementById("done-go-mastered-btn").addEventListener("click", () => switchTab("mastered"));
      return;
    }

    modeWrap.classList.remove("hidden");
    const current = dueCards[0];
    const nextEasyDays = (current.easyStreak || 0) >= 1 ? 10 : 5;
    const statusLabels = {
      hard: "صعبة (كل يومين)",
      medium: "متوسطة (كل 3 أيام)",
      easy: current.easyStreak >= 2 ? "سهلة (كل 10 أيام)" : "سهلة (كل 5 أيام)"
    };

    const totalLearning = cards.filter((c) => c.status !== "mastered").length;
    const reviewedTodayRatio = totalLearning > 0
      ? Math.max(8, Math.round(((totalLearning - dueCards.length) / totalLearning) * 100))
      : 100;

    if ((autoSpeakEnabled || reviewMode === "listening") && lastSpokenCardId !== current.id + "_" + reviewMode) {
      lastSpokenCardId = current.id + "_" + reviewMode;
      setTimeout(() => MutqinSpeech.speak(current.english, "US"), 160);
    }

    let frontHtml = "";
    if (reviewMode === "flashcard") {
      frontHtml = `
        <p class="flashcard-english" dir="ltr">${escapeHtml(current.english)}</p>
        <div class="flashcard-audio-bar">
          <button type="button" class="btn-audio" id="card-speak-us">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
            <span dir="ltr">نطق US</span>
          </button>
          <button type="button" class="btn-audio" id="card-speak-uk">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
            <span dir="ltr">نطق UK</span>
          </button>
        </div>
      `;
    } else if (reviewMode === "listening") {
      frontHtml = `
        ${
          !isAnswerRevealed
            ? `<div class="listening-mask">
                <strong>استمع وحاول فهم الكلمة أو الجملة</strong>
                <span>النص الإنجليزي مخفي لتدريب أذنك — اضغط على US أو UK للاستماع</span>
               </div>`
            : `<p class="flashcard-english" dir="ltr">${escapeHtml(current.english)}</p>`
        }
        <div class="flashcard-audio-bar">
          <button type="button" class="btn-audio" id="card-speak-us">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
            <span dir="ltr">استماع US</span>
          </button>
          <button type="button" class="btn-audio" id="card-speak-uk">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
            <span dir="ltr">استماع UK</span>
          </button>
        </div>
      `;
    } else {
      frontHtml = `
        <p class="spelling-prompt-ar">${escapeHtml(current.arabic)}</p>
        <div class="flashcard-audio-bar">
          <button type="button" class="btn-audio" id="card-speak-us">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
            <span dir="ltr">تلميح صوتي US</span>
          </button>
          <button type="button" class="btn-audio" id="card-speak-uk">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
            <span dir="ltr">تلميح صوتي UK</span>
          </button>
        </div>
        ${
          !isAnswerRevealed
            ? `<form class="spelling-box" id="spelling-check-form" autocomplete="off">
                <input type="text" id="spelling-input" class="form-input input-en" dir="ltr" placeholder="اكتب الكلمة أو الجملة بالإنجليزية هنا..." required />
                <button type="submit" class="btn-primary">تحقق من الإجابة</button>
               </form>`
            : `
              <div class="spelling-box">
                ${
                  spellingResult
                    ? `<div class="spelling-feedback ${spellingResult.isCorrect ? "ok" : "warn"}">
                        ${spellingResult.isCorrect ? "إجابة صحيحة ومطابقة تماماً!" : "كتابتك: " + escapeHtml(spellingResult.userAnswer)}
                       </div>`
                    : ""
                }
                <p class="flashcard-english" dir="ltr" style="margin:6px 0;">${escapeHtml(current.english)}</p>
              </div>
            `
        }
      `;
    }

    const revealButtonLabel =
      reviewMode === "listening"
        ? "كشف النص الإنجليزي والترجمة"
        : reviewMode === "spelling"
        ? "إظهار الإجابة الصحيحة مباشرة"
        : "إظهار الترجمة وخيارات التقييم";

    reviewStage.innerHTML = `
      <article class="card flashcard">
        <div class="flashcard-top">
          <div class="progress-wrap" aria-hidden="true">
            <div class="progress-fill" style="width: ${reviewedTodayRatio}%"></div>
          </div>
          <span class="progress-text">المتبقي: ${dueCards.length}</span>
        </div>

        <div class="flashcard-meta">
          <span class="badge badge-type">${current.type === "sentence" ? "جملة" : "كلمة"}</span>
          <span class="badge badge-${current.status}">${statusLabels[current.status] || "قيد التعلم"}</span>
        </div>

        ${frontHtml}

        ${
          !isAnswerRevealed
            ? `<button type="button" class="${reviewMode === "spelling" ? "btn-outline btn-lg" : "btn-primary btn-lg"}" id="reveal-answer-btn">${revealButtonLabel}</button>`
            : `
              <div class="flashcard-answer">
                ${reviewMode !== "spelling" ? `<p class="flashcard-arabic">${escapeHtml(current.arabic)}</p>` : ""}
                ${current.note ? `<p class="flashcard-note">${escapeHtml(current.note)}</p>` : ""}

                <div class="rating-grid">
                  <button type="button" class="rate-btn rate-hard" data-rate="hard">
                    <strong>صعبة</strong>
                    <span>كل يومين (2)</span>
                  </button>
                  <button type="button" class="rate-btn rate-medium" data-rate="medium">
                    <strong>متوسطة</strong>
                    <span>كل 3 أيام</span>
                  </button>
                  <button type="button" class="rate-btn rate-easy" data-rate="easy">
                    <strong>سهلة</strong>
                    <span>بعد ${nextEasyDays} أيام</span>
                  </button>
                  <button type="button" class="rate-btn rate-mastered" data-rate="mastered">
                    <strong>حفظ</strong>
                    <span>نقل للمحفوظات</span>
                  </button>
                </div>
              </div>
            `
        }
      </article>
    `;

    document.getElementById("card-speak-us").addEventListener("click", () => MutqinSpeech.speak(current.english, "US"));
    document.getElementById("card-speak-uk").addEventListener("click", () => MutqinSpeech.speak(current.english, "UK"));

    const spellingForm = document.getElementById("spelling-check-form");
    if (spellingForm) {
      const spInput = document.getElementById("spelling-input");
      spInput.focus();
      spellingForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const typed = spInput.value.trim();
        if (!typed) return;
        const isCorrect = normalizeAnswer(typed) === normalizeAnswer(current.english);
        spellingResult = { isCorrect, userAnswer: typed };
        isAnswerRevealed = true;
        MutqinSpeech.speak(current.english, "US");
        renderReviewStage();
      });
    }

    if (!isAnswerRevealed) {
      document.getElementById("reveal-answer-btn").addEventListener("click", () => {
        spellingResult = null;
        isAnswerRevealed = true;
        if (reviewMode === "listening" || reviewMode === "spelling") {
          MutqinSpeech.speak(current.english, "US");
        }
        renderReviewStage();
      });
    } else {
      reviewStage.querySelectorAll("[data-rate]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const rating = btn.dataset.rate;
          const idx = cards.findIndex((c) => c.id === current.id);
          if (idx !== -1) {
            cards[idx] = MutqinSRS.reviewCard(cards[idx], rating);
            persist();
            isAnswerRevealed = false;
            spellingResult = null;
            lastSpokenCardId = null;
            const feedbackMap = {
              hard: "تم تحديدها صعبة — ستظهر بعد يومين",
              medium: "تم تحديدها متوسطة — ستظهر بعد 3 أيام",
              easy: `تم تحديدها سهلة — ستظهر بعد ${cards[idx].intervalDays} أيام`,
              mastered: "ممتاز! تم نقلها إلى جدول الكلمات المحفوظة"
            };
            showToast(feedbackMap[rating]);
            renderReviewStage();
          }
        });
      });
    }
  }

  /* ==================== 2. MASTERED / SAVED WORDS TABLE ==================== */
  function getFilteredMastered() {
    const query = (document.getElementById("mastered-search").value || "").trim().toLowerCase();
    return cards
      .filter((c) => c.status === "mastered")
      .filter((c) => masteredFilter === "all" || c.type === masteredFilter)
      .filter((c) => !query || c.english.toLowerCase().includes(query) || c.arabic.toLowerCase().includes(query))
      .sort((a, b) => (b.masteredAt || b.createdAt) - (a.masteredAt || a.createdAt));
  }

  function renderMasteredList() {
    const list = getFilteredMastered();
    const totalMastered = cards.filter((c) => c.status === "mastered").length;
    updateDrillPanel(list);

    if (totalMastered === 0) {
      masteredContainer.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
          </div>
          <h3 class="empty-title">جدول الكلمات المحفوظة فارغ حالياً</h3>
          <p class="empty-desc">عندما تضغط على زر «حفظ» أثناء المراجعة أو عند إضافة كلمة متقنة، ستظهر هنا في جدول منظم مع نطقها الصوتي.</p>
          <button type="button" class="btn-primary" id="mastered-empty-btn">الذهاب للمراجعة</button>
        </div>
      `;
      document.getElementById("mastered-empty-btn").addEventListener("click", () => switchTab("review"));
      return;
    }

    if (list.length === 0) {
      masteredContainer.innerHTML = `
        <div class="empty-state">
          <h3 class="empty-title">لا توجد نتائج مطابقة لبحثك</h3>
          <p class="empty-desc">جرّب البحث بكلمة أخرى أو تغيير الفلتر.</p>
        </div>
      `;
      return;
    }

    masteredContainer.innerHTML = `
      <div class="table-card">
        <table class="saved-table">
          <thead>
            <tr>
              <th>#</th>
              <th>الكلمة / الجملة (English)</th>
              <th>الترجمة العربية</th>
              <th>النوع</th>
              <th>النطق الصوتي</th>
              <th>إجراءات</th>
            </tr>
          </thead>
          <tbody>
            ${list.map((item, idx) => `
              <tr>
                <td>${idx + 1}</td>
                <td class="cell-en">${escapeHtml(item.english)}</td>
                <td class="cell-ar">
                  ${escapeHtml(item.arabic)}
                  ${item.note ? `<span class="cell-note">${escapeHtml(item.note)}</span>` : ""}
                </td>
                <td><span class="badge badge-type">${item.type === "sentence" ? "جملة" : "كلمة"}</span></td>
                <td>
                  <div class="mini-audio-btns">
                    <button type="button" class="btn-mini" data-speak-text="${escapeHtml(item.english)}" data-accent="US">US</button>
                    <button type="button" class="btn-mini" data-speak-text="${escapeHtml(item.english)}" data-accent="UK">UK</button>
                  </div>
                </td>
                <td>
                  <div class="item-action-btns">
                    <button type="button" class="btn-mini" data-restore-id="${item.id}" title="إعادة إلى جدول المراجعة">إعادة للتعلم</button>
                    <button type="button" class="btn-mini" data-edit-id="${item.id}">تعديل</button>
                  </div>
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;

    masteredContainer.querySelectorAll("[data-speak-text]").forEach((btn) => {
      btn.addEventListener("click", () => MutqinSpeech.speak(btn.dataset.speakText, btn.dataset.accent));
    });

    masteredContainer.querySelectorAll("[data-restore-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = cards.findIndex((c) => c.id === btn.dataset.restoreId);
        if (idx !== -1) {
          cards[idx] = MutqinSRS.reviewCard(cards[idx], "hard");
          persist();
          showToast("تمت إعادة البطاقة إلى المراجعة (صعبة - كل يومين)");
          renderMasteredList();
        }
      });
    });

    masteredContainer.querySelectorAll("[data-edit-id]").forEach((btn) => {
      btn.addEventListener("click", () => openEditModal(btn.dataset.editId));
    });
  }

  function updateDrillPanel(list) {
    const panel = document.getElementById("audio-drill-panel");
    if (!drillActive || list.length === 0) {
      panel.classList.add("hidden");
      stopDrillAutoplay();
      return;
    }
    panel.classList.remove("hidden");
    if (drillIndex >= list.length) drillIndex = 0;
    const item = list[drillIndex];
    document.getElementById("drill-counter").textContent = `${drillIndex + 1} / ${list.length}`;
    document.getElementById("drill-en").textContent = item.english;
    document.getElementById("drill-ar").textContent = item.arabic;
  }

  function stopDrillAutoplay() {
    drillAutoplaying = false;
    MutqinSpeech.stopSpeech();
    const btn = document.getElementById("drill-autoplay-btn");
    if (btn) btn.textContent = "تشغيل متتالي";
  }

  function runDrillAutoplayStep() {
    if (!drillAutoplaying) return;
    const list = getFilteredMastered();
    if (!list.length) { stopDrillAutoplay(); return; }
    updateDrillPanel(list);
    MutqinSpeech.speak(list[drillIndex].english, "US", () => {
      if (!drillAutoplaying) return;
      setTimeout(() => {
        if (!drillAutoplaying) return;
        drillIndex = (drillIndex + 1) % list.length;
        runDrillAutoplayStep();
      }, 950);
    });
  }

  /* ==================== 3. LIBRARY & EDIT MODAL ==================== */
  function renderLibraryList() {
    const query = (document.getElementById("library-search").value || "").trim().toLowerCase();
    const filtered = cards
      .filter((c) => libraryFilter === "all" || c.status === libraryFilter)
      .filter((c) => !query || c.english.toLowerCase().includes(query) || c.arabic.toLowerCase().includes(query))
      .sort((a, b) => b.createdAt - a.createdAt);

    if (cards.length === 0) {
      libraryContainer.innerHTML = `
        <div class="empty-state">
          <h3 class="empty-title">لا توجد بطاقات مضافة بعد</h3>
          <p class="empty-desc">جميع الكلمات والجمل التي تضيفها ستظهر هنا لإدارتها وتعديلها.</p>
          <button type="button" class="btn-primary" id="lib-empty-add-btn">إضافة كلمة جديدة</button>
        </div>
      `;
      document.getElementById("lib-empty-add-btn").addEventListener("click", () => switchTab("add"));
      return;
    }

    if (filtered.length === 0) {
      libraryContainer.innerHTML = `
        <div class="empty-state">
          <h3 class="empty-title">لا توجد بطاقات مطابقة</h3>
          <p class="empty-desc">عدّل كلمات البحث أو اختر فلتر حالة مختلف.</p>
        </div>
      `;
      return;
    }

    const statusBadgeText = {
      hard: "صعبة • كل يومين",
      medium: "متوسطة • كل 3 أيام",
      easy: "سهلة",
      mastered: "محفوظة"
    };

    libraryContainer.innerHTML = `
      <div class="words-grid">
        ${filtered.map((item) => {
          const daysLeft = MutqinSRS.getDaysRemaining(item);
          const scheduleHint = item.status === "mastered"
            ? "في جدول المحفوظات"
            : daysLeft === 0 ? "مستحقة للمراجعة الآن" : `تُعرض بعد ${daysLeft} ${daysLeft === 1 ? "يوم" : "أيام"}`;
          const easyTag = item.status === "easy" ? `سهلة • كل ${item.intervalDays} أيام` : statusBadgeText[item.status];
          return `
            <article class="word-item-card">
              <div>
                <div class="word-item-top">
                  <span class="badge badge-${item.status}">${easyTag}</span>
                  <span class="badge badge-type">${scheduleHint}</span>
                </div>
                <p class="word-item-en" dir="ltr">${escapeHtml(item.english)}</p>
                <p class="word-item-ar">${escapeHtml(item.arabic)}</p>
                ${item.note ? `<p class="word-item-note">${escapeHtml(item.note)}</p>` : ""}
              </div>
              <div class="word-item-footer">
                <div class="mini-audio-btns">
                  <button type="button" class="btn-mini" data-lib-speak="${escapeHtml(item.english)}" data-accent="US">US</button>
                  <button type="button" class="btn-mini" data-lib-speak="${escapeHtml(item.english)}" data-accent="UK">UK</button>
                </div>
                <div class="item-action-btns">
                  <button type="button" class="btn-mini" data-lib-edit="${item.id}">تعديل</button>
                  <button type="button" class="btn-mini btn-danger-ghost" data-delete-id="${item.id}">حذف</button>
                </div>
              </div>
            </article>
          `;
        }).join("")}
      </div>
    `;

    libraryContainer.querySelectorAll("[data-lib-speak]").forEach((btn) => {
      btn.addEventListener("click", () => MutqinSpeech.speak(btn.dataset.libSpeak, btn.dataset.accent));
    });

    libraryContainer.querySelectorAll("[data-lib-edit]").forEach((btn) => {
      btn.addEventListener("click", () => openEditModal(btn.dataset.libEdit));
    });

    libraryContainer.querySelectorAll("[data-delete-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        cards = cards.filter((c) => c.id !== btn.dataset.deleteId);
        persist();
        showToast("تم حذف البطاقة");
        renderLibraryList();
      });
    });
  }

  /* Edit Modal Logic */
  const editModal = document.getElementById("edit-modal");
  function openEditModal(cardId) {
    const card = cards.find((c) => c.id === cardId);
    if (!card) return;
    document.getElementById("edit-card-id").value = card.id;
    document.getElementById("edit-en").value = card.english;
    document.getElementById("edit-ar").value = card.arabic;
    document.getElementById("edit-note").value = card.note || "";
    editModal.classList.remove("hidden");
  }

  function closeEditModal() {
    editModal.classList.add("hidden");
  }

  document.getElementById("close-edit-modal-btn").addEventListener("click", closeEditModal);
  document.getElementById("cancel-edit-btn").addEventListener("click", closeEditModal);
  document.getElementById("edit-card-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const id = document.getElementById("edit-card-id").value;
    const en = document.getElementById("edit-en").value.trim();
    const ar = document.getElementById("edit-ar").value.trim();
    const note = document.getElementById("edit-note").value.trim();
    if (!en || !ar) return showToast("النص الإنجليزي والترجمة مطلوبان");

    const idx = cards.findIndex((c) => c.id === id);
    if (idx !== -1) {
      cards[idx] = {
        ...cards[idx],
        english: en,
        arabic: ar,
        note,
        type: MutqinSRS.detectContentType(en)
      };
      persist();
      closeEditModal();
      renderActiveTab();
      showToast("تم تحديث البطاقة بنجاح");
    }
  });

  /* ==================== EVENT BINDINGS ==================== */
  document.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  document.querySelectorAll("[data-review-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      reviewMode = btn.dataset.reviewMode;
      isAnswerRevealed = false;
      spellingResult = null;
      lastSpokenCardId = null;
      document.querySelectorAll("[data-review-mode]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      renderReviewStage();
    });
  });

  const savedTheme = localStorage.getItem("mutqin_theme") || "light";
  document.documentElement.setAttribute("data-theme", savedTheme);
  document.getElementById("theme-toggle-btn").addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme");
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("mutqin_theme", next);
  });

  const autoSpeakBtn = document.getElementById("auto-speak-toggle-btn");
  function syncAutoSpeakUI() {
    autoSpeakBtn.classList.toggle("is-on", autoSpeakEnabled);
  }
  syncAutoSpeakUI();
  autoSpeakBtn.addEventListener("click", () => {
    autoSpeakEnabled = !autoSpeakEnabled;
    localStorage.setItem("mutqin_autospeak", autoSpeakEnabled ? "1" : "0");
    syncAutoSpeakUI();
    showToast(autoSpeakEnabled ? "تم تفعيل النطق التلقائي للبطاقات" : "تم إيقاف النطق التلقائي");
  });

  document.getElementById("speed-toggle-btn").addEventListener("click", () => {
    const rate = MutqinSpeech.toggleRate();
    document.getElementById("speed-label").textContent = rate.toFixed(rate === 1 ? 1 : 2) + "x";
    showToast(rate === 0.75 ? "تم تفعيل النطق البطيء (0.75x)" : "تم تفعيل النطق الطبيعي (1.0x)");
  });

  document.querySelectorAll("[data-add-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.addMode;
      document.querySelectorAll("[data-add-mode]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById("single-add-panel").classList.toggle("hidden", mode !== "single");
      document.getElementById("bulk-add-panel").classList.toggle("hidden", mode !== "bulk");
    });
  });

  const inputEn = document.getElementById("input-en");
  const typePill = document.getElementById("detected-type-pill");
  const dupWarning = document.getElementById("duplicate-warning");

  inputEn.addEventListener("input", () => {
    const val = inputEn.value.trim();
    const kind = MutqinSRS.detectContentType(val);
    typePill.textContent = kind === "sentence" ? "جملة كاملة" : "كلمة مفردة";

    if (val.length >= 2) {
      const exists = cards.find((c) => c.english.toLowerCase() === val.toLowerCase());
      if (exists) {
        dupWarning.textContent = `تنبيه: هذه العبارة مضافة مسبقاً بترجمة «${exists.arabic}».`;
        dupWarning.classList.remove("hidden");
      } else {
        dupWarning.classList.add("hidden");
      }
    } else {
      dupWarning.classList.add("hidden");
    }
  });

  document.getElementById("preview-us-btn").addEventListener("click", () => {
    if (!inputEn.value.trim()) return showToast("اكتب الكلمة أو الجملة أولاً");
    MutqinSpeech.speak(inputEn.value, "US");
  });

  document.getElementById("preview-uk-btn").addEventListener("click", () => {
    if (!inputEn.value.trim()) return showToast("اكتب الكلمة أو الجملة أولاً");
    MutqinSpeech.speak(inputEn.value, "UK");
  });

  document.getElementById("auto-translate-btn").addEventListener("click", async () => {
    const text = inputEn.value.trim();
    if (!text) return showToast("أدخل الكلمة أو الجملة الإنجليزية أولاً");
    const btnText = document.getElementById("translate-btn-text");
    btnText.textContent = "جاري الترجمة...";
    try {
      const translated = await MutqinSpeech.translateEnToAr(text);
      document.getElementById("input-ar").value = translated;
      showToast("تم جلب الترجمة بنجاح");
    } catch (err) {
      showToast("تعذّر الاتصال بخدمة الترجمة، يمكنك كتابتها يدوياً");
    } finally {
      btnText.textContent = "ترجمة تلقائية";
    }
  });

  document.getElementById("add-card-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const en = inputEn.value.trim();
    const ar = document.getElementById("input-ar").value.trim();
    const note = document.getElementById("input-note").value.trim();
    const rating = document.querySelector('input[name="initial-rating"]:checked').value;

    if (!en || !ar) {
      showToast("يرجى إدخال النص الإنجليزي والترجمة العربية");
      return;
    }

    const newCard = MutqinSRS.createCard({ english: en, arabic: ar, note, initialRating: rating });
    cards.unshift(newCard);
    persist();
    e.target.reset();
    typePill.textContent = "كلمة مفردة";
    dupWarning.classList.add("hidden");
    showToast(rating === "mastered" ? "تمت الإضافة مباشرة إلى جدول الكلمات المحفوظة" : "تمت إضافة البطاقة وجدولتها بنجاح");
  });

  const bulkInput = document.getElementById("bulk-input");
  const bulkCountPill = document.getElementById("bulk-count-pill");
  bulkInput.addEventListener("input", () => {
    const lines = bulkInput.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    bulkCountPill.textContent = `${lines.length} عناصر`;
  });

  document.getElementById("bulk-add-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const lines = bulkInput.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return showToast("أدخل سطراً واحداً على الأقل");

    const rating = document.querySelector('input[name="bulk-rating"]:checked').value;
    const submitBtn = document.getElementById("bulk-submit-btn");
    const submitText = document.getElementById("bulk-submit-text");
    submitBtn.disabled = true;

    let addedCount = 0;
    let skippedDuplicates = 0;

    for (let i = 0; i < lines.length; i++) {
      submitText.textContent = `جاري معالجة ${i + 1} من ${lines.length}...`;
      const rawLine = lines[i];
      const parts = rawLine.split(/\s*[=|]\s*/);
      const en = (parts[0] || "").trim();
      let ar = (parts[1] || "").trim();

      if (!en) continue;
      if (cards.some((c) => c.english.toLowerCase() === en.toLowerCase())) {
        skippedDuplicates++;
        continue;
      }

      if (!ar) {
        try {
          ar = await MutqinSpeech.translateEnToAr(en);
        } catch (err) {
          ar = "— (أضف الترجمة بالتعديل)";
        }
      }

      const card = MutqinSRS.createCard({ english: en, arabic: ar, initialRating: rating });
      cards.unshift(card);
      addedCount++;
    }

    persist();
    bulkInput.value = "";
    bulkCountPill.textContent = "0 عناصر";
    submitBtn.disabled = false;
    submitText.textContent = "ترجمة وإضافة جميع العناصر";

    const msg = skippedDuplicates > 0
      ? `تمت إضافة ${addedCount} عنصر وتجاهل ${skippedDuplicates} مكرر`
      : `تمت إضافة ${addedCount} عنصر بنجاح!`;
    showToast(msg);
  });

  document.getElementById("mastered-search").addEventListener("input", renderMasteredList);
  document.querySelectorAll("[data-mastered-filter]").forEach((chip) => {
    chip.addEventListener("click", () => {
      masteredFilter = chip.dataset.masteredFilter;
      document.querySelectorAll("[data-mastered-filter]").forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      drillIndex = 0;
      renderMasteredList();
    });
  });

  document.getElementById("toggle-audio-drill-btn").addEventListener("click", () => {
    const list = getFilteredMastered();
    if (!list.length) return showToast("أضف كلمات محفوظة أولاً لتشغيل التدريب الصوتي");
    drillActive = !drillActive;
    drillIndex = 0;
    if (!drillActive) stopDrillAutoplay();
    renderMasteredList();
  });

  document.getElementById("drill-prev-btn").addEventListener("click", () => {
    const list = getFilteredMastered();
    if (!list.length) return;
    drillIndex = (drillIndex - 1 + list.length) % list.length;
    updateDrillPanel(list);
    MutqinSpeech.speak(list[drillIndex].english, "US");
  });

  document.getElementById("drill-next-btn").addEventListener("click", () => {
    const list = getFilteredMastered();
    if (!list.length) return;
    drillIndex = (drillIndex + 1) % list.length;
    updateDrillPanel(list);
    MutqinSpeech.speak(list[drillIndex].english, "US");
  });

  document.getElementById("drill-us-btn").addEventListener("click", () => {
    const list = getFilteredMastered();
    if (list[drillIndex]) MutqinSpeech.speak(list[drillIndex].english, "US");
  });

  document.getElementById("drill-uk-btn").addEventListener("click", () => {
    const list = getFilteredMastered();
    if (list[drillIndex]) MutqinSpeech.speak(list[drillIndex].english, "UK");
  });

  document.getElementById("drill-autoplay-btn").addEventListener("click", () => {
    if (drillAutoplaying) {
      stopDrillAutoplay();
    } else {
      drillAutoplaying = true;
      document.getElementById("drill-autoplay-btn").textContent = "إيقاف";
      runDrillAutoplayStep();
    }
  });

  document.getElementById("library-search").addEventListener("input", renderLibraryList);
  document.querySelectorAll("[data-lib-filter]").forEach((chip) => {
    chip.addEventListener("click", () => {
      libraryFilter = chip.dataset.libFilter;
      document.querySelectorAll("[data-lib-filter]").forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      renderLibraryList();
    });
  });

  document.querySelectorAll("[data-advance-days]").forEach((btn) => {
    btn.addEventListener("click", () => {
      MutqinSRS.advanceDays(Number(btn.dataset.advanceDays));
      isAnswerRevealed = false;
      spellingResult = null;
      lastSpokenCardId = null;
      renderActiveTab();
      showToast(`تم تقديم الوقت +${btn.dataset.advanceDays} يوم`);
    });
  });

  function handleSimReset() {
    MutqinSRS.resetDays();
    isAnswerRevealed = false;
    spellingResult = null;
    lastSpokenCardId = null;
    renderActiveTab();
    showToast("تمت العودة للتاريخ الفعلي");
  }
  document.getElementById("sim-reset-btn").addEventListener("click", handleSimReset);
  document.getElementById("sim-reset-banner-btn").addEventListener("click", handleSimReset);

  document.getElementById("export-json-btn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(cards, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "mutqin-srs-backup.json";
    a.click();
    URL.revokeObjectURL(url);
  });

  document.getElementById("export-csv-btn").addEventListener("click", () => {
    const header = "English,Arabic,Type,Status,IntervalDays,Note\n";
    const rows = cards
      .map((c) => [c.english, c.arabic, c.type, c.status, c.intervalDays, c.note].map((v) => `"${String(v || "").replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob(["\uFEFF" + header + rows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "mutqin-srs-words.csv";
    a.click();
    URL.revokeObjectURL(url);
  });

  document.getElementById("import-json-input").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = JSON.parse(reader.result);
        if (!Array.isArray(imported)) throw new Error("Invalid");
        cards = imported;
        persist();
        renderActiveTab();
        showToast(`تم استيراد ${cards.length} بطاقة بنجاح`);
      } catch (err) {
        showToast("ملف JSON غير صالح");
      }
    };
    reader.readAsText(file);
  });

  renderActiveTab();
})();
