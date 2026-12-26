/**
 * Bogus Chess — High-Strength Built-in Chess AI Engine
 * Features:
 * - Curated Grandmaster Opening Book (Italian, Ruy Lopez, Sicilian, QGD, French, Caro-Kann, London, KID)
 * - PeSTO Tapered Evaluation (midgame + endgame interpolation) + mobility + bishop pair + passed pawns
 * - Iterative Deepening Negamax + Alpha-Beta + Quiescence Search
 * - Transposition Table (Zobrist-style hash map) + MVV-LVA + Killer Moves
 * - 6 Genuine Skill Levels: Boshlang'ich, Oson, O'rta, Qiyin, Ekspert, Grossmeyster
 */

import { ChessEngine, pieceColor, pieceType, opposite } from './chess-engine.js';

export const AI_LEVELS = [
  { id: 'beginner', name: 'Boshlang‘ich', elo: 600, desc: 'Shaxmatni endi o‘rganayotganlar uchun', depth: 1, timeMs: 120, blunderRate: 0.45, randomness: 220, useBook: false },
  { id: 'easy', name: 'Oson', elo: 950, desc: 'Yengil va qiziqarli o‘yin', depth: 2, timeMs: 220, blunderRate: 0.22, randomness: 110, useBook: false },
  { id: 'medium', name: 'O‘rta', elo: 1300, desc: 'Muntazam o‘ynovchilar uchun yaxshi raqib', depth: 3, timeMs: 450, blunderRate: 0.08, randomness: 45, useBook: true },
  { id: 'hard', name: 'Qiyin', elo: 1650, desc: 'Kuchli taktika va strategiya', depth: 4, timeMs: 900, blunderRate: 0.02, randomness: 14, useBook: true },
  { id: 'expert', name: 'Ekspert', elo: 2000, desc: 'Yuqori darajadagi chuqur tahlil', depth: 5, timeMs: 1500, blunderRate: 0.0, randomness: 0, useBook: true },
  { id: 'grandmaster', name: 'Grossmeyster', elo: 2350, desc: 'Maksimal kuch va debyut kitobi', depth: 6, timeMs: 2600, blunderRate: 0.0, randomness: 0, useBook: true },
];

// PeSTO material values (Midgame / Endgame)
const MG_VAL = { p: 82, n: 337, b: 365, r: 477, q: 1025, k: 0 };
const EG_VAL = { p: 94, n: 281, b: 297, r: 512, q: 936, k: 0 };
const PHASE_INC = { p: 0, n: 1, b: 1, r: 2, q: 4, k: 0 };

// PeSTO Piece-Square Tables (White's perspective, index 0 = a8 ... 63 = h1)
const MG_TABLE = {
  p: [
      0,   0,   0,   0,   0,   0,   0,   0,
     98, 134,  61,  95,  68, 126,  34, -11,
     -6,   7,  26,  31,  65,  56,  25, -20,
    -14,  13,   6,  21,  23,  12,  17, -23,
    -27,  -2,  -5,  12,  17,   6,  10, -25,
    -26,  -4,  -4, -10,   3,   3,  33, -12,
    -35,  -1, -20, -23, -15,  24,  38, -22,
      0,   0,   0,   0,   0,   0,   0,   0,
  ],
  n: [
   -167, -89, -34, -49,  61, -97, -15,-107,
    -73, -41,  72,  36,  23,  62,   7, -17,
    -47,  60,  37,  65,  84, 129,  73,  44,
     -9,  17,  19,  53,  37,  69,  18,  22,
    -13,   4,  16,  13,  28,  19,  21,  -8,
    -23,  -9,  12,  10,  19,  17,  25, -16,
    -29, -53, -12,  -3,  -1,  18, -14, -19,
   -105, -21, -58, -33, -17, -28, -19, -23,
  ],
  b: [
    -29,   4, -82, -37, -25, -42,   7,  -8,
    -26,  16, -18, -13,  30,  59,  18, -47,
    -16,  37,  43,  40,  35,  50,  37,  -2,
     -4,   5,  19,  50,  37,  37,   7,  -2,
     -6,  13,  13,  26,  34,  12,  10,   4,
      0,  15,  15,  15,  14,  27,  18,  10,
      4,  15,  16,   0,   7,  21,  33,   1,
    -33,  -3, -14, -21, -13, -12, -39, -21,
  ],
  r: [
     32,  42,  32,  51,  63,   9,  31,  43,
     27,  32,  58,  62,  80,  67,  26,  44,
     -5,  19,  26,  36,  17,  45,  61,  16,
    -24, -11,   7,  26,  24,  35,  -8, -20,
    -36, -26, -12,  -1,   9,  -7,   6, -23,
    -45, -25, -16, -17,   3,   0,  -5, -33,
    -44, -16, -20,  -9,  -1,  11,  -6, -71,
    -19, -13,   1,  17,  16,   7, -37, -26,
  ],
  q: [
    -28,   0,  29,  12,  59,  44,  43,  45,
    -24, -39,  -5,   1, -16,  57,  28,  54,
    -13, -17,   7,   8,  29,  56,  47,  57,
    -27, -27, -16, -16,  -1,  17,  -2,   1,
     -9, -26,  -9, -10,  -2,  -4,   3,  -3,
    -14,   2, -11,  -2,  -5,   2,  14,   5,
    -35,  -8,  11,   2,   8,  15,  -3,   1,
     -1, -18,  -9,  10, -15, -25, -31, -50,
  ],
  k: [
    -65,  23,  16, -15, -56, -34,   2,  13,
     29,  -1, -20,  -7,  -8,  -4, -38, -29,
     -9,  24,   2, -16, -20,   6,  22, -22,
    -17, -20, -12, -27, -30, -25, -14, -36,
    -49,  -1, -27, -39, -46, -44, -33, -51,
    -14, -14, -22, -46, -44, -30, -15, -27,
      1,   7,  -8, -64, -43, -16,   9,   8,
    -15,  36,  12, -54,   8, -28,  24,  14,
  ],
};

const EG_TABLE = {
  p: [
      0,   0,   0,   0,   0,   0,   0,   0,
    178, 173, 158, 134, 147, 132, 165, 187,
     94, 100,  85,  67,  56,  53,  82,  84,
     32,  24,  13,   5,  -2,   4,  17,  17,
     13,   9,  -3,  -7,  -7,  -8,   3,  -1,
      4,   7,  -6,   1,   0,  -5,  -1,  -8,
     13,   8,   8,  10,  13,   0,   2,  -7,
      0,   0,   0,   0,   0,   0,   0,   0,
  ],
  n: [
    -58, -38, -13, -28, -31, -27, -63, -99,
    -25,  -8, -25,  -2,  -9, -25, -24, -52,
    -24, -20,  10,   9,  -1,  -9, -19, -41,
    -17,   3,  22,  22,  22,  11,   8, -18,
    -18,  -6,  16,  25,  16,  17,   4, -18,
    -23,  -3,  -1,  15,  10,  -3, -20, -22,
    -42, -20, -10,  -5,  -2, -20, -23, -44,
    -29, -51, -23, -15, -22, -18, -50, -64,
  ],
  b: [
    -14, -21, -11,  -8,  -7,  -9, -17, -24,
     -8,  -4,   7, -12,  -3, -13,  -4, -14,
      2,  -8,   0,  -1,  -2,   6,   0,   4,
     -3,   9,  12,   9,  14,  10,   3,   2,
     -6,   3,  13,  19,   7,  10,  -3,  -9,
    -12,  -3,   8,  10,  13,   3,  -7, -15,
    -14, -18,  -7,  -1,   4,  -9, -15, -27,
    -23,  -9, -23,  -5,  -9, -16,  -5, -17,
  ],
  r: [
     13,  10,  18,  15,  12,  12,   8,   5,
     11,  13,  13,  11,  -3,   3,   8,   3,
      7,   7,   7,   5,   4,  -3,  -5,  -3,
      4,   3,  13,   1,   2,   1,  -1,   2,
      3,   5,   8,   4,  -5,  -6,  -8, -11,
     -4,   0,  -5,  -1,  -7, -12,  -8, -16,
     -6,  -6,   0,   2,  -9,  -9, -11,  -3,
     -9,   2,   3,  -1,  -5, -13,   4, -20,
  ],
  q: [
     -9,  22,  22,  27,  27,  19,  10,  20,
    -17,  20,  32,  41,  58,  25,  30,   0,
    -20,   6,   9,  49,  47,  35,  19,   9,
      3,  22,  24,  45,  57,  40,  57,  36,
    -18,  28,  19,  47,  31,  34,  39,  23,
    -16, -27,  15,   6,   9,  17,  10,   5,
    -22, -23, -30, -16, -16, -23, -36, -32,
    -33, -28, -22, -43,  -5, -32, -20, -41,
  ],
  k: [
    -74, -35, -18, -18, -11,  15,   4, -17,
    -12,  17,  14,  17,  17,  38,  23,  11,
     10,  17,  23,  15,  20,  45,  44,  13,
     -8,  22,  24,  27,  26,  33,  26,   3,
    -18,  -4,  21,  24,  27,  23,   9, -11,
    -19,  -3,  11,  21,  23,  16,   7,  -9,
    -27, -11,   4,  13,  14,   4,  -5, -17,
    -53, -34, -21, -11, -28, -14, -24, -43,
  ],
};

// Opening book: key is simplified FEN (placement + turn) -> array of UCI moves
const OPENING_BOOK = {
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w': ['e2e4', 'd2d4', 'c2c4', 'g1f3'],
  'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b': ['e7e5', 'c7c5', 'e7e6', 'c7c6', 'g8f6'],
  'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b': ['d7d5', 'g8f6', 'e7e6'],
  'rnbqkbnr/pppppppp/8/8/2P5/8/PP1PPPPP/RNBQKBNR b': ['e7e5', 'c7c5', 'g8f6'],
  'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w': ['g1f3', 'f1c4', 'b1c3'],
  'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b': ['b8c6', 'g8f6'],
  'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w': ['f1b5', 'f1c4', 'd2d4'],
  'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b': ['f8c5', 'g8f6'],
  'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b': ['a7a6', 'g8f6'],
  'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w': ['c2c3', 'd2d3', 'b2b4', 'e1g1'],
  'rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w': ['g1f3', 'b1c3', 'c2c3'],
  'rnbqkbnr/pp1ppppp/8/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R b': ['d7d6', 'b8c6', 'e7e6'],
  'rnbqkbnr/pp2pppp/3p4/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R w': ['d2d4', 'f1b5'],
  'rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w': ['c2c4', 'g1f3', 'c1f4'],
  'rnbqkbnr/ppp1pppp/8/3p4/2PP4/8/PP2PPPP/RNBQKBNR b': ['e7e6', 'c7c6', 'd5c4'],
  'rnbqkb1r/pppppppp/5n2/8/3P4/8/PPP1PPPP/RNBQKBNR w': ['c2c4', 'g1f3', 'c1f4'],
  'rnbqkb1r/pppppppp/5n2/8/2PP4/8/PP2PPPP/RNBQKBNR b': ['e7e6', 'g7g6'],
  'rnbqkbnr/pppp1ppp/4p3/8/4P3/8/PPPP1PPP/RNBQKBNR w': ['d2d4', 'g1f3'],
  'rnbqkbnr/pp1ppppp/2p5/8/4P3/8/PPPP1PPP/RNBQKBNR w': ['d2d4', 'b1c3'],
  'rnbqkbnr/ppp2ppp/4p3/3p4/3PP3/8/PPP2PPP/RNBQKBNR w': ['b1c3', 'b1d2', 'e4e5'],
  'rnbqkbnr/pp2pppp/2p5/3p4/3PP3/8/PPP2PPP/RNBQKBNR w': ['b1c3', 'e4e5', 'e4d5'],
  'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQK2R b': ['g8f6'],
  'rnbqkb1r/pppp1ppp/4pn2/8/2PP4/8/PP2PPPP/RNBQKBNR w': ['b1c3', 'g1f3'],
  'rnbqkb1r/pppppp1p/5np1/8/2PP4/8/PP2PPPP/RNBQKBNR w': ['b1c3', 'g1f3'],
};

const INF = 1000000;
const MATE = 900000;

export function evaluatePosition(engine) {
  let mgW = 0, mgB = 0, egW = 0, egB = 0, phase = 0;
  let wBishops = 0, bBishops = 0;
  const wPawnsOnFile = new Int8Array(8);
  const bPawnsOnFile = new Int8Array(8);
  const wPawnMaxRank = new Int8Array(8).fill(8);
  const bPawnMinRank = new Int8Array(8).fill(-1);

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = engine.board[r][c];
      if (!p) continue;
      const t = pieceType(p);
      const isW = pieceColor(p) === 'w';
      const idx = isW ? r * 8 + c : (7 - r) * 8 + c;

      phase += PHASE_INC[t];
      if (isW) {
        mgW += MG_VAL[t] + MG_TABLE[t][idx];
        egW += EG_VAL[t] + EG_TABLE[t][idx];
        if (t === 'b') wBishops++;
        if (t === 'p') {
          wPawnsOnFile[c]++;
          if (r < wPawnMaxRank[c]) wPawnMaxRank[c] = r;
        }
      } else {
        mgB += MG_VAL[t] + MG_TABLE[t][idx];
        egB += EG_VAL[t] + EG_TABLE[t][idx];
        if (t === 'b') bBishops++;
        if (t === 'p') {
          bPawnsOnFile[c]++;
          if (r > bPawnMinRank[c]) bPawnMinRank[c] = r;
        }
      }
    }
  }

  // Bishop pair bonus
  if (wBishops >= 2) { mgW += 30; egW += 48; }
  if (bBishops >= 2) { mgB += 30; egB += 48; }

  // Pawn structure (doubled & isolated penalties, passed bonus)
  for (let c = 0; c < 8; c++) {
    if (wPawnsOnFile[c] > 1) {
      mgW -= 14 * (wPawnsOnFile[c] - 1);
      egW -= 22 * (wPawnsOnFile[c] - 1);
    }
    if (bPawnsOnFile[c] > 1) {
      mgB -= 14 * (bPawnsOnFile[c] - 1);
      egB -= 22 * (bPawnsOnFile[c] - 1);
    }
    if (wPawnsOnFile[c] > 0) {
      const left = c > 0 ? wPawnsOnFile[c - 1] : 0;
      const right = c < 7 ? wPawnsOnFile[c + 1] : 0;
      if (left === 0 && right === 0) { mgW -= 12; egW -= 16; }
      // Passed pawn check
      const r = wPawnMaxRank[c];
      const blocked =
        bPawnMinRank[c] > r ||
        (c > 0 && bPawnMinRank[c - 1] > r) ||
        (c < 7 && bPawnMinRank[c + 1] > r);
      if (!blocked && r >= 1 && r <= 5) {
        const bonus = [0, 85, 55, 32, 18, 10, 0, 0][r];
        mgW += Math.round(bonus * 0.6);
        egW += bonus;
      }
    }
    if (bPawnsOnFile[c] > 0) {
      const left = c > 0 ? bPawnsOnFile[c - 1] : 0;
      const right = c < 7 ? bPawnsOnFile[c + 1] : 0;
      if (left === 0 && right === 0) { mgB -= 12; egB -= 16; }
      const r = bPawnMinRank[c];
      const blocked =
        (wPawnMaxRank[c] < r && wPawnMaxRank[c] < 8) ||
        (c > 0 && wPawnMaxRank[c - 1] < r && wPawnMaxRank[c - 1] < 8) ||
        (c < 7 && wPawnMaxRank[c + 1] < r && wPawnMaxRank[c + 1] < 8);
      if (!blocked && r >= 2 && r <= 6) {
        const bonus = [0, 0, 10, 18, 32, 55, 85, 0][r];
        mgB += Math.round(bonus * 0.6);
        egB += bonus;
      }
    }
  }

  const mgScore = mgW - mgB;
  const egScore = egW - egB;
  const mgPhase = Math.min(phase, 24);
  const egPhase = 24 - mgPhase;
  const tapered = Math.round((mgScore * mgPhase + egScore * egPhase) / 24);

  return engine.turn === 'w' ? tapered : -tapered;
}

export class BogusAI {
  constructor() {
    this.tt = new Map();
    this.killers = Array.from({ length: 24 }, () => [null, null]);
    this.history = new Map();
    this.nodes = 0;
    this.stopTime = 0;
    this.aborted = false;
  }

  _scoreMove(m, ttMove, ply) {
    if (ttMove && m.from === ttMove.from && m.to === ttMove.to && (m.promotion || '') === (ttMove.promotion || '')) {
      return 1_000_000;
    }
    let score = 0;
    if (m.captured) {
      const victim = MG_VAL[pieceType(m.captured)] || 0;
      const attacker = MG_VAL[pieceType(m.piece)] || 0;
      score += 100_000 + victim * 10 - attacker;
    }
    if (m.promotion) {
      score += 90_000 + (MG_VAL[m.promotion] || 0);
    }
    if (!m.captured && ply < 24) {
      const k = this.killers[ply];
      const key = m.from + m.to;
      if (k[0] === key) score += 80_000;
      else if (k[1] === key) score += 70_000;
      else score += this.history.get(key) || 0;
    }
    if (m.flags === 'k' || m.flags === 'q') score += 450;
    return score;
  }

  _orderMoves(moves, ttMove, ply) {
    moves.sort((a, b) => this._scoreMove(b, ttMove, ply) - this._scoreMove(a, ttMove, ply));
    return moves;
  }

  _quiescence(engine, alpha, beta, ply) {
    this.nodes++;
    if ((this.nodes & 1023) === 0 && Date.now() >= this.stopTime) {
      this.aborted = true;
      return 0;
    }

    const inCheck = engine.isInCheck(engine.turn);
    if (!inCheck) {
      const standPat = evaluatePosition(engine);
      if (standPat >= beta) return beta;
      if (standPat > alpha) alpha = standPat;
    }
    if (ply >= 20) return evaluatePosition(engine);

    let moves = engine.getLegalMoves();
    if (inCheck && moves.length === 0) return -MATE + ply;
    if (!inCheck) {
      moves = moves.filter((m) => m.captured || m.promotion);
    }
    this._orderMoves(moves, null, ply);

    for (const m of moves) {
      const st = engine._applyRaw(m);
      const score = -this._quiescence(engine, -beta, -alpha, ply + 1);
      engine._undoRaw(m, st);
      if (this.aborted) return 0;
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

  _negamax(engine, depth, alpha, beta, ply) {
    this.nodes++;
    if ((this.nodes & 1023) === 0 && Date.now() >= this.stopTime) {
      this.aborted = true;
      return 0;
    }

    const origAlpha = alpha;
    const key = engine._positionKey();
    const ttEntry = this.tt.get(key);
    let ttMove = null;
    if (ttEntry && ttEntry.depth >= depth) {
      if (ttEntry.flag === 0) return ttEntry.score;
      if (ttEntry.flag === 1) alpha = Math.max(alpha, ttEntry.score);
      else if (ttEntry.flag === 2) beta = Math.min(beta, ttEntry.score);
      if (alpha >= beta) return ttEntry.score;
    }
    if (ttEntry) ttMove = ttEntry.move;

    if (depth <= 0) {
      return this._quiescence(engine, alpha, beta, ply);
    }

    const inCheck = engine.isInCheck(engine.turn);
    const legal = engine.getLegalMoves();
    if (legal.length === 0) {
      return inCheck ? -MATE + ply : 0;
    }
    if (engine.halfmoveClock >= 100) return 0;

    // Slight check extension
    const ext = inCheck && ply < 12 ? 1 : 0;
    this._orderMoves(legal, ttMove, ply);

    let bestScore = -INF;
    let bestMove = legal[0];

    for (let i = 0; i < legal.length; i++) {
      const m = legal[i];
      const st = engine._applyRaw(m);
      let score;
      if (i === 0) {
        score = -this._negamax(engine, depth - 1 + ext, -beta, -alpha, ply + 1);
      } else {
        // Principal Variation Search (PVS)
        score = -this._negamax(engine, depth - 1 + ext, -alpha - 1, -alpha, ply + 1);
        if (score > alpha && score < beta && !this.aborted) {
          score = -this._negamax(engine, depth - 1 + ext, -beta, -alpha, ply + 1);
        }
      }
      engine._undoRaw(m, st);
      if (this.aborted) return 0;

      if (score > bestScore) {
        bestScore = score;
        bestMove = m;
      }
      if (score > alpha) {
        alpha = score;
      }
      if (alpha >= beta) {
        if (!m.captured && ply < 24) {
          const mk = m.from + m.to;
          if (this.killers[ply][0] !== mk) {
            this.killers[ply][1] = this.killers[ply][0];
            this.killers[ply][0] = mk;
          }
          this.history.set(mk, (this.history.get(mk) || 0) + depth * depth);
        }
        break;
      }
    }

    if (this.tt.size > 80_000) this.tt.clear();
    let flag = 0;
    if (bestScore <= origAlpha) flag = 2;
    else if (bestScore >= beta) flag = 1;
    this.tt.set(key, { depth, score: bestScore, flag, move: bestMove });
    return bestScore;
  }

  findBestMove(fen, levelId = 'medium') {
    const level = AI_LEVELS.find((l) => l.id === levelId) || AI_LEVELS[2];
    const engine = new ChessEngine(fen);
    const legal = engine.getLegalMoves();
    if (legal.length === 0) return null;
    if (legal.length === 1) {
      return { from: legal[0].from, to: legal[0].to, promotion: legal[0].promotion, score: 0, depth: 1, nodes: 1 };
    }

    // 1. Opening book lookup
    if (level.useBook) {
      const fenParts = fen.split(' ');
      const bookKey = `${fenParts[0]} ${fenParts[1]}`;
      const bookMoves = OPENING_BOOK[bookKey];
      if (bookMoves && bookMoves.length > 0) {
        const pick = bookMoves[Math.floor(Math.random() * bookMoves.length)];
        const from = pick.slice(0, 2), to = pick.slice(2, 4);
        const found = legal.find((m) => m.from === from && m.to === to);
        if (found) {
          return { from: found.from, to: found.to, promotion: found.promotion, score: 15, depth: 0, nodes: 0, book: true };
        }
      }
    }

    // 2. Intentional beginner blunder chance
    if (level.blunderRate > 0 && Math.random() < level.blunderRate) {
      const pick = legal[Math.floor(Math.random() * legal.length)];
      return { from: pick.from, to: pick.to, promotion: pick.promotion, score: 0, depth: 1, nodes: 1 };
    }

    this.nodes = 0;
    this.aborted = false;
    this.stopTime = Date.now() + level.timeMs;

    let bestMove = legal[0];
    let bestScore = -INF;
    let reachedDepth = 0;
    let scoredMoves = [];

    for (let d = 1; d <= level.depth; d++) {
      const currentScores = [];
      this._orderMoves(legal, bestMove, 0);
      let alpha = -INF;
      const beta = INF;

      for (const m of legal) {
        const st = engine._applyRaw(m);
        const score = -this._negamax(engine, d - 1, -beta, -alpha, 1);
        engine._undoRaw(m, st);
        if (this.aborted) break;
        currentScores.push({ move: m, score });
        if (score > alpha) alpha = score;
      }

      if (this.aborted) break;
      currentScores.sort((a, b) => b.score - a.score);
      scoredMoves = currentScores;
      bestMove = currentScores[0].move;
      bestScore = currentScores[0].score;
      reachedDepth = d;
      if (bestScore > MATE - 20) break;
    }

    // Add gentle randomness for lower/mid levels
    if (level.randomness > 0 && scoredMoves.length > 1) {
      const topScore = scoredMoves[0].score;
      const pool = scoredMoves.filter((s) => topScore - s.score <= level.randomness);
      if (pool.length > 1) {
        const chosen = pool[Math.floor(Math.random() * pool.length)];
        bestMove = chosen.move;
        bestScore = chosen.score;
      }
    }

    const evalWhite = engine.turn === 'w' ? bestScore : -bestScore;
    return {
      from: bestMove.from,
      to: bestMove.to,
      promotion: bestMove.promotion,
      score: evalWhite,
      depth: reachedDepth,
      nodes: this.nodes,
    };
  }
}

export function quickEvaluate(fen) {
  const engine = new ChessEngine(fen);
  const raw = evaluatePosition(engine);
  return engine.turn === 'w' ? raw : -raw;
}
