(() => {
  'use strict';

  // -------------------------
  // DATA
  // -------------------------
  const DATA = window.INGLES_DATA;
  const LESSONS = DATA.lessons.slice().sort((a,b)=>a.level-b.level || a.order-b.order);
  const LEVELS = [
    { id:1, name:'Nivel 1: Principiante', short:'Principiante', desc:'Aprender las bases: pronombres, to be, vocabulario y oraciones simples.' },
    { id:2, name:'Nivel 2: Básico', short:'Básico', desc:'Construir oraciones con estructuras comunes y tiempos básicos.' },
    { id:3, name:'Nivel 3: Preintermedio', short:'Preintermedio', desc:'Hablar con más soltura usando tiempos y conectores.' },
    { id:4, name:'Nivel 4: Intermedio', short:'Intermedio', desc:'Comprender y comunicarte con estructuras más complejas.' },
    { id:5, name:'Nivel 5: Avanzado', short:'Avanzado', desc:'Dominar el idioma en contextos reales y formales.' },
  ];

  const STORAGE_KEY = 'ingles_progress_v2';
  const OLD_KEY = 'ingles_basico_progress_v1'; // from previous version

  function defaultProgress() {
    return {
      knownWords: {},
      lessons: {}, // id -> { passed, score, attempts, lastDate }
      daily: { date: todayStr(), doneTasks: [], answers: {} },
      settings: { passThreshold: 80 },
      points: 0,
      streak: 0,
      lastStudyDate: null
    };
  }

  function loadProgress() {
    let p = defaultProgress();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        p = { ...p, ...parsed, knownWords: {...p.knownWords, ...(parsed.knownWords||{})}, lessons: {...p.lessons, ...(parsed.lessons||{})}, daily: {...p.daily, ...(parsed.daily||{})}, settings: {...p.settings, ...(parsed.settings||{})} };
      } else {
        // migrate old known words if present
        const old = localStorage.getItem(OLD_KEY);
        if (old) {
          const oldKnown = JSON.parse(old);
          // old keys were "Category::word" - keep them
          p.knownWords = oldKnown || {};
        }
      }
    } catch (e) { console.warn('progress load error', e); }
    // reset daily if date changed
    if (p.daily.date !== todayStr()) {
      p.daily = { date: todayStr(), doneTasks: [], answers: {} };
    }
    return p;
  }

  let progress = loadProgress();
  function saveProgress() { localStorage.setItem(STORAGE_KEY, JSON.stringify(progress)); }

  function todayStr() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
  }

  function touchStreak() {
    const t = todayStr();
    if (progress.lastStudyDate === t) return;
    const y = new Date(); y.setDate(y.getDate()-1);
    const ys = y.getFullYear() + '-' + String(y.getMonth()+1).padStart(2,'0') + '-' + String(y.getDate()).padStart(2,'0');
    if (progress.lastStudyDate === ys) progress.streak = (progress.streak||0) + 1;
    else progress.streak = 1;
    progress.lastStudyDate = t;
    saveProgress();
  }

  // -------------------------
  // HELPERS
  // -------------------------
  const $ = (id) => document.getElementById(id);
  const $$ = (sel, root=document) => Array.from(root.querySelectorAll(sel));
  function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  function norm(s) { return String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[¿?¡!.,;:()"']/g,'').replace(/\s+/g,' ').trim(); }
  function shuffle(arr) { const a=[...arr]; for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]];} return a; }
  function pct(n,d){ return d? Math.round((n/d)*100):0; }

  function speak(text, rate=0.9) {
    if (!('speechSynthesis' in window)) { alert('Tu navegador no soporta pronunciación automática. Prueba con Chrome o Edge.'); return; }
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US'; u.rate = rate; u.pitch = 1;
    const voices = window.speechSynthesis.getVoices();
    const en = voices.find(v => v.lang && v.lang.toLowerCase().startsWith('en-us')) || voices.find(v => v.lang && v.lang.toLowerCase().startsWith('en'));
    if (en) u.voice = en;
    window.speechSynthesis.speak(u);
  }
  if ('speechSynthesis' in window) { window.speechSynthesis.onvoiceschanged = () => {}; }

  function levelLessons(levelId) { return LESSONS.filter(l=>l.level===levelId); }
  function getLesson(id) { return LESSONS.find(l=>l.id===id); }
  function lessonPassed(id) { return !!(progress.lessons[id] && progress.lessons[id].passed); }
  function lessonScore(id) { return progress.lessons[id] ? progress.lessons[id].score : null; }
  function isLessonUnlocked(lesson) {
    if (lesson.level === 1 && lesson.order === 1) return true;
    // unlock if previous lesson in same level passed, or first of level and previous level completed
    const same = levelLessons(lesson.level);
    const idx = same.findIndex(l=>l.id===lesson.id);
    if (idx > 0) return lessonPassed(same[idx-1].id);
    // first lesson of level > 1: require previous level all passed
    if (lesson.level > 1) {
      const prev = levelLessons(lesson.level-1);
      return prev.length>0 && prev.every(l=>lessonPassed(l.id));
    }
    return false;
  }
  function levelProgress(levelId) {
    const ls = levelLessons(levelId);
    const done = ls.filter(l=>lessonPassed(l.id)).length;
    return { done, total: ls.length, percent: pct(done, ls.length) };
  }
  function totalPassed() { return LESSONS.filter(l=>lessonPassed(l.id)).length; }
  function overallPercent() { return pct(totalPassed(), LESSONS.length); }
  function passThreshold() { return Math.min(100, Math.max(50, Number(progress.settings.passThreshold)||80)); }

  function getAllVocab() {
    // flatten vocab from lessons, unique by en+es
    const seen = new Set();
    const out = [];
    LESSONS.forEach(l => {
      (l.vocab||[]).forEach(v => {
        const k = (v.en+'|'+v.es).toLowerCase();
        if (seen.has(k)) return;
        seen.add(k);
        out.push({ ...v, category: LEVELS.find(x=>x.id===l.level)?.short || ('Nivel '+l.level), lessonId: l.id, lessonName: l.name });
      });
      // also add examples as practice phrases
    });
    return out;
  }
  function getWordKey(v) { return (v.en||'').toLowerCase()+'|'+(v.es||'').toLowerCase(); }
  function isWordKnown(v) { return !!progress.knownWords[getWordKey(v)]; }
  function setWordKnown(v, val) {
    const k = getWordKey(v);
    if (val) progress.knownWords[k] = true; else delete progress.knownWords[k];
    saveProgress(); renderStats();
  }
  function knownWordsCount() { return Object.keys(progress.knownWords).length; }

  // -------------------------
  // NAVIGATION
  // -------------------------
  const views = ['dashboard','learning','levels','daily','vocab','conversations','evaluations','progress'];
  let currentLessonId = LESSONS[0].id;

  function showView(name) {
    views.forEach(v => {
      const el = $('view-'+v);
      if (el) el.classList.toggle('active', v===name);
    });
    $$('.nav-item').forEach(btn => btn.classList.toggle('active', btn.dataset.view === name));
    const titles = {
      dashboard:['Inicio','Sigue estos pasos fáciles para aprender inglés.'],
      learning:['Lección','Lee la explicación, mira ejemplos y luego responde los ejercicios.'],
      levels:['Niveles','Empieza en el Nivel 1 y avanza paso a paso.'],
      daily:['Práctica de hoy','Haz una actividad corta cada día.'],
      vocab:['Palabras','Aprende palabras nuevas con tarjetas y audio.'],
      conversations:['Conversaciones','Practica frases útiles para la vida real.'],
      evaluations:['Evaluaciones','Responde las preguntas para ver cuánto aprendiste.'],
      progress:['Mi progreso','Aquí puedes ver cuánto has avanzado.']
    };
    const t = titles[name] || ['Aprende Inglés',''];
    $('viewTitle').textContent = t[0];
    $('viewSubtitle').textContent = t[1];
    // close mobile sidebar
    $('sideNav').closest('.sidebar').classList.remove('open');
    // render view
    if (name==='dashboard') renderDashboard();
    if (name==='learning') renderLesson(currentLessonId);
    if (name==='levels') renderLevels();
    if (name==='daily') renderDaily();
    if (name==='vocab') renderVocab();
    if (name==='conversations') renderConversations();
    if (name==='evaluations') renderEvaluations();
    if (name==='progress') renderProgress();
    window.scrollTo({top:0, behavior:'smooth'});
  }

  function initNav() {
    $$('.nav-item').forEach(btn => {
      btn.addEventListener('click', () => showView(btn.dataset.view));
    });
    $('mobileMenuBtn').addEventListener('click', () => {
      $('sideNav').closest('.sidebar').classList.toggle('open');
    });
  }

  // -------------------------
  // STATS / TOPBAR
  // -------------------------
  function renderStats() {
    const passed = totalPassed();
    const percent = overallPercent();
    $('sideStreak').textContent = progress.streak || 0;
    $('sideProgress').textContent = percent + '%';
    $('topLevel').textContent = currentLevelId();
    $('topPoints').textContent = progress.points || 0;
    $('dashCompleted').textContent = passed;
    $('dashPercent').textContent = percent + '%';
    $('dashWords').textContent = knownWordsCount();
    $('dashStreak').textContent = progress.streak || 0;
    $('progPercent').textContent = percent + '%';
    $('progPassed').textContent = passed;
    $('progWords').textContent = knownWordsCount();
    const avg = calcAverage();
    $('progAvg').textContent = avg + '%';
  }

  function calcAverage() {
    const scores = Object.values(progress.lessons).filter(l => typeof l.score === 'number').map(l=>l.score);
    if (!scores.length) return 0;
    return Math.round(scores.reduce((a,b)=>a+b,0)/scores.length);
  }

  function currentLevelId() {
    for (let i=5;i>=1;i--) {
      const ls = levelLessons(i);
      if (ls.some(l=>lessonPassed(l.id) || isLessonUnlocked(l) && l.order===1)) {
        // find highest level with any progress or unlocked
      }
    }
    // first level that is not fully complete
    for (let i=1;i<=5;i++) {
      const lp = levelProgress(i);
      if (lp.done < lp.total) return i;
    }
    return 5;
  }

  function nextLesson() {
    for (const l of LESSONS) {
      if (!lessonPassed(l.id)) return l;
    }
    return LESSONS[LESSONS.length-1];
  }

  // -------------------------
  // DASHBOARD
  // -------------------------
  function renderDashboard() {
    renderStats();
    const next = nextLesson();
    currentLessonId = next.id;
    const lvl = LEVELS.find(x=>x.id===next.level);
    $('nextLessonBadge').textContent = 'Nivel ' + next.level;
    $('nextLessonName').textContent = next.name;
    $('nextLessonObjective').textContent = next.objective;
    const lp = levelProgress(next.level);
    $('nextLessonLevelProgress').style.width = lp.percent + '%';
    $('nextLessonLevelLabel').textContent = lp.percent + '% del nivel';

    // daily checklist
    const tasks = getDailyTasks();
    const done = progress.daily.doneTasks || [];
    const list = $('dailyChecklist');
    list.innerHTML = tasks.map(t => `<li><span class="check-dot ${done.includes(t.id)?'done':''}"></span>${esc(t.title)}</li>`).join('');

    // levels overview
    const wrap = $('levelsOverview');
    wrap.innerHTML = LEVELS.map(lv => {
      const lp2 = levelProgress(lv.id);
      const unlocked = lv.id === 1 || levelProgress(lv.id-1).percent === 100;
      const status = lp2.percent === 100 ? '<span class="badge badge-good">Completado</span>' : (unlocked ? '<span class="badge">En progreso</span>' : '<span class="badge badge-warm">Bloqueado</span>');
      return `<div class="level-card ${unlocked?'':'locked'}">
        <div class="lc-top"><h4>Nivel ${lv.id}</h4>${status}</div>
        <p>${esc(lv.short)}: ${esc(lv.desc)}</p>
        <div class="progress-bar"><div class="progress-fill" style="width:${lp2.percent}%"></div></div>
        <div class="lc-meta">${lp2.done}/${lp2.total} lecciones · ${lp2.percent}%</div>
      </div>`;
    }).join('');

    $('continueBtn').onclick = () => { currentLessonId = next.id; showView('learning'); };
    $('goDailyBtn').onclick = () => showView('daily');
  }

  // -------------------------
  // LEVELS
  // -------------------------
  function renderLevels() {
    const wrap = $('levelsList');
    wrap.innerHTML = LEVELS.map(lv => {
      const ls = levelLessons(lv.id);
      const lp = levelProgress(lv.id);
      const unlocked = lv.id === 1 || levelProgress(lv.id-1).percent === 100;
      const lessonsHtml = ls.map(l => {
        const lu = isLessonUnlocked(l);
        const passed = lessonPassed(l.id);
        const score = lessonScore(l.id);
        const status = passed ? `Aprobada (${score}%)` : (lu ? 'Disponible' : 'Bloqueada');
        return `<div class="level-lesson-card ${lu?'':'locked'}" data-lesson-id="${esc(l.id)}">
          <div class="llc-top"><span class="llc-num">Lección ${l.order}</span><span class="llc-status">${passed?'✅':'📘'}</span></div>
          <div class="llc-title">${esc(l.name)}</div>
          <div class="llc-status">${esc(status)}</div>
        </div>`;
      }).join('');
      return `<div class="level-block ${lv.id===currentLevelId()?'open':''}" id="level-block-${lv.id}">
        <div class="level-block-head" data-toggle-level="${lv.id}">
          <div>
            <h4>${esc(lv.name)} ${unlocked?'':'🔒'}</h4>
            <p>${esc(lv.desc)}</p>
          </div>
          <div style="min-width:180px;">
            <div class="progress-bar"><div class="progress-fill" style="width:${lp.percent}%"></div></div>
            <div class="lc-meta" style="margin-top:6px;font-size:0.85rem;color:var(--muted);">${lp.done}/${lp.total} lecciones (${lp.percent}%)</div>
          </div>
        </div>
        <div class="level-block-body">
          <div class="level-lessons-grid">${lessonsHtml}</div>
        </div>
      </div>`;
    }).join('');

    $$('.level-block-head', wrap).forEach(h => {
      h.addEventListener('click', () => {
        h.parentElement.classList.toggle('open');
      });
    });
    $$('.level-lesson-card', wrap).forEach(card => {
      card.addEventListener('click', () => {
        const id = card.dataset.lessonId;
        const lesson = getLesson(id);
        if (!lesson) return;
        if (!isLessonUnlocked(lesson)) { alert('Esta lección está bloqueada. Completa la lección anterior con 80% o más.'); return; }
        currentLessonId = id;
        showView('learning');
      });
    });
  }

  // -------------------------
  // LESSON VIEW
  // -------------------------
  let lessonState = { answers:{}, checked:false, quizAnswers:{}, quizChecked:false };

  function buildLessonQuiz(lesson) {
    // Build a quiz different from practice exercises, based on vocab/examples.
    const quiz = [];
    const vocab = (lesson.vocab || []).filter(v => v.en && v.es);
    const examples = (lesson.examples || []).filter(e => e.en && e.es);
    const allVocab = getAllVocab();

    // 1) vocab EN->ES MCQ
    vocab.slice(0,2).forEach((v, i) => {
      const distractors = shuffle(allVocab.filter(x => norm(x.es) !== norm(v.es))).slice(0,3).map(x=>x.es);
      const options = shuffle([v.es, ...distractors]).slice(0,4);
      if (options.length >= 3) {
        quiz.push({ type:'mcq', prompt:`¿Qué significa "${v.en}"?`, options, answer:v.es, explanation:`"${v.en}" significa "${v.es}".` });
      }
    });

    // 2) vocab ES->EN fill
    vocab.slice(2,4).forEach(v => {
      quiz.push({ type:'fill', prompt:`Escribe en inglés: "${v.es}"`, answer:v.en, explanation:`Respuesta: ${v.en}.` });
    });

    // 3) example translation
    examples.slice(0,2).forEach((ex, i) => {
      if (i % 2 === 0) {
        quiz.push({ type:'translate_es', prompt:`Traduce al español: "${ex.en}"`, answer:ex.es, explanation:`Traducción: ${ex.es}.` });
      } else {
        quiz.push({ type:'translate_en', prompt:`Traduce al inglés: "${ex.es}"`, answer:ex.en, explanation:`Respuesta: ${ex.en}.` });
      }
    });

    // 4) fallback: use practice exercises but shuffled and with different prompt prefix
    if (quiz.length < 4) {
      const fallback = shuffle((lesson.exercises||[]).map(ex => ({...ex, prompt: ex.prompt})));
      for (const ex of fallback) {
        if (quiz.length >= 5) break;
        // avoid exact duplicate prompt
        if (!quiz.some(q => norm(q.prompt) === norm(ex.prompt))) quiz.push(ex);
      }
    }

    // ensure 5 questions max
    return shuffle(quiz).slice(0,5);
  }

  function renderLesson(lessonId) {
    const lesson = getLesson(lessonId);
    if (!lesson) return;
    currentLessonId = lessonId;
    lessonState = { answers:{}, checked:false, quizAnswers:{}, quizChecked:false };
    const lvl = LEVELS.find(x=>x.id===lesson.level);
    $('lessonBreadcrumb').textContent = `${lvl.name} · Lección ${lesson.order}`;
    $('lessonTitle').textContent = lesson.name;
    $('lessonObjective').textContent = lesson.objective;
    $('lessonExplanation').textContent = lesson.explanation;
    $('lessonPronunciation').textContent = lesson.pronunciation || '';

    $('lessonRules').innerHTML = (lesson.rules||[]).map(r=>`<li>${esc(r)}</li>`).join('');
    $('lessonFormulas').innerHTML = (lesson.formulas||[]).map(f=>`<li>${esc(f)}</li>`).join('');

    $('lessonAffirmatives').innerHTML = (lesson.affirmatives||[]).map(x=>`<li>${esc(x)}</li>`).join('') || '<li class="muted">No hay ejemplos.</li>';
    $('lessonNegatives').innerHTML = (lesson.negatives||[]).map(x=>`<li>${esc(x)}</li>`).join('') || '<li class="muted">No hay ejemplos.</li>';
    $('lessonQuestions').innerHTML = (lesson.questions||[]).map(x=>`<li>${esc(x)}</li>`).join('') || '<li class="muted">No hay ejemplos.</li>';

    $('lessonExamples').innerHTML = (lesson.examples||[]).map(ex => `
      <div class="trans-item">
        <div class="trans-en">${esc(ex.en)} <button class="speak-inline" data-speak="${esc(ex.en)}">🔊</button></div>
        <div class="trans-es">${esc(ex.es)}</div>
      </div>`).join('') || '<p class="muted">No hay ejemplos.</p>';
    $$('.speak-inline', $('lessonExamples')).forEach(b=>b.addEventListener('click',()=>speak(b.dataset.speak)));

    // vocab
    $('lessonVocab').innerHTML = (lesson.vocab||[]).map(v => `
      <div class="vocab-card">
        <div class="vc-en">${esc(v.en)} <button class="speak-inline" data-speak="${esc(v.en)}">🔊</button></div>
        <div class="vc-es">${esc(v.es)}</div>
        <div class="vc-pron">Pronunciación: ${esc(v.pron||'-')}</div>
      </div>`).join('') || '<p class="muted">Sin vocabulario extra.</p>';
    $$('.speak-inline', $('lessonVocab')).forEach(b=>b.addEventListener('click',()=>speak(b.dataset.speak)));

    // exercises (practice) - uses lesson exercises
    renderExerciseList('lessonExercises', lesson.exercises || [], 'practice');
    $('lessonPracticeScore').textContent = '0';
    $('lessonPracticeTotal').textContent = (lesson.exercises||[]).length;

    // quiz - different questions (generated from vocab/examples)
    const quizQuestions = buildLessonQuiz(lesson);
    lessonState.quizQuestions = quizQuestions;
    renderExerciseList('lessonQuiz', quizQuestions, 'quiz');
    $('lessonQuizResult').style.display = 'none';
    $('lessonQuizResult').className = 'result-banner';
    $('passThresholdLabel').textContent = passThreshold() + '%';

    // lesson list sidebar
    renderLessonSidebar(lesson.level);

    // tabs
    $$('.ltab').forEach(tab => {
      tab.onclick = () => {
        $$('.ltab').forEach(t=>t.classList.remove('active'));
        $$('.ltab-panel').forEach(p=>p.classList.remove('active'));
        tab.classList.add('active');
        $('ltab-'+tab.dataset.ltab).classList.add('active');
      };
    });
    // default to explain
    $$('.ltab').forEach(t=>t.classList.toggle('active', t.dataset.ltab==='explain'));
    $$('.ltab-panel').forEach(p=>p.classList.toggle('active', p.id==='ltab-explain'));

    $('backToLevelsBtn').onclick = () => showView('levels');
    $('gradeLessonBtn').onclick = () => gradeLessonQuiz(lesson);
    $('retryLessonBtn').onclick = () => {
      lessonState.quizAnswers={}; lessonState.quizChecked=false;
      const newQuiz = buildLessonQuiz(lesson);
      lessonState.quizQuestions = newQuiz;
      renderExerciseList('lessonQuiz', newQuiz, 'quiz');
      $('lessonQuizResult').style.display='none';
    };
  }

  function renderLessonSidebar(levelId) {
    const wrap = $('lessonList');
    const ls = levelLessons(levelId);
    wrap.innerHTML = ls.map(l => {
      const active = l.id === currentLessonId;
      const passed = lessonPassed(l.id);
      const unlocked = isLessonUnlocked(l);
      const score = lessonScore(l.id);
      return `<div class="lesson-item ${active?'active':''} ${passed?'done':''} ${!unlocked?'locked':''}" data-lesson-id="${esc(l.id)}">
        <div class="lesson-num">${passed?'✓':l.order}</div>
        <div>
          <div class="li-title">${esc(l.name)}</div>
          <div class="li-meta">${passed ? 'Aprobada · '+score+'%' : (unlocked ? 'Disponible' : 'Bloqueada')}</div>
        </div>
      </div>`;
    }).join('');
    $$('.lesson-item', wrap).forEach(item => {
      item.addEventListener('click', () => {
        const id = item.dataset.lessonId;
        const l = getLesson(id);
        if (!l) return;
        if (!isLessonUnlocked(l)) { alert('Completa la lección anterior para desbloquear esta.'); return; }
        renderLesson(id);
      });
    });
  }

  function renderExerciseList(containerId, exercises, mode) {
    const wrap = $(containerId);
    if (!exercises.length) { wrap.innerHTML = '<p class="muted">No hay ejercicios.</p>'; return; }
    wrap.innerHTML = exercises.map((ex, i) => renderExercise(ex, i, mode)).join('');
    // wire events
    $$('.ex-opt', wrap).forEach(btn => {
      btn.addEventListener('click', () => {
        if (mode==='quiz' && lessonState.quizChecked) return;
        if (mode==='eval' && evalState.checked) return;
        const idx = Number(btn.dataset.idx);
        const value = btn.dataset.value;
        if (mode==='practice') {
          lessonState.answers[idx] = value;
          const ex = exercises[idx];
          markExercise(containerId, idx, ex, value, mode);
          updatePracticeScore(exercises);
        } else if (mode === 'eval') {
          evalState.answers[idx] = value;
          const group = wrap.querySelectorAll(`.ex-opt[data-idx="${idx}"]`);
          group.forEach(b=>b.classList.toggle('selected', b.dataset.value===value));
        } else {
          lessonState.quizAnswers[idx] = value;
          const group = wrap.querySelectorAll(`.ex-opt[data-idx="${idx}"]`);
          group.forEach(b=>b.classList.toggle('selected', b.dataset.value===value));
        }
      });
    });
    $$('input[data-ex-input], textarea[data-ex-input]', wrap).forEach(inp => {
      inp.addEventListener('input', () => {
        const idx = Number(inp.dataset.idx);
        if (mode==='practice') lessonState.answers[idx] = inp.value;
        else if (mode==='eval') evalState.answers[idx] = inp.value;
        else lessonState.quizAnswers[idx] = inp.value;
      });
      if (mode==='practice') {
        inp.addEventListener('blur', () => {
          const idx = Number(inp.dataset.idx);
          const ex = exercises[idx];
          const val = (lessonState.answers[idx]||'').trim();
          if (val) { markExercise(containerId, idx, ex, val, mode); updatePracticeScore(exercises); }
        });
      }
    });
  }

  function renderExercise(ex, idx, mode) {
    const q = `<div class="ex-q">${idx+1}. ${esc(ex.prompt)}</div>`;
    if (ex.type === 'mcq') {
      const opts = (ex.options||[]).map(opt => 
        `<button type="button" class="ex-opt" data-idx="${idx}" data-value="${esc(opt)}">${esc(opt)}</button>`
      ).join('');
      return `<div class="exercise" id="ex-${mode}-${idx}">${q}<div class="ex-options">${opts}</div><div class="ex-feedback" id="fb-${mode}-${idx}"></div></div>`;
    }
    if (ex.type === 'fill' || ex.type === 'translate_en' || ex.type === 'translate_es' || ex.type === 'order') {
      const placeholder = ex.type==='translate_en' ? 'Escribe en inglés...' : (ex.type==='translate_es' ? 'Escribe en español...' : 'Escribe tu respuesta...');
      return `<div class="exercise" id="ex-${mode}-${idx}">${q}<input type="text" data-ex-input="1" data-idx="${idx}" placeholder="${esc(placeholder)}"><div class="ex-feedback" id="fb-${mode}-${idx}"></div></div>`;
    }
    return `<div class="exercise" id="ex-${mode}-${idx}">${q}<p class="muted">Tipo de ejercicio no soportado.</p></div>`;
  }

  function isAnswerCorrect(ex, value) {
    const v = norm(value);
    const a = norm(ex.answer);
    if (!v) return false;
    if (v === a) return true;
    // allow minor variations: ignore trailing period and common punctuation already handled
    // also accept answers that contain the key answer for translate_es sometimes
    if (ex.type === 'translate_es') {
      // accept if user gave one of acceptable variants separated by /
      const alts = String(ex.answer).split('/').map(s=>norm(s));
      if (alts.some(x => x === v)) return true;
      // lenient: if answer is short and matches closely
      if (a.length > 0 && (v === a || a === v)) return true;
    }
    if (ex.type === 'translate_en' || ex.type === 'order' || ex.type === 'fill') {
      const alts = String(ex.answer).split('/').map(s=>norm(s));
      if (alts.some(x => x === v)) return true;
    }
    return false;
  }

  function markExercise(containerId, idx, ex, value, mode) {
    const wrap = $(containerId);
    const fb = $(`fb-${mode}-${idx}`);
    const ok = isAnswerCorrect(ex, value);
    if (ex.type === 'mcq') {
      const group = wrap.querySelectorAll(`.ex-opt[data-idx="${idx}"]`);
      group.forEach(b => {
        b.classList.remove('correct','wrong','selected');
        if (norm(b.dataset.value) === norm(ex.answer)) b.classList.add('correct');
        if (norm(b.dataset.value) === norm(value) && !ok) b.classList.add('wrong');
      });
    }
    if (fb) {
      fb.className = 'ex-feedback ' + (ok ? 'good' : 'bad');
      fb.textContent = (ok ? '✅ Correcto. ' : '❌ Incorrecto. ') + (ex.explanation || '');
    }
    return ok;
  }

  function updatePracticeScore(exercises) {
    let correct = 0;
    exercises.forEach((ex, i) => {
      const v = lessonState.answers[i];
      if (v && isAnswerCorrect(ex, v)) correct++;
    });
    $('lessonPracticeScore').textContent = correct;
  }

  function gradeLessonQuiz(lesson) {
    const exercises = lessonState.quizQuestions && lessonState.quizQuestions.length ? lessonState.quizQuestions : (lesson.exercises || []);
    if (!exercises.length) return;
    let correct = 0;
    const results = [];
    exercises.forEach((ex, i) => {
      const val = lessonState.quizAnswers[i] || '';
      const ok = isAnswerCorrect(ex, val);
      if (ok) correct++;
      results.push({ok, val, ex});
      markExercise('lessonQuiz', i, ex, val, 'quiz');
    });
    lessonState.quizChecked = true;
    const score = pct(correct, exercises.length);
    const passed = score >= passThreshold();
    const prev = progress.lessons[lesson.id] || {};
    progress.lessons[lesson.id] = {
      passed: prev.passed || passed, // keep passed once passed
      score: Math.max(prev.score||0, score),
      lastScore: score,
      attempts: (prev.attempts||0) + 1,
      lastDate: todayStr()
    };
    if (passed) {
      progress.points = (progress.points||0) + 10;
      // mark lesson vocab as known
      (lesson.vocab||[]).forEach(v => { progress.knownWords[getWordKey(v)] = true; });
    }
    touchStreak();
    saveProgress();
    renderStats();
    renderLessonSidebar(lesson.level);

    const box = $('lessonQuizResult');
    box.style.display = 'block';
    box.className = 'result-banner ' + (passed ? 'good' : 'bad');
    const msg = passed
      ? `¡Aprobaste! Obtuviste ${score}% (${correct}/${exercises.length}). Se desbloqueó la siguiente lección.`
      : `Obtuviste ${score}% (${correct}/${exercises.length}). Necesitas ${passThreshold()}% para aprobar. Revisa los errores y vuelve a intentarlo.`;
    // show error details
    const wrongs = results.filter(r=>!r.ok);
    let detail = '';
    if (wrongs.length) {
      detail = '<div style="margin-top:10px;font-weight:normal;"><strong>Repasa:</strong><ul style="margin:6px 0 0 18px;">' +
        wrongs.map(r => `<li>${esc(r.ex.prompt)} <br><span style="color:#6b7a90">Respuesta correcta: ${esc(r.ex.answer)}. ${esc(r.ex.explanation||'')}</span></li>`).join('') +
        '</ul></div>';
    }
    box.innerHTML = msg + detail;

    if (passed) {
      renderDashboard();
    }
  }

  // -------------------------
  // DAILY PRACTICE
  // -------------------------
  function getDailyTasks() {
    return [
      { id:'words', title:'10 palabras nuevas / repaso', sub:'Vocabulario', type:'words' },
      { id:'sentences', title:'5 oraciones para practicar', sub:'Lectura y escucha', type:'sentences' },
      { id:'grammar', title:'5 preguntas de gramática', sub:'Repaso rápido', type:'grammar' },
      { id:'conversation', title:'1 pequeña conversación', sub:'Diálogo', type:'conversation' },
      { id:'translation', title:'1 ejercicio de traducción', sub:'Escritura', type:'translation' },
    ];
  }

  function seededRandom(seedStr) {
    // simple hash -> random
    let h = 2166136261;
    for (let i=0;i<seedStr.length;i++){ h ^= seedStr.charCodeAt(i); h = Math.imul(h, 16777619); }
    return function() { h += 0x6D2B79F5; let t = Math.imul(h ^ h>>>15, 1|h); t ^= t + Math.imul(t ^ t>>>7, 61|t); return ((t ^ t>>>14)>>>0) / 4294967296; };
  }

  function dailySelection() {
    const rnd = seededRandom(todayStr());
    const allVocab = getAllVocab();
    const allExamples = LESSONS.flatMap(l => (l.examples||[]).map(e=>({ ...e, lesson:l.name, level:l.level })));
    const allExercises = LESSONS.flatMap(l => (l.exercises||[]).map(e=>({ ...e, lesson:l.name, level:l.level })));
    const pick = (arr,n) => {
      const a=[...arr];
      // fisher-yates with seeded rnd
      for(let i=a.length-1;i>0;i--){ const j=Math.floor(rnd()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; }
      return a.slice(0,n);
    };
    const words = pick(allVocab, 10);
    const sentences = pick(allExamples, 5);
    const grammar = pick(allExercises.filter(e=>e.type==='mcq' || e.type==='fill'), 5);
    const convs = getConversations();
    const conversation = pick(convs, 1)[0];
    const translation = pick(allExercises.filter(e=>e.type==='translate_en' || e.type==='translate_es'), 1)[0] || pick(allExercises,1)[0];
    return { words, sentences, grammar, conversation, translation };
  }

  let dailyData = null;
  let currentDailyTask = 'words';

  function renderDaily() {
    dailyData = dailySelection();
    $('dailyDate').textContent = todayStr();
    const tasks = getDailyTasks();
    const done = progress.daily.doneTasks || [];
    $('dailyProgressFill').style.width = pct(done.length, tasks.length) + '%';
    $('dailyProgressLabel').textContent = `${done.length}/${tasks.length} actividades`;

    const wrap = $('dailyTasks');
    wrap.innerHTML = tasks.map(t => {
      const isDone = done.includes(t.id);
      const isActive = currentDailyTask === t.id;
      return `<div class="daily-task ${isDone?'done':''} ${isActive?'active':''}" data-task="${t.id}">
        <div class="task-check">${isDone?'✓':'•'}</div>
        <div><div class="task-title">${esc(t.title)}</div><div class="task-sub">${esc(t.sub)}</div></div>
      </div>`;
    }).join('');
    $$('.daily-task', wrap).forEach(el => el.addEventListener('click', () => { currentDailyTask = el.dataset.task; renderDaily(); }));

    renderDailyActivity(currentDailyTask);
  }

  function markDailyDone(taskId) {
    if (!progress.daily.doneTasks.includes(taskId)) {
      progress.daily.doneTasks.push(taskId);
      progress.points = (progress.points||0) + 2;
      touchStreak();
      saveProgress();
      renderStats();
      renderDaily();
    }
  }

  function renderDailyActivity(taskId) {
    const box = $('dailyActivity');
    const d = dailyData;
    const task = getDailyTasks().find(t=>t.id===taskId);
    $('dailyTaskType').textContent = task ? task.sub : '';
    if (!d) { box.innerHTML = ''; return; }

    if (taskId === 'words') {
      box.innerHTML = `<p class="muted" style="margin-top:0;">Repasa estas 10 palabras. Escucha y marca las que ya conoces.</p>` +
        d.words.map(w => `
          <div class="daily-word">
            <div class="dw-en">${esc(w.en)} <button class="speak-inline" data-speak="${esc(w.en)}">🔊</button></div>
            <div class="dw-es">${esc(w.es)}</div>
            <div class="dw-ex">${esc(w.pron ? 'Pronunciación: '+w.pron : '')}</div>
            <div style="margin-top:8px;"><button class="btn secondary small" data-know-word="${esc(getWordKey(w))}" data-word-en="${esc(w.en)}" data-word-es="${esc(w.es)}">${isWordKnown(w)?'Aprendida ✅':'Marcar como aprendida'}</button></div>
          </div>`).join('') +
        `<button class="btn" id="doneWordsBtn">Marcar actividad como completada</button>`;
      $$('.speak-inline', box).forEach(b=>b.addEventListener('click',()=>speak(b.dataset.speak)));
      $$('[data-know-word]', box).forEach(b=>b.addEventListener('click',()=>{
        const key=b.dataset.knowWord; progress.knownWords[key]=true; saveProgress(); renderStats(); renderDailyActivity('words');
      }));
      $('doneWordsBtn').onclick = () => markDailyDone('words');
    }

    if (taskId === 'sentences') {
      box.innerHTML = `<p class="muted" style="margin-top:0;">Lee y escucha estas 5 oraciones.</p>` +
        d.sentences.map(s => `
          <div class="trans-item" style="margin-bottom:10px;">
            <div class="trans-en">${esc(s.en)} <button class="speak-inline" data-speak="${esc(s.en)}">🔊</button></div>
            <div class="trans-es">${esc(s.es)}</div>
          </div>`).join('') +
        `<button class="btn" id="doneSentBtn">Marcar actividad como completada</button>`;
      $$('.speak-inline', box).forEach(b=>b.addEventListener('click',()=>speak(b.dataset.speak)));
      $('doneSentBtn').onclick = () => markDailyDone('sentences');
    }

    if (taskId === 'grammar') {
      box.innerHTML = `<p class="muted" style="margin-top:0;">Responde estas 5 preguntas rápidas.</p><div id="dailyGrammarList" class="exercise-list"></div><div id="dailyGrammarResult" class="result-banner" style="display:none;"></div><div style="margin-top:12px;display:flex;gap:10px;flex-wrap:wrap;"><button class="btn" id="gradeDailyGrammar">Calificar</button><button class="btn secondary" id="doneGrammarBtn">Marcar completada</button></div>`;
      renderExerciseList('dailyGrammarList', d.grammar, 'practice');
      $('gradeDailyGrammar').onclick = () => {
        let correct=0;
        d.grammar.forEach((ex,i)=>{ if(isAnswerCorrect(ex, lessonState.answers[i]||'')) correct++; markExercise('dailyGrammarList',i,ex,lessonState.answers[i]||'','practice'); });
        const r=$('dailyGrammarResult'); r.style.display='block'; r.className='result-banner '+(correct>=4?'good':'bad');
        r.textContent = `Resultado: ${correct}/${d.grammar.length}. ${correct>=4?'¡Muy bien!':'Repasa los errores y sigue practicando.'}`;
        if(correct>=4) markDailyDone('grammar');
      };
      $('doneGrammarBtn').onclick = () => markDailyDone('grammar');
    }

    if (taskId === 'conversation') {
      const c = d.conversation;
      box.innerHTML = `<p class="muted" style="margin-top:0;">Lee la conversación en voz alta. Practica ambos roles.</p>
        <div class="conversation-area" style="min-height:auto;">${c.lines.map(line=>`
          <div class="chat-line ${line.role==='A'?'a':'b'}">
            <div class="chat-role">${esc(line.speaker)}</div>
            <div class="chat-en">${esc(line.en)} <button class="speak-inline" data-speak="${esc(line.en)}">🔊</button></div>
            <div class="chat-es">${esc(line.es)}</div>
          </div>`).join('')}</div>
        <button class="btn" id="doneConvBtn">Marcar actividad como completada</button>`;
      $$('.speak-inline', box).forEach(b=>b.addEventListener('click',()=>speak(b.dataset.speak)));
      $('doneConvBtn').onclick = () => markDailyDone('conversation');
    }

    if (taskId === 'translation') {
      const ex = d.translation;
      box.innerHTML = `<p class="muted" style="margin-top:0;">Traduce la siguiente frase.</p>
        <div class="exercise">
          <div class="ex-q">${esc(ex.prompt)}</div>
          <input type="text" id="dailyTransInput" placeholder="Tu respuesta...">
          <div class="ex-feedback" id="dailyTransFb"></div>
        </div>
        <div style="margin-top:12px;display:flex;gap:10px;flex-wrap:wrap;">
          <button class="btn" id="checkDailyTrans">Comprobar</button>
          <button class="btn secondary" id="doneTransBtn">Marcar completada</button>
        </div>`;
      $('checkDailyTrans').onclick = () => {
        const val = $('dailyTransInput').value;
        const ok = isAnswerCorrect(ex, val);
        const fb = $('dailyTransFb');
        fb.className = 'ex-feedback ' + (ok?'good':'bad');
        fb.textContent = (ok?'✅ Correcto. ':'❌ Respuesta sugerida: ') + ex.answer + (ex.explanation? ' — '+ex.explanation:'');
        if (ok) markDailyDone('translation');
      };
      $('doneTransBtn').onclick = () => markDailyDone('translation');
    }
  }

  // -------------------------
  // CONVERSATIONS
  // -------------------------
  function getConversations() {
    return [
      { id:'c1', title:'Presentarse', sub:'Conocer a alguien nuevo', lines:[
        {role:'A', speaker:'Person A', en:'Hello! My name is Ana.', es:'¡Hola! Mi nombre es Ana.'},
        {role:'B', speaker:'Person B', en:'Hi Ana! Nice to meet you. I am Carlos.', es:'¡Hola Ana! Mucho gusto. Yo soy Carlos.'},
        {role:'A', speaker:'Person A', en:'Nice to meet you too. Where are you from?', es:'Mucho gusto también. ¿De dónde eres?'},
        {role:'B', speaker:'Person B', en:'I am from Mexico. And you?', es:'Soy de México. ¿Y tú?'},
        {role:'A', speaker:'Person A', en:'I am from Peru.', es:'Soy de Perú.'},
      ]},
      { id:'c2', title:'En la tienda', sub:'Ir de compras', lines:[
        {role:'A', speaker:'Customer', en:'Excuse me. How much is this shirt?', es:'Disculpe. ¿Cuánto cuesta esta camisa?'},
        {role:'B', speaker:'Seller', en:'It is twenty dollars.', es:'Cuesta veinte dólares.'},
        {role:'A', speaker:'Customer', en:'Do you have it in blue?', es:'¿La tiene en azul?'},
        {role:'B', speaker:'Seller', en:'Yes, here you go.', es:'Sí, aquí tiene.'},
        {role:'A', speaker:'Customer', en:'Thank you. I will take it.', es:'Gracias. Me la llevo.'},
      ]},
      { id:'c3', title:'En un restaurante', sub:'Pedir comida', lines:[
        {role:'A', speaker:'Waiter', en:'Good evening. Are you ready to order?', es:'Buenas noches. ¿Están listos para ordenar?'},
        {role:'B', speaker:'Customer', en:'Yes. I would like a chicken salad, please.', es:'Sí. Quisiera una ensalada de pollo, por favor.'},
        {role:'A', speaker:'Waiter', en:'Anything to drink?', es:'¿Algo de beber?'},
        {role:'B', speaker:'Customer', en:'A glass of water, please.', es:'Un vaso de agua, por favor.'},
        {role:'A', speaker:'Waiter', en:'Of course. Anything else?', es:'Por supuesto. ¿Algo más?'},
        {role:'B', speaker:'Customer', en:'No, that is all. Thank you.', es:'No, eso es todo. Gracias.'},
      ]},
      { id:'c4', title:'Pedir direcciones', sub:'Encontrar un lugar', lines:[
        {role:'A', speaker:'Tourist', en:'Excuse me. Where is the bus station?', es:'Disculpe. ¿Dónde está la estación de autobuses?'},
        {role:'B', speaker:'Local', en:'Go straight for two blocks, then turn left.', es:'Siga recto por dos cuadras, luego gire a la izquierda.'},
        {role:'A', speaker:'Tourist', en:'Is it far from here?', es:'¿Está lejos de aquí?'},
        {role:'B', speaker:'Local', en:'No, it is about five minutes walking.', es:'No, está a unos cinco minutos caminando.'},
        {role:'A', speaker:'Tourist', en:'Thank you very much!', es:'¡Muchas gracias!'},
      ]},
      { id:'c5', title:'En el trabajo', sub:'Conversación profesional', lines:[
        {role:'A', speaker:'Manager', en:'Good morning. How is the project going?', es:'Buenos días. ¿Cómo va el proyecto?'},
        {role:'B', speaker:'Employee', en:'Good morning. It is going well. We finished the first part.', es:'Buenos días. Va bien. Terminamos la primera parte.'},
        {role:'A', speaker:'Manager', en:'Great. Can you send me the report today?', es:'Genial. ¿Puedes enviarme el reporte hoy?'},
        {role:'B', speaker:'Employee', en:'Yes, I will send it this afternoon.', es:'Sí, lo enviaré esta tarde.'},
      ]},
      { id:'c6', title:'Hablar de la familia', sub:'Conocer a alguien', lines:[
        {role:'A', speaker:'Friend', en:'Do you have a big family?', es:'¿Tienes una familia grande?'},
        {role:'B', speaker:'You', en:'Yes, I have two brothers and one sister.', es:'Sí, tengo dos hermanos y una hermana.'},
        {role:'A', speaker:'Friend', en:'That is nice! Do you live with them?', es:'¡Qué bien! ¿Vives con ellos?'},
        {role:'B', speaker:'You', en:'I live with my mother and my sister.', es:'Vivo con mi madre y mi hermana.'},
      ]},
    ];
  }

  let currentConvId = 'c1';
  let currentConvIndex = 0;

  function renderConversations() {
    const convs = getConversations();
    const list = $('conversationList');
    list.innerHTML = convs.map(c => `
      <div class="conv-item ${c.id===currentConvId?'active':''}" data-conv="${c.id}">
        <div class="ci-title">${esc(c.title)}</div>
        <div class="ci-sub">${esc(c.sub)}</div>
      </div>`).join('');
    $$('.conv-item', list).forEach(el => el.addEventListener('click', () => {
      currentConvId = el.dataset.conv; currentConvIndex = 0; renderConversations();
    }));
    renderConversationArea();
  }

  function renderConversationArea() {
    const conv = getConversations().find(c=>c.id===currentConvId);
    if (!conv) return;
    $('convTitle').textContent = conv.title;
    const showEs = $('convShowSpanish').checked;
    const lines = conv.lines.slice(0, currentConvIndex + 1);
    $('conversationArea').innerHTML = lines.map(line => `
      <div class="chat-line ${line.role==='A'?'a':'b'}">
        <div class="chat-role">${esc(line.speaker)}</div>
        <div class="chat-en">${esc(line.en)}</div>
        ${showEs ? `<div class="chat-es">${esc(line.es)}</div>` : ''}
      </div>`).join('') + (currentConvIndex < conv.lines.length-1 ? `<p class="muted" style="margin:8px 0 0;">Presiona "Siguiente" para continuar la conversación.</p>` : `<p class="muted" style="margin:8px 0 0;">¡Conversación completada! Practica otra situación.</p>`);
  }

  // -------------------------
  // VOCAB / FLASHCARDS (preserved from original app)
  // -------------------------
  let fcState = { category:'Todas', index:0, flipped:false, deck:[] };

  function getFlashVocab() {
    return getAllVocab().map(v => ({...v, category: v.category || 'General'}));
  }
  function getVocabCategories() {
    const cats = Array.from(new Set(getFlashVocab().map(v=>v.category)));
    return ['Todas', ...cats];
  }
  function getFilteredFlashVocab() {
    const all = getFlashVocab();
    if (fcState.category === 'Todas') return all;
    return all.filter(v=>v.category===fcState.category);
  }

  function renderVocab() {
    // populate category select
    const sel = $('fcCategory');
    const cats = getVocabCategories();
    sel.innerHTML = cats.map(c=>`<option value="${esc(c)}" ${c===fcState.category?'selected':''}>${esc(c)}</option>`).join('');
    buildFlashDeck();
    renderVocabTable();
  }

  function buildFlashDeck() {
    fcState.deck = getFilteredFlashVocab();
    if (!fcState.deck.length) fcState.deck = getFlashVocab();
    fcState.index = 0;
    fcState.flipped = false;
    renderFlashcard();
    buildListenDeck();
  }

  function renderFlashcard() {
    const deck = fcState.deck;
    if (!deck.length) return;
    const item = deck[fcState.index];
    $('fcWord').textContent = item.en;
    $('fcTranslation').textContent = item.es;
    $('fcExample').textContent = item.pron ? ('Pronunciación: ' + item.pron) : (item.lessonName ? ('Lección: '+item.lessonName) : '');
    $('fcTranslation').style.display = fcState.flipped ? 'block' : 'none';
    $('fcExample').style.display = fcState.flipped ? 'block' : 'none';
    $('fcHint').textContent = fcState.flipped ? 'Toca para ver la palabra en inglés' : 'Toca para ver la traducción';
    $('fcLabel').textContent = fcState.flipped ? 'ESPAÑOL' : 'INGLÉS';
    $('fcProgress').textContent = (fcState.index+1) + ' / ' + deck.length + (isWordKnown(item) ? ' · ✅ Aprendida' : '');
  }

  // Listen mode (preserved from original app)
  let listenState = { index:0, deck:[] };
  function buildListenDeck() {
    listenState.deck = getFilteredFlashVocab();
    if (!listenState.deck.length) listenState.deck = getFlashVocab();
    listenState.index = 0;
    renderListenMode();
  }
  function renderListenMode() {
    if (!listenState.deck.length) buildListenDeck();
    const item = listenState.deck[listenState.index];
    if (!item) return;
    $('listenEn').textContent = item.en;
    $('listenEs').textContent = item.es;
    $('listenTip').textContent = item.pron ? ('Pronunciación: ' + item.pron) : 'Escucha y repite en voz alta.';
    $('listenInput').value = '';
    $('listenResult').textContent = '';
    $('listenResult').className = 'result-msg';
  }
  function checkListenMode() {
    const item = listenState.deck[listenState.index];
    if (!item) return;
    const val = norm($('listenInput').value);
    const expected = norm(item.en);
    const res = $('listenResult');
    if (!val) { res.textContent='Escribe la frase primero.'; res.className='result-msg'; res.style.color='var(--bad)'; return; }
    if (val === expected) { res.textContent='¡Muy bien! Está correcto.'; res.style.color='var(--good)'; setWordKnown(item,true); }
    else { res.textContent='Casi. Respuesta correcta: "'+item.en+'"'; res.style.color='var(--bad)'; }
  }

  function renderVocabTable() {
    const q = norm($('listSearch').value || '');
    const cat = $('fcCategory').value || 'Todas';
    const items = getFlashVocab().filter(v => {
      if (cat !== 'Todas' && v.category !== cat) return false;
      if (!q) return true;
      return norm(v.en).includes(q) || norm(v.es).includes(q) || norm(v.pron||'').includes(q);
    });
    const tbody = $('vocabTableBody');
    if (!items.length) { tbody.innerHTML = '<tr><td colspan="5" class="muted">No se encontraron palabras.</td></tr>'; return; }
    tbody.innerHTML = items.map(v => {
      const known = isWordKnown(v);
      return `<tr>
        <td><strong style="color:#2f45a3">${esc(v.en)}</strong></td>
        <td>${esc(v.es)}</td>
        <td class="muted">${esc(v.pron ? 'Pron: '+v.pron : '')}</td>
        <td>${known ? '<span class="known-badge">Aprendida</span>' : '<span class="new-badge">Por aprender</span>'}</td>
        <td class="table-actions">
          <button class="icon-btn" data-speak="${esc(v.en)}">🔊</button>
          <button class="icon-btn" data-toggle-word="${esc(getWordKey(v))}" data-en="${esc(v.en)}" data-es="${esc(v.es)}">${known?'Desmarcar':'Aprendida'}</button>
        </td>
      </tr>`;
    }).join('');
    $$('.icon-btn[data-speak]', tbody).forEach(b=>b.addEventListener('click',()=>speak(b.dataset.speak)));
    $$('.icon-btn[data-toggle-word]', tbody).forEach(b=>b.addEventListener('click',()=>{
      const k=b.dataset.toggleWord;
      if (progress.knownWords[k]) delete progress.knownWords[k]; else progress.knownWords[k]=true;
      saveProgress(); renderStats(); renderVocabTable(); renderFlashcard();
    }));
  }

  // -------------------------
  // EVALUATIONS
  // -------------------------
  let evalState = { lessonId: null, answers:{}, checked:false };

  function renderEvaluations() {
    const levelSel = $('evalLevelSelect');
    levelSel.innerHTML = LEVELS.map(l=>`<option value="${l.id}">${esc(l.name)}</option>`).join('');
    populateEvalLessons();
    $('passThreshold').value = passThreshold();
    $('evalResultBox').style.display = 'none';
    $('evalQuizArea').innerHTML = '<p class="muted">Selecciona una lección y presiona "Iniciar evaluación".</p>';
    $('evalActions').style.display = 'none';
  }

  function populateEvalLessons() {
    const levelId = Number($('evalLevelSelect').value || 1);
    const ls = levelLessons(levelId);
    const sel = $('evalLessonSelect');
    sel.innerHTML = ls.map(l=>`<option value="${esc(l.id)}">${l.order}. ${esc(l.name)}</option>`).join('');
  }

  function startEvaluation() {
    const lessonId = $('evalLessonSelect').value;
    const lesson = getLesson(lessonId);
    if (!lesson) return;
    const questions = buildLessonQuiz(lesson);
    evalState = { lessonId, answers:{}, checked:false, questions };
    $('evalResultBox').style.display = 'none';
    renderExerciseList('evalQuizArea', questions, 'eval');
    $('evalActions').style.display = 'flex';
  }

  function wireEvalInputs(exercises) {
    const wrap = $('evalQuizArea');
    $$('.ex-opt', wrap).forEach(btn => {
      btn.addEventListener('click', () => {
        if (evalState.checked) return;
        const idx = Number(btn.dataset.idx);
        evalState.answers[idx] = btn.dataset.value;
        wrap.querySelectorAll(`.ex-opt[data-idx="${idx}"]`).forEach(b=>b.classList.toggle('selected', b.dataset.value===btn.dataset.value));
      });
    });
    $$('input[data-ex-input]', wrap).forEach(inp => {
      inp.addEventListener('input', () => { evalState.answers[Number(inp.dataset.idx)] = inp.value; });
    });
  }

  function gradeEvaluation() {
    const lesson = getLesson(evalState.lessonId);
    if (!lesson) return;
    const exercises = (evalState.questions && evalState.questions.length) ? evalState.questions : (lesson.exercises || []);
    let correct = 0;
    exercises.forEach((ex,i)=>{
      const val = evalState.answers[i] || '';
      const ok = isAnswerCorrect(ex, val);
      if (ok) correct++;
      markExercise('evalQuizArea', i, ex, val, 'eval');
    });
    evalState.checked = true;
    const score = pct(correct, exercises.length);
    const passed = score >= passThreshold();
    // save
    const prev = progress.lessons[lesson.id] || {};
    progress.lessons[lesson.id] = {
      passed: prev.passed || passed,
      score: Math.max(prev.score||0, score),
      lastScore: score,
      attempts: (prev.attempts||0)+1,
      lastDate: todayStr()
    };
    if (passed) { progress.points = (progress.points||0)+10; (lesson.vocab||[]).forEach(v=>progress.knownWords[getWordKey(v)]=true); }
    touchStreak(); saveProgress(); renderStats();

    const box = $('evalResultBox');
    box.style.display='block';
    box.className='result-banner ' + (passed?'good':'bad');
    box.innerHTML = `${passed?'¡Aprobado!':'No aprobado.'} Calificación: <strong>${score}%</strong> (${correct}/${exercises.length}). Mínimo: ${passThreshold()}%.` +
      (!passed ? '<div style="margin-top:8px;font-weight:normal;">Revisa las explicaciones de cada pregunta y vuelve a intentarlo.</div>' : '<div style="margin-top:8px;font-weight:normal;">Puedes continuar con la siguiente lección.</div>');
  }

  // -------------------------
  // PROGRESS VIEW
  // -------------------------
  function renderProgress() {
    renderStats();
    // by level
    const wrap = $('progressByLevel');
    wrap.innerHTML = LEVELS.map(lv => {
      const lp = levelProgress(lv.id);
      return `<div class="pl-row">
        <div class="pl-name">${esc(lv.name)}</div>
        <div class="progress-bar"><div class="progress-fill" style="width:${lp.percent}%"></div></div>
        <div class="pl-pct">${lp.percent}%</div>
      </div>`;
    }).join('');

    // weak topics
    const weak = LESSONS.filter(l => {
      const p = progress.lessons[l.id];
      return p && (p.passed === false || (p.lastScore !== undefined && p.lastScore < passThreshold()) || (p.score !== undefined && p.score < passThreshold()));
    }).filter(l => {
      const p = progress.lessons[l.id];
      return !p.passed || (p.lastScore !== undefined && p.lastScore < passThreshold());
    });
    const weakWrap = $('weakTopics');
    if (!weak.length) {
      weakWrap.innerHTML = '<p class="muted">No hay temas para reforzar por ahora. ¡Buen trabajo!</p>';
    } else {
      weakWrap.innerHTML = weak.map(l => {
        const p = progress.lessons[l.id];
        return `<div class="weak-item">
          <div><strong>${esc(l.name)}</strong> <span class="muted">(Nivel ${l.level})</span><div class="muted" style="font-size:0.88rem;">Última calificación: ${p.lastScore ?? p.score ?? 0}%</div></div>
          <button class="btn secondary small" data-review="${esc(l.id)}">Repasar</button>
        </div>`;
      }).join('');
      $$('.weak-item [data-review]', weakWrap).forEach(b=>b.addEventListener('click',()=>{ currentLessonId=b.dataset.review; showView('learning'); }));
    }

    // grades table
    const tbody = $('gradesTableBody');
    const rows = LESSONS.filter(l=>progress.lessons[l.id]).map(l=>{
      const p = progress.lessons[l.id];
      return { name:l.name, level:l.level, score:p.lastScore ?? p.score ?? 0, passed:p.passed, date:p.lastDate||'-' };
    });
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="muted">Aún no hay calificaciones. Completa una evaluación.</td></tr>';
    } else {
      tbody.innerHTML = rows.map(r=>`<tr>
        <td>${esc(r.name)}</td>
        <td>Nivel ${r.level}</td>
        <td>${r.score}%</td>
        <td>${r.passed ? '<span class="known-badge">Aprobada</span>' : '<span class="new-badge">Reforzar</span>'}</td>
        <td>${esc(r.date)}</td>
      </tr>`).join('');
    }
  }

  // -------------------------
  // EVENT WIRING & INIT
  // -------------------------
  function wireEvents() {
    // Flashcards
    $('flashcard').addEventListener('click', () => { fcState.flipped = !fcState.flipped; renderFlashcard(); });
    $('flashcard').addEventListener('keydown', (e)=>{ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); fcState.flipped=!fcState.flipped; renderFlashcard(); }});
    $('fcNext').addEventListener('click', () => { fcState.index = (fcState.index+1) % fcState.deck.length; fcState.flipped=false; renderFlashcard(); });
    $('fcPrev').addEventListener('click', () => { fcState.index = (fcState.index-1+fcState.deck.length) % fcState.deck.length; fcState.flipped=false; renderFlashcard(); });
    $('fcShuffle').addEventListener('click', () => { fcState.deck = shuffle(fcState.deck); fcState.index=0; fcState.flipped=false; renderFlashcard(); });
    $('fcSpeak').addEventListener('click', () => { const item=fcState.deck[fcState.index]; if(item) speak(item.en); });
    $('fcKnown').addEventListener('click', () => { const item=fcState.deck[fcState.index]; if(!item) return; setWordKnown(item, !isWordKnown(item)); renderFlashcard(); renderVocabTable(); });
    $('fcCategory').addEventListener('change', () => { fcState.category = $('fcCategory').value; buildFlashDeck(); renderVocabTable(); });
    $('vocabMode').addEventListener('change', () => {
      const mode = $('vocabMode').value;
      $('vocabFlashcardsMode').style.display = mode==='flashcards' ? 'block' : 'none';
      $('vocabListMode').style.display = mode==='list' ? 'block' : 'none';
      $('vocabListenMode').style.display = mode==='listen' ? 'block' : 'none';
      if (mode==='listen') renderListenMode();
    });
    $('listSearch').addEventListener('input', renderVocabTable);

    // Listen mode
    $('listenSpeak').addEventListener('click', () => { const item=listenState.deck[listenState.index]; if(item) speak(item.en,0.9); });
    $('listenSlow').addEventListener('click', () => { const item=listenState.deck[listenState.index]; if(item) speak(item.en,0.65); });
    $('listenNext').addEventListener('click', () => { if(!listenState.deck.length) return; listenState.index=(listenState.index+1)%listenState.deck.length; renderListenMode(); });
    $('listenCheck').addEventListener('click', checkListenMode);
    $('listenInput').addEventListener('keydown', (e)=>{ if(e.key==='Enter') checkListenMode(); });

    // Conversations
    $('convShowSpanish').addEventListener('change', renderConversationArea);
    $('convPrev').addEventListener('click', () => { currentConvIndex = Math.max(0, currentConvIndex-1); renderConversationArea(); });
    $('convNext').addEventListener('click', () => { const conv=getConversations().find(c=>c.id===currentConvId); if(!conv) return; currentConvIndex = Math.min(conv.lines.length-1, currentConvIndex+1); renderConversationArea(); });
    $('convSpeak').addEventListener('click', () => { const conv=getConversations().find(c=>c.id===currentConvId); if(!conv) return; speak(conv.lines[currentConvIndex].en); });

    // Evaluations
    $('evalLevelSelect').addEventListener('change', populateEvalLessons);
    $('startEvalBtn').addEventListener('click', startEvaluation);
    $('gradeEvalBtn').addEventListener('click', gradeEvaluation);
    $('retryEvalBtn').addEventListener('click', startEvaluation);
    $('saveThresholdBtn').addEventListener('click', () => {
      const v = Math.min(100, Math.max(50, Number($('passThreshold').value)||80));
      progress.settings.passThreshold = v;
      saveProgress();
      $('passThreshold').value = v;
      $('passThresholdLabel').textContent = v + '%';
      alert('Configuración guardada. Mínimo de aprobación: ' + v + '%');
    });

    // Reset
    $('resetProgressBtn').addEventListener('click', () => {
      if (!confirm('¿Seguro que quieres borrar todo el progreso? Esto no se puede deshacer.')) return;
      progress = defaultProgress();
      saveProgress();
      renderStats();
      showView('dashboard');
    });
  }

  function init() {
    initNav();
    wireEvents();
    renderStats();
    // set default lesson to next
    currentLessonId = nextLesson().id;
    showView('dashboard');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

})();
