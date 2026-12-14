(function () {
  'use strict';

  const DATA = window.VOCAB_DATA || { cet4: [], cet6: [] };
  const STORAGE_KEY = 'ciya.v1';
  const SOURCE_LABELS = { cet4: '四级', cet6: '六级', custom: '自定义', plan: '计划' };
  const TYPE_LABELS = {
    zh2en: '给中文，填英文',
    initial: '给首字母，填英文',
    en2zh: '给英文，填中文'
  };

  const DEFAULT_STATE = {
    version: 1,
    customWords: [],
    plans: {},
    progress: {},
    quiz: { total: 0, correct: 0, history: [] }
  };

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => Array.from(document.querySelectorAll(selector));

  const state = loadState();
  let activePlanDate = todayKey();
  let vocabState = { query: '', level: 'cet4', page: 1, pageSize: 15 };
  let cardDeck = [];
  let cardIndex = 0;
  let cardFlipped = false;
  let quizSession = null;
  let customEditingId = null;
  const sourceCache = {};
  const vocabLookupCache = {};
  let batchResultIds = [];
  let toastTimer = null;

  init();

  function init() {
    $('#plan-date').value = activePlanDate;
    bindEvents();
    rebuildCards();
    renderAll();
  }

  function bindEvents() {
    document.addEventListener('click', (event) => {
      const nav = event.target.closest('[data-nav]');
      if (nav) {
        event.preventDefault();
        switchView(nav.dataset.nav);
      }
    });

    $('#vocab-search').addEventListener('input', (event) => {
      vocabState.query = event.target.value.trim().toLowerCase();
      vocabState.page = 1;
      renderVocab();
    });
    $('#vocab-level').addEventListener('change', (event) => {
      vocabState.level = event.target.value;
      vocabState.page = 1;
      renderVocab();
    });
    $('#vocab-prev').addEventListener('click', () => {
      vocabState.page = Math.max(1, vocabState.page - 1);
      renderVocab();
    });
    $('#vocab-next').addEventListener('click', () => {
      vocabState.page += 1;
      renderVocab();
    });
    $('#vocab-list').addEventListener('click', (event) => {
      const button = event.target.closest('[data-add-plan]');
      if (!button) return;
      addWordToPlan(decodeURIComponent(button.dataset.addPlan), button.dataset.level);
    });

    $('#plan-date').addEventListener('change', (event) => {
      activePlanDate = event.target.value || todayKey();
      renderPlan();
      renderDashboard();
      updateQuizScopeNote();
      if ($('#card-source').value === 'plan') rebuildCards();
    });
    $('#plan-generate').addEventListener('click', generatePlan);
    $('#plan-mark-all').addEventListener('click', markAllLearned);
    $('#plan-clear').addEventListener('click', clearPlan);
    $('#plan-quiz').addEventListener('click', () => {
      $('#quiz-scope').value = 'plan';
      updateQuizScopeNote();
      switchView('quiz');
    });
    $('#plan-list').addEventListener('change', (event) => {
      const checkbox = event.target.closest('[data-plan-learned]');
      if (!checkbox) return;
      const item = findPlanItem(checkbox.dataset.planLearned);
      if (!item) return;
      item.learned = checkbox.checked;
      saveState();
      renderPlan();
      renderDashboard();
    });
    $('#plan-list').addEventListener('click', (event) => {
      const button = event.target.closest('[data-plan-remove]');
      if (!button) return;
      const plan = getPlan(activePlanDate);
      const index = plan.findIndex((item) => item.id === button.dataset.planRemove);
      if (index >= 0) {
        plan.splice(index, 1);
        saveState();
        renderPlan();
        renderDashboard();
        toast('已从计划中移除');
      }
    });

    ['#card-source', '#card-limit', '#card-shuffle'].forEach((selector) => {
      $(selector).addEventListener('change', rebuildCards);
    });
    $('#card-rebuild').addEventListener('click', rebuildCards);
    $('#card-flip').addEventListener('click', flipCard);
    $('#flashcard').addEventListener('click', flipCard);
    $('#flashcard').addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        flipCard();
      }
    });
    $('#card-prev').addEventListener('click', () => moveCard(-1));
    $('#card-next').addEventListener('click', () => moveCard(1));
    $('#card-known').addEventListener('click', toggleCardKnown);
    $('#card-speak').addEventListener('click', () => {
      const current = cardDeck[cardIndex];
      if (current) speak(current.word);
    });

    $('#quiz-start').addEventListener('click', startQuiz);
    $('#quiz-submit').addEventListener('click', () => {
      if (!quizSession) return;
      if (quizSession.answered) nextQuestion();
      else answerQuestion(false);
    });
    $('#quiz-skip').addEventListener('click', () => answerQuestion(true));
    $('#quiz-answer').addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        if (quizSession && quizSession.answered) nextQuestion();
        else answerQuestion(false);
      }
    });
    $('#quiz-retry').addEventListener('click', startQuiz);
    $('#quiz-back').addEventListener('click', showQuizSetup);

    $('#custom-form').addEventListener('submit', saveCustomWord);
    $('#custom-cancel').addEventListener('click', resetCustomForm);
    $('#custom-search').addEventListener('input', renderCustom);
    $('#custom-export').addEventListener('click', exportCustomWords);
    $('#custom-import-btn').addEventListener('click', () => $('#custom-import-file').click());
    $('#custom-import-file').addEventListener('change', importCustomWords);
    $('#custom-list').addEventListener('click', (event) => {
      const edit = event.target.closest('[data-custom-edit]');
      const remove = event.target.closest('[data-custom-remove]');
      if (edit) editCustomWord(edit.dataset.customEdit);
      if (remove) removeCustomWord(remove.dataset.customRemove);
    });

    $('#batch-generate').addEventListener('click', generateBatchWords);
    $('#batch-clear').addEventListener('click', () => {
      $('#batch-words').value = '';
      $('#batch-result').classList.add('hidden');
      batchResultIds = [];
    });
    $('#batch-result').addEventListener('click', (event) => {
      const save = event.target.closest('[data-batch-save]');
      if (save) saveBatchMeaning(save.dataset.batchSave);
    });
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return clone(DEFAULT_STATE);
      const parsed = JSON.parse(raw);
      return {
        ...clone(DEFAULT_STATE),
        ...parsed,
        quiz: { ...DEFAULT_STATE.quiz, ...(parsed.quiz || {}) }
      };
    } catch (error) {
      return clone(DEFAULT_STATE);
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      toast('本地存储失败，请检查浏览器设置', 'error');
    }
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function pad(value) {
    return String(value).padStart(2, '0');
  }

  function uid(prefix) {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function shuffle(items) {
    const list = items.slice();
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  function toast(message, type = 'info') {
    const element = $('#toast');
    element.textContent = message;
    element.className = `toast ${type}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.add('hidden'), 2400);
  }

  function switchView(name) {
    if (!$(`#view-${name}`)) return;
    $$('.view').forEach((view) => view.classList.toggle('active', view.id === `view-${name}`));
    $$('.nav-item').forEach((button) => button.classList.toggle('active', button.dataset.nav === name));
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (name === 'dashboard') renderDashboard();
    if (name === 'vocab') renderVocab();
    if (name === 'plan') renderPlan();
    if (name === 'custom') renderCustom();
    if (name === 'quiz') updateQuizScopeNote();
  }

  function normalizeWord(raw, source, fallbackId) {
    const word = String(raw.w || raw.word || '').trim();
    return {
      id: raw.id || fallbackId || `${source}:${word.toLowerCase()}`,
      word,
      meaning: String(raw.m || raw.meaning || '').trim(),
      type: String(raw.t || raw.type || '').trim(),
      note: String(raw.note || '').trim(),
      source
    };
  }

  function vocabMap(level) {
    if (!vocabLookupCache[level]) {
      vocabLookupCache[level] = new Map((DATA[level] || []).map((item) => [item.w.toLowerCase(), item]));
    }
    return vocabLookupCache[level];
  }

  function lookupVocabWord(word) {
    const key = word.toLowerCase();
    return vocabMap('cet4').get(key) || vocabMap('cet6').get(key) || null;
  }

  function parseBatchWords(text) {
    const seen = new Set();
    const words = [];
    String(text || '')
      .split(/[\n\r,，;；\t ]+/)
      .map((part) => part.trim().replace(/^[^A-Za-z]+|[^A-Za-z'-]+$/g, ''))
      .filter((word) => /^[A-Za-z][A-Za-z'-]*$/.test(word))
      .forEach((word) => {
        const key = word.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          words.push(word);
        }
      });
    return words;
  }

  function sourceWords(source) {
    if (source === 'cet4' || source === 'cet6') {
      if (!sourceCache[source]) {
        sourceCache[source] = (DATA[source] || []).map((item) => normalizeWord(item, source));
      }
      return sourceCache[source];
    }
    if (source === 'custom') {
      return state.customWords
        .filter((item) => item.meaning && !item.pending)
        .map((item) => normalizeWord(item, 'custom', item.id));
    }
    if (source === 'plan') {
      return getPlan(activePlanDate)
        .filter((item) => item.meaning)
        .map((item) => normalizeWord(item, item.source || 'custom', item.id));
    }
    return [];
  }

  function getPlan(date) {
    if (!state.plans[date]) state.plans[date] = [];
    return state.plans[date];
  }

  function findPlanItem(id) {
    return getPlan(activePlanDate).find((item) => item.id === id);
  }

  function renderAll() {
    renderDashboard();
    renderVocab();
    renderPlan();
    renderCustom();
    updateQuizScopeNote();
  }

  function renderDashboard() {
    const plan = getPlan(todayKey());
    const learned = plan.filter((item) => item.learned).length;
    const percent = plan.length ? Math.round((learned / plan.length) * 100) : 0;
    $('#today-label').textContent = new Date().toLocaleDateString('zh-CN', {
      month: 'long', day: 'numeric', weekday: 'long'
    });
    $('#today-percent').textContent = `${percent}%`;
    $('#today-learned').textContent = learned;
    $('#today-total').textContent = plan.length;
    $('#today-ring').style.background =
      `conic-gradient(#b9fff2 ${percent * 3.6}deg, rgba(255,255,255,0.16) 0deg)`;

    $('#stat-cet4').textContent = DATA.cet4.length.toLocaleString('zh-CN');
    $('#stat-cet6').textContent = DATA.cet6.length.toLocaleString('zh-CN');
    $('#stat-custom').textContent = state.customWords.length;
    if (state.quiz.total > 0) {
      const accuracy = Math.round((state.quiz.correct / state.quiz.total) * 100);
      $('#stat-accuracy').textContent = `${accuracy}%`;
      $('#stat-quiz-note').textContent = `累计 ${state.quiz.total} 题`;
    } else {
      $('#stat-accuracy').textContent = '—';
      $('#stat-quiz-note').textContent = '尚未测试';
    }

    const list = $('#dashboard-plan');
    if (!plan.length) {
      list.innerHTML = '<div class="empty">今天还没有计划，先去安排几个单词吧。</div>';
      return;
    }
    list.innerHTML = plan.slice(0, 5).map((item) => `
      <div class="mini-word ${item.learned ? 'done' : ''}">
        <strong>${escapeHtml(item.word)}</strong>
        <span>${escapeHtml(item.meaning)}</span>
        <span class="ps">${item.learned ? '已掌握' : SOURCE_LABELS[item.source] || '待学习'}</span>
      </div>
    `).join('');
  }

  function filteredVocabWords() {
    const words = DATA[vocabState.level] || [];
    if (!vocabState.query) return words;
    return words.filter((item) =>
      item.w.toLowerCase().includes(vocabState.query) ||
      item.m.toLowerCase().includes(vocabState.query)
    );
  }

  function renderVocab() {
    const words = filteredVocabWords();
    const pageSize = vocabState.pageSize;
    const totalPages = Math.max(1, Math.ceil(words.length / pageSize));
    vocabState.page = Math.min(vocabState.page, totalPages);
    const start = (vocabState.page - 1) * pageSize;
    const visible = words.slice(start, start + pageSize);
    const plannedWords = new Set(getPlan(activePlanDate).map((item) => item.word.toLowerCase()));

    $('#vocab-count').textContent = `${words.length.toLocaleString('zh-CN')} 个结果`;
    $('#vocab-page').textContent = `${vocabState.page} / ${totalPages}`;
    $('#vocab-prev').disabled = vocabState.page <= 1;
    $('#vocab-next').disabled = vocabState.page >= totalPages;

    if (!visible.length) {
      $('#vocab-list').innerHTML = '<div class="empty">没有找到匹配的单词。</div>';
      return;
    }

    $('#vocab-list').innerHTML = visible.map((item) => {
      const planned = plannedWords.has(item.w.toLowerCase());
      return `
        <div class="word-row">
          <span class="word">${escapeHtml(item.w)}</span>
          <span class="meaning">${escapeHtml(item.m)}</span>
          <span class="type">${escapeHtml(item.t || SOURCE_LABELS[vocabState.level])}</span>
          <button class="mini-action" data-add-plan="${encodeURIComponent(item.w)}" data-level="${vocabState.level}" ${planned ? 'disabled' : ''}>
            ${planned ? '已在计划' : '加入计划'}
          </button>
        </div>
      `;
    }).join('');
  }

  function addWordToPlan(word, level) {
    const item = (DATA[level] || []).find((entry) => entry.w.toLowerCase() === word.toLowerCase());
    if (!item) return;
    const plan = getPlan(activePlanDate);
    const normalized = normalizeWord(item, level);
    if (plan.some((entry) => entry.word.toLowerCase() === normalized.word.toLowerCase())) {
      toast('这个单词已经在计划中了');
      return;
    }
    plan.push({ ...normalized, learned: false });
    saveState();
    renderVocab();
    renderPlan();
    renderDashboard();
    updateQuizScopeNote();
    if ($('#card-source').value === 'plan') rebuildCards();
    toast(`已加入 ${activePlanDate} 的计划`, 'success');
  }

  function generatePlan() {
    const source = $('#plan-source').value;
    const count = Math.max(1, Math.min(100, Number($('#plan-count').value) || 10));
    const plan = getPlan(activePlanDate);
    const existing = new Set(plan.map((item) => item.word.toLowerCase()));
    const pool = sourceWords(source).filter((item) => !existing.has(item.word.toLowerCase()));
    if (!pool.length) {
      toast('该来源没有更多可添加的单词，可换一个来源', 'error');
      return;
    }
    const selected = shuffle(pool).slice(0, count).map((item) => ({ ...item, learned: false }));
    plan.push(...selected);
    saveState();
    renderPlan();
    renderDashboard();
    renderVocab();
    updateQuizScopeNote();
    toast(`已生成 ${selected.length} 个单词`, 'success');
  }

  function renderPlan() {
    const plan = getPlan(activePlanDate);
    const learned = plan.filter((item) => item.learned).length;
    $('#plan-title').textContent = `${activePlanDate} 的单词（${learned}/${plan.length} 已掌握）`;
    if (!plan.length) {
      $('#plan-list').innerHTML = '<div class="empty">当天还没有计划，选择来源并生成吧。</div>';
      return;
    }
    $('#plan-list').innerHTML = plan.map((item) => `
      <div class="plan-item ${item.learned ? 'done' : ''}">
        <input type="checkbox" data-plan-learned="${escapeHtml(item.id)}" ${item.learned ? 'checked' : ''} aria-label="标记 ${escapeHtml(item.word)} 已掌握">
        <span class="pw">${escapeHtml(item.word)}</span>
        <span class="pm">${escapeHtml(item.meaning)}</span>
        <span class="ps">${SOURCE_LABELS[item.source] || '单词'}</span>
        <button class="icon-btn" data-plan-remove="${escapeHtml(item.id)}" aria-label="移除 ${escapeHtml(item.word)}">×</button>
      </div>
    `).join('');
  }

  function markAllLearned() {
    const plan = getPlan(activePlanDate);
    if (!plan.length) {
      toast('当前没有计划');
      return;
    }
    plan.forEach((item) => { item.learned = true; });
    saveState();
    renderPlan();
    renderDashboard();
    toast('已全部标记为掌握', 'success');
  }

  function clearPlan() {
    const plan = getPlan(activePlanDate);
    if (!plan.length) {
      toast('当前没有计划');
      return;
    }
    if (!window.confirm(`确定清空 ${activePlanDate} 的 ${plan.length} 个单词吗？`)) return;
    state.plans[activePlanDate] = [];
    saveState();
    renderPlan();
    renderDashboard();
    renderVocab();
    updateQuizScopeNote();
    toast('计划已清空');
  }

  function rebuildCards() {
    const source = $('#card-source').value;
    let words = sourceWords(source);
    if ($('#card-shuffle').checked) words = shuffle(words);
    const limit = Number($('#card-limit').value) || 0;
    cardDeck = limit > 0 ? words.slice(0, limit) : words;
    cardIndex = 0;
    cardFlipped = false;
    updateCardView();
  }

  function updateCardView() {
    const current = cardDeck[cardIndex];
    const total = cardDeck.length;
    $('#flashcard').classList.toggle('flipped', cardFlipped);
    $('#flashcard').setAttribute('aria-label', cardFlipped ? '点击返回单词面' : '点击翻转查看释义');

    if (!current) {
      $('#card-word').textContent = '暂无单词';
      $('#card-meaning').textContent = '换一个来源或先添加单词';
      $('#card-type').textContent = '点击“重新出题”重试';
      $('#card-note').textContent = '';
      $('#card-progress-text').textContent = '0 / 0';
      $('#card-progress-fill').style.width = '0%';
      $('#card-mastered').textContent = '已掌握 0';
      return;
    }

    $('#card-word').textContent = current.word;
    $('#card-meaning').textContent = current.meaning;
    $('#card-type').textContent = current.type ? `词性：${current.type}` : SOURCE_LABELS[current.source] || '';
    $('#card-note').textContent = current.note;
    $('#card-progress-text').textContent = `${cardIndex + 1} / ${total}`;
    $('#card-progress-fill').style.width = `${((cardIndex + 1) / total) * 100}%`;
    const mastered = cardDeck.filter((item) => state.progress[item.id] && state.progress[item.id].known).length;
    $('#card-mastered').textContent = `已掌握 ${mastered}`;
  }

  function flipCard() {
    if (!cardDeck.length) return;
    cardFlipped = !cardFlipped;
    updateCardView();
  }

  function moveCard(step) {
    if (!cardDeck.length) return;
    cardIndex = (cardIndex + step + cardDeck.length) % cardDeck.length;
    cardFlipped = false;
    updateCardView();
  }

  function toggleCardKnown() {
    const current = cardDeck[cardIndex];
    if (!current) return;
    const known = !(state.progress[current.id] && state.progress[current.id].known);
    state.progress[current.id] = { known, updatedAt: Date.now() };
    saveState();
    updateCardView();
    toast(known ? '已标记为掌握' : '已取消掌握标记', known ? 'success' : 'info');
    if (known) setTimeout(() => moveCard(1), 320);
  }

  function speak(word) {
    if (!('speechSynthesis' in window)) {
      toast('当前浏览器不支持朗读');
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(word);
    utterance.lang = 'en-US';
    utterance.rate = 0.9;
    window.speechSynthesis.speak(utterance);
  }

  function updateQuizScopeNote() {
    const plan = getPlan(activePlanDate);
    $('#quiz-scope-note').textContent = `当前计划日期：${activePlanDate}（${plan.length} 个单词）`;
  }

  function startQuiz() {
    const scope = $('#quiz-scope').value;
    const type = $('#quiz-type').value;
    const requested = Math.max(1, Math.min(100, Number($('#quiz-count').value) || 10));
    let words = sourceWords(scope);
    if (!words.length) {
      toast(scope === 'plan' ? '当日计划为空，请先制定计划' : '该来源暂无单词', 'error');
      return;
    }
    words = shuffle(words).slice(0, requested);
    quizSession = {
      questions: words.map((word) => ({ word, type })),
      index: 0,
      correct: 0,
      answers: [],
      answered: false,
      scope,
      type
    };
    $('#quiz-setup').classList.add('hidden');
    $('#quiz-result').classList.add('hidden');
    $('#quiz-play').classList.remove('hidden');
    renderQuestion();
  }

  function renderQuestion() {
    const session = quizSession;
    const question = session.questions[session.index];
    const total = session.questions.length;
    session.answered = false;

    $('#quiz-progress-text').textContent = `第 ${session.index + 1} / ${total} 题`;
    $('#quiz-type-label').textContent = TYPE_LABELS[question.type];
    $('#quiz-progress-fill').style.width = `${(session.index / total) * 100}%`;
    $('#quiz-answer').value = '';
    $('#quiz-answer').disabled = false;
    $('#quiz-submit').textContent = '提交答案';
    $('#quiz-skip').disabled = false;
    $('#quiz-feedback').className = 'feedback hidden';
    $('#quiz-answer').focus();

    if (question.type === 'zh2en') {
      $('#question-label').textContent = '请写出对应的英文单词';
      $('#question-prompt').textContent = question.word.meaning;
      $('#question-initial').classList.add('hidden');
    } else if (question.type === 'initial') {
      $('#question-label').textContent = '根据释义和首字母补全英文单词';
      $('#question-prompt').textContent = question.word.meaning;
      $('#question-initial').textContent = maskWord(question.word.word);
      $('#question-initial').classList.remove('hidden');
    } else {
      $('#question-label').textContent = '请写出对应的中文释义';
      $('#question-prompt').textContent = question.word.word;
      $('#question-initial').classList.add('hidden');
    }
  }

  function maskWord(word) {
    let firstUsed = false;
    return Array.from(word).map((char) => {
      if (/[A-Za-z]/.test(char)) {
        if (!firstUsed) {
          firstUsed = true;
          return char;
        }
        return '_';
      }
      return char;
    }).join('');
  }

  function answerQuestion(skipped) {
    const session = quizSession;
    if (!session || session.answered) return;
    const question = session.questions[session.index];
    const answer = skipped ? '' : $('#quiz-answer').value.trim();
    if (!skipped && !answer) {
      toast('请先输入答案');
      return;
    }

    const correct = !skipped && isAnswerCorrect(answer, question.word, question.type);
    session.answers.push({ word: question.word, answer: skipped ? '（跳过）' : answer, correct });
    if (correct) session.correct += 1;
    session.answered = true;

    const correctAnswer = question.type === 'en2zh' ? question.word.meaning : question.word.word;
    const feedback = $('#quiz-feedback');
    feedback.className = `feedback ${correct ? 'correct' : 'wrong'}`;
    feedback.innerHTML = correct
      ? `<strong>回答正确。</strong> ${escapeHtml(question.word.word)} — ${escapeHtml(question.word.meaning)}`
      : `<strong>${skipped ? '已跳过。' : '答错了。'}</strong> 正确答案：${escapeHtml(correctAnswer)}`;

    $('#quiz-answer').disabled = true;
    $('#quiz-skip').disabled = true;
    const isLast = session.index === session.questions.length - 1;
    $('#quiz-submit').textContent = isLast ? '查看结果' : '下一题';
  }

  function isAnswerCorrect(answer, word, type) {
    if (type === 'en2zh') return isMeaningMatch(answer, word.meaning);
    return normalizeEnglish(answer) === normalizeEnglish(word.word);
  }

  function normalizeEnglish(value) {
    return String(value || '').toLowerCase().trim().replace(/\s+/g, ' ').replace(/[.!?]/g, '');
  }

  function normalizeChinese(value) {
    return String(value || '').toLowerCase().replace(/[\s，,；;。.、（）()\[\]【】:：]/g, '');
  }

  function isMeaningMatch(answer, meaning) {
    const input = normalizeChinese(answer);
    if (!input) return false;
    const variants = [normalizeChinese(meaning)]
      .concat(String(meaning || '').split(/[；;，,\/]/).map(normalizeChinese))
      .filter((item) => item.length >= 2);
    return variants.some((variant) => {
      if (input === variant) return true;
      if (input.length >= 2 && variant.includes(input)) return true;
      if (variant.length >= 2 && input.includes(variant)) return true;
      return false;
    });
  }

  function nextQuestion() {
    const session = quizSession;
    if (!session) return;
    session.index += 1;
    if (session.index >= session.questions.length) {
      showResult();
      return;
    }
    renderQuestion();
  }

  function showResult() {
    const session = quizSession;
    const total = session.answers.length;
    const percent = total ? Math.round((session.correct / total) * 100) : 0;
    $('#quiz-play').classList.add('hidden');
    $('#quiz-result').classList.remove('hidden');
    $('#score-percent').textContent = `${percent}%`;
    $('#score-ring').style.background =
      `conic-gradient(var(--primary) ${percent * 3.6}deg, #eceef6 0deg)`;
    $('#result-summary').textContent = `答对 ${session.correct} / ${total} 题 · ${TYPE_LABELS[session.type]}`;

    const wrong = session.answers.filter((item) => !item.correct);
    $('#result-review').innerHTML = wrong.length
      ? wrong.map((item) => `
          <div class="review-item">
            <strong>${escapeHtml(item.word.word)}</strong>
            <span>${escapeHtml(item.word.meaning)} · 你的答案：${escapeHtml(item.answer)}</span>
          </div>
        `).join('')
      : '<div class="empty">全部答对，做得很好！</div>';

    state.quiz.total += total;
    state.quiz.correct += session.correct;
    state.quiz.history.push({
      date: todayKey(), total, correct: session.correct, scope: session.scope, type: session.type
    });
    state.quiz.history = state.quiz.history.slice(-30);
    saveState();
    renderDashboard();
  }

  function showQuizSetup() {
    quizSession = null;
    $('#quiz-result').classList.add('hidden');
    $('#quiz-play').classList.add('hidden');
    $('#quiz-setup').classList.remove('hidden');
  }

  function refreshCustomViews() {
    saveState();
    renderCustom();
    renderDashboard();
    updateQuizScopeNote();
    if ($('#card-source').value === 'custom') rebuildCards();
  }

  function generateBatchWords() {
    const words = parseBatchWords($('#batch-words').value);
    if (!words.length) {
      toast('请先输入英文单词', 'error');
      return;
    }

    const existing = new Set(state.customWords.map((item) => item.word.toLowerCase()));
    const created = [];
    let autoCount = 0;
    let pendingCount = 0;
    let skipped = 0;

    words.forEach((word) => {
      const key = word.toLowerCase();
      if (existing.has(key)) {
        skipped += 1;
        return;
      }
      existing.add(key);
      const match = lookupVocabWord(word);
      const item = {
        id: uid('custom'),
        word: match ? match.w : word,
        meaning: match ? match.m : '',
        type: match ? match.t : '',
        note: '',
        source: 'custom',
        pending: !match
      };
      state.customWords.push(item);
      created.push(item.id);
      if (match) autoCount += 1;
      else pendingCount += 1;
    });

    if (!created.length) {
      toast('这些单词都已在“我的单词”中', 'error');
      return;
    }

    batchResultIds = created;
    refreshCustomViews();
    renderBatchResult(created);
    const skipText = skipped ? `，跳过重复 ${skipped}` : '';
    toast(`已生成 ${created.length} 个：自动 ${autoCount}，待补 ${pendingCount}${skipText}`, 'success');
  }

  function renderBatchResult(ids) {
    const items = ids.map((id) => state.customWords.find((item) => item.id === id)).filter(Boolean);
    const autoCount = items.filter((item) => !item.pending && item.meaning).length;
    const pendingCount = items.length - autoCount;
    $('#batch-result').innerHTML = `
      <div class="batch-summary">共 ${items.length} 个：自动补充 ${autoCount} 个，待手动补释义 ${pendingCount} 个</div>
      ${items.map((item) => `
        <div class="batch-item">
          <div class="batch-item-head">
            <strong>${escapeHtml(item.word)}</strong>
            <span class="batch-status ${item.pending ? 'pending' : ''}">${item.pending ? '待补释义' : '已自动补充'}</span>
          </div>
          ${item.pending
            ? `<div class="batch-meaning-row">
                 <input type="text" data-batch-meaning="${escapeHtml(item.id)}" placeholder="输入中文释义" value="${escapeHtml(item.meaning)}">
                 <button class="mini-action primary" type="button" data-batch-save="${escapeHtml(item.id)}">保存释义</button>
               </div>`
            : `<p>${escapeHtml(item.meaning)}</p>`}
        </div>
      `).join('')}
    `;
    $('#batch-result').classList.remove('hidden');
  }

  function saveBatchMeaning(id) {
    const input = $(`[data-batch-meaning="${id}"]`);
    const meaning = input ? input.value.trim() : '';
    if (!meaning) {
      toast('请先输入中文释义', 'error');
      if (input) input.focus();
      return;
    }
    const item = state.customWords.find((entry) => entry.id === id);
    if (!item) return;
    item.meaning = meaning;
    item.pending = false;
    refreshCustomViews();
    renderBatchResult(batchResultIds);
    toast('释义已保存', 'success');
  }

  function saveCustomWord(event) {
    event.preventDefault();
    const word = $('#custom-word').value.trim();
    const meaning = $('#custom-meaning').value.trim();
    const note = $('#custom-note').value.trim();
    if (!word || !meaning) return;

    if (customEditingId) {
      const item = state.customWords.find((entry) => entry.id === customEditingId);
      if (item) {
        const duplicate = state.customWords.some((entry) =>
          entry.id !== item.id && entry.word.toLowerCase() === word.toLowerCase());
        if (duplicate) {
          toast('已存在同名单词', 'error');
          return;
        }
        Object.assign(item, { word, meaning, note, pending: false });
        toast('已更新单词', 'success');
      }
    } else {
      if (state.customWords.some((entry) => entry.word.toLowerCase() === word.toLowerCase())) {
        toast('这个单词已经在“我的单词”中了', 'error');
        return;
      }
      state.customWords.push({ id: uid('custom'), word, meaning, note, source: 'custom', pending: false });
      toast('已添加单词', 'success');
    }

    saveState();
    resetCustomForm();
    renderCustom();
    renderDashboard();
    updateQuizScopeNote();
  }

  function resetCustomForm() {
    customEditingId = null;
    $('#custom-form').reset();
    $('#custom-form-title').textContent = '添加单词';
    $('#custom-submit').textContent = '保存单词';
    $('#custom-cancel').classList.add('hidden');
  }

  function editCustomWord(id) {
    const item = state.customWords.find((entry) => entry.id === id);
    if (!item) return;
    customEditingId = id;
    $('#custom-word').value = item.word;
    $('#custom-meaning').value = item.meaning;
    $('#custom-note').value = item.note || '';
    $('#custom-form-title').textContent = '编辑单词';
    $('#custom-submit').textContent = '保存修改';
    $('#custom-cancel').classList.remove('hidden');
    $('#custom-word').focus();
    $('#custom-word').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function removeCustomWord(id) {
    const item = state.customWords.find((entry) => entry.id === id);
    if (!item || !window.confirm(`确定删除“${item.word}”吗？`)) return;
    state.customWords = state.customWords.filter((entry) => entry.id !== id);
    Object.keys(state.plans).forEach((date) => {
      state.plans[date] = state.plans[date].filter((entry) => entry.id !== id);
    });
    if (customEditingId === id) resetCustomForm();
    saveState();
    renderCustom();
    renderPlan();
    renderDashboard();
    renderVocab();
    updateQuizScopeNote();
    toast('已删除单词');
  }

  function renderCustom() {
    const query = $('#custom-search').value.trim().toLowerCase();
    const words = state.customWords.filter((item) =>
      !query || item.word.toLowerCase().includes(query) || item.meaning.toLowerCase().includes(query)
    );
    const pending = state.customWords.filter((item) => item.pending || !item.meaning).length;
    $('#custom-count').textContent = `${words.length} 个单词${pending ? ` · ${pending} 个待补释义` : ''}`;
    if (!words.length) {
      $('#custom-list').innerHTML = `<div class="empty">${query ? '没有匹配的单词。' : '还没有自定义单词，先在左侧添加吧。'}</div>`;
      return;
    }
    $('#custom-list').innerHTML = words.map((item) => `
      <div class="custom-item">
        <div class="custom-item-head">
          <div class="custom-title">
            <strong>${escapeHtml(item.word)}</strong>
            ${item.pending ? '<span class="badge pending">待补释义</span>' : ''}
          </div>
          <div class="custom-actions">
            <button class="mini-action" data-custom-edit="${escapeHtml(item.id)}">${item.pending ? '补释义' : '编辑'}</button>
            <button class="mini-action danger" data-custom-remove="${escapeHtml(item.id)}">删除</button>
          </div>
        </div>
        <p class="${item.pending ? 'pending-text' : ''}">${item.pending ? '尚未填写中文释义' : escapeHtml(item.meaning)}</p>
        ${item.note ? `<p>备注：${escapeHtml(item.note)}</p>` : ''}
      </div>
    `).join('');
  }

  function exportCustomWords() {
    if (!state.customWords.length) {
      toast('还没有可导出的单词');
      return;
    }
    const blob = new Blob([JSON.stringify(state.customWords, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `我的单词-${todayKey()}.json`;
    link.click();
    URL.revokeObjectURL(url);
    toast('已导出 JSON', 'success');
  }

  function importCustomWords(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    file.text().then((text) => {
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed) ? parsed : parsed.words;
      if (!Array.isArray(list)) throw new Error('invalid format');
      let added = 0;
      let updated = 0;
      list.forEach((entry) => {
        const word = String(entry.word || entry.w || '').trim();
        const meaning = String(entry.meaning || entry.m || '').trim();
        if (!word || !meaning) return;
        const existing = state.customWords.find((item) => item.word.toLowerCase() === word.toLowerCase());
        if (existing) {
          existing.meaning = meaning;
          existing.note = String(entry.note || '').trim();
          updated += 1;
        } else {
          state.customWords.push({
            id: uid('custom'), word, meaning, note: String(entry.note || '').trim(), source: 'custom'
          });
          added += 1;
        }
      });
      saveState();
      renderCustom();
      renderDashboard();
      updateQuizScopeNote();
      toast(`导入完成：新增 ${added}，更新 ${updated}`, 'success');
    }).catch(() => {
      toast('导入失败，请检查 JSON 格式', 'error');
    }).finally(() => {
      event.target.value = '';
    });
  }
})();
