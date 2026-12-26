/**
 * Bogus Chess — Complete SPA Controller
 * 100% O'zbek tilidagi professional shaxmat platformasi.
 */

import { ChessEngine, START_FEN, pieceColor } from './chess-engine.js';
import { AI_LEVELS, quickEvaluate } from './ai-engine.js';
import { ChessBoardUI, renderPieceSvg } from './board-ui.js';
import { sound } from './audio.js';
import { PUZZLES } from './puzzles.js';
import { api, setToken, getGuestName, setGuestName } from './api.js';

// ---------------------------------------------------------------------------
// Constants & Helpers
// ---------------------------------------------------------------------------

const AVATAR_PRESETS = {
  crown: '👑',
  king: '♔',
  queen: '♕',
  rook: '♖',
  bishop: '♗',
  knight: '♘',
  pawn: '♙',
  star: '⭐',
};

const TIME_CONTROLS = [
  { id: '1+0', label: '1+0', sub: 'Bullet', baseMs: 60_000, incMs: 0 },
  { id: '3+0', label: '3+0', sub: 'Blits', baseMs: 180_000, incMs: 0 },
  { id: '3+2', label: '3+2', sub: 'Blits', baseMs: 180_000, incMs: 2_000 },
  { id: '5+0', label: '5+0', sub: 'Blits', baseMs: 300_000, incMs: 0 },
  { id: '10+0', label: '10+0', sub: 'Rapid', baseMs: 600_000, incMs: 0 },
  { id: '15+10', label: '15+10', sub: 'Klassik', baseMs: 900_000, incMs: 10_000 },
  { id: 'unlimited', label: '∞', sub: 'Cheksiz', baseMs: 0, incMs: 0 },
];

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderAvatar(avatar) {
  if (typeof avatar === 'string' && avatar.startsWith('data:image/')) {
    return `<img src="${escapeHtml(avatar)}" alt="Profil rasmi" />`;
  }
  return escapeHtml(AVATAR_PRESETS[avatar] || '♔');
}

function formatClock(ms) {
  if (ms === null || ms === undefined) return '∞';
  const clamped = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function modeLabelUz(mode) {
  const map = {
    ai: 'Kompyuterga qarshi',
    local: 'Ikki kishilik',
    online: 'Onlayn o‘yin',
  };
  return map[mode] || mode;
}

function tcConfig(tcId) {
  return TIME_CONTROLS.find((t) => t.id === tcId) || TIME_CONTROLS[4];
}

// ---------------------------------------------------------------------------
// Global Application State
// ---------------------------------------------------------------------------

const state = {
  view: 'home',
  user: null,
  serverOnline: true,
  liveStats: { users: 10, games: 0, live: { active_games: 0, waiting_rooms: 0, queued: 0 } },

  // Active Game Session
  game: {
    mode: 'ai', // 'ai' | 'local' | 'online'
    engine: new ChessEngine(START_FEN),
    boardUI: null,
    aiLevel: 'medium',
    timeControl: '10+0',
    preferredColor: 'w',
    playerColor: 'w',
    rated: true,
    autoFlipLocal: false,
    whiteName: 'Siz',
    blackName: 'Bogus AI',
    whiteElo: 1200,
    blackElo: 1300,
    whiteAvatar: 'crown',
    blackAvatar: 'knight',
    whiteTimeMs: 600_000,
    blackTimeMs: 600_000,
    clockStarted: false,
    lastTickTs: 0,
    timerHandle: null,
    lowTimeAlertW: false,
    lowTimeAlertB: false,
    aiThinking: false,
    evalCp: 0,
    over: false,
    result: null,
    reason: null,
    recorded: false,
    reviewPly: null, // null = live position
    roomCode: null,
    room: null,
    roomStream: null,
  },

  // AI Worker
  aiWorker: null,
  aiReqId: 0,
  aiPending: new Map(),

  // Online Queue
  queueTimer: null,
  inQueue: false,
  queueTc: '5+0',
  lobbyRooms: [],

  // Puzzles
  puzzleIndex: 0,
  puzzleEngine: null,
  puzzleBoardUI: null,
  puzzleStep: 0,
  puzzleSolvedIds: new Set(JSON.parse(localStorage.getItem('bc_solved_puzzles') || '[]')),
  puzzleMessage: '',
  puzzleHintShown: false,
  puzzleDone: false,

  // Cached Data
  leaderboard: [],
  leaderboardQuery: '',
  tournaments: [],
  history: [],
  homeShowcaseTimer: null,
  homeBoardUI: null,
};

// Initialize Web Worker for AI
function initAIWorker() {
  if (state.aiWorker) return;
  try {
    state.aiWorker = new Worker('./js/ai-worker.js', { type: 'module' });
    state.aiWorker.onmessage = (ev) => {
      const { id, ok, result, error } = ev.data || {};
      const cb = state.aiPending.get(id);
      if (!cb) return;
      state.aiPending.delete(id);
      if (ok) cb.resolve(result);
      else cb.reject(new Error(error || 'AI xatosi'));
    };
  } catch {
    state.aiWorker = null;
  }
}

async function computeAIMove(fen, level) {
  initAIWorker();
  if (state.aiWorker) {
    return new Promise((resolve, reject) => {
      const id = ++state.aiReqId;
      state.aiPending.set(id, { resolve, reject });
      state.aiWorker.postMessage({ id, fen, level });
    });
  }
  const mod = await import('./ai-engine.js');
  const ai = new mod.BogusAI();
  return ai.findBestMove(fen, level);
}

// ---------------------------------------------------------------------------
// Toast, Modal & Confetti Effects
// ---------------------------------------------------------------------------

function toast(message, kind = 'info') {
  const host = document.getElementById('bc-toasts');
  if (!host) return;
  const el = document.createElement('div');
  el.className = `bc-toast ${kind === 'gold' ? 'is-gold' : kind === 'error' ? 'is-error' : kind === 'success' ? 'is-success' : ''}`;
  el.textContent = message;
  host.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateX(20px)';
    el.style.transition = 'all 0.25s ease';
    setTimeout(() => el.remove(), 260);
  }, 3400);
}

function openModal(html, onMount = null) {
  const root = document.getElementById('bc-modal-root');
  root.innerHTML = `
    <div class="bc-modal-backdrop" id="bc-modal-backdrop">
      <div class="bc-modal" role="dialog" aria-modal="true">
        <button class="bc-modal-close" id="bc-modal-close" aria-label="Yopish">✕</button>
        ${html}
      </div>
    </div>
  `;
  const close = () => closeModal();
  document.getElementById('bc-modal-close').onclick = close;
  document.getElementById('bc-modal-backdrop').onclick = (e) => {
    if (e.target.id === 'bc-modal-backdrop') close();
  };
  if (onMount) onMount(root, close);
}

function closeModal() {
  const root = document.getElementById('bc-modal-root');
  if (root) root.innerHTML = '';
}

function launchConfetti() {
  const canvas = document.getElementById('bc-confetti');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const colors = ['#D4AF37', '#F5DF89', '#8B35FF', '#B982FF', '#FFFFFF'];
  const pieces = Array.from({ length: 110 }, () => ({
    x: Math.random() * canvas.width,
    y: -20 - Math.random() * 140,
    w: 6 + Math.random() * 8,
    h: 5 + Math.random() * 6,
    color: colors[Math.floor(Math.random() * colors.length)],
    vx: (Math.random() - 0.5) * 4,
    vy: 2.5 + Math.random() * 4.5,
    rot: Math.random() * Math.PI * 2,
    vrot: (Math.random() - 0.5) * 0.2,
  }));
  let frame = 0;
  const tick = () => {
    frame++;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    pieces.forEach((p) => {
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vrot;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    });
    if (frame < 160) requestAnimationFrame(tick);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  };
  requestAnimationFrame(tick);
}

// ---------------------------------------------------------------------------
// Header & Auth Helpers
// ---------------------------------------------------------------------------

function updateSoundBtn() {
  const btn = document.getElementById('bc-sound-toggle');
  if (btn) btn.textContent = sound.enabled ? '🔊' : '🔇';
}

function renderHeaderUser() {
  const host = document.getElementById('bc-header-user');
  if (!host) return;
  if (state.user) {
    host.innerHTML = `
      <div class="bc-user-pill" id="bc-user-pill">
        <div class="bc-user-pill-avatar">${renderAvatar(state.user.avatar)}</div>
        <div>
          <div class="bc-user-pill-name">${escapeHtml(state.user.username)}</div>
          <div class="bc-user-pill-elo">${state.user.elo} ELO</div>
        </div>
      </div>
    `;
    document.getElementById('bc-user-pill').onclick = () => navigate('profile');
  } else {
    host.innerHTML = `<button class="btn btn-gold btn-sm" id="bc-login-open-btn">Kirish</button>`;
    document.getElementById('bc-login-open-btn').onclick = () => openAuthModal('login');
  }
}

async function refreshSession() {
  try {
    const res = await api.me();
    state.serverOnline = true;
    state.user = res.authenticated ? res.user : null;
    if (state.user && Array.isArray(state.user.solved_puzzles)) {
      state.user.solved_puzzles.forEach((id) => state.puzzleSolvedIds.add(id));
      localStorage.setItem('bc_solved_puzzles', JSON.stringify([...state.puzzleSolvedIds]));
    }
  } catch {
    state.serverOnline = false;
  }
  renderHeaderUser();
}

async function refreshHealth() {
  try {
    const h = await api.health();
    state.liveStats = h;
    state.serverOnline = true;
  } catch {
    state.serverOnline = false;
  }
}

function openAuthModal(defaultTab = 'login') {
  let tab = defaultTab;
  const render = () => {
    openModal(`
      <h2 style="margin:0 0 6px;font-family:var(--font-display);">
        ${tab === 'login' ? 'Tizimga kirish' : 'Ro‘yxatdan o‘tish'}
      </h2>
      <p style="margin:0 0 18px;color:var(--text-secondary);font-size:0.88rem;">
        ELO reytingingiz, o‘yinlar tarixi va turnirlaringizni saqlash uchun hisobga kiring.
      </p>
      <div class="bc-chip-group" style="margin-bottom:16px;">
        <button type="button" class="bc-chip ${tab === 'login' ? 'active' : ''}" id="auth-tab-login">Kirish</button>
        <button type="button" class="bc-chip ${tab === 'register' ? 'active' : ''}" id="auth-tab-reg">Ro‘yxatdan o‘tish</button>
      </div>
      <form id="bc-auth-form">
        <div class="bc-field">
          <label class="bc-label">Foydalanuvchi nomi${tab === 'login' ? ' yoki pochta' : ''}</label>
          <input class="bc-input" name="username" required minlength="3" maxlength="32" placeholder="Masalan: Shahzod_Uz" autocomplete="username" />
        </div>
        ${tab === 'register' ? `
          <div class="bc-field">
            <label class="bc-label">Elektron pochta (ixtiyoriy)</label>
            <input class="bc-input" type="email" name="email" placeholder="siz@misol.uz" autocomplete="email" />
          </div>
        ` : ''}
        <div class="bc-field">
          <label class="bc-label">Parol</label>
          <input class="bc-input" type="password" name="password" required minlength="6" placeholder="Kamida 6 ta belgi" autocomplete="${tab === 'login' ? 'current-password' : 'new-password'}" />
        </div>
        <div id="bc-auth-err" style="color:#FF8DA1;font-size:0.84rem;margin-bottom:10px;"></div>
        <button type="submit" class="btn btn-gold" style="width:100%;">
          ${tab === 'login' ? 'Kirish' : 'Hisob yaratish'}
        </button>
      </form>
    `, (root, close) => {
      root.querySelector('#auth-tab-login').onclick = () => { tab = 'login'; render(); };
      root.querySelector('#auth-tab-reg').onclick = () => { tab = 'register'; render(); };
      root.querySelector('#bc-auth-form').onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const errEl = root.querySelector('#bc-auth-err');
        errEl.textContent = '';
        try {
          let res;
          if (tab === 'login') {
            res = await api.login({ username: fd.get('username'), password: fd.get('password') });
          } else {
            res = await api.register({
              username: fd.get('username'),
              email: fd.get('email'),
              password: fd.get('password'),
            });
          }
          setToken(res.token);
          state.user = res.user;
          sound.playNotify();
          renderHeaderUser();
          close();
          toast(tab === 'login' ? 'Xush kelibsiz, ' + state.user.username + '!' : 'Hisobingiz muvaffaqiyatli yaratildi!', 'success');
          if (state.view === 'profile' || state.view === 'tournaments' || state.view === 'leaderboard') {
            renderCurrentView();
          }
        } catch (err) {
          errEl.textContent = err.message;
        }
      };
    });
  };
  render();
}

// ---------------------------------------------------------------------------
// Router & View Switching
// ---------------------------------------------------------------------------

function cleanupTimers() {
  if (state.homeShowcaseTimer) {
    clearInterval(state.homeShowcaseTimer);
    state.homeShowcaseTimer = null;
  }
}

function stopGameClock() {
  if (state.game.timerHandle) {
    clearInterval(state.game.timerHandle);
    state.game.timerHandle = null;
  }
}

function closeRoomStream() {
  if (state.game.roomStream) {
    state.game.roomStream.close();
    state.game.roomStream = null;
  }
}

function navigate(view) {
  cleanupTimers();
  state.view = view;
  document.querySelectorAll('.bc-nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === view);
  });
  document.getElementById('bc-nav')?.classList.remove('open');
  window.scrollTo({ top: 0, behavior: 'smooth' });
  renderCurrentView();
}

function renderCurrentView() {
  const main = document.getElementById('bc-main');
  if (!main) return;
  if (state.view === 'home') renderHome(main);
  else if (state.view === 'play') renderPlay(main);
  else if (state.view === 'online') renderOnline(main);
  else if (state.view === 'puzzles') renderPuzzles(main);
  else if (state.view === 'tournaments') renderTournaments(main);
  else if (state.view === 'leaderboard') renderLeaderboard(main);
  else if (state.view === 'profile') renderProfile(main);
}

// ---------------------------------------------------------------------------
// VIEW 1: Bosh sahifa (Home)
// ---------------------------------------------------------------------------

function renderHome(main) {
  const usersCount = state.liveStats.users || 10;
  const activeGames = state.liveStats.live?.active_games || 0;
  main.innerHTML = `
    <div class="bc-view">
      <section class="bc-hero">
        <div>
          <div class="bc-hero-badge">
            <span class="dot"></span>
            Xalqaro darajadagi o‘zbek shaxmat platformasi
          </div>
          <h1 class="bc-hero-title">
            O‘z strategiyangni <span class="accent-gold">BOGUS CHESS</span> da isbotla
          </h1>
          <p class="bc-hero-desc">
            Zamonaviy, tezkor va haqiqiy FIDE qoidalariga asoslangan shaxmat maydoni.
            6 xil qiyinlikdagi sun‘iy intellekt bilan mashq qiling, do‘stlaringizni taklif eting,
            real vaqtda onlayn bellashing va ELO reytingingizni ko‘taring.
          </p>
          <div class="bc-hero-cta">
            <button class="btn btn-gold btn-lg" id="hero-play-btn">♟ O‘ynash</button>
            <button class="btn btn-primary btn-lg" id="hero-online-btn">🌐 Onlayn o‘yin</button>
            <button class="btn btn-secondary btn-lg" id="hero-friend-btn">🔗 Do‘st bilan</button>
          </div>
          <div class="bc-hero-stats">
            <div class="bc-stat-item">
              <span class="bc-stat-value gold">${usersCount}+</span>
              <span class="bc-stat-label">Ro‘yxatdan o‘tgan o‘yinchilar</span>
            </div>
            <div class="bc-stat-item">
              <span class="bc-stat-value">${activeGames}</span>
              <span class="bc-stat-label">Faol onlayn partiyalar</span>
            </div>
            <div class="bc-stat-item">
              <span class="bc-stat-value">6 daraja</span>
              <span class="bc-stat-label">Sun‘iy intellekt raqibi</span>
            </div>
            <div class="bc-stat-item">
              <span class="bc-stat-value">100%</span>
              <span class="bc-stat-label">O‘zbek tilida</span>
            </div>
          </div>
        </div>

        <div class="bc-hero-visual">
          <div class="bc-hero-board-frame">
            <div class="bc-hero-logo-float">
              <img src="./assets/logo.jpg" alt="Bogus Chess" />
            </div>
            <div id="hero-showcase-board"></div>
          </div>
        </div>
      </section>

      <section style="margin-top:8px;">
        <div class="bc-section-head">
          <div>
            <h2 class="bc-section-title">O‘yin <span>rejimlari</span> va bo‘limlar</h2>
            <p class="bc-section-sub">O‘zingizga mos rejimni tanlab, darhol partiyani boshlang</p>
          </div>
        </div>

        <div class="bc-modes-grid">
          <button class="bc-mode-card is-gold" data-go-mode="ai">
            <div class="bc-mode-icon">🤖</div>
            <h3 class="bc-mode-title">Kompyuterga qarshi</h3>
            <p class="bc-mode-desc">Boshlang‘ichdan Grossmeystergacha 6 xil kuchli sun‘iy intellekt darajasi.</p>
          </button>

          <button class="bc-mode-card" data-go-mode="local">
            <div class="bc-mode-icon">👥</div>
            <h3 class="bc-mode-title">Ikki kishilik</h3>
            <p class="bc-mode-desc">Bitta qurilmada do‘stingiz bilan navbatma-navbat to‘liq shaxmat o‘ynang.</p>
          </button>

          <button class="bc-mode-card" data-go-view="online">
            <div class="bc-mode-icon">🌐</div>
            <h3 class="bc-mode-title">Onlayn o‘yin</h3>
            <p class="bc-mode-desc">Internet orqali real vaqtda raqib toping va reyting uchun kurashing.</p>
          </button>

          <button class="bc-mode-card is-gold" data-go-view="online">
            <div class="bc-mode-icon">🔗</div>
            <h3 class="bc-mode-title">Do‘st bilan o‘ynash</h3>
            <p class="bc-mode-desc">Maxsus xona kodi yoki havola yaratib, do‘stingizni darhol chorlang.</p>
          </button>

          <button class="bc-mode-card" data-go-view="puzzles">
            <div class="bc-mode-icon">🧩</div>
            <h3 class="bc-mode-title">Shaxmat mashqlari</h3>
            <p class="bc-mode-desc">Mot, vilka, qurbonlik va taktik kombinatsiyalarni yechib mahorat oshiring.</p>
          </button>

          <button class="bc-mode-card" data-go-view="tournaments">
            <div class="bc-mode-icon">🏆</div>
            <h3 class="bc-mode-title">Turnirlar</h3>
            <p class="bc-mode-desc">Yangi turnirlar, ishtirokchilar jadvali, g‘oliblar va sovrinli musobaqalar.</p>
          </button>

          <button class="bc-mode-card is-gold" data-go-view="leaderboard">
            <div class="bc-mode-icon">📊</div>
            <h3 class="bc-mode-title">Reytinglar</h3>
            <p class="bc-mode-desc">ELO reyting jadvalida o‘rningizni ko‘ring va boshqa o‘yinchilar bilan solishtiring.</p>
          </button>

          <button class="bc-mode-card" data-go-view="profile">
            <div class="bc-mode-icon">👤</div>
            <h3 class="bc-mode-title">Profil</h3>
            <p class="bc-mode-desc">Shaxsiy statistika, eng yuqori ELO, profil rasmi va o‘yinlar tarixi.</p>
          </button>
        </div>
      </section>
    </div>
  `;

  document.getElementById('hero-play-btn').onclick = () => startQuickGame('ai');
  document.getElementById('hero-online-btn').onclick = () => navigate('online');
  document.getElementById('hero-friend-btn').onclick = () => navigate('online');

  main.querySelectorAll('[data-go-mode]').forEach((el) => {
    el.onclick = () => startQuickGame(el.dataset.goMode);
  });
  main.querySelectorAll('[data-go-view]').forEach((el) => {
    el.onclick = () => navigate(el.dataset.goView);
  });

  // Animated showcase board playing the famous Immortal/Italian opening moves
  const demoEngine = new ChessEngine(START_FEN);
  const demoMoves = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'c2c3', 'g8f6', 'd2d4', 'e5d4', 'c3d4', 'c5b4', 'b1c3', 'f6e4', 'e1g1'];
  let idx = 0;
  const host = document.getElementById('hero-showcase-board');
  if (host) {
    state.homeBoardUI = new ChessBoardUI(host, { engine: demoEngine, interactive: false });
    state.homeShowcaseTimer = setInterval(() => {
      if (state.view !== 'home') {
        cleanupTimers();
        return;
      }
      if (idx >= demoMoves.length) {
        demoEngine.reset();
        idx = 0;
        state.homeBoardUI.setLastMove(null);
      } else {
        const mv = demoEngine.makeUciMove(demoMoves[idx++]);
        state.homeBoardUI.setLastMove(mv);
      }
      state.homeBoardUI.render();
    }, 1150);
  }
}

// ---------------------------------------------------------------------------
// VIEW 2: Shaxmat o'yini (AI / Local / Online)
// ---------------------------------------------------------------------------

function startQuickGame(mode) {
  closeRoomStream();
  state.game.mode = mode;
  state.game.roomCode = null;
  state.game.room = null;
  resetActiveGame(false);
  navigate('play');
}

function resetActiveGame(shouldRender = true) {
  stopGameClock();
  const g = state.game;
  g.engine = new ChessEngine(START_FEN);
  g.over = false;
  g.result = null;
  g.reason = null;
  g.recorded = false;
  g.aiThinking = false;
  g.reviewPly = null;
  g.clockStarted = false;
  g.lastTickTs = 0;
  g.lowTimeAlertW = false;
  g.lowTimeAlertB = false;
  g.evalCp = 0;

  const tc = tcConfig(g.timeControl);
  g.whiteTimeMs = tc.baseMs;
  g.blackTimeMs = tc.baseMs;

  if (g.mode === 'ai') {
    if (g.preferredColor === 'random') {
      g.playerColor = Math.random() < 0.5 ? 'w' : 'b';
    } else {
      g.playerColor = g.preferredColor;
    }
    const lvl = AI_LEVELS.find((l) => l.id === g.aiLevel) || AI_LEVELS[2];
    const myName = state.user ? state.user.username : getGuestName();
    const myElo = state.user ? state.user.elo : 1200;
    const myAvatar = state.user ? state.user.avatar : 'crown';
    if (g.playerColor === 'w') {
      g.whiteName = myName;
      g.whiteElo = myElo;
      g.whiteAvatar = myAvatar;
      g.blackName = `Bogus AI (${lvl.name})`;
      g.blackElo = lvl.elo;
      g.blackAvatar = 'knight';
    } else {
      g.whiteName = `Bogus AI (${lvl.name})`;
      g.whiteElo = lvl.elo;
      g.whiteAvatar = 'knight';
      g.blackName = myName;
      g.blackElo = myElo;
      g.blackAvatar = myAvatar;
    }
  } else if (g.mode === 'local') {
    g.playerColor = 'w';
    g.whiteName = state.user ? state.user.username : '1-o‘yinchi (Oq)';
    g.blackName = '2-o‘yinchi (Qora)';
    g.whiteElo = state.user ? state.user.elo : 1200;
    g.blackElo = 1200;
    g.whiteAvatar = state.user ? state.user.avatar : 'king';
    g.blackAvatar = 'queen';
  }

  if (shouldRender && state.view === 'play') {
    renderPlay(document.getElementById('bc-main'));
  }

  if (g.mode === 'ai' && g.playerColor === 'b') {
    setTimeout(() => triggerAIMoveIfNeeded(), 380);
  }
}

function enterOnlineRoom(room, myColor) {
  stopGameClock();
  closeRoomStream();
  const g = state.game;
  g.mode = 'online';
  g.roomCode = room.code;
  g.room = room;
  g.playerColor = myColor;
  g.timeControl = room.time_control;
  g.rated = room.rated;
  g.reviewPly = null;
  g.recorded = false;
  syncGameFromRoom(room, false);
  navigate('play');

  g.roomStream = api.openRoomStream(
    room.code,
    (msg) => {
      if (!msg || !msg.room) return;
      const prevLen = g.room?.moves?.length || 0;
      const prevStatus = g.room?.status;
      syncGameFromRoom(msg.room, true, msg.type, prevLen, prevStatus);
    },
    () => {
      // EventSource automatically reconnects
    }
  );
}

function syncGameFromRoom(room, updateDom, eventType = 'state', prevLen = 0, prevStatus = 'waiting') {
  const g = state.game;
  g.room = room;
  g.whiteName = room.white ? room.white.name : 'Kutilmoqda...';
  g.whiteElo = room.white ? room.white.elo : 1200;
  g.whiteAvatar = room.white ? room.white.avatar : 'pawn';
  g.blackName = room.black ? room.black.name : 'Kutilmoqda...';
  g.blackElo = room.black ? room.black.elo : 1200;
  g.blackAvatar = room.black ? room.black.avatar : 'pawn';
  g.whiteTimeMs = room.white_time_ms;
  g.blackTimeMs = room.black_time_ms;
  g.clockStarted = room.status === 'playing';
  g.lastTickTs = Date.now();

  // Rebuild engine cleanly from move history to preserve full SAN history
  const eng = new ChessEngine(START_FEN);
  let lastMv = null;
  for (const m of room.moves || []) {
    lastMv = eng.makeMove(m.from, m.to, m.promotion || null);
  }
  g.engine = eng;

  if (room.moves.length > prevLen && lastMv) {
    playMoveSound(lastMv, eng.isInCheck(eng.turn));
  }
  if (prevStatus === 'waiting' && room.status === 'playing') {
    sound.playNotify();
    toast('Raqib qo‘shildi! O‘yin boshlandi.', 'gold');
  }

  if (room.status === 'finished') {
    g.over = true;
    g.result = room.result;
    g.reason = room.reason;
    stopGameClock();
    if (prevStatus !== 'finished' && updateDom) {
      showGameOverModal(room.elo_result);
      refreshSession();
    }
  } else if (room.status === 'playing') {
    g.over = false;
    g.result = null;
    g.reason = null;
    startGameClock();
  }

  if (eventType === 'draw_offer' && room.draw_offer_by && room.draw_offer_by !== g.playerColor) {
    sound.playNotify();
    toast('Raqibingiz durang taklif qildi!', 'gold');
  }
  if (eventType === 'draw_decline' && updateDom) {
    toast('Durang taklifi rad etildi.');
  }

  if (updateDom && state.view === 'play') {
    if (g.boardUI) {
      g.boardUI.setEngine(g.engine);
      g.boardUI.setLastMove(lastMv);
      g.boardUI.setAllowedColor(g.playerColor);
      g.boardUI.setInteractive(room.status === 'playing' && g.engine.turn === g.playerColor);
      g.boardUI.render();
    }
    updatePlaySideWidgets();
  }
}

function playMoveSound(mv, isCheck) {
  if (isCheck) sound.playCheck();
  else if (mv.flags === 'k' || mv.flags === 'q') sound.playCastle();
  else if (mv.promotion) sound.playPromote();
  else if (mv.captured) sound.playCapture();
  else sound.playMove();
}

function startGameClock() {
  stopGameClock();
  const g = state.game;
  if (tcConfig(g.timeControl).baseMs <= 0 || g.over) return;
  g.lastTickTs = Date.now();
  g.timerHandle = setInterval(() => {
    if (g.over || !g.clockStarted) {
      stopGameClock();
      return;
    }
    const now = Date.now();
    const dt = now - g.lastTickTs;
    g.lastTickTs = now;

    if (g.engine.turn === 'w') {
      g.whiteTimeMs = Math.max(0, g.whiteTimeMs - dt);
      if (g.whiteTimeMs <= 10_000 && g.whiteTimeMs > 0 && !g.lowTimeAlertW) {
        g.lowTimeAlertW = true;
        sound.playLowTime();
      }
      if (g.whiteTimeMs <= 0) {
        handleTimeout('w');
      }
    } else {
      g.blackTimeMs = Math.max(0, g.blackTimeMs - dt);
      if (g.blackTimeMs <= 10_000 && g.blackTimeMs > 0 && !g.lowTimeAlertB) {
        g.lowTimeAlertB = true;
        sound.playLowTime();
      }
      if (g.blackTimeMs <= 0) {
        handleTimeout('b');
      }
    }
    updateClockDomOnly();
  }, 200);
}

function updateClockDomOnly() {
  const g = state.game;
  const wEl = document.getElementById('bc-clock-w');
  const bEl = document.getElementById('bc-clock-b');
  const infinite = tcConfig(g.timeControl).baseMs <= 0;
  if (wEl) {
    wEl.textContent = infinite ? '∞' : formatClock(g.whiteTimeMs);
    wEl.classList.toggle('is-active', !g.over && g.engine.turn === 'w' && g.clockStarted);
    wEl.classList.toggle('is-low', !infinite && g.whiteTimeMs <= 10_000 && g.whiteTimeMs > 0);
  }
  if (bEl) {
    bEl.textContent = infinite ? '∞' : formatClock(g.blackTimeMs);
    bEl.classList.toggle('is-active', !g.over && g.engine.turn === 'b' && g.clockStarted);
    bEl.classList.toggle('is-low', !infinite && g.blackTimeMs <= 10_000 && g.blackTimeMs > 0);
  }
}

async function handleTimeout(loserColor) {
  const g = state.game;
  if (g.over) return;
  stopGameClock();
  if (g.mode === 'online' && g.roomCode) {
    try {
      await api.timeoutRoom(g.roomCode, loserColor);
    } catch { /* ignored */ }
    return;
  }
  g.over = true;
  g.result = loserColor === 'w' ? '0-1' : '1-0';
  g.reason = loserColor === 'w' ? 'Oqning vaqti tugadi! Qoralar g‘alaba qozondi' : 'Qoraning vaqti tugadi! Oqlar g‘alaba qozondi';
  updatePlaySideWidgets();
  if (g.boardUI) g.boardUI.setInteractive(false);
  await finalizeLocalGameAndShowModal();
}

async function handleUserMove({ from, to, promotion }) {
  const g = state.game;
  if (g.over || g.aiThinking || g.reviewPly !== null) return;
  if (g.mode === 'online' && (g.room?.status !== 'playing' || g.engine.turn !== g.playerColor)) return;

  const mv = g.engine.makeMove(from, to, promotion);
  if (!mv) return;

  // Apply increment on local/ai clock
  const tc = tcConfig(g.timeControl);
  if (tc.baseMs > 0 && g.mode !== 'online') {
    if (!g.clockStarted) {
      g.clockStarted = true;
      startGameClock();
    } else {
      if (mv.color === 'w') g.whiteTimeMs += tc.incMs;
      else g.blackTimeMs += tc.incMs;
    }
  }

  const st = g.engine.getGameStatus();
  playMoveSound(mv, st.inCheck);

  if (g.mode === 'local' && g.autoFlipLocal && !st.over) {
    g.boardUI?.flip();
  }

  g.boardUI?.setLastMove(mv);
  g.boardUI?.render();
  g.evalCp = quickEvaluate(g.engine.getFen());

  if (g.mode === 'online' && g.roomCode) {
    const gameOverPayload = st.over ? { result: st.result, reason: st.reason } : null;
    try {
      await api.sendMove(g.roomCode, { from, to, promotion, san: mv.san }, g.engine.getFen(), gameOverPayload);
    } catch (err) {
      toast(err.message, 'error');
    }
    updatePlaySideWidgets();
    return;
  }

  if (st.over) {
    g.over = true;
    g.result = st.result;
    g.reason = st.reason;
    stopGameClock();
    g.boardUI?.setInteractive(false);
    updatePlaySideWidgets();
    await finalizeLocalGameAndShowModal();
    return;
  }

  updatePlaySideWidgets();
  if (g.mode === 'ai') {
    triggerAIMoveIfNeeded();
  }
}

async function triggerAIMoveIfNeeded() {
  const g = state.game;
  if (g.mode !== 'ai' || g.over || g.aiThinking) return;
  if (g.engine.turn === g.playerColor) return;

  g.aiThinking = true;
  g.boardUI?.setInteractive(false);
  updatePlaySideWidgets();

  const snapshotFen = g.engine.getFen();
  const minDelay = new Promise((r) => setTimeout(r, 280));
  try {
    const [aiRes] = await Promise.all([computeAIMove(snapshotFen, g.aiLevel), minDelay]);
    if (g.mode !== 'ai' || g.over || g.engine.getFen() !== snapshotFen || !aiRes) {
      g.aiThinking = false;
      updatePlaySideWidgets();
      return;
    }

    const mv = g.engine.makeMove(aiRes.from, aiRes.to, aiRes.promotion || null);
    if (mv) {
      const tc = tcConfig(g.timeControl);
      if (tc.baseMs > 0) {
        if (!g.clockStarted) {
          g.clockStarted = true;
          startGameClock();
        } else {
          if (mv.color === 'w') g.whiteTimeMs += tc.incMs;
          else g.blackTimeMs += tc.incMs;
        }
      }
      const st = g.engine.getGameStatus();
      playMoveSound(mv, st.inCheck);
      g.evalCp = typeof aiRes.score === 'number' ? aiRes.score : quickEvaluate(g.engine.getFen());
      g.boardUI?.setLastMove(mv);
      g.aiThinking = false;

      if (st.over) {
        g.over = true;
        g.result = st.result;
        g.reason = st.reason;
        stopGameClock();
        g.boardUI?.setInteractive(false);
        g.boardUI?.render();
        updatePlaySideWidgets();
        await finalizeLocalGameAndShowModal();
        return;
      }
    }
  } catch (err) {
    toast('Kompyuter yurishida xatolik: ' + err.message, 'error');
  } finally {
    g.aiThinking = false;
    g.boardUI?.setInteractive(!g.over && g.reviewPly === null);
    g.boardUI?.render();
    updatePlaySideWidgets();
  }
}

async function finalizeLocalGameAndShowModal() {
  const g = state.game;
  if (g.recorded) return;
  g.recorded = true;

  let eloRes = null;
  if (state.serverOnline && g.mode === 'ai') {
    const lvl = AI_LEVELS.find((l) => l.id === g.aiLevel) || AI_LEVELS[2];
    try {
      eloRes = await api.recordGame({
        mode: 'ai',
        time_control: g.timeControl,
        player_color: g.playerColor,
        result: g.result,
        reason: g.reason,
        moves: g.engine.getSanList(),
        final_fen: g.engine.getFen(),
        rated: Boolean(state.user && g.rated),
        opponent_name: `Bogus AI (${lvl.name})`,
        opponent_elo: lvl.elo,
      });
      await refreshSession();
    } catch { /* offline fallback */ }
  }
  showGameOverModal(eloRes);
}

function showGameOverModal(eloRes = null) {
  const g = state.game;
  const userWon =
    (g.result === '1-0' && g.playerColor === 'w') ||
    (g.result === '0-1' && g.playerColor === 'b');
  const isDraw = g.result === '1/2-1/2';

  if (g.mode === 'local') {
    sound.playVictory();
    launchConfetti();
  } else if (userWon) {
    sound.playVictory();
    launchConfetti();
  } else if (isDraw) {
    sound.playDraw();
  } else {
    sound.playDefeat();
  }

  let deltaHtml = '';
  if (eloRes && state.user) {
    const delta = g.playerColor === 'w' ? eloRes.white_elo_delta : eloRes.black_elo_delta;
    if (delta !== undefined && delta !== 0) {
      const sign = delta > 0 ? '+' : '';
      deltaHtml = `
        <div style="margin:12px auto 0;display:inline-flex;align-items:center;gap:8px;padding:7px 14px;border-radius:999px;background:rgba(212,175,55,0.14);border:1px solid var(--border-gold);">
          <span style="color:var(--text-secondary);font-size:0.84rem;">ELO o‘zgarishi:</span>
          <strong style="color:${delta > 0 ? 'var(--success)' : 'var(--danger)'};font-size:1.05rem;">${sign}${delta}</strong>
        </div>
      `;
    }
  }

  const headline = isDraw
    ? 'Durang!'
    : g.mode === 'local'
      ? (g.result === '1-0' ? 'Oqlar g‘alaba qozondi!' : 'Qoralar g‘alaba qozondi!')
      : userWon
        ? 'Tabriklaymiz, g‘alaba!'
        : 'Mag‘lubiyat';

  openModal(`
    <div style="text-align:center;padding:8px 0;">
      <div style="font-size:3rem;margin-bottom:8px;">${isDraw ? '🤝' : userWon || g.mode === 'local' ? '🏆' : '♟️'}</div>
      <h2 style="margin:0 0 6px;font-family:var(--font-display);font-size:1.65rem;color:${isDraw ? 'var(--gold-soft)' : userWon || g.mode === 'local' ? 'var(--gold)' : '#FFFFFF'};">${headline}</h2>
      <p style="margin:0;color:var(--text-secondary);">${escapeHtml(g.reason || '')}</p>
      <div style="margin:14px 0 6px;font-family:var(--font-display);font-size:1.35rem;font-weight:800;letter-spacing:0.12em;color:var(--white);">${escapeHtml(g.result || '')}</div>
      ${deltaHtml}
      <div style="display:flex;gap:10px;justify-content:center;margin-top:22px;flex-wrap:wrap;">
        ${g.mode !== 'online' ? `<button class="btn btn-gold" id="mo-rematch">↻ Qayta o‘ynash</button>` : `<button class="btn btn-gold" id="mo-new-online">🌐 Yangi raqib</button>`}
        <button class="btn btn-secondary" id="mo-close">Taxtani ko‘rish</button>
      </div>
    </div>
  `, (root, close) => {
    const r = root.querySelector('#mo-rematch');
    if (r) r.onclick = () => { close(); resetActiveGame(true); };
    const no = root.querySelector('#mo-new-online');
    if (no) no.onclick = () => { close(); navigate('online'); };
    root.querySelector('#mo-close').onclick = () => close();
  });
}

function renderPlay(main) {
  const g = state.game;
  const orientation = g.mode === 'online' ? g.playerColor : (g.mode === 'ai' ? g.playerColor : 'w');
  const topColor = orientation === 'w' ? 'b' : 'w';
  const botColor = orientation;

  const playerBarHtml = (color) => {
    const isW = color === 'w';
    const name = isW ? g.whiteName : g.blackName;
    const elo = isW ? g.whiteElo : g.blackElo;
    const avatar = isW ? g.whiteAvatar : g.blackAvatar;
    const timeMs = tcConfig(g.timeControl).baseMs <= 0 ? null : (isW ? g.whiteTimeMs : g.blackTimeMs);
    return `
      <div class="bc-player-bar" id="bc-pbar-${color}">
        <div class="bc-player-info">
          <div class="bc-player-avatar">${renderAvatar(avatar)}</div>
          <div class="bc-player-meta">
            <div class="bc-player-name-row">
              <span class="bc-player-name">${escapeHtml(name)}</span>
              <span class="bc-player-elo">${elo}</span>
            </div>
            <div class="bc-captured-row" id="bc-cap-${color}"></div>
          </div>
        </div>
        <div class="bc-clock" id="bc-clock-${color}">${timeMs === null ? '∞' : formatClock(timeMs)}</div>
      </div>
    `;
  };

  main.innerHTML = `
    <div class="bc-view">
      <div class="bc-game-layout">
        <!-- Left Config Panel -->
        <aside class="bc-side-panel">
          <div class="bc-card">
            <h3 class="bc-panel-title">O‘yin rejimi</h3>
            <div class="bc-chip-group" style="margin-bottom:14px;">
              <button class="bc-chip ${g.mode === 'ai' ? 'active' : ''}" data-pmode="ai">🤖 Kompyuter</button>
              <button class="bc-chip ${g.mode === 'local' ? 'active' : ''}" data-pmode="local">👥 2 kishilik</button>
              <button class="bc-chip ${g.mode === 'online' ? 'active' : ''}" data-pmode="online">🌐 Onlayn</button>
            </div>

            ${g.mode === 'online' && g.roomCode ? `
              <div style="margin-bottom:12px;">
                <div class="bc-label" style="margin-bottom:4px;">Xona kodi (do‘stingizga yuboring):</div>
                <div class="bc-room-code-box" style="font-size:1.45rem;padding:10px;">${escapeHtml(g.roomCode)}</div>
                <button class="btn btn-secondary btn-sm" style="width:100%;" id="bc-copy-room-link">📋 Taklif havolasini nusxalash</button>
              </div>
              <div style="font-size:0.82rem;color:var(--text-secondary);">
                Sizning rangingiz: <strong style="color:var(--gold-soft);">${g.playerColor === 'w' ? 'Oq' : 'Qora'}</strong>
              </div>
            ` : `
              ${g.mode === 'ai' ? `
                <div class="bc-label" style="margin-bottom:8px;">Sun‘iy intellekt darajasi</div>
                <div class="bc-level-list" style="margin-bottom:14px;">
                  ${AI_LEVELS.map((l) => `
                    <button class="bc-level-item ${g.aiLevel === l.id ? 'active' : ''}" data-ai-level="${l.id}">
                      <div>
                        <div class="bc-level-name">${l.name}</div>
                        <div class="bc-level-desc">${l.desc}</div>
                      </div>
                      <span class="bc-level-elo">${l.elo}</span>
                    </button>
                  `).join('')}
                </div>

                <div class="bc-label" style="margin-bottom:7px;">Sizning rangingiz</div>
                <div class="bc-chip-group" style="margin-bottom:14px;">
                  <button class="bc-chip ${g.preferredColor === 'w' ? 'active' : ''}" data-pcolor="w">♔ Oq</button>
                  <button class="bc-chip ${g.preferredColor === 'random' ? 'active' : ''}" data-pcolor="random">🎲 Tasodifiy</button>
                  <button class="bc-chip ${g.preferredColor === 'b' ? 'active' : ''}" data-pcolor="b">♚ Qora</button>
                </div>
              ` : `
                <label style="display:flex;align-items:center;gap:8px;font-size:0.86rem;color:var(--text-secondary);margin-bottom:14px;cursor:pointer;">
                  <input type="checkbox" id="bc-auto-flip" ${g.autoFlipLocal ? 'checked' : ''} />
                  Har yurishdan keyin taxtani aylantirish
                </label>
              `}

              <div class="bc-label" style="margin-bottom:7px;">Vaqt nazorati</div>
              <div class="bc-chip-group" style="margin-bottom:14px;">
                ${TIME_CONTROLS.map((t) => `
                  <button class="bc-chip ${g.timeControl === t.id ? 'active' : ''}" data-tc="${t.id}" title="${t.sub}">${t.label}</button>
                `).join('')}
              </div>

              <button class="btn btn-gold" style="width:100%;" id="bc-new-game-btn">↻ Yangi o‘yin boshlash</button>
            `}
          </div>
        </aside>

        <!-- Center Board Column -->
        <section class="bc-game-board-col">
          ${playerBarHtml(topColor)}
          <div class="bc-board-eval-row">
            <div class="bc-eval-bar" title="Pozitsiya bahosi"><div class="bc-eval-fill" id="bc-eval-fill"></div></div>
            <div id="bc-main-board" style="flex:1;"></div>
          </div>
          ${playerBarHtml(botColor)}
        </section>

        <!-- Right Status, History & Controls Panel -->
        <aside class="bc-side-panel">
          <div class="bc-card">
            <div id="bc-status-banner" class="bc-status-banner">O‘yin tayyor</div>
            <div id="bc-draw-offer-box" style="margin-top:10px;"></div>

            <div class="bc-controls-grid" style="margin-top:12px;">
              ${g.mode !== 'online' ? `<button class="btn btn-secondary btn-sm" id="bc-undo-btn">↩ Orqaga</button>` : `<button class="btn btn-secondary btn-sm" id="bc-draw-btn">🤝 Durang</button>`}
              <button class="btn btn-secondary btn-sm" id="bc-flip-btn">⇅ Aylantirish</button>
              ${g.mode !== 'online' ? `<button class="btn btn-secondary btn-sm" id="bc-restart-btn">↻ Qayta</button>` : `<button class="btn btn-secondary btn-sm" id="bc-leave-room-btn">← Chiqish</button>`}
              <button class="btn btn-danger btn-sm" id="bc-resign-btn">⚑ Taslim</button>
            </div>
          </div>

          <div class="bc-card">
            <h3 class="bc-panel-title">
              <span>Yurishlar tarixi</span>
              <button class="btn btn-secondary btn-sm" id="bc-pgn-copy" style="padding:4px 9px;font-size:0.74rem;">Nusxa</button>
            </h3>
            <div class="bc-moves-box" id="bc-moves-box"></div>
          </div>

          ${g.mode === 'online' && g.roomCode ? `
            <div class="bc-card">
              <h3 class="bc-panel-title">Xona chati</h3>
              <div class="bc-chat-list" id="bc-chat-list"></div>
              <form class="bc-chat-form" id="bc-chat-form">
                <input class="bc-input" id="bc-chat-input" placeholder="Xabar yozing..." maxlength="180" style="padding:8px 10px;font-size:0.84rem;" />
                <button class="btn btn-primary btn-sm" type="submit">Yuborish</button>
              </form>
            </div>
          ` : ''}
        </aside>
      </div>
    </div>
  `;

  // Initialize interactive board
  const boardEl = document.getElementById('bc-main-board');
  g.boardUI = new ChessBoardUI(boardEl, {
    engine: g.engine,
    orientation,
    allowedColor: g.mode === 'ai' || g.mode === 'online' ? g.playerColor : null,
    interactive: !g.over && (g.mode !== 'online' || (g.room?.status === 'playing' && g.engine.turn === g.playerColor)),
    onSelect: () => sound.playSelect(),
    onMove: (mv) => handleUserMove(mv),
  });
  g.boardUI.setLastMove(g.engine.getLastMove());
  g.boardUI.render();

  // Wire left config controls
  main.querySelectorAll('[data-pmode]').forEach((btn) => {
    btn.onclick = () => {
      const target = btn.dataset.pmode;
      if (target === 'online') {
        navigate('online');
      } else {
        closeRoomStream();
        g.mode = target;
        resetActiveGame(true);
      }
    };
  });

  main.querySelectorAll('[data-ai-level]').forEach((btn) => {
    btn.onclick = () => {
      g.aiLevel = btn.dataset.aiLevel;
      resetActiveGame(true);
    };
  });

  main.querySelectorAll('[data-pcolor]').forEach((btn) => {
    btn.onclick = () => {
      g.preferredColor = btn.dataset.pcolor;
      resetActiveGame(true);
    };
  });

  main.querySelectorAll('[data-tc]').forEach((btn) => {
    btn.onclick = () => {
      g.timeControl = btn.dataset.tc;
      resetActiveGame(true);
    };
  });

  const autoFlip = document.getElementById('bc-auto-flip');
  if (autoFlip) autoFlip.onchange = () => { g.autoFlipLocal = autoFlip.checked; };

  const newGameBtn = document.getElementById('bc-new-game-btn');
  if (newGameBtn) newGameBtn.onclick = () => resetActiveGame(true);

  const copyLinkBtn = document.getElementById('bc-copy-room-link');
  if (copyLinkBtn) {
    copyLinkBtn.onclick = () => {
      const url = `${window.location.origin}${window.location.pathname}?xona=${g.roomCode}`;
      navigator.clipboard?.writeText(url).then(
        () => toast('Havola nusxalandi! Do‘stingizga yuboring.', 'gold'),
        () => toast(`Xona kodi: ${g.roomCode}`, 'gold')
      );
    };
  }

  // Controls
  const undoBtn = document.getElementById('bc-undo-btn');
  if (undoBtn) {
    undoBtn.onclick = () => {
      if (g.aiThinking || g.engine.history.length === 0) return;
      g.reviewPly = null;
      g.over = false;
      g.result = null;
      g.reason = null;
      g.recorded = false;
      if (g.mode === 'ai') {
        g.engine.undo();
        if (g.engine.turn !== g.playerColor && g.engine.history.length > 0) g.engine.undo();
      } else {
        g.engine.undo();
      }
      g.boardUI.setEngine(g.engine);
      g.boardUI.setLastMove(g.engine.getLastMove());
      g.boardUI.setInteractive(true);
      g.boardUI.render();
      sound.playMove();
      updatePlaySideWidgets();
    };
  }

  document.getElementById('bc-flip-btn').onclick = () => g.boardUI?.flip();

  const restartBtn = document.getElementById('bc-restart-btn');
  if (restartBtn) restartBtn.onclick = () => resetActiveGame(true);

  const leaveBtn = document.getElementById('bc-leave-room-btn');
  if (leaveBtn) leaveBtn.onclick = () => { closeRoomStream(); navigate('online'); };

  const drawBtn = document.getElementById('bc-draw-btn');
  if (drawBtn) {
    drawBtn.onclick = async () => {
      if (!g.roomCode || g.over) return;
      try {
        await api.drawRoom(g.roomCode, 'offer');
        toast('Durang taklifi yuborildi.');
      } catch (err) { toast(err.message, 'error'); }
    };
  }

  document.getElementById('bc-resign-btn').onclick = async () => {
    if (g.over) return;
    if (g.mode === 'online' && g.roomCode) {
      if (g.room?.status !== 'playing') return;
      try { await api.resignRoom(g.roomCode); } catch (err) { toast(err.message, 'error'); }
      return;
    }
    g.over = true;
    const loser = g.mode === 'ai' ? g.playerColor : g.engine.turn;
    g.result = loser === 'w' ? '0-1' : '1-0';
    g.reason = loser === 'w' ? 'Oq taslim bo‘ldi' : 'Qora taslim bo‘ldi';
    stopGameClock();
    g.boardUI?.setInteractive(false);
    updatePlaySideWidgets();
    await finalizeLocalGameAndShowModal();
  };

  document.getElementById('bc-pgn-copy').onclick = () => {
    const sans = g.engine.getSanList();
    let txt = '';
    for (let i = 0; i < sans.length; i += 2) {
      txt += `${i / 2 + 1}. ${sans[i]}${sans[i + 1] ? ' ' + sans[i + 1] : ''} `;
    }
    navigator.clipboard?.writeText(txt.trim()).then(() => toast('Yurishlar tarixi nusxalandi!', 'success'));
  };

  const chatForm = document.getElementById('bc-chat-form');
  if (chatForm) {
    chatForm.onsubmit = async (e) => {
      e.preventDefault();
      const inp = document.getElementById('bc-chat-input');
      const txt = inp.value.trim();
      if (!txt || !g.roomCode) return;
      inp.value = '';
      try { await api.chatRoom(g.roomCode, txt); } catch { /* ignore */ }
    };
  }

  updatePlaySideWidgets();
}

function updatePlaySideWidgets() {
  const g = state.game;
  const banner = document.getElementById('bc-status-banner');
  const st = g.engine.getGameStatus();

  if (banner) {
    banner.className = 'bc-status-banner';
    if (g.mode === 'online' && g.room?.status === 'waiting') {
      banner.innerHTML = `<span class="bc-spinner"></span> Raqib ulanishi kutilmoqda...`;
    } else if (g.over) {
      banner.classList.add('is-over');
      banner.textContent = `🏁 ${g.reason || 'O‘yin yakunlandi'}`;
    } else if (g.aiThinking) {
      banner.innerHTML = `<span class="bc-spinner"></span> Bogus AI yurish o‘ylamoqda...`;
    } else if (st.inCheck) {
      banner.classList.add('is-check');
      banner.textContent = `⚠️ Shox! ${g.engine.turn === 'w' ? 'Oqlar' : 'Qoralar'} navbati`;
    } else if (g.reviewPly !== null) {
      banner.textContent = `👁 Ko‘rib chiqish: ${g.reviewPly}-yarim yurish`;
    } else {
      banner.textContent = g.engine.turn === 'w' ? '♔ Oqlar yurishi' : '♚ Qoralar yurishi';
    }
  }

  // Active player bars
  document.getElementById('bc-pbar-w')?.classList.toggle('is-active', !g.over && g.engine.turn === 'w');
  document.getElementById('bc-pbar-b')?.classList.toggle('is-active', !g.over && g.engine.turn === 'b');
  updateClockDomOnly();

  // Captured pieces & material
  const mat = g.engine.getCapturedAndMaterial();
  const capW = document.getElementById('bc-cap-w');
  const capB = document.getElementById('bc-cap-b');
  if (capW) {
    capW.innerHTML =
      mat.capturedByWhite.map((p) => `<span class="bc-cap-icon">${renderPieceSvg(p)}</span>`).join('') +
      (mat.whiteAdvantage > 0 ? `<strong style="color:var(--gold);margin-left:4px;">+${mat.whiteAdvantage}</strong>` : '');
  }
  if (capB) {
    capB.innerHTML =
      mat.capturedByBlack.map((p) => `<span class="bc-cap-icon">${renderPieceSvg(p)}</span>`).join('') +
      (mat.blackAdvantage > 0 ? `<strong style="color:var(--gold);margin-left:4px;">+${mat.blackAdvantage}</strong>` : '');
  }

  // Evaluation bar
  const evalFill = document.getElementById('bc-eval-fill');
  if (evalFill) {
    const clamped = Math.max(-900, Math.min(900, g.evalCp || 0));
    const pct = 50 + (clamped / 900) * 44;
    evalFill.style.height = `${pct}%`;
  }

  // Draw offer banner (online)
  const drawBox = document.getElementById('bc-draw-offer-box');
  if (drawBox) {
    if (g.mode === 'online' && g.room?.draw_offer_by && g.room.draw_offer_by !== g.playerColor && !g.over) {
      drawBox.innerHTML = `
        <div style="padding:10px;border-radius:10px;background:rgba(212,175,55,0.14);border:1px solid var(--border-gold);font-size:0.84rem;">
          <div style="margin-bottom:8px;font-weight:700;color:var(--gold-soft);">Raqib durang taklif qildi!</div>
          <div style="display:flex;gap:6px;">
            <button class="btn btn-gold btn-sm" id="draw-accept-btn" style="flex:1;">Qabul qilish</button>
            <button class="btn btn-secondary btn-sm" id="draw-decline-btn" style="flex:1;">Rad etish</button>
          </div>
        </div>
      `;
      document.getElementById('draw-accept-btn').onclick = () => api.drawRoom(g.roomCode, 'accept');
      document.getElementById('draw-decline-btn').onclick = () => api.drawRoom(g.roomCode, 'decline');
    } else {
      drawBox.innerHTML = '';
    }
  }

  // Move history table (clickable to inspect any ply!)
  const movesBox = document.getElementById('bc-moves-box');
  if (movesBox) {
    const hist = g.engine.history;
    if (hist.length === 0) {
      movesBox.innerHTML = `<div style="color:var(--text-muted);font-size:0.84rem;text-align:center;padding:18px 0;">Hali yurish qilinmagan</div>`;
    } else {
      const currentPly = g.reviewPly !== null ? g.reviewPly : hist.length;
      let rows = '';
      for (let i = 0; i < hist.length; i += 2) {
        const num = i / 2 + 1;
        const wMove = hist[i];
        const bMove = hist[i + 1];
        rows += `
          <tr>
            <td class="num">${num}.</td>
            <td class="bc-move-cell ${currentPly === i + 1 ? 'is-current' : ''}" data-ply="${i + 1}">${escapeHtml(wMove.san)}</td>
            <td class="bc-move-cell ${bMove && currentPly === i + 2 ? 'is-current' : ''}" data-ply="${bMove ? i + 2 : ''}">${bMove ? escapeHtml(bMove.san) : ''}</td>
          </tr>
        `;
      }
      movesBox.innerHTML = `<table class="bc-moves-table"><tbody>${rows}</tbody></table>`;
      if (g.reviewPly === null) movesBox.scrollTop = movesBox.scrollHeight;
      movesBox.querySelectorAll('[data-ply]').forEach((cell) => {
        const ply = parseInt(cell.dataset.ply, 10);
        if (!ply) return;
        cell.onclick = () => {
          if (ply >= hist.length) {
            g.reviewPly = null;
            g.boardUI.isReviewMode = false;
            g.boardUI.setEngine(g.engine);
            g.boardUI.setLastMove(g.engine.getLastMove());
          } else {
            g.reviewPly = ply;
            const temp = new ChessEngine(hist[ply - 1].fenAfter);
            g.boardUI.isReviewMode = true;
            g.boardUI.setEngine(temp);
            g.boardUI.setLastMove(hist[ply - 1]);
          }
          g.boardUI.render();
          updatePlaySideWidgets();
        };
      });
    }
  }

  // Online chat list
  const chatList = document.getElementById('bc-chat-list');
  if (chatList && g.room?.chat) {
    chatList.innerHTML = g.room.chat.length
      ? g.room.chat.map((c) => `<div class="bc-chat-msg"><strong>${escapeHtml(c.sender)}:</strong>${escapeHtml(c.text)}</div>`).join('')
      : `<div style="color:var(--text-muted);font-size:0.8rem;">Hozircha xabarlar yo‘q.</div>`;
    chatList.scrollTop = chatList.scrollHeight;
  }
}

// ---------------------------------------------------------------------------
// VIEW 3: Onlayn o'yin & Do'st bilan xona yaratish
// ---------------------------------------------------------------------------

async function renderOnline(main) {
  try {
    const lb = await api.lobby();
    state.lobbyRooms = lb.rooms || [];
  } catch {
    state.lobbyRooms = [];
  }

  main.innerHTML = `
    <div class="bc-view">
      <div class="bc-section-head">
        <div>
          <h1 class="bc-section-title">Onlayn o‘yin va <span>Do‘st bilan</span></h1>
          <p class="bc-section-sub">Real vaqtda internet orqali raqib toping yoki maxsus xona kodi yarating</p>
        </div>
        ${!state.user ? `
          <div style="display:flex;gap:8px;align-items:center;">
            <input class="bc-input" id="bc-guest-name-input" value="${escapeHtml(getGuestName())}" style="width:170px;padding:8px 11px;" placeholder="Ismingiz" />
            <button class="btn btn-secondary btn-sm" id="bc-guest-save-btn">Saqlash</button>
          </div>
        ` : ''}
      </div>

      <div class="bc-two-col">
        <!-- Quick Matchmaking -->
        <div class="bc-card bc-card-gold">
          <h2 style="margin:0 0 6px;font-family:var(--font-display);font-size:1.3rem;">🌐 Tezkor onlayn o‘yin</h2>
          <p style="margin:0 0 16px;color:var(--text-secondary);font-size:0.9rem;">
            Vaqt nazoratini tanlang — tizim sizni boshqa faol o‘yinchi bilan bir zumda bog‘laydi.
          </p>
          <div class="bc-chip-group" style="margin-bottom:18px;">
            ${['1+0', '3+0', '3+2', '5+0', '10+0'].map((tc) => `
              <button class="bc-chip ${state.queueTc === tc ? 'active' : ''}" data-qtc="${tc}">${tc}</button>
            `).join('')}
          </div>
          ${state.inQueue ? `
            <div style="padding:14px;border-radius:12px;background:rgba(139,53,255,0.16);border:1px solid var(--purple-bright);margin-bottom:14px;display:flex;align-items:center;gap:10px;">
              <span class="bc-spinner"></span>
              <span>Raqib qidirilmoqda (${state.queueTc})...</span>
            </div>
            <div style="display:flex;gap:10px;">
              <button class="btn btn-danger" id="bc-cancel-queue-btn" style="flex:1;">Qidiruvni bekor qilish</button>
              <button class="btn btn-secondary" id="bc-queue-ai-fallback" style="flex:1;">🤖 AI bilan o‘ynash</button>
            </div>
          ` : `
            <button class="btn btn-gold btn-lg" id="bc-find-match-btn" style="width:100%;">⚔ Raqib topish</button>
          `}
        </div>

        <!-- Friend Room Create & Join -->
        <div class="bc-card">
          <h2 style="margin:0 0 6px;font-family:var(--font-display);font-size:1.3rem;">🔗 Do‘st bilan o‘ynash</h2>
          <p style="margin:0 0 16px;color:var(--text-secondary);font-size:0.9rem;">
            Maxsus xona kodi yarating va do‘stingizga yuboring yoki mavjud kod bilan kiring.
          </p>

          <form id="bc-join-code-form" style="display:flex;gap:8px;margin-bottom:18px;">
            <input class="bc-input" id="bc-room-code-inp" placeholder="Xona kodi (masalan: BGX48K)" maxlength="8" style="text-transform:uppercase;letter-spacing:0.1em;font-weight:700;" required />
            <button class="btn btn-primary" type="submit">Kirish</button>
          </form>

          <div style="border-top:1px solid rgba(255,255,255,0.08);padding-top:16px;">
            <div class="bc-label" style="margin-bottom:8px;">Yangi xona sozlamalari</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px;">
              <select class="bc-select" id="bc-create-tc">
                ${TIME_CONTROLS.map((t) => `<option value="${t.id}" ${t.id === '10+0' ? 'selected' : ''}>${t.label} (${t.sub})</option>`).join('')}
              </select>
              <select class="bc-select" id="bc-create-color">
                <option value="random">Tasodifiy rang</option>
                <option value="w">Oq dona</option>
                <option value="b">Qora dona</option>
              </select>
            </div>
            <button class="btn btn-gold" id="bc-create-room-btn" style="width:100%;">+ Xona yaratish</button>
          </div>
        </div>
      </div>

      <!-- Open Lobby Rooms -->
      <div class="bc-card" style="margin-top:20px;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
          <h3 style="margin:0;font-family:var(--font-display);font-size:1.1rem;">Ochiq xonalar</h3>
          <button class="btn btn-secondary btn-sm" id="bc-refresh-lobby">↻ Yangilash</button>
        </div>
        ${state.lobbyRooms.length === 0 ? `
          <div style="color:var(--text-muted);text-align:center;padding:22px 0;font-size:0.9rem;">
            Hozircha kutayotgan ochiq xonalar yo‘q. Birinchi bo‘lib xona yarating!
          </div>
        ` : `
          <div class="bc-table-wrap">
            <table class="bc-table">
              <thead><tr><th>Kod</th><th>Mezbon</th><th>ELO</th><th>Vaqt</th><th></th></tr></thead>
              <tbody>
                ${state.lobbyRooms.map((r) => `
                  <tr>
                    <td><strong style="color:var(--gold-soft);letter-spacing:0.1em;">${escapeHtml(r.code)}</strong></td>
                    <td>${escapeHtml(r.host)}</td>
                    <td>${r.elo}</td>
                    <td>${escapeHtml(r.time_control)}</td>
                    <td style="text-align:right;"><button class="btn btn-primary btn-sm" data-join-code="${escapeHtml(r.code)}">Qo‘shilish</button></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>
    </div>
  `;

  const saveGuest = document.getElementById('bc-guest-save-btn');
  if (saveGuest) {
    saveGuest.onclick = () => {
      setGuestName(document.getElementById('bc-guest-name-input').value);
      toast('Mehmon ismi saqlandi!', 'success');
    };
  }

  main.querySelectorAll('[data-qtc]').forEach((btn) => {
    btn.onclick = () => { state.queueTc = btn.dataset.qtc; renderOnline(main); };
  });

  const findBtn = document.getElementById('bc-find-match-btn');
  if (findBtn) {
    findBtn.onclick = async () => {
      try {
        const res = await api.joinQueue(state.queueTc);
        if (res.matched) {
          state.inQueue = false;
          sound.playNotify();
          enterOnlineRoom(res.room, res.color);
          return;
        }
        state.inQueue = true;
        renderOnline(main);
        startQueuePolling();
      } catch (err) {
        toast(err.message || 'Serverga ulanib bo‘lmadi', 'error');
      }
    };
  }

  const cancelBtn = document.getElementById('bc-cancel-queue-btn');
  if (cancelBtn) {
    cancelBtn.onclick = async () => {
      stopQueuePolling();
      state.inQueue = false;
      try { await api.leaveQueue(); } catch { /* ignore */ }
      renderOnline(main);
    };
  }

  const aiFb = document.getElementById('bc-queue-ai-fallback');
  if (aiFb) {
    aiFb.onclick = async () => {
      stopQueuePolling();
      state.inQueue = false;
      try { await api.leaveQueue(); } catch { /* ignore */ }
      startQuickGame('ai');
    };
  }

  document.getElementById('bc-create-room-btn').onclick = async () => {
    try {
      const tc = document.getElementById('bc-create-tc').value;
      const color = document.getElementById('bc-create-color').value;
      const res = await api.createRoom({ time_control: tc, color, rated: true });
      toast(`Xona yaratildi: ${res.room.code}`, 'gold');
      enterOnlineRoom(res.room, res.color);
    } catch (err) {
      toast(err.message || 'Xona yaratishda xatolik', 'error');
    }
  };

  document.getElementById('bc-join-code-form').onsubmit = async (e) => {
    e.preventDefault();
    const code = document.getElementById('bc-room-code-inp').value.trim().toUpperCase();
    if (!code) return;
    try {
      const res = await api.joinRoom(code);
      enterOnlineRoom(res.room, res.color);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  main.querySelectorAll('[data-join-code]').forEach((btn) => {
    btn.onclick = async () => {
      try {
        const res = await api.joinRoom(btn.dataset.joinCode);
        enterOnlineRoom(res.room, res.color);
      } catch (err) {
        toast(err.message, 'error');
      }
    };
  });

  document.getElementById('bc-refresh-lobby').onclick = () => renderOnline(main);
}

function startQueuePolling() {
  stopQueuePolling();
  state.queueTimer = setInterval(async () => {
    if (!state.inQueue) { stopQueuePolling(); return; }
    try {
      const res = await api.queueStatus();
      if (res.matched && res.room) {
        stopQueuePolling();
        state.inQueue = false;
        sound.playNotify();
        toast('Raqib topildi! O‘yin boshlanmoqda...', 'gold');
        enterOnlineRoom(res.room, res.color);
      }
    } catch { /* ignore */ }
  }, 1500);
}

function stopQueuePolling() {
  if (state.queueTimer) {
    clearInterval(state.queueTimer);
    state.queueTimer = null;
  }
}

// ---------------------------------------------------------------------------
// VIEW 4: Shaxmat mashqlari (Puzzles)
// ---------------------------------------------------------------------------

function loadPuzzleAt(index) {
  state.puzzleIndex = (index + PUZZLES.length) % PUZZLES.length;
  const pz = PUZZLES[state.puzzleIndex];
  state.puzzleEngine = new ChessEngine(pz.fen);
  state.puzzleStep = 0;
  state.puzzleHintShown = false;
  state.puzzleDone = false;
  state.puzzleMessage = pz.desc;
}

function renderPuzzles(main) {
  if (!state.puzzleEngine) loadPuzzleAt(0);
  const pz = PUZZLES[state.puzzleIndex];
  const sideToMove = state.puzzleEngine.turn;

  main.innerHTML = `
    <div class="bc-view">
      <div class="bc-section-head">
        <div>
          <h1 class="bc-section-title">Shaxmat <span>mashqlari</span></h1>
          <p class="bc-section-sub">Taktik masalalarni yeching — yechilgan: <strong style="color:var(--gold);">${state.puzzleSolvedIds.size} / ${PUZZLES.length}</strong></p>
        </div>
      </div>

      <div class="bc-puzzle-layout">
        <aside class="bc-card">
          <h3 class="bc-panel-title">Masalalar ro‘yxati</h3>
          <div class="bc-puzzle-list">
            ${PUZZLES.map((p, i) => `
              <button class="bc-puzzle-item ${i === state.puzzleIndex ? 'active' : ''} ${state.puzzleSolvedIds.has(p.id) ? 'solved' : ''}" data-pz-idx="${i}">
                <div>
                  <div style="font-weight:700;font-size:0.86rem;">${state.puzzleSolvedIds.has(p.id) ? '✅ ' : ''}${i + 1}. ${escapeHtml(p.title)}</div>
                  <div style="font-size:0.74rem;color:var(--text-muted);">${escapeHtml(p.theme)}</div>
                </div>
                <span style="font-size:0.76rem;font-weight:800;color:var(--gold);">${p.rating}</span>
              </button>
            `).join('')}
          </div>
        </aside>

        <section>
          <div id="bc-puzzle-board"></div>
        </section>

        <aside class="bc-side-panel">
          <div class="bc-card bc-card-gold">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
              <span class="bc-badge bc-badge-upcoming">${escapeHtml(pz.theme)}</span>
              <strong style="color:var(--gold);">${pz.rating} ELO</strong>
            </div>
            <h2 style="margin:0 0 8px;font-family:var(--font-display);font-size:1.25rem;">${escapeHtml(pz.title)}</h2>
            <div id="bc-pz-status" class="bc-status-banner ${state.puzzleDone ? 'is-over' : ''}" style="margin-bottom:14px;">
              ${escapeHtml(state.puzzleMessage)}
            </div>
            ${state.puzzleHintShown ? `
              <div style="padding:10px 12px;border-radius:10px;background:rgba(212,175,55,0.12);border:1px solid var(--border-gold);font-size:0.84rem;color:var(--gold-soft);margin-bottom:14px;">
                💡 ${escapeHtml(pz.hint)}
              </div>
            ` : ''}
            <div class="bc-controls-grid">
              <button class="btn btn-secondary btn-sm" id="pz-hint-btn">💡 Maslahat</button>
              <button class="btn btn-secondary btn-sm" id="pz-retry-btn">↻ Qaytadan</button>
              <button class="btn btn-primary btn-sm" id="pz-solution-btn">👁 Yechim</button>
              <button class="btn btn-gold btn-sm" id="pz-next-btn">Keyingi →</button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  `;

  state.puzzleBoardUI = new ChessBoardUI(document.getElementById('bc-puzzle-board'), {
    engine: state.puzzleEngine,
    orientation: pz.fen.split(' ')[1] === 'b' ? 'b' : 'w',
    allowedColor: pz.fen.split(' ')[1] === 'b' ? 'b' : 'w',
    interactive: !state.puzzleDone,
    onSelect: () => sound.playSelect(),
    onMove: ({ from, to, promotion }) => {
      if (state.puzzleDone) return;
      const expectedUci = pz.solution[state.puzzleStep];
      const playedUci = `${from}${to}${promotion || ''}`;
      if (playedUci === expectedUci || `${from}${to}` === expectedUci) {
        const mv = state.puzzleEngine.makeMove(from, to, promotion);
        state.puzzleBoardUI.setLastMove(mv);
        playMoveSound(mv, state.puzzleEngine.isInCheck(state.puzzleEngine.turn));
        state.puzzleStep++;

        if (state.puzzleStep >= pz.solution.length) {
          finishPuzzle(pz, main);
          return;
        }

        // Play opponent auto-reply move
        state.puzzleMessage = 'To‘g‘ri! Davom eting...';
        state.puzzleBoardUI.render();
        setTimeout(() => {
          const reply = pz.solution[state.puzzleStep];
          const rmv = state.puzzleEngine.makeUciMove(reply);
          state.puzzleStep++;
          if (rmv) {
            state.puzzleBoardUI.setLastMove(rmv);
            playMoveSound(rmv, state.puzzleEngine.isInCheck(state.puzzleEngine.turn));
          }
          state.puzzleBoardUI.render();
          const st = document.getElementById('bc-pz-status');
          if (st) st.textContent = 'Endi hal qiluvchi yurishni toping!';
        }, 420);
      } else {
        sound.playDefeat();
        state.puzzleMessage = 'Bu yurish eng yaxshisi emas. Qaytadan urinib ko‘ring!';
        state.puzzleBoardUI.render();
        const st = document.getElementById('bc-pz-status');
        if (st) {
          st.className = 'bc-status-banner is-check';
          st.textContent = state.puzzleMessage;
        }
      }
    },
  });

  main.querySelectorAll('[data-pz-idx]').forEach((btn) => {
    btn.onclick = () => {
      loadPuzzleAt(parseInt(btn.dataset.pzIdx, 10));
      renderPuzzles(main);
    };
  });

  document.getElementById('pz-hint-btn').onclick = () => {
    state.puzzleHintShown = true;
    renderPuzzles(main);
  };
  document.getElementById('pz-retry-btn').onclick = () => {
    loadPuzzleAt(state.puzzleIndex);
    renderPuzzles(main);
  };
  document.getElementById('pz-solution-btn').onclick = () => {
    loadPuzzleAt(state.puzzleIndex);
    const mv = state.puzzleEngine.makeUciMove(pz.solution[0]);
    state.puzzleMessage = `Tavsiya etilgan yurish: ${mv ? mv.san : pz.solution[0]}`;
    renderPuzzles(main);
    if (mv) {
      state.puzzleBoardUI.setLastMove(mv);
      state.puzzleBoardUI.render();
    }
  };
  document.getElementById('pz-next-btn').onclick = () => {
    loadPuzzleAt(state.puzzleIndex + 1);
    renderPuzzles(main);
  };
}

async function finishPuzzle(pz, main) {
  state.puzzleDone = true;
  state.puzzleMessage = '🎉 Ajoyib! Masala muvaffaqiyatli yechildi!';
  state.puzzleSolvedIds.add(pz.id);
  localStorage.setItem('bc_solved_puzzles', JSON.stringify([...state.puzzleSolvedIds]));
  sound.playVictory();
  launchConfetti();
  if (state.user) {
    try {
      const r = await api.solvePuzzle(pz.id);
      if (r.puzzles_solved !== undefined) state.user.puzzles_solved = r.puzzles_solved;
    } catch { /* ignore */ }
  }
  toast('Masala yechildi! +10 tajriba', 'gold');
  renderPuzzles(main);
}

// ---------------------------------------------------------------------------
// VIEW 5: Turnirlar (Tournaments)
// ---------------------------------------------------------------------------

async function renderTournaments(main) {
  try {
    const res = await api.tournaments();
    state.tournaments = res.tournaments || [];
  } catch {
    state.tournaments = [];
  }

  const statusBadge = (s) => {
    if (s === 'active') return `<span class="bc-badge bc-badge-active">● Faol</span>`;
    if (s === 'upcoming') return `<span class="bc-badge bc-badge-upcoming">◷ Yangi</span>`;
    return `<span class="bc-badge bc-badge-finished">🏆 Yakunlangan</span>`;
  };

  main.innerHTML = `
    <div class="bc-view">
      <div class="bc-section-head">
        <div>
          <h1 class="bc-section-title">Bogus Chess <span>turnirlari</span></h1>
          <p class="bc-section-sub">Yangi turnirlar, ishtirokchilar jadvali, g‘oliblar va natijalar</p>
        </div>
        <button class="btn btn-gold" id="bc-new-tourn-btn">+ Turnir yaratish</button>
      </div>

      <div class="bc-tournaments-grid">
        ${state.tournaments.map((t) => {
          const joined = state.user && t.participants.some((p) => p.player_name === state.user.username);
          return `
            <article class="bc-card bc-t-card ${t.status === 'active' ? 'bc-card-gold' : ''}">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
                ${statusBadge(t.status)}
                <span style="font-size:0.8rem;color:var(--gold-soft);font-weight:700;">⏱ ${escapeHtml(t.time_control)}</span>
              </div>
              <h2 style="margin:0;font-family:var(--font-display);font-size:1.28rem;">${escapeHtml(t.title)}</h2>
              <p style="margin:0;color:var(--text-secondary);font-size:0.88rem;">${escapeHtml(t.description)}</p>
              <div style="display:flex;flex-wrap:wrap;gap:12px;font-size:0.82rem;color:var(--text-muted);">
                <span>📅 ${escapeHtml(t.start_time)}</span>
                <span>👥 ${t.participants.length} / ${t.max_players}</span>
                <span>🎁 ${escapeHtml(t.prize)}</span>
              </div>
              ${t.winner_name ? `
                <div style="padding:8px 12px;border-radius:10px;background:rgba(212,175,55,0.14);border:1px solid var(--border-gold);font-size:0.84rem;">
                  👑 G‘olib: <strong style="color:var(--gold-soft);">${escapeHtml(t.winner_name)}</strong>
                </div>
              ` : ''}

              <div class="bc-table-wrap" style="margin-top:4px;">
                <table class="bc-table" style="font-size:0.82rem;">
                  <thead><tr><th>#</th><th>Ishtirokchi</th><th>ELO</th><th>Ochko</th></tr></thead>
                  <tbody>
                    ${t.participants.slice(0, 5).map((p, i) => `
                      <tr>
                        <td>${i + 1}</td>
                        <td><strong>${escapeHtml(p.player_name)}</strong></td>
                        <td>${p.elo}</td>
                        <td style="color:var(--gold);font-weight:700;">${p.points}</td>
                      </tr>
                    `).join('') || `<tr><td colspan="4" style="color:var(--text-muted);text-align:center;">Hali ishtirokchilar yo‘q</td></tr>`}
                  </tbody>
                </table>
              </div>

              <div style="display:flex;gap:8px;margin-top:auto;padding-top:6px;">
                <button class="btn btn-secondary btn-sm" style="flex:1;" data-t-details="${t.id}">Jadvalni ko‘rish</button>
                ${t.status !== 'finished' ? (
                  joined
                    ? `<button class="btn btn-danger btn-sm" data-t-leave="${t.id}">Chiqish</button>`
                    : `<button class="btn btn-gold btn-sm" data-t-join="${t.id}">Qo‘shilish</button>`
                ) : ''}
              </div>
            </article>
          `;
        }).join('')}
      </div>
    </div>
  `;

  document.getElementById('bc-new-tourn-btn').onclick = () => {
    if (!state.user) {
      toast('Turnir yaratish uchun avval tizimga kiring.', 'gold');
      openAuthModal('login');
      return;
    }
    openModal(`
      <h2 style="margin:0 0 14px;font-family:var(--font-display);">Yangi turnir yaratish</h2>
      <form id="bc-create-t-form">
        <div class="bc-field"><label class="bc-label">Turnir nomi</label><input class="bc-input" name="title" required minlength="4" maxlength="60" placeholder="Bahor Kubogi 2027" /></div>
        <div class="bc-field"><label class="bc-label">Tavsif</label><textarea class="bc-textarea" name="description" rows="2" placeholder="Turnir haqida qisqacha..."></textarea></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <div class="bc-field">
            <label class="bc-label">Vaqt nazorati</label>
            <select class="bc-select" name="time_control">
              <option value="3+2">3+2 (Blits)</option>
              <option value="5+0">5+0 (Blits)</option>
              <option value="10+0" selected>10+0 (Rapid)</option>
              <option value="15+10">15+10 (Klassik)</option>
            </select>
          </div>
          <div class="bc-field"><label class="bc-label">Max ishtirokchi</label><input class="bc-input" type="number" name="max_players" value="16" min="4" max="64" /></div>
        </div>
        <div class="bc-field"><label class="bc-label">Sovrin</label><input class="bc-input" name="prize" value="Bogus Gold Kubogi" /></div>
        <div class="bc-field"><label class="bc-label">Boshlanish vaqti</label><input class="bc-input" name="start_time" value="2027-01-05 19:00" /></div>
        <button class="btn btn-gold" style="width:100%;" type="submit">Turnirni yaratish</button>
      </form>
    `, (root, close) => {
      root.querySelector('#bc-create-t-form').onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await api.createTournament(Object.fromEntries(fd.entries()));
          sound.playNotify();
          close();
          toast('Turnir muvaffaqiyatli yaratildi!', 'success');
          renderTournaments(main);
        } catch (err) { toast(err.message, 'error'); }
      };
    });
  };

  main.querySelectorAll('[data-t-join]').forEach((btn) => {
    btn.onclick = async () => {
      if (!state.user) { openAuthModal('login'); return; }
      try {
        await api.joinTournament(parseInt(btn.dataset.tJoin, 10));
        sound.playNotify();
        toast('Turnirga muvaffaqiyatli qo‘shildingiz!', 'success');
        renderTournaments(main);
      } catch (err) { toast(err.message, 'error'); }
    };
  });

  main.querySelectorAll('[data-t-leave]').forEach((btn) => {
    btn.onclick = async () => {
      try {
        await api.leaveTournament(parseInt(btn.dataset.tLeave, 10));
        toast('Turnirdan chiqdingiz.');
        renderTournaments(main);
      } catch (err) { toast(err.message, 'error'); }
    };
  });

  main.querySelectorAll('[data-t-details]').forEach((btn) => {
    btn.onclick = () => {
      const tid = parseInt(btn.dataset.tDetails, 10);
      const t = state.tournaments.find((x) => x.id === tid);
      if (!t) return;
      openModal(`
        <h2 style="margin:0 0 6px;font-family:var(--font-display);">${escapeHtml(t.title)}</h2>
        <p style="margin:0 0 14px;color:var(--text-secondary);font-size:0.86rem;">${escapeHtml(t.description)}</p>
        <div class="bc-table-wrap">
          <table class="bc-table">
            <thead><tr><th>#</th><th>O‘yinchi</th><th>ELO</th><th>G‘/D/M</th><th>Ochko</th></tr></thead>
            <tbody>
              ${t.participants.map((p, i) => `
                <tr>
                  <td><span class="bc-rank-badge ${i === 0 ? 'r1' : i === 1 ? 'r2' : i === 2 ? 'r3' : ''}">${i + 1}</span></td>
                  <td><strong>${escapeHtml(p.player_name)}</strong></td>
                  <td>${p.elo}</td>
                  <td>${p.wins}/${p.draws}/${p.losses}</td>
                  <td style="color:var(--gold);font-weight:800;">${p.points}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `);
    };
  });
}

// ---------------------------------------------------------------------------
// VIEW 6: Reytinglar (Leaderboard)
// ---------------------------------------------------------------------------

async function renderLeaderboard(main) {
  try {
    const res = await api.leaderboard(state.leaderboardQuery);
    state.leaderboard = res.players || [];
  } catch {
    state.leaderboard = [];
  }

  const top3 = state.leaderboard.slice(0, 3);
  main.innerHTML = `
    <div class="bc-view">
      <div class="bc-section-head">
        <div>
          <h1 class="bc-section-title">ELO <span>reytinglari</span></h1>
          <p class="bc-section-sub">Bogus Chess platformasining eng kuchli shaxmatchilari</p>
        </div>
        <form id="bc-lb-search-form" style="display:flex;gap:8px;">
          <input class="bc-input" id="bc-lb-search-inp" value="${escapeHtml(state.leaderboardQuery)}" placeholder="O‘yinchini qidirish..." style="width:220px;" />
          <button class="btn btn-primary btn-sm" type="submit">Qidirish</button>
        </form>
      </div>

      ${!state.leaderboardQuery && top3.length === 3 ? `
        <div class="bc-podium">
          ${[top3[1], top3[0], top3[2]].map((p, idx) => {
            const rank = idx === 1 ? 1 : idx === 0 ? 2 : 3;
            return `
              <div class="bc-podium-card ${rank === 1 ? 'first' : ''}">
                <div style="font-size:1.8rem;margin-bottom:6px;">${rank === 1 ? '👑' : rank === 2 ? '🥈' : '🥉'}</div>
                <div style="font-size:2rem;margin-bottom:6px;">${renderAvatar(p.avatar)}</div>
                <div style="font-family:var(--font-display);font-weight:800;font-size:1.1rem;">${escapeHtml(p.username)}</div>
                <div style="font-size:1.3rem;font-weight:800;color:var(--gold);margin:4px 0;">${p.elo} ELO</div>
                <div style="font-size:0.78rem;color:var(--text-muted);">${p.wins} g‘alaba • ${p.games_played} o‘yin</div>
              </div>
            `;
          }).join('')}
        </div>
      ` : ''}

      <div class="bc-card">
        <div class="bc-table-wrap">
          <table class="bc-table">
            <thead>
              <tr>
                <th>O‘rin</th>
                <th>Shaxmatchi</th>
                <th>ELO</th>
                <th>Eng yuqori</th>
                <th>O‘yinlar</th>
                <th>G‘ / D / M</th>
                <th>G‘alaba %</th>
              </tr>
            </thead>
            <tbody>
              ${state.leaderboard.map((p) => {
                const isMe = state.user && state.user.id === p.id;
                const wr = p.games_played > 0 ? Math.round((p.wins / p.games_played) * 100) : 0;
                return `
                  <tr class="${isMe ? 'is-me' : ''}">
                    <td><span class="bc-rank-badge ${p.rank <= 3 ? 'r' + p.rank : ''}">${p.rank}</span></td>
                    <td>
                      <div style="display:flex;align-items:center;gap:10px;">
                        <span style="width:30px;height:30px;border-radius:8px;background:var(--purple-deep);display:inline-flex;align-items:center;justify-content:center;overflow:hidden;">${renderAvatar(p.avatar)}</span>
                        <strong>${escapeHtml(p.username)} ${isMe ? '<span style="color:var(--gold);font-size:0.74rem;">(Siz)</span>' : ''}</strong>
                      </div>
                    </td>
                    <td><strong style="color:var(--gold-soft);">${p.elo}</strong></td>
                    <td>${p.peak_elo}</td>
                    <td>${p.games_played}</td>
                    <td><span style="color:var(--success);">${p.wins}</span> / ${p.draws} / <span style="color:var(--danger);">${p.losses}</span></td>
                    <td>${wr}%</td>
                  </tr>
                `;
              }).join('') || `<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:24px;">O‘yinchi topilmadi</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  document.getElementById('bc-lb-search-form').onsubmit = (e) => {
    e.preventDefault();
    state.leaderboardQuery = document.getElementById('bc-lb-search-inp').value.trim();
    renderLeaderboard(main);
  };
}

// ---------------------------------------------------------------------------
// VIEW 7: Profil (User Profile & Match History)
// ---------------------------------------------------------------------------

function buildEloSparkline(history) {
  const pts = Array.isArray(history) && history.length >= 2 ? history : [1200, 1200];
  const min = Math.min(...pts) - 20;
  const max = Math.max(...pts) + 20;
  const span = Math.max(40, max - min);
  const w = 520, h = 110, pad = 12;
  const coords = pts.map((v, i) => {
    const x = pad + (i / (pts.length - 1)) * (w - pad * 2);
    const y = h - pad - ((v - min) / span) * (h - pad * 2);
    return [x, y];
  });
  const line = coords.map((c) => c.join(',')).join(' ');
  const area = `${pad},${h - pad} ${line} ${w - pad},${h - pad}`;
  return `
    <svg viewBox="0 0 ${w} ${h}" style="width:100%;height:110px;display:block;">
      <defs>
        <linearGradient id="eloFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#8B35FF" stop-opacity="0.45"/>
          <stop offset="100%" stop-color="#8B35FF" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <polygon points="${area}" fill="url(#eloFill)" />
      <polyline points="${line}" fill="none" stroke="#D4AF37" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
      ${coords.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.5" fill="#F5DF89" />`).join('')}
    </svg>
  `;
}

async function renderProfile(main) {
  if (!state.user) {
    main.innerHTML = `
      <div class="bc-view">
        <div class="bc-card bc-card-gold" style="max-width:520px;margin:40px auto;text-align:center;padding:38px 28px;">
          <img src="./assets/logo.jpg" alt="Bogus Chess" class="bc-profile-logo" />
          <h1 style="margin:0 0 8px;font-family:var(--font-display);font-size:1.75rem;">Shaxsiy profilingiz</h1>
          <p style="margin:0 0 24px;color:var(--text-secondary);">
            ELO reytingingiz, g‘alaba va mag‘lubiyatlaringiz, o‘yinlar tarixi va turnir natijalaringizni saqlash uchun tizimga kiring yoki yangi hisob yarating.
          </p>
          <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap;">
            <button class="btn btn-gold btn-lg" id="prof-login-btn">Kirish</button>
            <button class="btn btn-primary btn-lg" id="prof-reg-btn">Ro‘yxatdan o‘tish</button>
          </div>
        </div>
      </div>
    `;
    document.getElementById('prof-login-btn').onclick = () => openAuthModal('login');
    document.getElementById('prof-reg-btn').onclick = () => openAuthModal('register');
    return;
  }

  try {
    const h = await api.history();
    state.history = h.games || [];
  } catch {
    state.history = [];
  }

  const u = state.user;
  const wr = u.games_played > 0 ? Math.round((u.wins / u.games_played) * 100) : 0;

  main.innerHTML = `
    <div class="bc-view">
      <div class="bc-card bc-card-gold">
        <div class="bc-profile-hero">
          <div class="bc-profile-main">
            <div class="bc-profile-avatar-lg">${renderAvatar(u.avatar)}</div>
            <div>
              <h1 style="margin:0 0 4px;font-family:var(--font-display);font-size:1.75rem;">${escapeHtml(u.username)}</h1>
              <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
                <span class="bc-badge bc-badge-finished">★ ${u.elo} ELO</span>
                ${u.rank ? `<span class="bc-badge bc-badge-upcoming">Reytingda #${u.rank}</span>` : ''}
                <span style="font-size:0.8rem;color:var(--text-muted);">Qo‘shilgan: ${escapeHtml((u.created_at || '').slice(0, 10))}</span>
              </div>
            </div>
          </div>
          <div style="display:flex;gap:10px;">
            <button class="btn btn-secondary btn-sm" id="prof-edit-btn">✎ Tahrirlash</button>
            <button class="btn btn-danger btn-sm" id="prof-logout-btn">Chiqish</button>
          </div>
        </div>

        <div class="bc-stats-grid">
          <div class="bc-stat-card"><div class="val gold">${u.elo}</div><div class="lbl">Joriy reyting (ELO)</div></div>
          <div class="bc-stat-card"><div class="val gold">${u.peak_elo}</div><div class="lbl">Eng yuqori reyting</div></div>
          <div class="bc-stat-card"><div class="val">${u.games_played}</div><div class="lbl">O‘ynalgan o‘yinlar</div></div>
          <div class="bc-stat-card"><div class="val green">${u.wins}</div><div class="lbl">G‘alabalar</div></div>
          <div class="bc-stat-card"><div class="val red">${u.losses}</div><div class="lbl">Mag‘lubiyatlar</div></div>
          <div class="bc-stat-card"><div class="val">${u.draws}</div><div class="lbl">Duranglar</div></div>
          <div class="bc-stat-card"><div class="val">${wr}%</div><div class="lbl">G‘alaba foizi</div></div>
          <div class="bc-stat-card"><div class="val">${state.puzzleSolvedIds.size}</div><div class="lbl">Yechilgan mashqlar</div></div>
        </div>
      </div>

      <div class="bc-card" style="margin-top:20px;">
        <h3 class="bc-panel-title">ELO reyting o‘sish dinamikasi</h3>
        ${buildEloSparkline(u.elo_history)}
      </div>

      <div class="bc-card" style="margin-top:20px;">
        <h3 class="bc-panel-title">O‘yinlar tarixi</h3>
        ${state.history.length === 0 ? `
          <div style="text-align:center;color:var(--text-muted);padding:24px 0;">Hali saqlangan o‘yinlar yo‘q. Birinchi partiyangizni o‘ynang!</div>
        ` : `
          <div class="bc-table-wrap">
            <table class="bc-table">
              <thead><tr><th>Rejim</th><th>Oq</th><th>Qora</th><th>Natija</th><th>Sabab</th><th>Yurish</th><th>Sana</th></tr></thead>
              <tbody>
                ${state.history.map((gm) => `
                  <tr>
                    <td>${escapeHtml(modeLabelUz(gm.mode))} <span style="color:var(--text-muted);font-size:0.76rem;">(${escapeHtml(gm.time_control)})</span></td>
                    <td><strong>${escapeHtml(gm.white_name)}</strong></td>
                    <td><strong>${escapeHtml(gm.black_name)}</strong></td>
                    <td><strong style="color:var(--gold-soft);">${escapeHtml(gm.result)}</strong></td>
                    <td style="font-size:0.84rem;color:var(--text-secondary);">${escapeHtml(gm.reason)}</td>
                    <td>${gm.move_count}</td>
                    <td style="font-size:0.8rem;color:var(--text-muted);">${escapeHtml((gm.created_at || '').slice(0, 16))}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>
    </div>
  `;

  document.getElementById('prof-logout-btn').onclick = async () => {
    try { await api.logout(); } catch { /* ignore */ }
    setToken('');
    state.user = null;
    renderHeaderUser();
    toast('Tizimdan chiqdingiz.');
    renderProfile(main);
  };

  document.getElementById('prof-edit-btn').onclick = () => {
    let chosenAvatar = u.avatar;
    openModal(`
      <h2 style="margin:0 0 14px;font-family:var(--font-display);">Profilni tahrirlash</h2>
      <form id="bc-prof-edit-form">
        <div class="bc-field">
          <label class="bc-label">Foydalanuvchi nomi</label>
          <input class="bc-input" name="username" value="${escapeHtml(u.username)}" required minlength="3" maxlength="22" />
        </div>
        <div class="bc-field">
          <label class="bc-label">Profil nishoni tanlang</label>
          <div class="bc-avatar-picker" id="bc-av-picker">
            ${Object.entries(AVATAR_PRESETS).map(([k, sym]) => `
              <button type="button" class="bc-avatar-opt ${chosenAvatar === k ? 'active' : ''}" data-av="${k}">${sym}</button>
            `).join('')}
          </div>
        </div>
        <div class="bc-field">
          <label class="bc-label">Yoki shaxsiy rasm yuklang (PNG/JPG)</label>
          <input class="bc-input" type="file" id="bc-av-upload" accept="image/png,image/jpeg,image/webp" />
        </div>
        <button class="btn btn-gold" style="width:100%;" type="submit">Saqlash</button>
      </form>
    `, (root, close) => {
      root.querySelectorAll('[data-av]').forEach((b) => {
        b.onclick = () => {
          chosenAvatar = b.dataset.av;
          root.querySelectorAll('[data-av]').forEach((x) => x.classList.toggle('active', x === b));
        };
      });
      root.querySelector('#bc-av-upload').onchange = (ev) => {
        const file = ev.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          // Resize neatly to 128x128 square canvas so DB stays light
          const img = new Image();
          img.onload = () => {
            const c = document.createElement('canvas');
            c.width = 128; c.height = 128;
            const ctx = c.getContext('2d');
            const s = Math.min(img.width, img.height);
            ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 128, 128);
            chosenAvatar = c.toDataURL('image/webp', 0.86);
            toast('Rasm yuklandi — saqlashni bosing!', 'gold');
          };
          img.src = reader.result;
        };
        reader.readAsDataURL(file);
      };
      root.querySelector('#bc-prof-edit-form').onsubmit = async (e) => {
        e.preventDefault();
        const name = new FormData(e.target).get('username');
        try {
          const res = await api.updateProfile({ username: name, avatar: chosenAvatar });
          state.user = res.user;
          renderHeaderUser();
          close();
          toast('Profil yangilandi!', 'success');
          renderProfile(main);
        } catch (err) { toast(err.message, 'error'); }
      };
    });
  };
}

// ---------------------------------------------------------------------------
// Bootstrap Application
// ---------------------------------------------------------------------------

async function boot() {
  updateSoundBtn();
  document.getElementById('bc-brand-home').onclick = () => navigate('home');
  document.getElementById('bc-sound-toggle').onclick = () => {
    sound.toggle();
    updateSoundBtn();
  };
  document.getElementById('bc-mobile-menu').onclick = () => {
    document.getElementById('bc-nav').classList.toggle('open');
  };
  document.querySelectorAll('.bc-nav-btn').forEach((btn) => {
    btn.onclick = () => navigate(btn.dataset.view);
  });

  await Promise.all([refreshSession(), refreshHealth()]);
  resetActiveGame(false);

  // Deep-link: ?xona=CODE joins friend room automatically
  const params = new URLSearchParams(window.location.search);
  const joinCode = params.get('xona');
  if (joinCode) {
    try {
      const res = await api.joinRoom(joinCode);
      window.history.replaceState({}, '', window.location.pathname);
      enterOnlineRoom(res.room, res.color);
      return;
    } catch (err) {
      toast(err.message || 'Xonaga ulanib bo‘lmadi', 'error');
    }
  }

  renderCurrentView();
}

boot();
