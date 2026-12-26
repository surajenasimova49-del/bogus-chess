#!/usr/bin/env python3
"""
Bogus Chess — Backend Server
Zero-dependency Python 3 server featuring:
- Static file serving with path-traversal protection & clean security headers
- SQLite database (users, sessions, games, tournaments, tournament_players, puzzle_progress)
- PBKDF2-HMAC-SHA256 salted password authentication + session tokens
- Real-time Online Matchmaking & Friend Rooms via Server-Sent Events (SSE)
- FIDE-style ELO calculation & history tracking
- Leaderboard & Tournament management API
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import mimetypes
import os
import queue
import random
import re
import secrets
import sqlite3
import string
import threading
import time
from http import cookies
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import parse_qs, unquote, urlparse

BASE_DIR = Path(__file__).resolve().parent
PUBLIC_DIR = BASE_DIR / "public"
DB_PATH = BASE_DIR / "bogus_chess.db"

HOST = os.environ.get("BOGUS_CHESS_HOST", "127.0.0.1")
PORT = int(os.environ.get("BOGUS_CHESS_PORT", "8080"))

# ---------------------------------------------------------------------------
# Security / Password helpers
# ---------------------------------------------------------------------------

def hash_password(password: str, salt: Optional[str] = None) -> Tuple[str, str]:
    if salt is None:
        salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return salt, dk.hex()


def verify_password(password: str, salt: str, expected_hex: str) -> bool:
    _, computed = hash_password(password, salt)
    return hmac.compare_digest(computed, expected_hex)


def sanitize_username(name: str) -> str:
    return re.sub(r"\s+", " ", (name or "").strip())


def compute_elo_delta(rating_a: int, rating_b: int, score_a: float, games_a: int) -> int:
    if games_a < 30:
        k = 32
    elif rating_a >= 2200:
        k = 16
    else:
        k = 24
    expected_a = 1.0 / (1.0 + 10.0 ** ((rating_b - rating_a) / 400.0))
    return round(k * (score_a - expected_a))


def make_room_code() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "".join(secrets.choice(alphabet) for _ in range(6))


def now_iso() -> str:
    return time.strftime("%Y-%m-%d %H:%M:%S", time.localtime())


def now_ts() -> float:
    return time.time()


# ---------------------------------------------------------------------------
# Database Layer (thread-safe SQLite)
# ---------------------------------------------------------------------------

db_lock = threading.Lock()


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


def init_db() -> None:
    with db_lock:
        conn = get_conn()
        try:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
                    email TEXT UNIQUE COLLATE NOCASE,
                    password_salt TEXT NOT NULL,
                    password_hash TEXT NOT NULL,
                    avatar TEXT NOT NULL DEFAULT 'crown',
                    elo INTEGER NOT NULL DEFAULT 1200,
                    peak_elo INTEGER NOT NULL DEFAULT 1200,
                    games_played INTEGER NOT NULL DEFAULT 0,
                    wins INTEGER NOT NULL DEFAULT 0,
                    losses INTEGER NOT NULL DEFAULT 0,
                    draws INTEGER NOT NULL DEFAULT 0,
                    puzzles_solved INTEGER NOT NULL DEFAULT 0,
                    elo_history TEXT NOT NULL DEFAULT '[1200]',
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS sessions (
                    token TEXT PRIMARY KEY,
                    user_id INTEGER NOT NULL,
                    created_at REAL NOT NULL,
                    expires_at REAL NOT NULL,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS games (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    room_code TEXT,
                    mode TEXT NOT NULL,
                    time_control TEXT NOT NULL,
                    white_user_id INTEGER,
                    black_user_id INTEGER,
                    white_name TEXT NOT NULL,
                    black_name TEXT NOT NULL,
                    white_elo_before INTEGER,
                    black_elo_before INTEGER,
                    white_elo_delta INTEGER DEFAULT 0,
                    black_elo_delta INTEGER DEFAULT 0,
                    result TEXT NOT NULL,
                    reason TEXT NOT NULL,
                    moves_json TEXT NOT NULL DEFAULT '[]',
                    final_fen TEXT NOT NULL DEFAULT '',
                    rated INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (white_user_id) REFERENCES users(id) ON DELETE SET NULL,
                    FOREIGN KEY (black_user_id) REFERENCES users(id) ON DELETE SET NULL
                );

                CREATE TABLE IF NOT EXISTS tournaments (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL,
                    description TEXT NOT NULL,
                    time_control TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'upcoming',
                    max_players INTEGER NOT NULL DEFAULT 16,
                    prize TEXT NOT NULL DEFAULT 'Bogus Gold Kubogi',
                    start_time TEXT NOT NULL,
                    winner_name TEXT,
                    created_by TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS tournament_players (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    tournament_id INTEGER NOT NULL,
                    user_id INTEGER,
                    player_name TEXT NOT NULL,
                    elo INTEGER NOT NULL DEFAULT 1200,
                    points REAL NOT NULL DEFAULT 0,
                    wins INTEGER NOT NULL DEFAULT 0,
                    draws INTEGER NOT NULL DEFAULT 0,
                    losses INTEGER NOT NULL DEFAULT 0,
                    buchholz REAL NOT NULL DEFAULT 0,
                    UNIQUE (tournament_id, player_name),
                    FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS puzzle_progress (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL,
                    puzzle_id TEXT NOT NULL,
                    solved_at TEXT NOT NULL,
                    UNIQUE (user_id, puzzle_id),
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                );
                """
            )
            seed_demo_data(conn)
            conn.commit()
        finally:
            conn.close()


def seed_demo_data(conn: sqlite3.Connection) -> None:
    count = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
    if count == 0:
        demo_players = [
            ("Nodirbek_GM", "crown", 2540, 2595, 184, 128, 22, 34, 96, [2310, 2365, 2410, 2450, 2498, 2520, 2540]),
            ("Shahboz_Pro", "knight", 2385, 2420, 142, 95, 25, 22, 74, [2150, 2210, 2260, 2305, 2350, 2370, 2385]),
            ("Madina_Queen", "queen", 2210, 2245, 118, 76, 24, 18, 63, [1980, 2040, 2095, 2130, 2175, 2200, 2210]),
            ("Azizbek_King", "king", 2065, 2110, 105, 64, 26, 15, 51, [1890, 1930, 1975, 2010, 2045, 2055, 2065]),
            ("Dilshod_Tactic", "rook", 1920, 1955, 89, 52, 23, 14, 48, [1740, 1795, 1830, 1870, 1895, 1910, 1920]),
            ("Gulnora_Bishop", "bishop", 1785, 1820, 74, 43, 21, 10, 42, [1620, 1665, 1705, 1740, 1765, 1775, 1785]),
            ("Jasur_Blitz", "knight", 1640, 1690, 62, 34, 19, 9, 31, [1490, 1525, 1560, 1595, 1620, 1630, 1640]),
            ("Sevara_Star", "queen", 1515, 1540, 48, 26, 15, 7, 25, [1380, 1410, 1445, 1470, 1495, 1505, 1515]),
            ("Temur_Chess", "rook", 1390, 1425, 36, 19, 12, 5, 18, [1260, 1295, 1320, 1345, 1370, 1380, 1390]),
            ("Umidjon_New", "pawn", 1265, 1290, 21, 11, 7, 3, 12, [1200, 1218, 1230, 1245, 1252, 1260, 1265]),
        ]
        # Random unguessable password for leaderboard showcase profiles
        for uname, avatar, elo, peak, gp, w, l, d, pz, hist in demo_players:
            salt, ph = hash_password(secrets.token_hex(24))
            conn.execute(
                """
                INSERT INTO users (username, email, password_salt, password_hash, avatar, elo, peak_elo,
                                   games_played, wins, losses, draws, puzzles_solved, elo_history, created_at)
                VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (uname, salt, ph, avatar, elo, peak, gp, w, l, d, pz, json.dumps(hist), now_iso()),
            )

    t_count = conn.execute("SELECT COUNT(*) FROM tournaments").fetchone()[0]
    if t_count == 0:
        demo_tournaments = [
            (
                "Bogus Chess Oltin Kubogi",
                "Haftalik rapid turniri. Shveysariya tizimida 7 tur, eng kuchli o‘yinchilar o‘rtasida bosh sovrin uchun kurash.",
                "10+0",
                "active",
                32,
                "500 000 so‘m + Oltin nishon",
                "2026-12-26 18:00",
                None,
                "Bogus Chess",
            ),
            (
                "Tungi Blits Chempionati",
                "Tezkor fikrlash va aniq taktika muxlislari uchun 3+2 blits turniri.",
                "3+2",
                "upcoming",
                24,
                "Bogus Violet Kubogi",
                "2026-12-28 21:00",
                None,
                "Bogus Chess",
            ),
            (
                "Yangi Boshlovchilar Ligasi",
                "1500 ELO gacha bo‘lgan shaxmatchilar uchun qiziqarli va adolatli musobaqa.",
                "10+5",
                "upcoming",
                16,
                "Premium Profil Nishoni",
                "2026-12-30 17:00",
                None,
                "Bogus Chess",
            ),
            (
                "Qishki Grossmeyster Open",
                "Yakunlangan nufuzli turnir. Barcha partiyalar va yakuniy jadval saqlangan.",
                "5+0",
                "finished",
                16,
                "Bogus Crown Kubogi",
                "2026-12-20 19:00",
                "Nodirbek_GM",
                "Bogus Chess",
            ),
        ]
        for row in demo_tournaments:
            cur = conn.execute(
                """
                INSERT INTO tournaments (title, description, time_control, status, max_players,
                                         prize, start_time, winner_name, created_by, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (*row, now_iso()),
            )
            tid = cur.lastrowid
            if row[3] == "active":
                standings = [
                    ("Nodirbek_GM", 2540, 5.5, 5, 1, 0, 21.5),
                    ("Shahboz_Pro", 2385, 5.0, 4, 2, 0, 20.0),
                    ("Madina_Queen", 2210, 4.5, 4, 1, 1, 18.5),
                    ("Azizbek_King", 2065, 4.0, 3, 2, 1, 17.0),
                    ("Dilshod_Tactic", 1920, 3.5, 3, 1, 2, 15.5),
                    ("Gulnora_Bishop", 1785, 3.0, 3, 0, 3, 14.0),
                ]
            elif row[3] == "finished":
                standings = [
                    ("Nodirbek_GM", 2540, 6.5, 6, 1, 0, 27.0),
                    ("Shahboz_Pro", 2385, 5.5, 5, 1, 1, 25.5),
                    ("Madina_Queen", 2210, 5.0, 4, 2, 1, 23.0),
                    ("Azizbek_King", 2065, 4.0, 4, 0, 3, 21.0),
                    ("Dilshod_Tactic", 1920, 3.5, 3, 1, 3, 18.5),
                ]
            elif "Yangi" in row[0]:
                standings = [
                    ("Temur_Chess", 1390, 0.0, 0, 0, 0, 0.0),
                    ("Umidjon_New", 1265, 0.0, 0, 0, 0, 0.0),
                ]
            else:
                standings = [
                    ("Shahboz_Pro", 2385, 0.0, 0, 0, 0, 0.0),
                    ("Jasur_Blitz", 1640, 0.0, 0, 0, 0, 0.0),
                    ("Sevara_Star", 1515, 0.0, 0, 0, 0, 0.0),
                ]
            for name, elo, pts, w, d, l, bh in standings:
                conn.execute(
                    """
                    INSERT OR IGNORE INTO tournament_players
                    (tournament_id, user_id, player_name, elo, points, wins, draws, losses, buchholz)
                    VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (tid, name, elo, pts, w, d, l, bh),
                )


def user_public_dict(row: sqlite3.Row) -> Dict[str, Any]:
    hist = []
    try:
        hist = json.loads(row["elo_history"] or "[1200]")
    except Exception:
        hist = [row["elo"]]
    return {
        "id": row["id"],
        "username": row["username"],
        "email": row["email"],
        "avatar": row["avatar"],
        "elo": row["elo"],
        "peak_elo": row["peak_elo"],
        "games_played": row["games_played"],
        "wins": row["wins"],
        "losses": row["losses"],
        "draws": row["draws"],
        "puzzles_solved": row["puzzles_solved"],
        "elo_history": hist,
        "created_at": row["created_at"],
    }


def record_game_and_update_elo(
    *,
    room_code: Optional[str],
    mode: str,
    time_control: str,
    white_user_id: Optional[int],
    black_user_id: Optional[int],
    white_name: str,
    black_name: str,
    result: str,  # "1-0", "0-1", "1/2-1/2"
    reason: str,
    moves: List[Any],
    final_fen: str,
    rated: bool,
    opponent_ref_elo: Optional[int] = None,
) -> Dict[str, Any]:
    with db_lock:
        conn = get_conn()
        try:
            w_row = conn.execute("SELECT * FROM users WHERE id = ?", (white_user_id,)).fetchone() if white_user_id else None
            b_row = conn.execute("SELECT * FROM users WHERE id = ?", (black_user_id,)).fetchone() if black_user_id else None

            w_elo_before = w_row["elo"] if w_row else (opponent_ref_elo or 1200)
            b_elo_before = b_row["elo"] if b_row else (opponent_ref_elo or 1200)
            w_delta = 0
            b_delta = 0

            if result == "1-0":
                w_score, b_score = 1.0, 0.0
            elif result == "0-1":
                w_score, b_score = 0.0, 1.0
            else:
                w_score, b_score = 0.5, 0.5

            if rated:
                if w_row and b_row and w_row["id"] != b_row["id"]:
                    w_delta = compute_elo_delta(w_elo_before, b_elo_before, w_score, w_row["games_played"])
                    b_delta = compute_elo_delta(b_elo_before, w_elo_before, b_score, b_row["games_played"])
                elif w_row and not b_row and opponent_ref_elo is not None:
                    w_delta = compute_elo_delta(w_elo_before, opponent_ref_elo, w_score, w_row["games_played"])
                elif b_row and not w_row and opponent_ref_elo is not None:
                    b_delta = compute_elo_delta(b_elo_before, opponent_ref_elo, b_score, b_row["games_played"])

            def apply_user_update(row: sqlite3.Row, score: float, delta: int) -> None:
                new_elo = max(400, row["elo"] + delta)
                peak = max(row["peak_elo"], new_elo)
                gp = row["games_played"] + 1
                wins = row["wins"] + (1 if score == 1.0 else 0)
                losses = row["losses"] + (1 if score == 0.0 else 0)
                draws = row["draws"] + (1 if score == 0.5 else 0)
                try:
                    hist = json.loads(row["elo_history"] or "[]")
                except Exception:
                    hist = []
                hist.append(new_elo)
                if len(hist) > 40:
                    hist = hist[-40:]
                conn.execute(
                    """
                    UPDATE users
                    SET elo=?, peak_elo=?, games_played=?, wins=?, losses=?, draws=?, elo_history=?
                    WHERE id=?
                    """,
                    (new_elo, peak, gp, wins, losses, draws, json.dumps(hist), row["id"]),
                )

            if w_row and (not b_row or w_row["id"] != b_row["id"]):
                apply_user_update(w_row, w_score, w_delta if rated else 0)
            if b_row and (not w_row or w_row["id"] != b_row["id"]):
                apply_user_update(b_row, b_score, b_delta if rated else 0)

            cur = conn.execute(
                """
                INSERT INTO games (room_code, mode, time_control, white_user_id, black_user_id,
                                   white_name, black_name, white_elo_before, black_elo_before,
                                   white_elo_delta, black_elo_delta, result, reason,
                                   moves_json, final_fen, rated, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    room_code,
                    mode,
                    time_control,
                    white_user_id,
                    black_user_id,
                    white_name,
                    black_name,
                    w_elo_before,
                    b_elo_before,
                    w_delta,
                    b_delta,
                    result,
                    reason,
                    json.dumps(moves),
                    final_fen,
                    1 if rated else 0,
                    now_iso(),
                ),
            )
            conn.commit()
            return {
                "game_id": cur.lastrowid,
                "white_elo_delta": w_delta,
                "black_elo_delta": b_delta,
                "white_elo_after": max(400, w_elo_before + w_delta),
                "black_elo_after": max(400, b_elo_before + b_delta),
            }
        finally:
            conn.close()


# ---------------------------------------------------------------------------
# Real-Time Rooms & Matchmaking Manager (in-memory + SSE)
# ---------------------------------------------------------------------------

class Room:
    def __init__(self, code: str, time_control: str, rated: bool, creator: Dict[str, Any], preferred_color: str = "random"):
        self.code = code
        self.time_control = time_control
        self.rated = rated
        self.created_at = now_ts()
        self.status = "waiting"  # waiting | playing | finished
        self.fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
        self.moves: List[Dict[str, Any]] = []
        self.turn = "w"
        self.result: Optional[str] = None
        self.reason: Optional[str] = None
        self.draw_offer_by: Optional[str] = None
        self.elo_result: Optional[Dict[str, Any]] = None
        self.chat: List[Dict[str, Any]] = []
        self.lock = threading.Lock()
        self.subscribers: List[queue.Queue] = []

        # Parse time control (minutes+increment)
        base_ms, inc_ms = parse_time_control(time_control)
        self.base_ms = base_ms
        self.inc_ms = inc_ms
        self.white_time_ms = base_ms
        self.black_time_ms = base_ms
        self.last_move_ts: Optional[float] = None

        if preferred_color == "w":
            self.white = creator
            self.black = None
        elif preferred_color == "b":
            self.white = None
            self.black = creator
        else:
            if random.random() < 0.5:
                self.white = creator
                self.black = None
            else:
                self.white = None
                self.black = creator

    def to_dict(self) -> Dict[str, Any]:
        # Compute live remaining clock
        w_ms = self.white_time_ms
        b_ms = self.black_time_ms
        if self.status == "playing" and self.last_move_ts is not None and self.base_ms > 0:
            elapsed = (now_ts() - self.last_move_ts) * 1000.0
            if self.turn == "w":
                w_ms = max(0, int(w_ms - elapsed))
            else:
                b_ms = max(0, int(b_ms - elapsed))
        return {
            "code": self.code,
            "time_control": self.time_control,
            "rated": self.rated,
            "status": self.status,
            "white": self.white,
            "black": self.black,
            "fen": self.fen,
            "moves": self.moves,
            "turn": self.turn,
            "result": self.result,
            "reason": self.reason,
            "draw_offer_by": self.draw_offer_by,
            "white_time_ms": w_ms,
            "black_time_ms": b_ms,
            "base_ms": self.base_ms,
            "inc_ms": self.inc_ms,
            "elo_result": self.elo_result,
            "chat": self.chat[-30:],
        }

    def broadcast(self, event_type: str = "state") -> None:
        payload = json.dumps({"type": event_type, "room": self.to_dict()})
        dead = []
        for q in list(self.subscribers):
            try:
                q.put_nowait(payload)
            except Exception:
                dead.append(q)
        for q in dead:
            if q in self.subscribers:
                self.subscribers.remove(q)


def parse_time_control(tc: str) -> Tuple[int, int]:
    if not tc or tc == "unlimited":
        return 0, 0
    try:
        parts = tc.split("+")
        mins = float(parts[0])
        inc = float(parts[1]) if len(parts) > 1 else 0.0
        return int(mins * 60 * 1000), int(inc * 1000)
    except Exception:
        return 300_000, 0


class RoomManager:
    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.rooms: Dict[str, Room] = {}
        self.match_queue: List[Dict[str, Any]] = []  # {client_id, user_info, time_control, created_at, event, room_code}

    def cleanup_old(self) -> None:
        cutoff = now_ts() - 3 * 3600
        with self.lock:
            stale = [k for k, r in self.rooms.items() if r.created_at < cutoff and not r.subscribers]
            for k in stale:
                del self.rooms[k]
            q_cutoff = now_ts() - 120
            self.match_queue = [m for m in self.match_queue if m["created_at"] > q_cutoff and m["room_code"] is None]

    def create_room(self, time_control: str, rated: bool, player: Dict[str, Any], preferred_color: str = "random") -> Room:
        self.cleanup_old()
        with self.lock:
            code = make_room_code()
            while code in self.rooms:
                code = make_room_code()
            room = Room(code, time_control, rated, player, preferred_color)
            self.rooms[code] = room
            return room

    def get_room(self, code: str) -> Optional[Room]:
        with self.lock:
            return self.rooms.get((code or "").upper().strip())

    def join_queue(self, client_id: str, player: Dict[str, Any], time_control: str) -> Dict[str, Any]:
        self.cleanup_old()
        with self.lock:
            # Remove existing entry from same client
            self.match_queue = [m for m in self.match_queue if m["client_id"] != client_id]
            # Look for opponent with same time control
            for i, opp in enumerate(self.match_queue):
                if opp["time_control"] == time_control and opp["room_code"] is None:
                    self.match_queue.pop(i)
                    code = make_room_code()
                    while code in self.rooms:
                        code = make_room_code()
                    room = Room(code, time_control, True, opp["player"], "random")
                    if room.white is None:
                        room.white = player
                    else:
                        room.black = player
                    room.status = "playing"
                    room.last_move_ts = now_ts()
                    self.rooms[code] = room
                    opp["room_code"] = code
                    opp["event"].set()
                    return {"matched": True, "room": room.to_dict(), "color": "w" if room.white["client_id"] == client_id else "b"}
            entry = {
                "client_id": client_id,
                "player": player,
                "time_control": time_control,
                "created_at": now_ts(),
                "room_code": None,
                "event": threading.Event(),
            }
            self.match_queue.append(entry)
            return {"matched": False, "queued": True, "queue_size": len(self.match_queue)}

    def check_queue(self, client_id: str) -> Dict[str, Any]:
        with self.lock:
            for m in self.match_queue:
                if m["client_id"] == client_id:
                    return {"matched": False, "queued": True, "queue_size": len(self.match_queue)}
            # Check if client is already inside an active playing room
            for r in sorted(self.rooms.values(), key=lambda x: x.created_at, reverse=True):
                if r.status == "playing":
                    if r.white and r.white.get("client_id") == client_id:
                        return {"matched": True, "room": r.to_dict(), "color": "w"}
                    if r.black and r.black.get("client_id") == client_id:
                        return {"matched": True, "room": r.to_dict(), "color": "b"}
            return {"matched": False, "queued": False, "queue_size": len(self.match_queue)}

    def leave_queue(self, client_id: str) -> None:
        with self.lock:
            self.match_queue = [m for m in self.match_queue if m["client_id"] != client_id]

    def public_lobby(self) -> List[Dict[str, Any]]:
        self.cleanup_old()
        with self.lock:
            waiting = []
            for r in sorted(self.rooms.values(), key=lambda x: x.created_at, reverse=True):
                if r.status == "waiting":
                    creator = r.white or r.black
                    waiting.append({
                        "code": r.code,
                        "host": creator["name"] if creator else "O‘yinchi",
                        "elo": creator["elo"] if creator else 1200,
                        "time_control": r.time_control,
                        "rated": r.rated,
                    })
            return waiting[:20]

    def active_stats(self) -> Dict[str, int]:
        with self.lock:
            active_games = sum(1 for r in self.rooms.values() if r.status == "playing")
            waiting_rooms = sum(1 for r in self.rooms.values() if r.status == "waiting")
            queued = len(self.match_queue)
            return {"active_games": active_games, "waiting_rooms": waiting_rooms, "queued": queued}


room_manager = RoomManager()


# ---------------------------------------------------------------------------
# HTTP Request Handler
# ---------------------------------------------------------------------------

class BogusChessHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:
        # Clean concise log
        pass

    def send_security_headers(self) -> None:
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")

    def send_json(self, data: Any, status: int = 200, extra_headers: Optional[Dict[str, str]] = None) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_security_headers()
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def read_json_body(self) -> Dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0:
            return {}
        if length > 2_000_000:
            raise ValueError("So‘rov hajmi juda katta")
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def get_session_token(self) -> Optional[str]:
        auth = self.headers.get("Authorization", "")
        if auth.startswith("Bearer "):
            return auth[7:].strip()
        cookie_header = self.headers.get("Cookie", "")
        if cookie_header:
            c = cookies.SimpleCookie()
            try:
                c.load(cookie_header)
                if "bc_session" in c:
                    return c["bc_session"].value
            except Exception:
                pass
        return None

    def get_current_user(self) -> Optional[sqlite3.Row]:
        token = self.get_session_token()
        if not token:
            return None
        with db_lock:
            conn = get_conn()
            try:
                row = conn.execute(
                    """
                    SELECT u.* FROM sessions s
                    JOIN users u ON u.id = s.user_id
                    WHERE s.token = ? AND s.expires_at > ?
                    """,
                    (token, now_ts()),
                ).fetchone()
                return row
            finally:
                conn.close()

    def build_player_identity(self, body: Dict[str, Any]) -> Dict[str, Any]:
        user = self.get_current_user()
        client_id = str(body.get("client_id") or "").strip()[:64]
        if not client_id:
            client_id = f"c-{secrets.token_hex(6)}"
        if user:
            return {
                "client_id": client_id,
                "user_id": user["id"],
                "name": user["username"],
                "elo": user["elo"],
                "avatar": user["avatar"],
            }
        guest_name = sanitize_username(str(body.get("guest_name") or "Mehmon"))[:24] or "Mehmon"
        return {
            "client_id": client_id,
            "user_id": None,
            "name": guest_name,
            "elo": 1200,
            "avatar": "pawn",
        }

    # ----------------- Routing -----------------

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        qs = parse_qs(parsed.query)

        if path.startswith("/api/"):
            self.handle_api_get(path, qs)
            return
        self.serve_static(path)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        if not path.startswith("/api/"):
            self.send_json({"error": "Topilmadi"}, 404)
            return
        try:
            body = self.read_json_body()
        except Exception as exc:
            self.send_json({"error": f"Noto‘g‘ri so‘rov: {exc}"}, 400)
            return
        self.handle_api_post(path, body)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.end_headers()

    # ----------------- Static Files -----------------

    def serve_static(self, path: str) -> None:
        if path == "/" or path == "":
            rel = "index.html"
        else:
            rel = path.lstrip("/")
        # Prevent path traversal
        try:
            target = (PUBLIC_DIR / rel).resolve()
            if not str(target).startswith(str(PUBLIC_DIR.resolve())):
                self.send_json({"error": "Ruxsat yo‘q"}, 403)
                return
        except Exception:
            self.send_json({"error": "Noto‘g‘ri yo‘l"}, 400)
            return

        if not target.is_file():
            # SPA fallback for client-side routes
            if "." not in Path(rel).name:
                target = PUBLIC_DIR / "index.html"
            else:
                self.send_json({"error": "Fayl topilmadi"}, 404)
                return

        mime, _ = mimetypes.guess_type(str(target))
        if target.suffix == ".svg":
            mime = "image/svg+xml"
        elif target.suffix == ".js":
            mime = "application/javascript; charset=utf-8"
        elif target.suffix == ".css":
            mime = "text/css; charset=utf-8"
        elif target.suffix == ".html":
            mime = "text/html; charset=utf-8"
        elif not mime:
            mime = "application/octet-stream"

        data = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache" if target.suffix in (".html", ".js", ".css") else "public, max-age=3600")
        self.send_security_headers()
        self.end_headers()
        self.wfile.write(data)

    # ----------------- GET API -----------------

    def handle_api_get(self, path: str, qs: Dict[str, List[str]]) -> None:
        if path == "/api/health":
            with db_lock:
                conn = get_conn()
                try:
                    users = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
                    games = conn.execute("SELECT COUNT(*) FROM games").fetchone()[0]
                finally:
                    conn.close()
            self.send_json({"ok": True, "users": users, "games": games, "live": room_manager.active_stats()})
            return

        if path == "/api/auth/me":
            user = self.get_current_user()
            if not user:
                self.send_json({"authenticated": False, "user": None})
                return
            with db_lock:
                conn = get_conn()
                try:
                    solved_rows = conn.execute(
                        "SELECT puzzle_id FROM puzzle_progress WHERE user_id = ?", (user["id"],)
                    ).fetchall()
                    solved = [r["puzzle_id"] for r in solved_rows]
                    rank = conn.execute(
                        "SELECT COUNT(*) + 1 FROM users WHERE elo > ?", (user["elo"],)
                    ).fetchone()[0]
                finally:
                    conn.close()
            u = user_public_dict(user)
            u["rank"] = rank
            u["solved_puzzles"] = solved
            self.send_json({"authenticated": True, "user": u})
            return

        if path == "/api/leaderboard":
            search = (qs.get("q", [""])[0] or "").strip()
            with db_lock:
                conn = get_conn()
                try:
                    if search:
                        like = f"%{search}%"
                        rows = conn.execute(
                            """
                            SELECT id, username, avatar, elo, peak_elo, games_played, wins, losses, draws, puzzles_solved
                            FROM users WHERE username LIKE ?
                            ORDER BY elo DESC, wins DESC LIMIT 100
                            """,
                            (like,),
                        ).fetchall()
                    else:
                        rows = conn.execute(
                            """
                            SELECT id, username, avatar, elo, peak_elo, games_played, wins, losses, draws, puzzles_solved
                            FROM users ORDER BY elo DESC, wins DESC LIMIT 100
                            """
                        ).fetchall()
                finally:
                    conn.close()
            players = []
            for idx, r in enumerate(rows, start=1):
                players.append({
                    "rank": idx,
                    "id": r["id"],
                    "username": r["username"],
                    "avatar": r["avatar"],
                    "elo": r["elo"],
                    "peak_elo": r["peak_elo"],
                    "games_played": r["games_played"],
                    "wins": r["wins"],
                    "losses": r["losses"],
                    "draws": r["draws"],
                    "puzzles_solved": r["puzzles_solved"],
                })
            self.send_json({"players": players})
            return

        if path == "/api/games/history":
            user = self.get_current_user()
            if not user:
                self.send_json({"games": []})
                return
            with db_lock:
                conn = get_conn()
                try:
                    rows = conn.execute(
                        """
                        SELECT * FROM games
                        WHERE white_user_id = ? OR black_user_id = ?
                        ORDER BY id DESC LIMIT 40
                        """,
                        (user["id"], user["id"]),
                    ).fetchall()
                finally:
                    conn.close()
            games = []
            for r in rows:
                try:
                    moves = json.loads(r["moves_json"] or "[]")
                except Exception:
                    moves = []
                games.append({
                    "id": r["id"],
                    "mode": r["mode"],
                    "time_control": r["time_control"],
                    "white_name": r["white_name"],
                    "black_name": r["black_name"],
                    "white_user_id": r["white_user_id"],
                    "black_user_id": r["black_user_id"],
                    "white_elo_before": r["white_elo_before"],
                    "black_elo_before": r["black_elo_before"],
                    "white_elo_delta": r["white_elo_delta"],
                    "black_elo_delta": r["black_elo_delta"],
                    "result": r["result"],
                    "reason": r["reason"],
                    "moves": moves,
                    "move_count": len(moves),
                    "final_fen": r["final_fen"],
                    "rated": bool(r["rated"]),
                    "created_at": r["created_at"],
                })
            self.send_json({"games": games})
            return

        if path == "/api/tournaments":
            with db_lock:
                conn = get_conn()
                try:
                    t_rows = conn.execute("SELECT * FROM tournaments ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'upcoming' THEN 1 ELSE 2 END, id DESC").fetchall()
                    out = []
                    for t in t_rows:
                        p_rows = conn.execute(
                            """
                            SELECT player_name, elo, points, wins, draws, losses, buchholz
                            FROM tournament_players
                            WHERE tournament_id = ?
                            ORDER BY points DESC, buchholz DESC, elo DESC
                            """,
                            (t["id"],),
                        ).fetchall()
                        out.append({
                            "id": t["id"],
                            "title": t["title"],
                            "description": t["description"],
                            "time_control": t["time_control"],
                            "status": t["status"],
                            "max_players": t["max_players"],
                            "prize": t["prize"],
                            "start_time": t["start_time"],
                            "winner_name": t["winner_name"],
                            "created_by": t["created_by"],
                            "participants": [dict(p) for p in p_rows],
                        })
                finally:
                    conn.close()
            self.send_json({"tournaments": out})
            return

        if path == "/api/rooms/lobby":
            self.send_json({"rooms": room_manager.public_lobby(), "stats": room_manager.active_stats()})
            return

        if path == "/api/matchmaking/status":
            client_id = (qs.get("client_id", [""])[0] or "").strip()
            self.send_json(room_manager.check_queue(client_id))
            return

        if path.startswith("/api/rooms/"):
            parts = path.split("/")
            # /api/rooms/<code> or /api/rooms/<code>/stream
            if len(parts) >= 4:
                code = parts[3].upper()
                room = room_manager.get_room(code)
                if not room:
                    self.send_json({"error": "Xona topilmadi"}, 404)
                    return
                if len(parts) == 5 and parts[4] == "stream":
                    self.handle_room_sse(room)
                    return
                self.send_json({"room": room.to_dict()})
                return

        self.send_json({"error": "API manzil topilmadi"}, 404)

    def handle_room_sse(self, room: Room) -> None:
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.send_header("X-Accel-Buffering", "no")
        self.send_security_headers()
        self.end_headers()

        q: queue.Queue = queue.Queue(maxsize=100)
        with room.lock:
            room.subscribers.append(q)
            init_payload = json.dumps({"type": "state", "room": room.to_dict()}, ensure_ascii=False)
        try:
            self.wfile.write(f"data: {init_payload}\n\n".encode("utf-8"))
            self.wfile.flush()
            while True:
                try:
                    msg = q.get(timeout=15)
                    self.wfile.write(f"data: {msg}\n\n".encode("utf-8"))
                    self.wfile.flush()
                except queue.Empty:
                    self.wfile.write(b": ping\n\n")
                    self.wfile.flush()
        except Exception:
            pass
        finally:
            with room.lock:
                if q in room.subscribers:
                    room.subscribers.remove(q)

    # ----------------- POST API -----------------

    def handle_api_post(self, path: str, body: Dict[str, Any]) -> None:
        if path == "/api/auth/register":
            username = sanitize_username(str(body.get("username") or ""))
            email = str(body.get("email") or "").strip() or None
            password = str(body.get("password") or "")
            avatar = str(body.get("avatar") or "crown").strip()

            if len(username) < 3 or len(username) > 22:
                self.send_json({"error": "Foydalanuvchi nomi 3–22 belgidan iborat bo‘lishi kerak"}, 400)
                return
            if not re.match(r"^[A-Za-z0-9_.\-\s]+$", username):
                self.send_json({"error": "Nomda faqat harf, raqam, _, - va . ishlatilishi mumkin"}, 400)
                return
            if len(password) < 6:
                self.send_json({"error": "Parol kamida 6 ta belgidan iborat bo‘lishi kerak"}, 400)
                return
            if email and not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
                self.send_json({"error": "Elektron pochta manzili noto‘g‘ri"}, 400)
                return

            salt, ph = hash_password(password)
            token = secrets.token_urlsafe(32)
            with db_lock:
                conn = get_conn()
                try:
                    if conn.execute("SELECT 1 FROM users WHERE username = ?", (username,)).fetchone():
                        self.send_json({"error": "Bu foydalanuvchi nomi allaqachon band"}, 409)
                        return
                    if email and conn.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone():
                        self.send_json({"error": "Bu elektron pochta allaqachon ro‘yxatdan o‘tgan"}, 409)
                        return
                    cur = conn.execute(
                        """
                        INSERT INTO users (username, email, password_salt, password_hash, avatar, created_at)
                        VALUES (?, ?, ?, ?, ?, ?)
                        """,
                        (username, email, salt, ph, avatar, now_iso()),
                    )
                    uid = cur.lastrowid
                    conn.execute(
                        "INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
                        (token, uid, now_ts(), now_ts() + 30 * 86400),
                    )
                    conn.commit()
                    row = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
                finally:
                    conn.close()
            u = user_public_dict(row)
            u["solved_puzzles"] = []
            cookie_val = f"bc_session={token}; Path=/; Max-Age={30*86400}; SameSite=Lax; HttpOnly"
            self.send_json({"token": token, "user": u}, 201, {"Set-Cookie": cookie_val})
            return

        if path == "/api/auth/login":
            identity = str(body.get("username") or "").strip()
            password = str(body.get("password") or "")
            if not identity or not password:
                self.send_json({"error": "Login va parolni kiriting"}, 400)
                return
            with db_lock:
                conn = get_conn()
                try:
                    row = conn.execute(
                        "SELECT * FROM users WHERE username = ? OR email = ?",
                        (identity, identity),
                    ).fetchone()
                    if not row or not verify_password(password, row["password_salt"], row["password_hash"]):
                        self.send_json({"error": "Login yoki parol noto‘g‘ri"}, 401)
                        return
                    token = secrets.token_urlsafe(32)
                    conn.execute(
                        "INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
                        (token, row["id"], now_ts(), now_ts() + 30 * 86400),
                    )
                    solved_rows = conn.execute(
                        "SELECT puzzle_id FROM puzzle_progress WHERE user_id = ?", (row["id"],)
                    ).fetchall()
                    rank = conn.execute("SELECT COUNT(*) + 1 FROM users WHERE elo > ?", (row["elo"],)).fetchone()[0]
                    conn.commit()
                finally:
                    conn.close()
            u = user_public_dict(row)
            u["rank"] = rank
            u["solved_puzzles"] = [r["puzzle_id"] for r in solved_rows]
            cookie_val = f"bc_session={token}; Path=/; Max-Age={30*86400}; SameSite=Lax; HttpOnly"
            self.send_json({"token": token, "user": u}, 200, {"Set-Cookie": cookie_val})
            return

        if path == "/api/auth/logout":
            token = self.get_session_token()
            if token:
                with db_lock:
                    conn = get_conn()
                    try:
                        conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
                        conn.commit()
                    finally:
                        conn.close()
            self.send_json({"ok": True}, 200, {"Set-Cookie": "bc_session=; Path=/; Max-Age=0; SameSite=Lax; HttpOnly"})
            return

        if path == "/api/profile/update":
            user = self.get_current_user()
            if not user:
                self.send_json({"error": "Tizimga kiring"}, 401)
                return
            avatar = str(body.get("avatar") or user["avatar"]).strip()
            # Allow preset keys OR safe base64 data URI image (<= 300KB)
            allowed_presets = {"crown", "king", "queen", "rook", "bishop", "knight", "pawn", "star"}
            if avatar not in allowed_presets:
                if not (avatar.startswith("data:image/png;base64,") or avatar.startswith("data:image/jpeg;base64,") or avatar.startswith("data:image/webp;base64,")) or len(avatar) > 400_000:
                    self.send_json({"error": "Rasm formati noto‘g‘ri yoki hajmi juda katta"}, 400)
                    return
            new_name = sanitize_username(str(body.get("username") or user["username"]))
            if len(new_name) < 3 or len(new_name) > 22:
                self.send_json({"error": "Foydalanuvchi nomi 3–22 belgidan iborat bo‘lishi kerak"}, 400)
                return
            with db_lock:
                conn = get_conn()
                try:
                    if new_name.lower() != user["username"].lower():
                        if conn.execute("SELECT 1 FROM users WHERE username = ? AND id != ?", (new_name, user["id"])).fetchone():
                            self.send_json({"error": "Bu foydalanuvchi nomi band"}, 409)
                            return
                    conn.execute("UPDATE users SET username = ?, avatar = ? WHERE id = ?", (new_name, avatar, user["id"]))
                    conn.commit()
                    row = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
                    rank = conn.execute("SELECT COUNT(*) + 1 FROM users WHERE elo > ?", (row["elo"],)).fetchone()[0]
                finally:
                    conn.close()
            u = user_public_dict(row)
            u["rank"] = rank
            self.send_json({"user": u})
            return

        if path == "/api/games/record":
            user = self.get_current_user()
            mode = str(body.get("mode") or "ai")[:24]
            time_control = str(body.get("time_control") or "10+0")[:16]
            player_color = str(body.get("player_color") or "w")
            result = str(body.get("result") or "1/2-1/2")
            if result not in ("1-0", "0-1", "1/2-1/2"):
                result = "1/2-1/2"
            reason = str(body.get("reason") or "O‘yin yakunlandi")[:80]
            moves = body.get("moves") if isinstance(body.get("moves"), list) else []
            final_fen = str(body.get("final_fen") or "")[:120]
            rated = bool(body.get("rated", False))
            opp_name = sanitize_username(str(body.get("opponent_name") or "Raqib"))[:24]
            opp_elo = int(body.get("opponent_elo") or 1200)

            uid = user["id"] if user else None
            uname = user["username"] if user else sanitize_username(str(body.get("player_name") or "Mehmon"))[:24]

            if player_color == "w":
                w_uid, b_uid, w_name, b_name = uid, None, uname, opp_name
            else:
                w_uid, b_uid, w_name, b_name = None, uid, opp_name, uname

            elo_res = record_game_and_update_elo(
                room_code=None,
                mode=mode,
                time_control=time_control,
                white_user_id=w_uid,
                black_user_id=b_uid,
                white_name=w_name,
                black_name=b_name,
                result=result,
                reason=reason,
                moves=moves,
                final_fen=final_fen,
                rated=rated and (uid is not None),
                opponent_ref_elo=opp_elo,
            )
            self.send_json({"ok": True, **elo_res})
            return

        if path == "/api/puzzles/solve":
            user = self.get_current_user()
            puzzle_id = str(body.get("puzzle_id") or "").strip()[:40]
            if not puzzle_id:
                self.send_json({"error": "Masala topilmadi"}, 400)
                return
            if not user:
                self.send_json({"ok": True, "guest": True})
                return
            with db_lock:
                conn = get_conn()
                try:
                    exists = conn.execute(
                        "SELECT 1 FROM puzzle_progress WHERE user_id = ? AND puzzle_id = ?",
                        (user["id"], puzzle_id),
                    ).fetchone()
                    if not exists:
                        conn.execute(
                            "INSERT INTO puzzle_progress (user_id, puzzle_id, solved_at) VALUES (?, ?, ?)",
                            (user["id"], puzzle_id, now_iso()),
                        )
                        conn.execute(
                            "UPDATE users SET puzzles_solved = puzzles_solved + 1 WHERE id = ?",
                            (user["id"],),
                        )
                        conn.commit()
                    total = conn.execute("SELECT puzzles_solved FROM users WHERE id = ?", (user["id"],)).fetchone()[0]
                finally:
                    conn.close()
            self.send_json({"ok": True, "puzzles_solved": total})
            return

        if path == "/api/tournaments/create":
            user = self.get_current_user()
            if not user:
                self.send_json({"error": "Turnir yaratish uchun tizimga kiring"}, 401)
                return
            title = sanitize_username(str(body.get("title") or ""))[:60]
            desc = str(body.get("description") or "").strip()[:240]
            tc = str(body.get("time_control") or "10+0")[:16]
            max_p = max(4, min(64, int(body.get("max_players") or 16)))
            prize = sanitize_username(str(body.get("prize") or "Bogus Gold Kubogi"))[:60]
            start_time = str(body.get("start_time") or "2027-01-05 18:00")[:32]
            if len(title) < 4:
                self.send_json({"error": "Turnir nomi kamida 4 belgidan iborat bo‘lsin"}, 400)
                return
            with db_lock:
                conn = get_conn()
                try:
                    cur = conn.execute(
                        """
                        INSERT INTO tournaments (title, description, time_control, status, max_players,
                                                 prize, start_time, winner_name, created_by, created_at)
                        VALUES (?, ?, ?, 'upcoming', ?, ?, ?, NULL, ?, ?)
                        """,
                        (title, desc or "Yangi Bogus Chess turniri.", tc, max_p, prize, start_time, user["username"], now_iso()),
                    )
                    tid = cur.lastrowid
                    conn.execute(
                        """
                        INSERT INTO tournament_players (tournament_id, user_id, player_name, elo)
                        VALUES (?, ?, ?, ?)
                        """,
                        (tid, user["id"], user["username"], user["elo"]),
                    )
                    conn.commit()
                finally:
                    conn.close()
            self.send_json({"ok": True, "id": tid}, 201)
            return

        if path == "/api/tournaments/join":
            user = self.get_current_user()
            if not user:
                self.send_json({"error": "Turnirga qo‘shilish uchun tizimga kiring"}, 401)
                return
            tid = int(body.get("tournament_id") or 0)
            with db_lock:
                conn = get_conn()
                try:
                    t = conn.execute("SELECT * FROM tournaments WHERE id = ?", (tid,)).fetchone()
                    if not t:
                        self.send_json({"error": "Turnir topilmadi"}, 404)
                        return
                    if t["status"] == "finished":
                        self.send_json({"error": "Bu turnir yakunlangan"}, 400)
                        return
                    cnt = conn.execute("SELECT COUNT(*) FROM tournament_players WHERE tournament_id = ?", (tid,)).fetchone()[0]
                    if cnt >= t["max_players"]:
                        self.send_json({"error": "Turnir to‘lgan"}, 400)
                        return
                    conn.execute(
                        """
                        INSERT OR IGNORE INTO tournament_players (tournament_id, user_id, player_name, elo)
                        VALUES (?, ?, ?, ?)
                        """,
                        (tid, user["id"], user["username"], user["elo"]),
                    )
                    conn.commit()
                finally:
                    conn.close()
            self.send_json({"ok": True})
            return

        if path == "/api/tournaments/leave":
            user = self.get_current_user()
            if not user:
                self.send_json({"error": "Tizimga kiring"}, 401)
                return
            tid = int(body.get("tournament_id") or 0)
            with db_lock:
                conn = get_conn()
                try:
                    conn.execute(
                        "DELETE FROM tournament_players WHERE tournament_id = ? AND player_name = ?",
                        (tid, user["username"]),
                    )
                    conn.commit()
                finally:
                    conn.close()
            self.send_json({"ok": True})
            return

        # -------- Rooms & Matchmaking --------

        if path == "/api/rooms/create":
            player = self.build_player_identity(body)
            tc = str(body.get("time_control") or "10+0")
            rated = bool(body.get("rated", True))
            color = str(body.get("color") or "random")
            if color not in ("w", "b", "random"):
                color = "random"
            room = room_manager.create_room(tc, rated, player, color)
            my_color = "w" if room.white and room.white["client_id"] == player["client_id"] else "b"
            self.send_json({"room": room.to_dict(), "color": my_color}, 201)
            return

        if path == "/api/rooms/join":
            code = str(body.get("code") or "").upper().strip()
            player = self.build_player_identity(body)
            room = room_manager.get_room(code)
            if not room:
                self.send_json({"error": "Bunday kodli xona topilmadi"}, 404)
                return
            with room.lock:
                # Rejoin if same client
                if room.white and room.white["client_id"] == player["client_id"]:
                    my_color = "w"
                elif room.black and room.black["client_id"] == player["client_id"]:
                    my_color = "b"
                elif room.status == "waiting":
                    if room.white is None:
                        room.white = player
                        my_color = "w"
                    elif room.black is None:
                        room.black = player
                        my_color = "b"
                    else:
                        self.send_json({"error": "Xona to‘lgan"}, 409)
                        return
                    room.status = "playing"
                    room.last_move_ts = now_ts()
                    room.broadcast("start")
                else:
                    self.send_json({"error": "Bu o‘yin allaqachon boshlangan yoki yakunlangan"}, 409)
                    return
                payload = room.to_dict()
            self.send_json({"room": payload, "color": my_color})
            return

        if path == "/api/matchmaking/join":
            player = self.build_player_identity(body)
            tc = str(body.get("time_control") or "5+0")
            res = room_manager.join_queue(player["client_id"], player, tc)
            self.send_json(res)
            return

        if path == "/api/matchmaking/leave":
            client_id = str(body.get("client_id") or "").strip()
            room_manager.leave_queue(client_id)
            self.send_json({"ok": True})
            return

        if path.startswith("/api/rooms/"):
            parts = path.split("/")
            if len(parts) >= 5:
                code = parts[3].upper()
                action = parts[4]
                room = room_manager.get_room(code)
                if not room:
                    self.send_json({"error": "Xona topilmadi"}, 404)
                    return
                client_id = str(body.get("client_id") or "").strip()

                with room.lock:
                    player_color = None
                    if room.white and room.white["client_id"] == client_id:
                        player_color = "w"
                    elif room.black and room.black["client_id"] == client_id:
                        player_color = "b"

                    if action == "move":
                        if room.status != "playing":
                            self.send_json({"error": "O‘yin faol emas"}, 400)
                            return
                        if player_color != room.turn:
                            self.send_json({"error": "Hozir sizning navbatingiz emas"}, 403)
                            return
                        move_obj = body.get("move") or {}
                        new_fen = str(body.get("fen") or "")
                        if not new_fen:
                            self.send_json({"error": "FEN yetishmayapti"}, 400)
                            return
                        now = now_ts()
                        if room.base_ms > 0 and room.last_move_ts is not None:
                            elapsed = int((now - room.last_move_ts) * 1000.0)
                            if player_color == "w":
                                room.white_time_ms = max(0, room.white_time_ms - elapsed + room.inc_ms)
                            else:
                                room.black_time_ms = max(0, room.black_time_ms - elapsed + room.inc_ms)
                        room.last_move_ts = now
                        room.moves.append(move_obj)
                        room.fen = new_fen
                        room.turn = "b" if player_color == "w" else "w"
                        room.draw_offer_by = None

                        game_over = body.get("game_over")
                        if isinstance(game_over, dict) and game_over.get("result") in ("1-0", "0-1", "1/2-1/2"):
                            self._finish_room_locked(room, game_over["result"], str(game_over.get("reason") or "O‘yin yakunlandi"))
                        else:
                            room.broadcast("move")
                        self.send_json({"ok": True, "room": room.to_dict()})
                        return

                    if action == "resign":
                        if room.status != "playing" or player_color not in ("w", "b"):
                            self.send_json({"error": "Taslim bo‘lish mumkin emas"}, 400)
                            return
                        res = "0-1" if player_color == "w" else "1-0"
                        reason = "Oq taslim bo‘ldi" if player_color == "w" else "Qora taslim bo‘ldi"
                        self._finish_room_locked(room, res, reason)
                        self.send_json({"ok": True, "room": room.to_dict()})
                        return

                    if action == "timeout":
                        if room.status != "playing":
                            self.send_json({"ok": True, "room": room.to_dict()})
                            return
                        loser = str(body.get("loser") or "")
                        if loser not in ("w", "b"):
                            self.send_json({"error": "Noto‘g‘ri ma'lumot"}, 400)
                            return
                        res = "0-1" if loser == "w" else "1-0"
                        reason = "Oqning vaqti tugadi" if loser == "w" else "Qoraning vaqti tugadi"
                        self._finish_room_locked(room, res, reason)
                        self.send_json({"ok": True, "room": room.to_dict()})
                        return

                    if action == "draw":
                        if room.status != "playing" or player_color not in ("w", "b"):
                            self.send_json({"error": "Durang taklif qilib bo‘lmaydi"}, 400)
                            return
                        sub = str(body.get("subaction") or "offer")
                        if sub == "offer":
                            room.draw_offer_by = player_color
                            room.broadcast("draw_offer")
                        elif sub == "accept" and room.draw_offer_by and room.draw_offer_by != player_color:
                            self._finish_room_locked(room, "1/2-1/2", "Kelishuv asosida durang")
                        elif sub == "decline":
                            room.draw_offer_by = None
                            room.broadcast("draw_decline")
                        self.send_json({"ok": True, "room": room.to_dict()})
                        return

                    if action == "chat":
                        text = str(body.get("text") or "").strip()[:200]
                        if text and player_color in ("w", "b"):
                            sender = room.white["name"] if player_color == "w" else room.black["name"]
                            room.chat.append({"sender": sender, "color": player_color, "text": text, "time": time.strftime("%H:%M")})
                            room.broadcast("chat")
                        self.send_json({"ok": True})
                        return

        self.send_json({"error": "API manzil topilmadi"}, 404)

    def _finish_room_locked(self, room: Room, result: str, reason: str) -> None:
        if room.status == "finished":
            return
        room.status = "finished"
        room.result = result
        room.reason = reason
        room.draw_offer_by = None
        w = room.white or {"user_id": None, "name": "Oq", "elo": 1200}
        b = room.black or {"user_id": None, "name": "Qora", "elo": 1200}
        elo_res = record_game_and_update_elo(
            room_code=room.code,
            mode="online",
            time_control=room.time_control,
            white_user_id=w.get("user_id"),
            black_user_id=b.get("user_id"),
            white_name=w.get("name", "Oq"),
            black_name=b.get("name", "Qora"),
            result=result,
            reason=reason,
            moves=room.moves,
            final_fen=room.fen,
            rated=room.rated and (w.get("user_id") is not None or b.get("user_id") is not None),
            opponent_ref_elo=b.get("elo", 1200) if w.get("user_id") else w.get("elo", 1200),
        )
        room.elo_result = elo_res
        room.broadcast("finish")


def main() -> None:
    init_db()
    server = ThreadingHTTPServer((HOST, PORT), BogusChessHandler)
    print(f"Bogus Chess server ishga tushdi: http://{HOST}:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer to‘xtatildi.")
        server.server_close()


if __name__ == "__main__":
    main()
