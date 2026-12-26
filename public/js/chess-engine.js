/**
 * Bogus Chess — Complete FIDE-compliant Chess Rules Engine
 * Zero external dependencies. Supports:
 * - Full legal move generation (pins, discovered checks, en passant rank pin)
 * - Castling (O-O, O-O-O) with all FIDE restrictions including rook capture rights
 * - Pawn promotion (q, r, b, n)
 * - Check, Checkmate, Stalemate, 50-move rule, 3-fold repetition, Insufficient material
 * - Standard Algebraic Notation (SAN) with disambiguation, +, #
 * - Full FEN load/export & exact undo history
 */

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
export const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

export const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export const PIECE_NAMES_UZ = {
  p: 'Piyoda',
  n: 'Ot',
  b: 'Fil',
  r: 'Rux',
  q: 'Farzin',
  k: 'Shox',
};

export function sqToRC(sq) {
  const f = sq.charCodeAt(0) - 97;
  const r = 8 - parseInt(sq[1], 10);
  return [r, f];
}

export function rcToSq(r, c) {
  return FILES[c] + (8 - r);
}

export function inBounds(r, c) {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

export function pieceColor(piece) {
  if (!piece) return null;
  return piece === piece.toUpperCase() ? 'w' : 'b';
}

export function pieceType(piece) {
  return piece ? piece.toLowerCase() : null;
}

export function opposite(color) {
  return color === 'w' ? 'b' : 'w';
}

export class ChessEngine {
  constructor(fen = START_FEN) {
    this.loadFen(fen);
  }

  reset() {
    this.loadFen(START_FEN);
  }

  clone() {
    const c = new ChessEngine(this.getFen());
    c.history = this.history.map((h) => ({ ...h }));
    c.positionCounts = new Map(this.positionCounts);
    return c;
  }

  loadFen(fen) {
    const parts = (fen || START_FEN).trim().split(/\s+/);
    const placement = parts[0];
    this.board = Array.from({ length: 8 }, () => Array(8).fill(null));
    const rows = placement.split('/');
    if (rows.length !== 8) throw new Error('Noto‘g‘ri FEN formati');

    for (let r = 0; r < 8; r++) {
      let c = 0;
      for (const ch of rows[r]) {
        if (ch >= '1' && ch <= '8') {
          c += parseInt(ch, 10);
        } else {
          if (c < 8) this.board[r][c] = ch;
          c++;
        }
      }
    }

    this.turn = parts[1] === 'b' ? 'b' : 'w';
    const castling = parts[2] || '-';
    this.castling = {
      K: castling.includes('K'),
      Q: castling.includes('Q'),
      k: castling.includes('k'),
      q: castling.includes('q'),
    };
    this.epSquare = parts[3] && parts[3] !== '-' ? parts[3] : null;
    this.halfmoveClock = parseInt(parts[4] || '0', 10) || 0;
    this.fullmoveNumber = parseInt(parts[5] || '1', 10) || 1;
    this.history = [];
    this.positionCounts = new Map();
    this._recordPositionKey();
  }

  _positionKey() {
    let key = '';
    for (let r = 0; r < 8; r++) {
      let empty = 0;
      for (let c = 0; c < 8; c++) {
        const p = this.board[r][c];
        if (!p) {
          empty++;
        } else {
          if (empty) {
            key += empty;
            empty = 0;
          }
          key += p;
        }
      }
      if (empty) key += empty;
      if (r < 7) key += '/';
    }
    const cStr =
      (this.castling.K ? 'K' : '') +
      (this.castling.Q ? 'Q' : '') +
      (this.castling.k ? 'k' : '') +
      (this.castling.q ? 'q' : '');
    return `${key} ${this.turn} ${cStr || '-'} ${this.epSquare || '-'}`;
  }

  _recordPositionKey() {
    const k = this._positionKey();
    this.positionCounts.set(k, (this.positionCounts.get(k) || 0) + 1);
    return k;
  }

  getFen() {
    return `${this._positionKey()} ${this.halfmoveClock} ${this.fullmoveNumber}`;
  }

  getPieceAt(sq) {
    const [r, c] = sqToRC(sq);
    if (!inBounds(r, c)) return null;
    return this.board[r][c];
  }

  findKing(color) {
    const target = color === 'w' ? 'K' : 'k';
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (this.board[r][c] === target) return [r, c];
      }
    }
    return null;
  }

  isSquareAttacked(r, c, byColor) {
    const pawn = byColor === 'w' ? 'P' : 'p';
    const knight = byColor === 'w' ? 'N' : 'n';
    const bishop = byColor === 'w' ? 'B' : 'b';
    const rook = byColor === 'w' ? 'R' : 'r';
    const queen = byColor === 'w' ? 'Q' : 'q';
    const king = byColor === 'w' ? 'K' : 'k';

    // Pawns
    const pRow = byColor === 'w' ? r + 1 : r - 1;
    if (pRow >= 0 && pRow < 8) {
      if (c > 0 && this.board[pRow][c - 1] === pawn) return true;
      if (c < 7 && this.board[pRow][c + 1] === pawn) return true;
    }

    // Knights
    const kOff = [
      [-2, -1], [-2, 1], [-1, -2], [-1, 2],
      [1, -2], [1, 2], [2, -1], [2, 1],
    ];
    for (const [dr, dc] of kOff) {
      const nr = r + dr, nc = c + dc;
      if (inBounds(nr, nc) && this.board[nr][nc] === knight) return true;
    }

    // Diagonal sliders (B, Q)
    const diag = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
    for (const [dr, dc] of diag) {
      let nr = r + dr, nc = c + dc;
      while (inBounds(nr, nc)) {
        const p = this.board[nr][nc];
        if (p) {
          if (p === bishop || p === queen) return true;
          break;
        }
        nr += dr;
        nc += dc;
      }
    }

    // Orthogonal sliders (R, Q)
    const ortho = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (const [dr, dc] of ortho) {
      let nr = r + dr, nc = c + dc;
      while (inBounds(nr, nc)) {
        const p = this.board[nr][nc];
        if (p) {
          if (p === rook || p === queen) return true;
          break;
        }
        nr += dr;
        nc += dc;
      }
    }

    // King
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = r + dr, nc = c + dc;
        if (inBounds(nr, nc) && this.board[nr][nc] === king) return true;
      }
    }

    return false;
  }

  isInCheck(color = this.turn) {
    const k = this.findKing(color);
    if (!k) return false;
    return this.isSquareAttacked(k[0], k[1], opposite(color));
  }

  _generatePseudoMoves(color = this.turn) {
    const moves = [];
    const opp = opposite(color);

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = this.board[r][c];
        if (!p || pieceColor(p) !== color) continue;
        const t = pieceType(p);
        const from = rcToSq(r, c);

        if (t === 'p') {
          const dir = color === 'w' ? -1 : 1;
          const startRow = color === 'w' ? 6 : 1;
          const promoRow = color === 'w' ? 0 : 7;

          // Single push
          const r1 = r + dir;
          if (inBounds(r1, c) && !this.board[r1][c]) {
            if (r1 === promoRow) {
              for (const pr of ['q', 'r', 'b', 'n']) {
                moves.push({ from, to: rcToSq(r1, c), fr: r, fc: c, tr: r1, tc: c, piece: p, captured: null, promotion: pr, flags: 'p' });
              }
            } else {
              moves.push({ from, to: rcToSq(r1, c), fr: r, fc: c, tr: r1, tc: c, piece: p, captured: null, promotion: null, flags: '' });
              // Double push
              const r2 = r + dir * 2;
              if (r === startRow && !this.board[r2][c]) {
                moves.push({ from, to: rcToSq(r2, c), fr: r, fc: c, tr: r2, tc: c, piece: p, captured: null, promotion: null, flags: 'b' });
              }
            }
          }

          // Captures & En passant
          for (const dc of [-1, 1]) {
            const nc = c + dc;
            if (!inBounds(r1, nc)) continue;
            const target = this.board[r1][nc];
            const toSq = rcToSq(r1, nc);
            if (target && pieceColor(target) === opp) {
              if (r1 === promoRow) {
                for (const pr of ['q', 'r', 'b', 'n']) {
                  moves.push({ from, to: toSq, fr: r, fc: c, tr: r1, tc: nc, piece: p, captured: target, promotion: pr, flags: 'cp' });
                }
              } else {
                moves.push({ from, to: toSq, fr: r, fc: c, tr: r1, tc: nc, piece: p, captured: target, promotion: null, flags: 'c' });
              }
            } else if (this.epSquare && toSq === this.epSquare) {
              const epCap = this.board[r][nc];
              if (epCap && pieceColor(epCap) === opp && pieceType(epCap) === 'p') {
                moves.push({ from, to: toSq, fr: r, fc: c, tr: r1, tc: nc, piece: p, captured: epCap, promotion: null, flags: 'e' });
              }
            }
          }
        } else if (t === 'n') {
          const offs = [
            [-2, -1], [-2, 1], [-1, -2], [-1, 2],
            [1, -2], [1, 2], [2, -1], [2, 1],
          ];
          for (const [dr, dc] of offs) {
            const nr = r + dr, nc = c + dc;
            if (!inBounds(nr, nc)) continue;
            const target = this.board[nr][nc];
            if (!target || pieceColor(target) === opp) {
              moves.push({ from, to: rcToSq(nr, nc), fr: r, fc: c, tr: nr, tc: nc, piece: p, captured: target || null, promotion: null, flags: target ? 'c' : '' });
            }
          }
        } else if (t === 'b' || t === 'r' || t === 'q') {
          const dirs = [];
          if (t === 'b' || t === 'q') dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
          if (t === 'r' || t === 'q') dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
          for (const [dr, dc] of dirs) {
            let nr = r + dr, nc = c + dc;
            while (inBounds(nr, nc)) {
              const target = this.board[nr][nc];
              if (!target) {
                moves.push({ from, to: rcToSq(nr, nc), fr: r, fc: c, tr: nr, tc: nc, piece: p, captured: null, promotion: null, flags: '' });
              } else {
                if (pieceColor(target) === opp) {
                  moves.push({ from, to: rcToSq(nr, nc), fr: r, fc: c, tr: nr, tc: nc, piece: p, captured: target, promotion: null, flags: 'c' });
                }
                break;
              }
              nr += dr;
              nc += dc;
            }
          }
        } else if (t === 'k') {
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              if (dr === 0 && dc === 0) continue;
              const nr = r + dr, nc = c + dc;
              if (!inBounds(nr, nc)) continue;
              const target = this.board[nr][nc];
              if (!target || pieceColor(target) === opp) {
                moves.push({ from, to: rcToSq(nr, nc), fr: r, fc: c, tr: nr, tc: nc, piece: p, captured: target || null, promotion: null, flags: target ? 'c' : '' });
              }
            }
          }

          // Castling
          const homeRow = color === 'w' ? 7 : 0;
          if (r === homeRow && c === 4 && !this.isSquareAttacked(homeRow, 4, opp)) {
            const ks = color === 'w' ? this.castling.K : this.castling.k;
            const qs = color === 'w' ? this.castling.Q : this.castling.q;
            const rookChar = color === 'w' ? 'R' : 'r';

            if (
              ks &&
              this.board[homeRow][7] === rookChar &&
              !this.board[homeRow][5] &&
              !this.board[homeRow][6] &&
              !this.isSquareAttacked(homeRow, 5, opp) &&
              !this.isSquareAttacked(homeRow, 6, opp)
            ) {
              moves.push({ from, to: rcToSq(homeRow, 6), fr: homeRow, fc: 4, tr: homeRow, tc: 6, piece: p, captured: null, promotion: null, flags: 'k' });
            }
            if (
              qs &&
              this.board[homeRow][0] === rookChar &&
              !this.board[homeRow][1] &&
              !this.board[homeRow][2] &&
              !this.board[homeRow][3] &&
              !this.isSquareAttacked(homeRow, 3, opp) &&
              !this.isSquareAttacked(homeRow, 2, opp)
            ) {
              moves.push({ from, to: rcToSq(homeRow, 2), fr: homeRow, fc: 4, tr: homeRow, tc: 2, piece: p, captured: null, promotion: null, flags: 'q' });
            }
          }
        }
      }
    }
    return moves;
  }

  _applyRaw(m) {
    const state = {
      castling: { ...this.castling },
      epSquare: this.epSquare,
      halfmoveClock: this.halfmoveClock,
      fullmoveNumber: this.fullmoveNumber,
      turn: this.turn,
      capturedPiece: m.captured,
    };

    const color = pieceColor(m.piece);
    this.board[m.fr][m.fc] = null;

    if (m.flags === 'e') {
      // En passant capture removes pawn on starting rank
      this.board[m.fr][m.tc] = null;
    }

    const placedPiece = m.promotion
      ? color === 'w' ? m.promotion.toUpperCase() : m.promotion.toLowerCase()
      : m.piece;
    this.board[m.tr][m.tc] = placedPiece;

    if (m.flags === 'k') {
      this.board[m.tr][5] = this.board[m.tr][7];
      this.board[m.tr][7] = null;
    } else if (m.flags === 'q') {
      this.board[m.tr][3] = this.board[m.tr][0];
      this.board[m.tr][0] = null;
    }

    // Update castling rights
    if (m.piece === 'K') { this.castling.K = false; this.castling.Q = false; }
    if (m.piece === 'k') { this.castling.k = false; this.castling.q = false; }
    if (m.from === 'a1' || m.to === 'a1') this.castling.Q = false;
    if (m.from === 'h1' || m.to === 'h1') this.castling.K = false;
    if (m.from === 'a8' || m.to === 'a8') this.castling.q = false;
    if (m.from === 'h8' || m.to === 'h8') this.castling.k = false;

    // En passant square
    if (m.flags === 'b') {
      const epRow = color === 'w' ? m.fr - 1 : m.fr + 1;
      this.epSquare = rcToSq(epRow, m.fc);
    } else {
      this.epSquare = null;
    }

    // Clocks
    if (pieceType(m.piece) === 'p' || m.captured) {
      this.halfmoveClock = 0;
    } else {
      this.halfmoveClock++;
    }
    if (this.turn === 'b') {
      this.fullmoveNumber++;
    }
    this.turn = opposite(this.turn);
    return state;
  }

  _undoRaw(m, state) {
    this.turn = state.turn;
    this.castling = state.castling;
    this.epSquare = state.epSquare;
    this.halfmoveClock = state.halfmoveClock;
    this.fullmoveNumber = state.fullmoveNumber;

    this.board[m.fr][m.fc] = m.piece;
    if (m.flags === 'e') {
      this.board[m.tr][m.tc] = null;
      this.board[m.fr][m.tc] = state.capturedPiece;
    } else {
      this.board[m.tr][m.tc] = state.capturedPiece;
    }

    if (m.flags === 'k') {
      this.board[m.tr][7] = this.board[m.tr][5];
      this.board[m.tr][5] = null;
    } else if (m.flags === 'q') {
      this.board[m.tr][0] = this.board[m.tr][3];
      this.board[m.tr][3] = null;
    }
  }

  getLegalMoves(fromSquare = null) {
    const color = this.turn;
    const pseudo = this._generatePseudoMoves(color);
    const legal = [];
    for (const m of pseudo) {
      if (fromSquare && m.from !== fromSquare) continue;
      const st = this._applyRaw(m);
      const inCheck = this.isInCheck(color);
      this._undoRaw(m, st);
      if (!inCheck) legal.push(m);
    }
    return legal;
  }

  formatSAN(move, allLegalMoves = null) {
    if (move.flags === 'k') {
      const st = this._applyRaw(move);
      const suf = this._checkSuffix();
      this._undoRaw(move, st);
      return `O-O${suf}`;
    }
    if (move.flags === 'q') {
      const st = this._applyRaw(move);
      const suf = this._checkSuffix();
      this._undoRaw(move, st);
      return `O-O-O${suf}`;
    }

    const t = pieceType(move.piece);
    const legal = allLegalMoves || this.getLegalMoves();
    let san = '';

    if (t === 'p') {
      if (move.captured) san += move.from[0] + 'x';
      san += move.to;
      if (move.promotion) san += '=' + move.promotion.toUpperCase();
    } else {
      san += t.toUpperCase();
      const others = legal.filter(
        (m) => m.piece === move.piece && m.to === move.to && m.from !== move.from
      );
      if (others.length > 0) {
        const sameFile = others.some((m) => m.from[0] === move.from[0]);
        const sameRank = others.some((m) => m.from[1] === move.from[1]);
        if (!sameFile) san += move.from[0];
        else if (!sameRank) san += move.from[1];
        else san += move.from;
      }
      if (move.captured) san += 'x';
      san += move.to;
    }

    const st = this._applyRaw(move);
    san += this._checkSuffix();
    this._undoRaw(move, st);
    return san;
  }

  _checkSuffix() {
    if (!this.isInCheck(this.turn)) return '';
    const nextLegal = this.getLegalMoves();
    return nextLegal.length === 0 ? '#' : '+';
  }

  makeMove(from, to, promotion = null) {
    const legal = this.getLegalMoves();
    const candidates = legal.filter((m) => m.from === from && m.to === to);
    if (candidates.length === 0) return null;

    let chosen = candidates[0];
    if (candidates.length > 1) {
      const promo = (promotion || 'q').toLowerCase();
      chosen = candidates.find((m) => m.promotion === promo) || candidates[0];
    }

    const san = this.formatSAN(chosen, legal);
    const fenBefore = this.getFen();
    const prevState = this._applyRaw(chosen);
    const posKey = this._recordPositionKey();
    const inCheck = this.isInCheck(this.turn);
    const fenAfter = this.getFen();

    const record = {
      ...chosen,
      san,
      fenBefore,
      fenAfter,
      posKey,
      inCheck,
      prevState,
      color: prevState.turn,
      moveNumber: prevState.fullmoveNumber,
    };
    this.history.push(record);
    return record;
  }

  makeUciMove(uci) {
    if (!uci || uci.length < 4) return null;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promo = uci.length >= 5 ? uci[4] : null;
    return this.makeMove(from, to, promo);
  }

  undo() {
    const last = this.history.pop();
    if (!last) return null;
    const count = this.positionCounts.get(last.posKey) || 1;
    if (count <= 1) this.positionCounts.delete(last.posKey);
    else this.positionCounts.set(last.posKey, count - 1);
    this._undoRaw(last, last.prevState);
    return last;
  }

  isInsufficientMaterial() {
    const pieces = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = this.board[r][c];
        if (!p || pieceType(p) === 'k') continue;
        pieces.push({ p, t: pieceType(p), color: pieceColor(p), sqColor: (r + c) % 2 });
      }
    }
    if (pieces.length === 0) return true;
    if (pieces.length === 1 && (pieces[0].t === 'n' || pieces[0].t === 'b')) return true;
    if (
      pieces.length === 2 &&
      pieces[0].t === 'b' &&
      pieces[1].t === 'b' &&
      pieces[0].color !== pieces[1].color &&
      pieces[0].sqColor === pieces[1].sqColor
    ) {
      return true;
    }
    return false;
  }

  isThreefoldRepetition() {
    const key = this._positionKey();
    return (this.positionCounts.get(key) || 0) >= 3;
  }

  getGameStatus() {
    const legal = this.getLegalMoves();
    const inCheck = this.isInCheck(this.turn);

    if (legal.length === 0) {
      if (inCheck) {
        const winner = opposite(this.turn);
        return {
          over: true,
          type: 'checkmate',
          result: winner === 'w' ? '1-0' : '0-1',
          winner,
          reason: winner === 'w' ? 'Mot! Oqlar g‘alaba qozondi' : 'Mot! Qoralar g‘alaba qozondi',
          inCheck: true,
        };
      }
      return {
        over: true,
        type: 'stalemate',
        result: '1/2-1/2',
        winner: null,
        reason: 'Pat! Durang natija',
        inCheck: false,
      };
    }

    if (this.halfmoveClock >= 100) {
      return {
        over: true,
        type: 'fifty_move',
        result: '1/2-1/2',
        winner: null,
        reason: '50 yurish qoidasi bo‘yicha durang',
        inCheck,
      };
    }

    if (this.isThreefoldRepetition()) {
      return {
        over: true,
        type: 'repetition',
        result: '1/2-1/2',
        winner: null,
        reason: 'Uch marta takrorlanish bo‘yicha durang',
        inCheck,
      };
    }

    if (this.isInsufficientMaterial()) {
      return {
        over: true,
        type: 'insufficient',
        result: '1/2-1/2',
        winner: null,
        reason: 'Mot qilish uchun dona yetarli emas (durang)',
        inCheck,
      };
    }

    return {
      over: false,
      type: inCheck ? 'check' : 'active',
      result: null,
      winner: null,
      reason: inCheck ? 'Shox!' : null,
      inCheck,
    };
  }

  getCapturedAndMaterial() {
    const start = { P: 8, N: 2, B: 2, R: 2, Q: 1, p: 8, n: 2, b: 2, r: 2, q: 1 };
    const current = { P: 0, N: 0, B: 0, R: 0, Q: 0, p: 0, n: 0, b: 0, r: 0, q: 0 };
    let whiteMat = 0, blackMat = 0;

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = this.board[r][c];
        if (!p || pieceType(p) === 'k') continue;
        current[p] = (current[p] || 0) + 1;
        if (pieceColor(p) === 'w') whiteMat += PIECE_VALUES[pieceType(p)];
        else blackMat += PIECE_VALUES[pieceType(p)];
      }
    }

    const capturedByWhite = []; // black pieces missing
    const capturedByBlack = []; // white pieces missing
    for (const t of ['q', 'r', 'b', 'n', 'p']) {
      const missB = Math.max(0, start[t] - (current[t] || 0));
      for (let i = 0; i < missB; i++) capturedByWhite.push(t);
      const wt = t.toUpperCase();
      const missW = Math.max(0, start[wt] - (current[wt] || 0));
      for (let i = 0; i < missW; i++) capturedByBlack.push(wt);
    }

    return {
      capturedByWhite,
      capturedByBlack,
      whiteAdvantage: whiteMat - blackMat,
      blackAdvantage: blackMat - whiteMat,
    };
  }

  getLastMove() {
    return this.history.length > 0 ? this.history[this.history.length - 1] : null;
  }

  getSanList() {
    return this.history.map((m) => m.san);
  }
}
