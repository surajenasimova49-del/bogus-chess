/**
 * Bogus Chess — Dual-Mode API Client
 * 1) Full-Stack Mode (localhost / Render / Railway Python server.py):
 *    Uses real backend API + SQLite + SSE real-time multiplayer rooms.
 * 2) Static Hosting Mode (GitHub Pages / offline browser):
 *    Transparently falls back to a complete localStorage-backed engine so
 *    accounts, profiles, ELO rating, history, puzzles, leaderboard, and
 *    tournaments all work seamlessly with zero server required!
 */

const TOKEN_KEY = 'bc_auth_token';
const CLIENT_ID_KEY = 'bc_client_id';
const GUEST_NAME_KEY = 'bc_guest_name';
const LOCAL_DB_KEY = 'bc_local_store_v1';

// Optional remote backend URL via ?server=https://your-server.onrender.com
const urlParams = new URLSearchParams(window.location.search);
const API_BASE = (urlParams.get('server') || localStorage.getItem('bc_api_base') || '').replace(/\/$/, '');
if (urlParams.get('server')) {
  localStorage.setItem('bc_api_base', API_BASE);
}

let backendMode = null; // null = unknown, 'server' | 'static'

export function isStaticMode() {
  return backendMode === 'static';
}

export function getClientId() {
  let id = localStorage.getItem(CLIENT_ID_KEY);
  if (!id) {
    id = 'bc-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    localStorage.setItem(CLIENT_ID_KEY, id);
  }
  return id;
}

export function getGuestName() {
  let name = localStorage.getItem(GUEST_NAME_KEY);
  if (!name) {
    name = 'Mehmon_' + Math.floor(100 + Math.random() * 899);
    localStorage.setItem(GUEST_NAME_KEY, name);
  }
  return name;
}

export function setGuestName(name) {
  localStorage.setItem(GUEST_NAME_KEY, (name || '').trim().slice(0, 22) || 'Mehmon');
}

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

// ---------------------------------------------------------------------------
// LocalStorage Fallback Database (used on GitHub Pages)
// ---------------------------------------------------------------------------

const DEMO_USERS = [
  { id: 101, username: 'Nodirbek_GM', avatar: 'crown', elo: 2540, peak_elo: 2595, games_played: 184, wins: 128, losses: 22, draws: 34, puzzles_solved: 96, elo_history: [2310, 2365, 2410, 2450, 2498, 2520, 2540] },
  { id: 102, username: 'Shahboz_Pro', avatar: 'knight', elo: 2385, peak_elo: 2420, games_played: 142, wins: 95, losses: 25, draws: 22, puzzles_solved: 74, elo_history: [2150, 2210, 2260, 2305, 2350, 2370, 2385] },
  { id: 103, username: 'Madina_Queen', avatar: 'queen', elo: 2210, peak_elo: 2245, games_played: 118, wins: 76, losses: 24, draws: 18, puzzles_solved: 63, elo_history: [1980, 2040, 2095, 2130, 2175, 2200, 2210] },
  { id: 104, username: 'Azizbek_King', avatar: 'king', elo: 2065, peak_elo: 2110, games_played: 105, wins: 64, losses: 26, draws: 15, puzzles_solved: 51, elo_history: [1890, 1930, 1975, 2010, 2045, 2055, 2065] },
  { id: 105, username: 'Dilshod_Tactic', avatar: 'rook', elo: 1920, peak_elo: 1955, games_played: 89, wins: 52, losses: 23, draws: 14, puzzles_solved: 48, elo_history: [1740, 1795, 1830, 1870, 1895, 1910, 1920] },
  { id: 106, username: 'Gulnora_Bishop', avatar: 'bishop', elo: 1785, peak_elo: 1820, games_played: 74, wins: 43, losses: 21, draws: 10, puzzles_solved: 42, elo_history: [1620, 1665, 1705, 1740, 1765, 1775, 1785] },
  { id: 107, username: 'Jasur_Blitz', avatar: 'knight', elo: 1640, peak_elo: 1690, games_played: 62, wins: 34, losses: 19, draws: 9, puzzles_solved: 31, elo_history: [1490, 1525, 1560, 1595, 1620, 1630, 1640] },
  { id: 108, username: 'Sevara_Star', avatar: 'queen', elo: 1515, peak_elo: 1540, games_played: 48, wins: 26, losses: 15, draws: 7, puzzles_solved: 25, elo_history: [1380, 1410, 1445, 1470, 1495, 1505, 1515] },
  { id: 109, username: 'Temur_Chess', avatar: 'rook', elo: 1390, peak_elo: 1425, games_played: 36, wins: 19, losses: 12, draws: 5, puzzles_solved: 18, elo_history: [1260, 1295, 1320, 1345, 1370, 1380, 1390] },
  { id: 110, username: 'Umidjon_New', avatar: 'pawn', elo: 1265, peak_elo: 1290, games_played: 21, wins: 11, losses: 7, draws: 3, puzzles_solved: 12, elo_history: [1200, 1218, 1230, 1245, 1252, 1260, 1265] },
];

const DEMO_TOURNAMENTS = [
  {
    id: 1,
    title: 'Bogus Chess Oltin Kubogi',
    description: 'Haftalik rapid turniri. Shveysariya tizimida 7 tur, eng kuchli o‘yinchilar o‘rtasida bosh sovrin uchun kurash.',
    time_control: '10+0',
    status: 'active',
    max_players: 32,
    prize: '500 000 so‘m + Oltin nishon',
    start_time: '2026-12-26 18:00',
    winner_name: null,
    created_by: 'Bogus Chess',
    participants: [
      { player_name: 'Nodirbek_GM', elo: 2540, points: 5.5, wins: 5, draws: 1, losses: 0, buchholz: 21.5 },
      { player_name: 'Shahboz_Pro', elo: 2385, points: 5.0, wins: 4, draws: 2, losses: 0, buchholz: 20.0 },
      { player_name: 'Madina_Queen', elo: 2210, points: 4.5, wins: 4, draws: 1, losses: 1, buchholz: 18.5 },
      { player_name: 'Azizbek_King', elo: 2065, points: 4.0, wins: 3, draws: 2, losses: 1, buchholz: 17.0 },
    ],
  },
  {
    id: 2,
    title: 'Tungi Blits Chempionati',
    description: 'Tezkor fikrlash va aniq taktika muxlislari uchun 3+2 blits turniri.',
    time_control: '3+2',
    status: 'upcoming',
    max_players: 24,
    prize: 'Bogus Violet Kubogi',
    start_time: '2026-12-28 21:00',
    winner_name: null,
    created_by: 'Bogus Chess',
    participants: [
      { player_name: 'Shahboz_Pro', elo: 2385, points: 0, wins: 0, draws: 0, losses: 0, buchholz: 0 },
      { player_name: 'Jasur_Blitz', elo: 1640, points: 0, wins: 0, draws: 0, losses: 0, buchholz: 0 },
    ],
  },
  {
    id: 3,
    title: 'Yangi Boshlovchilar Ligasi',
    description: '1500 ELO gacha bo‘lgan shaxmatchilar uchun adolatli musobaqa.',
    time_control: '10+5',
    status: 'upcoming',
    max_players: 16,
    prize: 'Premium Profil Nishoni',
    start_time: '2026-12-30 17:00',
    winner_name: null,
    created_by: 'Bogus Chess',
    participants: [
      { player_name: 'Temur_Chess', elo: 1390, points: 0, wins: 0, draws: 0, losses: 0, buchholz: 0 },
    ],
  },
  {
    id: 4,
    title: 'Qishki Grossmeyster Open',
    description: 'Yakunlangan nufuzli turnir. Barcha natijalar saqlangan.',
    time_control: '5+0',
    status: 'finished',
    max_players: 16,
    prize: 'Bogus Crown Kubogi',
    start_time: '2026-12-20 19:00',
    winner_name: 'Nodirbek_GM',
    created_by: 'Bogus Chess',
    participants: [
      { player_name: 'Nodirbek_GM', elo: 2540, points: 6.5, wins: 6, draws: 1, losses: 0, buchholz: 27.0 },
      { player_name: 'Shahboz_Pro', elo: 2385, points: 5.5, wins: 5, draws: 1, losses: 1, buchholz: 25.5 },
      { player_name: 'Madina_Queen', elo: 2210, points: 5.0, wins: 4, draws: 2, losses: 1, buchholz: 23.0 },
    ],
  },
];

function loadLocalDb() {
  try {
    const raw = localStorage.getItem(LOCAL_DB_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  const fresh = {
    users: [],
    games: [],
    tournaments: JSON.parse(JSON.stringify(DEMO_TOURNAMENTS)),
    nextUserId: 1001,
    nextGameId: 1,
    nextTournamentId: 10,
  };
  localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(fresh));
  return fresh;
}

function saveLocalDb(db) {
  localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(db));
}

function localNow() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function localCurrentUser(db) {
  const tok = getToken();
  if (!tok) return null;
  return db.users.find((u) => u.token === tok) || null;
}

function computeEloDelta(ra, rb, score, games) {
  const k = games < 30 ? 32 : ra >= 2200 ? 16 : 24;
  const exp = 1 / (1 + 10 ** ((rb - ra) / 400));
  return Math.round(k * (score - exp));
}

function publicUser(u, db) {
  const all = [...DEMO_USERS, ...db.users].sort((a, b) => b.elo - a.elo);
  const rank = Math.max(1, all.findIndex((x) => x.id === u.id) + 1);
  return {
    id: u.id,
    username: u.username,
    email: u.email || null,
    avatar: u.avatar || 'crown',
    elo: u.elo,
    peak_elo: u.peak_elo,
    games_played: u.games_played,
    wins: u.wins,
    losses: u.losses,
    draws: u.draws,
    puzzles_solved: u.puzzles_solved || 0,
    elo_history: u.elo_history || [1200],
    solved_puzzles: u.solved_puzzles || [],
    created_at: u.created_at,
    rank,
  };
}

// ---------------------------------------------------------------------------
// Unified Request Helper (auto-detects server vs static mode)
// ---------------------------------------------------------------------------

async function detectMode() {
  if (backendMode !== null) return backendMode;
  // On github.io without explicit ?server=, immediately use static mode (zero 404 console noise!)
  if (!API_BASE && window.location.hostname.endsWith('.github.io')) {
    backendMode = 'static';
    return backendMode;
  }
  try {
    const res = await fetch(`${API_BASE}/api/health`, { credentials: 'same-origin' });
    const ct = res.headers.get('content-type') || '';
    if (res.ok && ct.includes('application/json')) {
      backendMode = 'server';
      return backendMode;
    }
  } catch { /* fallback */ }
  backendMode = 'static';
  return backendMode;
}

async function request(path, options = {}) {
  await detectMode();
  if (backendMode === 'static') {
    throw Object.assign(new Error('STATIC_MODE'), { isStatic: true });
  }
  const headers = { ...(options.headers || {}) };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const token = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'same-origin',
  });
  let data = {};
  try { data = await res.json(); } catch { data = {}; }
  if (!res.ok) {
    const err = new Error(data.error || `Server xatosi (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

function staticError(msg) {
  return Promise.reject(new Error(msg));
}

export const api = {
  async health() {
    try {
      return await request('/api/health');
    } catch (e) {
      if (!e.isStatic) throw e;
      const db = loadLocalDb();
      return { ok: true, static: true, users: DEMO_USERS.length + db.users.length, games: db.games.length, live: { active_games: 0, waiting_rooms: 0, queued: 0 } };
    }
  },

  async me() {
    try {
      return await request('/api/auth/me');
    } catch (e) {
      if (!e.isStatic) throw e;
      const db = loadLocalDb();
      const u = localCurrentUser(db);
      return u ? { authenticated: true, user: publicUser(u, db) } : { authenticated: false, user: null };
    }
  },

  async register(payload) {
    try {
      return await request('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) });
    } catch (e) {
      if (!e.isStatic) throw e;
      const db = loadLocalDb();
      const uname = (payload.username || '').trim();
      if (uname.length < 3) return staticError('Foydalanuvchi nomi kamida 3 ta belgi bo‘lsin');
      if (db.users.some((x) => x.username.toLowerCase() === uname.toLowerCase())) {
        return staticError('Bu foydalanuvchi nomi band');
      }
      const token = 'local-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      const newUser = {
        id: db.nextUserId++,
        username: uname,
        email: payload.email || null,
        password: payload.password, // demo localStorage only (no backend)
        token,
        avatar: 'crown',
        elo: 1200,
        peak_elo: 1200,
        games_played: 0,
        wins: 0,
        losses: 0,
        draws: 0,
        puzzles_solved: 0,
        solved_puzzles: [],
        elo_history: [1200],
        created_at: localNow(),
      };
      db.users.push(newUser);
      saveLocalDb(db);
      return { token, user: publicUser(newUser, db) };
    }
  },

  async login(payload) {
    try {
      return await request('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) });
    } catch (e) {
      if (!e.isStatic) throw e;
      const db = loadLocalDb();
      const id = (payload.username || '').trim().toLowerCase();
      const u = db.users.find(
        (x) => (x.username.toLowerCase() === id || (x.email && x.email.toLowerCase() === id)) && x.password === payload.password
      );
      if (!u) return staticError('Login yoki parol noto‘g‘ri (avval ro‘yxatdan o‘ting)');
      u.token = 'local-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      saveLocalDb(db);
      return { token: u.token, user: publicUser(u, db) };
    }
  },

  async logout() {
    try {
      return await request('/api/auth/logout', { method: 'POST', body: '{}' });
    } catch (e) {
      if (!e.isStatic) throw e;
      return { ok: true };
    }
  },

  async updateProfile(payload) {
    try {
      return await request('/api/profile/update', { method: 'POST', body: JSON.stringify(payload) });
    } catch (e) {
      if (!e.isStatic) throw e;
      const db = loadLocalDb();
      const u = localCurrentUser(db);
      if (!u) return staticError('Tizimga kiring');
      u.username = (payload.username || u.username).trim().slice(0, 22);
      u.avatar = payload.avatar || u.avatar;
      saveLocalDb(db);
      return { user: publicUser(u, db) };
    }
  },

  async leaderboard(q = '') {
    try {
      return await request(`/api/leaderboard${q ? `?q=${encodeURIComponent(q)}` : ''}`);
    } catch (e) {
      if (!e.isStatic) throw e;
      const db = loadLocalDb();
      const query = q.trim().toLowerCase();
      const list = [...DEMO_USERS, ...db.users]
        .filter((p) => !query || p.username.toLowerCase().includes(query))
        .sort((a, b) => b.elo - a.elo || b.wins - a.wins)
        .map((p, idx) => ({
          rank: idx + 1,
          id: p.id,
          username: p.username,
          avatar: p.avatar || 'crown',
          elo: p.elo,
          peak_elo: p.peak_elo,
          games_played: p.games_played,
          wins: p.wins,
          losses: p.losses,
          draws: p.draws,
          puzzles_solved: p.puzzles_solved || 0,
        }));
      return { players: list };
    }
  },

  async history() {
    try {
      return await request('/api/games/history');
    } catch (e) {
      if (!e.isStatic) throw e;
      const db = loadLocalDb();
      const u = localCurrentUser(db);
      if (!u) return { games: [] };
      return { games: db.games.filter((g) => g.user_id === u.id).slice().reverse().slice(0, 40) };
    }
  },

  async recordGame(payload) {
    try {
      return await request('/api/games/record', { method: 'POST', body: JSON.stringify(payload) });
    } catch (e) {
      if (!e.isStatic) throw e;
      const db = loadLocalDb();
      const u = localCurrentUser(db);
      if (!u) return { ok: true, white_elo_delta: 0, black_elo_delta: 0 };

      const isW = payload.player_color === 'w';
      const score = payload.result === '1/2-1/2' ? 0.5 : (payload.result === '1-0' && isW) || (payload.result === '0-1' && !isW) ? 1 : 0;
      const delta = payload.rated ? computeEloDelta(u.elo, payload.opponent_elo || 1200, score, u.games_played) : 0;

      u.elo = Math.max(400, u.elo + delta);
      u.peak_elo = Math.max(u.peak_elo, u.elo);
      u.games_played++;
      if (score === 1) u.wins++;
      else if (score === 0) u.losses++;
      else u.draws++;
      u.elo_history = [...(u.elo_history || [1200]), u.elo].slice(-40);

      db.games.push({
        id: db.nextGameId++,
        user_id: u.id,
        mode: payload.mode,
        time_control: payload.time_control,
        white_name: isW ? u.username : payload.opponent_name,
        black_name: isW ? payload.opponent_name : u.username,
        result: payload.result,
        reason: payload.reason,
        moves: payload.moves || [],
        move_count: (payload.moves || []).length,
        created_at: localNow(),
      });
      saveLocalDb(db);
      return {
        ok: true,
        white_elo_delta: isW ? delta : 0,
        black_elo_delta: isW ? 0 : delta,
      };
    }
  },

  async solvePuzzle(puzzle_id) {
    try {
      return await request('/api/puzzles/solve', { method: 'POST', body: JSON.stringify({ puzzle_id }) });
    } catch (e) {
      if (!e.isStatic) throw e;
      const db = loadLocalDb();
      const u = localCurrentUser(db);
      if (!u) return { ok: true, guest: true };
      u.solved_puzzles = u.solved_puzzles || [];
      if (!u.solved_puzzles.includes(puzzle_id)) {
        u.solved_puzzles.push(puzzle_id);
        u.puzzles_solved = u.solved_puzzles.length;
        saveLocalDb(db);
      }
      return { ok: true, puzzles_solved: u.puzzles_solved };
    }
  },

  async tournaments() {
    try {
      return await request('/api/tournaments');
    } catch (e) {
      if (!e.isStatic) throw e;
      return { tournaments: loadLocalDb().tournaments };
    }
  },

  async createTournament(payload) {
    try {
      return await request('/api/tournaments/create', { method: 'POST', body: JSON.stringify(payload) });
    } catch (e) {
      if (!e.isStatic) throw e;
      const db = loadLocalDb();
      const u = localCurrentUser(db);
      if (!u) return staticError('Turnir yaratish uchun tizimga kiring');
      const t = {
        id: db.nextTournamentId++,
        title: payload.title,
        description: payload.description || 'Yangi Bogus Chess turniri.',
        time_control: payload.time_control || '10+0',
        status: 'upcoming',
        max_players: parseInt(payload.max_players, 10) || 16,
        prize: payload.prize || 'Bogus Gold Kubogi',
        start_time: payload.start_time || '2027-01-05 18:00',
        winner_name: null,
        created_by: u.username,
        participants: [{ player_name: u.username, elo: u.elo, points: 0, wins: 0, draws: 0, losses: 0, buchholz: 0 }],
      };
      db.tournaments.unshift(t);
      saveLocalDb(db);
      return { ok: true, id: t.id };
    }
  },

  async joinTournament(tournament_id) {
    try {
      return await request('/api/tournaments/join', { method: 'POST', body: JSON.stringify({ tournament_id }) });
    } catch (e) {
      if (!e.isStatic) throw e;
      const db = loadLocalDb();
      const u = localCurrentUser(db);
      if (!u) return staticError('Turnirga qo‘shilish uchun tizimga kiring');
      const t = db.tournaments.find((x) => x.id === tournament_id);
      if (!t) return staticError('Turnir topilmadi');
      if (!t.participants.some((p) => p.player_name === u.username)) {
        t.participants.push({ player_name: u.username, elo: u.elo, points: 0, wins: 0, draws: 0, losses: 0, buchholz: 0 });
        saveLocalDb(db);
      }
      return { ok: true };
    }
  },

  async leaveTournament(tournament_id) {
    try {
      return await request('/api/tournaments/leave', { method: 'POST', body: JSON.stringify({ tournament_id }) });
    } catch (e) {
      if (!e.isStatic) throw e;
      const db = loadLocalDb();
      const u = localCurrentUser(db);
      if (!u) return staticError('Tizimga kiring');
      const t = db.tournaments.find((x) => x.id === tournament_id);
      if (t) {
        t.participants = t.participants.filter((p) => p.player_name !== u.username);
        saveLocalDb(db);
      }
      return { ok: true };
    }
  },

  // Real-time online rooms (require Python server.py)
  async lobby() {
    try {
      return await request('/api/rooms/lobby');
    } catch (e) {
      if (!e.isStatic) throw e;
      return { rooms: [], static: true, stats: { active_games: 0, waiting_rooms: 0, queued: 0 } };
    }
  },
  createRoom: (payload) =>
    detectMode().then((m) =>
      m === 'static'
        ? staticError('Real vaqtda onlayn xona uchun Python serverni (Render/Railway) ulashingiz kerak. Hozircha Kompyuter va 2 kishilik rejim to‘liq ishlaydi!')
        : request('/api/rooms/create', {
            method: 'POST',
            body: JSON.stringify({ ...payload, client_id: getClientId(), guest_name: getGuestName() }),
          })
    ),
  joinRoom: (code) =>
    detectMode().then((m) =>
      m === 'static'
        ? staticError('Real vaqtda onlayn xona uchun Python server (Render/Railway) talab qilinadi.')
        : request('/api/rooms/join', {
            method: 'POST',
            body: JSON.stringify({ code, client_id: getClientId(), guest_name: getGuestName() }),
          })
    ),
  getRoom: (code) => request(`/api/rooms/${encodeURIComponent(code)}`),
  sendMove: (code, move, fen, game_over = null) =>
    request(`/api/rooms/${encodeURIComponent(code)}/move`, {
      method: 'POST',
      body: JSON.stringify({ client_id: getClientId(), move, fen, game_over }),
    }),
  resignRoom: (code) =>
    request(`/api/rooms/${encodeURIComponent(code)}/resign`, {
      method: 'POST',
      body: JSON.stringify({ client_id: getClientId() }),
    }),
  timeoutRoom: (code, loser) =>
    request(`/api/rooms/${encodeURIComponent(code)}/timeout`, {
      method: 'POST',
      body: JSON.stringify({ client_id: getClientId(), loser }),
    }),
  drawRoom: (code, subaction) =>
    request(`/api/rooms/${encodeURIComponent(code)}/draw`, {
      method: 'POST',
      body: JSON.stringify({ client_id: getClientId(), subaction }),
    }),
  chatRoom: (code, text) =>
    request(`/api/rooms/${encodeURIComponent(code)}/chat`, {
      method: 'POST',
      body: JSON.stringify({ client_id: getClientId(), text }),
    }),
  joinQueue: (time_control) =>
    detectMode().then((m) =>
      m === 'static'
        ? staticError('Real vaqtda onlayn raqib topish uchun Python server (Render/Railway) ulashingiz kerak. Kompyuter va 2 kishilik rejim darhol ishlaydi!')
        : request('/api/matchmaking/join', {
            method: 'POST',
            body: JSON.stringify({ time_control, client_id: getClientId(), guest_name: getGuestName() }),
          })
    ),
  queueStatus: () => request(`/api/matchmaking/status?client_id=${encodeURIComponent(getClientId())}`),
  leaveQueue: () =>
    request('/api/matchmaking/leave', {
      method: 'POST',
      body: JSON.stringify({ client_id: getClientId() }),
    }),
  openRoomStream(code, onMessage, onError) {
    const es = new EventSource(`${API_BASE}/api/rooms/${encodeURIComponent(code)}/stream`);
    es.onmessage = (ev) => {
      try { onMessage(JSON.parse(ev.data)); } catch { /* heartbeat */ }
    };
    es.onerror = (err) => { if (onError) onError(err); };
    return es;
  },
};
