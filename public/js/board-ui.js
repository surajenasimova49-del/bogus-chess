/**
 * Bogus Chess — Interactive SVG Chessboard & Custom Staunton Vector Pieces
 * Supports pointer drag-and-drop (mouse + touch), click-to-move, legal move hints,
 * last-move highlight, check glow, promotion picker modal, right-click highlight,
 * smooth move animation, and board flipping.
 */

import { FILES, RANKS, pieceColor, pieceType, sqToRC, rcToSq } from './chess-engine.js';

// Clean, high-contrast Staunton vector SVG pieces (100% inline, zero external assets)
const PIECE_SVGS = {
  K: `<g fill="#FFFFFF" stroke="#181226" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M22.5 11.63V6M20 8h5" stroke-width="2.2"/>
        <path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5"/>
        <path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z"/>
        <path d="M11.5 30c5.5-3 15.5-3 21 0M11.5 33.5c5.5-3 15.5-3 21 0M11.5 37c5.5-3 15.5-3 21 0" fill="none"/>
      </g>`,
  Q: `<g fill="#FFFFFF" stroke="#181226" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="6" cy="12" r="2.2"/><circle cx="14" cy="9" r="2.2"/><circle cx="22.5" cy="7.5" r="2.4"/><circle cx="31" cy="9" r="2.2"/><circle cx="39" cy="12" r="2.2"/>
        <path d="M9 26c8.5-1.5 21-1.5 27 0l2-12-7 11V11l-5.5 13.5-3-15-3 15-5.5-13.5V25L7 14l2 12z"/>
        <path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"/>
        <path d="M11.5 30c3.5-1 18.5-1 22 0M12 33.5c6-1 15-1 21 0" fill="none"/>
      </g>`,
  R: `<g fill="#FFFFFF" stroke="#181226" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M9 39h27v-3H9v3zM12 36v-4h21v4H12zM11 14V9h4v2h5V9h5v2h5V9h4v5"/>
        <path d="M34 14l-3 3H14l-3-3"/>
        <path d="M31 17v12.5H14V17"/>
        <path d="M31 29.5l1.5 2.5h-20l1.5-2.5"/>
        <path d="M11 14h23" fill="none"/>
      </g>`,
  B: `<g fill="#FFFFFF" stroke="#181226" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.35.49-2.32.47-3-.5 1.35-1.94 3-2 3-2z"/>
        <path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/>
        <circle cx="22.5" cy="8" r="2.5"/>
        <path d="M17.5 26h10M15 30h15M22.5 15.5v5M20 18h5" fill="none"/>
      </g>`,
  N: `<g fill="#FFFFFF" stroke="#181226" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21"/>
        <path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.04-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.99-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.99 2.5-3c1 0 1 3 1 3"/>
        <circle cx="9.5" cy="25.5" r="0.8" fill="#181226"/>
        <circle cx="15" cy="15.5" r="1.1" fill="#181226"/>
      </g>`,
  P: `<g fill="#FFFFFF" stroke="#181226" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z"/>
      </g>`,

  k: `<g fill="#19132B" stroke="#E8D8FF" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round">
        <path d="M22.5 11.63V6M20 8h5" stroke="#D4AF37" stroke-width="2.1"/>
        <path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5" fill="#23193C"/>
        <path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z"/>
        <path d="M11.5 30c5.5-3 15.5-3 21 0M11.5 33.5c5.5-3 15.5-3 21 0M11.5 37c5.5-3 15.5-3 21 0" fill="none" stroke="#D4AF37" stroke-opacity="0.72" stroke-width="1.2"/>
      </g>`,
  q: `<g fill="#19132B" stroke="#E8D8FF" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="6" cy="12" r="2.2" fill="#D4AF37" stroke="none"/><circle cx="14" cy="9" r="2.2" fill="#D4AF37" stroke="none"/><circle cx="22.5" cy="7.5" r="2.4" fill="#D4AF37" stroke="none"/><circle cx="31" cy="9" r="2.2" fill="#D4AF37" stroke="none"/><circle cx="39" cy="12" r="2.2" fill="#D4AF37" stroke="none"/>
        <path d="M9 26c8.5-1.5 21-1.5 27 0l2-12-7 11V11l-5.5 13.5-3-15-3 15-5.5-13.5V25L7 14l2 12z"/>
        <path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"/>
        <path d="M11.5 30c3.5-1 18.5-1 22 0M12 33.5c6-1 15-1 21 0" fill="none" stroke="#D4AF37" stroke-opacity="0.72" stroke-width="1.2"/>
      </g>`,
  r: `<g fill="#19132B" stroke="#E8D8FF" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round">
        <path d="M9 39h27v-3H9v3zM12 36v-4h21v4H12zM11 14V9h4v2h5V9h5v2h5V9h4v5"/>
        <path d="M34 14l-3 3H14l-3-3"/>
        <path d="M31 17v12.5H14V17"/>
        <path d="M31 29.5l1.5 2.5h-20l1.5-2.5"/>
        <path d="M11 14h23M14 29.5h17" fill="none" stroke="#D4AF37" stroke-opacity="0.65" stroke-width="1.2"/>
      </g>`,
  b: `<g fill="#19132B" stroke="#E8D8FF" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round">
        <path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.35.49-2.32.47-3-.5 1.35-1.94 3-2 3-2z"/>
        <path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/>
        <circle cx="22.5" cy="8" r="2.5" fill="#D4AF37" stroke="none"/>
        <path d="M17.5 26h10M15 30h15M22.5 15.5v5M20 18h5" fill="none" stroke="#D4AF37" stroke-opacity="0.72" stroke-width="1.2"/>
      </g>`,
  n: `<g fill="#19132B" stroke="#E8D8FF" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round">
        <path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21"/>
        <path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.04-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.99-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.99 2.5-3c1 0 1 3 1 3"/>
        <circle cx="9.5" cy="25.5" r="0.9" fill="#D4AF37" stroke="none"/>
        <circle cx="15" cy="15.5" r="1.2" fill="#D4AF37" stroke="none"/>
      </g>`,
  p: `<g fill="#19132B" stroke="#E8D8FF" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round">
        <path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z"/>
      </g>`,
};

export function renderPieceSvg(piece, className = 'chess-piece-svg') {
  const inner = PIECE_SVGS[piece];
  if (!inner) return '';
  return `<svg class="${className}" viewBox="0 0 45 45" aria-hidden="true">${inner}</svg>`;
}

export class ChessBoardUI {
  constructor(container, options = {}) {
    this.container = container;
    this.engine = options.engine || null;
    this.orientation = options.orientation || 'w';
    this.interactive = options.interactive !== false;
    this.allowedColor = options.allowedColor || null; // 'w' | 'b' | null (both)
    this.onMove = options.onMove || (() => {});
    this.onSelect = options.onSelect || (() => {});

    this.selectedSquare = null;
    this.legalTargets = [];
    this.lastMove = null;
    this.markedSquares = new Set();
    this.dragging = null;
    this.promoModal = null;
    this.isReviewMode = false;

    this._buildDom();
    this._bindEvents();
  }

  _buildDom() {
    this.container.innerHTML = '';
    this.wrapper = document.createElement('div');
    this.wrapper.className = 'bc-board-wrapper';

    this.boardEl = document.createElement('div');
    this.boardEl.className = 'bc-board';
    this.squares = {};

    for (let i = 0; i < 64; i++) {
      const sqEl = document.createElement('div');
      sqEl.className = 'bc-square';
      this.boardEl.appendChild(sqEl);
    }

    this.wrapper.appendChild(this.boardEl);
    this.container.appendChild(this.wrapper);
    this.render();
  }

  setEngine(engine) {
    this.engine = engine;
    this.selectedSquare = null;
    this.legalTargets = [];
    this.markedSquares.clear();
    this.render();
  }

  setOrientation(color) {
    this.orientation = color === 'b' ? 'b' : 'w';
    this.render();
  }

  flip() {
    this.orientation = this.orientation === 'w' ? 'b' : 'w';
    this.render();
  }

  setLastMove(move) {
    this.lastMove = move ? { from: move.from, to: move.to } : null;
  }

  setAllowedColor(color) {
    this.allowedColor = color;
  }

  setInteractive(flag) {
    this.interactive = Boolean(flag);
    this.boardEl.classList.toggle('is-locked', !this.interactive);
    if (!this.interactive) {
      this.selectedSquare = null;
      this.legalTargets = [];
    }
    this.render();
  }

  _squareAtPoint(clientX, clientY) {
    const rect = this.boardEl.getBoundingClientRect();
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
      return null;
    }
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const colIdx = Math.min(7, Math.max(0, Math.floor((x / rect.width) * 8)));
    const rowIdx = Math.min(7, Math.max(0, Math.floor((y / rect.height) * 8)));
    const r = this.orientation === 'w' ? rowIdx : 7 - rowIdx;
    const c = this.orientation === 'w' ? colIdx : 7 - colIdx;
    return rcToSq(r, c);
  }

  _canPickPiece(sq) {
    if (!this.interactive || this.isReviewMode || !this.engine) return false;
    const p = this.engine.getPieceAt(sq);
    if (!p) return false;
    const col = pieceColor(p);
    if (col !== this.engine.turn) return false;
    if (this.allowedColor && col !== this.allowedColor) return false;
    return true;
  }

  _tryMove(from, to) {
    if (!this.engine || !from || !to || from === to) return false;
    const matching = this.engine.getLegalMoves(from).filter((m) => m.to === to);
    if (matching.length === 0) return false;

    if (matching.some((m) => m.promotion)) {
      this._openPromotionPicker(from, to, this.engine.turn);
      return true;
    }

    this.selectedSquare = null;
    this.legalTargets = [];
    this.markedSquares.clear();
    this.onMove({ from, to, promotion: null });
    return true;
  }

  _openPromotionPicker(from, to, color) {
    this._closePromotionPicker();
    const overlay = document.createElement('div');
    overlay.className = 'bc-promo-overlay';
    const box = document.createElement('div');
    box.className = 'bc-promo-box';

    const title = document.createElement('div');
    title.className = 'bc-promo-title';
    title.textContent = 'Piyodani almashtirish';
    box.appendChild(title);

    const grid = document.createElement('div');
    grid.className = 'bc-promo-grid';

    const choices = [
      { key: 'q', label: 'Farzin' },
      { key: 'r', label: 'Rux' },
      { key: 'b', label: 'Fil' },
      { key: 'n', label: 'Ot' },
    ];

    for (const ch of choices) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bc-promo-btn';
      const pieceChar = color === 'w' ? ch.key.toUpperCase() : ch.key;
      btn.innerHTML = `${renderPieceSvg(pieceChar)}<span>${ch.label}</span>`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this._closePromotionPicker();
        this.selectedSquare = null;
        this.legalTargets = [];
        this.onMove({ from, to, promotion: ch.key });
      });
      grid.appendChild(btn);
    }

    overlay.addEventListener('click', () => {
      this._closePromotionPicker();
      this.selectedSquare = null;
      this.legalTargets = [];
      this.render();
    });

    box.appendChild(grid);
    overlay.appendChild(box);
    this.wrapper.appendChild(overlay);
    this.promoModal = overlay;
  }

  _closePromotionPicker() {
    if (this.promoModal) {
      this.promoModal.remove();
      this.promoModal = null;
    }
  }

  _bindEvents() {
    // Prevent native image drag and context menu on board
    this.boardEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const sq = this._squareAtPoint(e.clientX, e.clientY);
      if (!sq) return;
      if (this.markedSquares.has(sq)) this.markedSquares.delete(sq);
      else this.markedSquares.add(sq);
      this.render();
    });

    this.boardEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (this.promoModal) return;

      const sq = this._squareAtPoint(e.clientX, e.clientY);
      if (!sq) return;
      this.markedSquares.clear();

      // If a square is already selected and user clicks a legal destination
      if (this.selectedSquare && this.legalTargets.includes(sq)) {
        this._tryMove(this.selectedSquare, sq);
        return;
      }

      if (this._canPickPiece(sq)) {
        const piece = this.engine.getPieceAt(sq);
        const alreadySame = this.selectedSquare === sq;
        this.selectedSquare = sq;
        this.legalTargets = [...new Set(this.engine.getLegalMoves(sq).map((m) => m.to))];
        if (!alreadySame) this.onSelect(sq, piece);
        this.render();

        // Start drag ghost
        const ghost = document.createElement('div');
        ghost.className = 'bc-drag-ghost';
        ghost.innerHTML = renderPieceSvg(piece);
        document.body.appendChild(ghost);
        this._moveGhost(ghost, e.clientX, e.clientY);

        const sqEl = this.boardEl.querySelector(`[data-square="${sq}"] .bc-piece`);
        if (sqEl) sqEl.classList.add('is-dragging-source');

        this.dragging = { from: sq, ghost, startX: e.clientX, startY: e.clientY, moved: false };
        this.boardEl.setPointerCapture(e.pointerId);
      } else {
        this.selectedSquare = null;
        this.legalTargets = [];
        this.render();
      }
    });

    this.boardEl.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dist = Math.hypot(e.clientX - this.dragging.startX, e.clientY - this.dragging.startY);
      if (dist > 4) this.dragging.moved = true;
      this._moveGhost(this.dragging.ghost, e.clientX, e.clientY);

      const hoverSq = this._squareAtPoint(e.clientX, e.clientY);
      this.boardEl.querySelectorAll('.bc-square.is-drop-hover').forEach((el) => el.classList.remove('is-drop-hover'));
      if (hoverSq) {
        const el = this.boardEl.querySelector(`[data-square="${hoverSq}"]`);
        if (el) el.classList.add('is-drop-hover');
      }
    });

    const endDrag = (e) => {
      if (!this.dragging) return;
      const { from, ghost, moved } = this.dragging;
      ghost.remove();
      this.dragging = null;
      this.boardEl.querySelectorAll('.bc-square.is-drop-hover').forEach((el) => el.classList.remove('is-drop-hover'));
      const source = this.boardEl.querySelector('.bc-piece.is-dragging-source');
      if (source) source.classList.remove('is-dragging-source');

      if (moved) {
        const to = this._squareAtPoint(e.clientX, e.clientY);
        if (to && this.legalTargets.includes(to)) {
          this._tryMove(from, to);
          return;
        }
      }
      this.render();
    };

    this.boardEl.addEventListener('pointerup', endDrag);
    this.boardEl.addEventListener('pointercancel', endDrag);
  }

  _moveGhost(ghost, x, y) {
    const size = Math.max(46, Math.min(84, this.boardEl.getBoundingClientRect().width / 7.5));
    ghost.style.width = `${size}px`;
    ghost.style.height = `${size}px`;
    ghost.style.left = `${x - size / 2}px`;
    ghost.style.top = `${y - size / 2}px`;
  }

  render() {
    if (!this.boardEl) return;
    const cells = this.boardEl.children;
    const inCheckColor = this.engine && this.engine.isInCheck(this.engine.turn) ? this.engine.turn : null;
    const checkKingPos = inCheckColor ? this.engine.findKing(inCheckColor) : null;
    const checkSq = checkKingPos ? rcToSq(checkKingPos[0], checkKingPos[1]) : null;
    const last = this.lastMove || (this.engine ? this.engine.getLastMove() : null);

    let idx = 0;
    for (let vr = 0; vr < 8; vr++) {
      for (let vc = 0; vc < 8; vc++) {
        const r = this.orientation === 'w' ? vr : 7 - vr;
        const c = this.orientation === 'w' ? vc : 7 - vc;
        const sq = rcToSq(r, c);
        const isLight = (r + c) % 2 === 0;
        const cell = cells[idx++];

        cell.dataset.square = sq;
        cell.className = `bc-square ${isLight ? 'is-light' : 'is-dark'}`;
        if (this.selectedSquare === sq) cell.classList.add('is-selected');
        if (last && (last.from === sq || last.to === sq)) cell.classList.add('is-last-move');
        if (checkSq === sq) cell.classList.add('is-in-check');
        if (this.markedSquares.has(sq)) cell.classList.add('is-marked');

        const piece = this.engine ? this.engine.board[r][c] : null;
        const isLegalTarget = this.legalTargets.includes(sq);

        let html = '';
        // Rank labels on left edge
        if (vc === 0) {
          html += `<span class="bc-coord bc-coord-rank">${RANKS[r]}</span>`;
        }
        // File labels on bottom edge
        if (vr === 7) {
          html += `<span class="bc-coord bc-coord-file">${FILES[c]}</span>`;
        }
        if (piece) {
          const canMove = this._canPickPiece(sq);
          html += `<div class="bc-piece ${canMove ? 'is-movable' : ''}">${renderPieceSvg(piece)}</div>`;
        }
        if (isLegalTarget) {
          html += piece
            ? '<span class="bc-capture-ring"></span>'
            : '<span class="bc-move-dot"></span>';
        }
        cell.innerHTML = html;
      }
    }
  }
}
