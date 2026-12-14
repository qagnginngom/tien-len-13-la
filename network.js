/**
 * Host-Authoritative WebRTC P2P Networking (PeerJS) + Solo Bot Controller
 *
 * SECURITY GUARANTEE ("Đặc quyền Nhà Cái"):
 * - The Host's browser is the authoritative game server.
 * - The Guest NEVER receives `hostHand` over the network during a match;
 *   Guest only receives their own `myHand` and `opponentCount` (number of cards).
 * - Only the Host locally knows `guestHand` and can toggle stealth-peek at any time.
 */

import {
  dealTwoPlayers,
  canBeat,
  checkInstantWin,
  checkPenalty,
  chooseBotMove,
  sortCards
} from './engine.js';

const PEER_PREFIX = 'tlmn13-room-';
const PEER_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ]
};

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

/**
 * Shared authoritative game state logic (used by both Online Host and Solo vs Bot)
 */
class AuthoritativeGame {
  constructor(hostName, guestName, onStateUpdate) {
    this.hostName = hostName || 'Nhà Cái';
    this.guestName = guestName || 'Đối Thủ';
    this.onStateUpdate = onStateUpdate;

    this.scores = { host: 0, guest: 0 };
    this.round = 0;
    this.lastWinner = null;
    this.resetRoundState();
  }

  resetRoundState() {
    this.phase = 'waiting'; // waiting | playing | round_over
    this.hostHand = [];
    this.guestHand = [];
    this.tableCards = [];
    this.lastPlayedBy = null; // 'host' | 'guest' | null
    this.turn = 'host';
    this.lastActionText = '';
    this.chopBanner = '';
    this.winner = null; // 'host' | 'guest'
    this.winReason = '';
    this.penaltyText = '';
  }

  startNewRound() {
    this.round += 1;
    const { hostHand, guestHand } = dealTwoPlayers();
    this.hostHand = hostHand;
    this.guestHand = guestHand;
    this.tableCards = [];
    this.lastPlayedBy = null;
    this.winner = null;
    this.winReason = '';
    this.penaltyText = '';
    this.chopBanner = '';
    this.phase = 'playing';

    // Determine who goes first: previous winner, or smallest card on round 1
    if (this.lastWinner) {
      this.turn = this.lastWinner;
    } else {
      const hostMin = this.hostHand[0].id;
      const guestMin = this.guestHand[0].id;
      this.turn = hostMin < guestMin ? 'host' : 'guest';
    }

    const firstPlayerName = this.turn === 'host' ? this.hostName : this.guestName;
    this.lastActionText = `Ván ${this.round} bắt đầu — ${firstPlayerName} đi trước!`;

    // Check Instant Win (Tới Trắng)
    const hostInstant = checkInstantWin(this.hostHand);
    const guestInstant = checkInstantWin(this.guestHand);
    if (hostInstant.win) {
      this.finishRound('host', hostInstant.reason);
      return;
    }
    if (guestInstant.win) {
      this.finishRound('guest', guestInstant.reason);
      return;
    }

    this.emitStates();
  }

  handlePlay(role, cardIds) {
    if (this.phase !== 'playing') {
      return { ok: false, error: 'Ván bài chưa bắt đầu.' };
    }
    if (this.turn !== role) {
      return { ok: false, error: 'Chưa đến lượt của bạn!' };
    }

    const hand = role === 'host' ? this.hostHand : this.guestHand;
    const uniqueIds = [...new Set(cardIds)];
    const selectedCards = [];

    for (const id of uniqueIds) {
      const found = hand.find(c => c.id === id);
      if (!found) {
        return { ok: false, error: 'Lá bài không hợp lệ!' };
      }
      selectedCards.push(found);
    }

    const result = canBeat(selectedCards, this.tableCards);
    if (!result.valid) {
      return { ok: false, error: result.reason };
    }

    // Remove played cards from player's hand
    const remaining = hand.filter(c => !uniqueIds.includes(c.id));
    if (role === 'host') {
      this.hostHand = sortCards(remaining);
    } else {
      this.guestHand = sortCards(remaining);
    }

    this.tableCards = sortCards(selectedCards);
    this.lastPlayedBy = role;
    const actorName = role === 'host' ? this.hostName : this.guestName;
    this.chopBanner = result.isChop ? (result.chopText || 'CHẶT HÀNG!') : '';
    this.lastActionText = `${actorName} đánh ${result.combo.label}`;

    // Check win condition
    if (remaining.length === 0) {
      this.finishRound(role, `${actorName} về nhất!`);
      return { ok: true, isChop: result.isChop };
    }

    // Switch turn
    this.turn = role === 'host' ? 'guest' : 'host';
    this.emitStates();
    return { ok: true, isChop: result.isChop };
  }

  handlePass(role) {
    if (this.phase !== 'playing') {
      return { ok: false, error: 'Ván bài chưa bắt đầu.' };
    }
    if (this.turn !== role) {
      return { ok: false, error: 'Chưa đến lượt của bạn!' };
    }
    if (this.tableCards.length === 0) {
      return { ok: false, error: 'Bạn đang đi đầu, không thể bỏ lượt!' };
    }

    const actorName = role === 'host' ? this.hostName : this.guestName;
    const nextRole = role === 'host' ? 'guest' : 'host';
    const nextName = nextRole === 'host' ? this.hostName : this.guestName;

    // In 2-player TLMN, passing clears the table and gives free lead to the opponent
    this.tableCards = [];
    this.lastPlayedBy = null;
    this.chopBanner = '';
    this.turn = nextRole;
    this.lastActionText = `${actorName} bỏ lượt — ${nextName} được đi vòng mới!`;

    this.emitStates();
    return { ok: true };
  }

  finishRound(winnerRole, reason) {
    this.phase = 'round_over';
    this.winner = winnerRole;
    this.lastWinner = winnerRole;
    this.winReason = reason;
    this.scores[winnerRole] += 1;

    const losingHand = winnerRole === 'host' ? this.guestHand : this.hostHand;
    this.penaltyText = checkPenalty(losingHand);
    this.emitStates();
  }

  /**
   * Build Host view (includes opponentHand for Host's exclusive stealth peek!)
   */
  getHostView() {
    return {
      role: 'host',
      phase: this.phase,
      round: this.round,
      myName: this.hostName,
      opponentName: this.guestName,
      myScore: this.scores.host,
      opponentScore: this.scores.guest,
      myHand: this.hostHand,
      opponentHand: this.guestHand, // ONLY Host receives this!
      opponentCount: this.guestHand.length,
      tableCards: this.tableCards,
      lastPlayedBy: this.lastPlayedBy,
      isMyTurn: this.phase === 'playing' && this.turn === 'host',
      turn: this.turn,
      lastActionText: this.lastActionText,
      chopBanner: this.chopBanner,
      winner: this.winner,
      winReason: this.winReason,
      penaltyText: this.penaltyText
    };
  }

  /**
   * Build sanitized Guest view (NEVER includes hostHand while playing!)
   */
  getGuestView() {
    return {
      role: 'guest',
      phase: this.phase,
      round: this.round,
      myName: this.guestName,
      opponentName: this.hostName,
      myScore: this.scores.guest,
      opponentScore: this.scores.host,
      myHand: this.guestHand,
      // Strictly omitted while playing — only revealed after round_over if desired
      opponentHand: this.phase === 'round_over' ? this.hostHand : null,
      opponentCount: this.hostHand.length,
      tableCards: this.tableCards,
      lastPlayedBy: this.lastPlayedBy,
      isMyTurn: this.phase === 'playing' && this.turn === 'guest',
      turn: this.turn,
      lastActionText: this.lastActionText,
      chopBanner: this.chopBanner,
      winner: this.winner,
      winReason: this.winReason,
      penaltyText: this.penaltyText
    };
  }

  emitStates() {
    if (this.onStateUpdate) {
      this.onStateUpdate(this.getHostView(), this.getGuestView());
    }
  }
}

/**
 * Online P2P Session (Host or Guest) via PeerJS
 */
export class OnlineSession {
  constructor(callbacks) {
    this.callbacks = callbacks; // { onRoomReady, onConnected, onState, onToast, onDisconnected, onError }
    this.peer = null;
    this.conn = null;
    this.role = null;
    this.roomCode = null;
    this.game = null;
    this.playerName = '';
  }

  createRoom(playerName) {
    if (typeof window.Peer === 'undefined') {
      this.callbacks.onError('Không tải được thư viện PeerJS. Kiểm tra kết nối mạng!');
      return;
    }
    this.destroy();
    this.role = 'host';
    this.playerName = playerName || 'Nhà Cái';
    this.roomCode = generateRoomCode();

    const peerId = PEER_PREFIX + this.roomCode;
    this.peer = new window.Peer(peerId, {
      debug: 1,
      config: PEER_CONFIG
    });

    this.peer.on('open', () => {
      this.callbacks.onRoomReady(this.roomCode);
    });

    this.peer.on('call', call => {
      if (this.callbacks.onIncomingCall) this.callbacks.onIncomingCall(call);
    });

    this.peer.on('connection', conn => {
      if (this.conn && this.conn.open) {
        conn.on('open', () => {
          conn.send({ type: 'ERROR', message: 'Phòng đã đủ 2 người!' });
          setTimeout(() => conn.close(), 300);
        });
        return;
      }

      this.conn = conn;
      this.conn.on('open', () => {
        // Wait for HELLO from guest
      });

      this.conn.on('data', msg => this.handleHostMessage(msg));

      this.conn.on('close', () => {
        this.callbacks.onDisconnected('Đối thủ đã rời phòng.');
      });

      this.conn.on('error', () => {
        this.callbacks.onDisconnected('Mất kết nối với đối thủ.');
      });
    });

    this.peer.on('error', err => {
      if (err.type === 'unavailable-id') {
        // Retry with new code
        this.createRoom(playerName);
        return;
      }
      this.callbacks.onError(`Lỗi kết nối: ${err.message || err.type}`);
    });
  }

  joinRoom(roomCode, playerName) {
    if (typeof window.Peer === 'undefined') {
      this.callbacks.onError('Không tải được thư viện PeerJS. Kiểm tra kết nối mạng!');
      return;
    }
    this.destroy();
    this.role = 'guest';
    this.playerName = playerName || 'Khách';
    this.roomCode = roomCode.trim().toUpperCase();

    this.peer = new window.Peer({ debug: 1, config: PEER_CONFIG });

    this.peer.on('call', call => {
      if (this.callbacks.onIncomingCall) this.callbacks.onIncomingCall(call);
    });

    this.peer.on('open', () => {
      const targetId = PEER_PREFIX + this.roomCode;
      this.conn = this.peer.connect(targetId, { reliable: true });

      this.conn.on('open', () => {
        this.conn.send({ type: 'HELLO', name: this.playerName });
        this.callbacks.onConnected();
      });

      this.conn.on('data', msg => this.handleGuestMessage(msg));

      this.conn.on('close', () => {
        this.callbacks.onDisconnected('Chủ phòng đã đóng bàn.');
      });

      this.conn.on('error', () => {
        this.callbacks.onError('Không thể kết nối đến chủ phòng.');
      });
    });

    this.peer.on('error', err => {
      if (err.type === 'peer-unavailable') {
        this.callbacks.onError(`Không tìm thấy phòng "${this.roomCode}". Kiểm tra lại mã phòng!`);
      } else {
        this.callbacks.onError(`Lỗi kết nối: ${err.message || err.type}`);
      }
    });
  }

  handleHostMessage(msg) {
    if (!msg || !msg.type) return;

    if (msg.type === 'HELLO') {
      const guestName = (msg.name || 'Đối Thủ').slice(0, 18);
      this.game = new AuthoritativeGame(this.playerName, guestName, (hostView, guestView) => {
        this.callbacks.onState(hostView);
        if (this.conn && this.conn.open) {
          this.conn.send({ type: 'STATE', state: guestView });
        }
      });
      this.callbacks.onConnected();
      this.game.startNewRound();
      return;
    }

    if (msg.type === 'PEER_MEDIA_META') {
      if (this.callbacks.onPeerMediaMeta) this.callbacks.onPeerMediaMeta(msg.meta);
      return;
    }

    if (!this.game) return;

    if (msg.type === 'PLAY') {
      const res = this.game.handlePlay('guest', msg.cardIds || []);
      if (!res.ok && this.conn && this.conn.open) {
        this.conn.send({ type: 'TOAST', message: res.error, isError: true });
      }
    } else if (msg.type === 'PASS') {
      const res = this.game.handlePass('guest');
      if (!res.ok && this.conn && this.conn.open) {
        this.conn.send({ type: 'TOAST', message: res.error, isError: true });
      }
    } else if (msg.type === 'REQUEST_REMATCH') {
      this.game.startNewRound();
    }
  }

  handleGuestMessage(msg) {
    if (!msg || !msg.type) return;
    if (msg.type === 'STATE') {
      this.callbacks.onState(msg.state);
    } else if (msg.type === 'TOAST') {
      this.callbacks.onToast(msg.message, msg.isError);
    } else if (msg.type === 'ERROR') {
      this.callbacks.onError(msg.message);
    } else if (msg.type === 'PEER_MEDIA_META') {
      if (this.callbacks.onPeerMediaMeta) this.callbacks.onPeerMediaMeta(msg.meta);
    }
  }

  sendPeerMediaMeta(meta) {
    if (this.conn && this.conn.open) {
      try {
        this.conn.send({ type: 'PEER_MEDIA_META', meta });
      } catch {}
    }
  }

  callOpponent(stream) {
    if (!this.peer || !this.conn || !this.conn.peer) return null;
    try {
      return this.peer.call(this.conn.peer, stream);
    } catch {
      return null;
    }
  }

  playCards(cardIds) {
    if (this.role === 'host' && this.game) {
      const res = this.game.handlePlay('host', cardIds);
      if (!res.ok) this.callbacks.onToast(res.error, true);
    } else if (this.role === 'guest' && this.conn && this.conn.open) {
      this.conn.send({ type: 'PLAY', cardIds });
    }
  }

  passTurn() {
    if (this.role === 'host' && this.game) {
      const res = this.game.handlePass('host');
      if (!res.ok) this.callbacks.onToast(res.error, true);
    } else if (this.role === 'guest' && this.conn && this.conn.open) {
      this.conn.send({ type: 'PASS' });
    }
  }

  newRound() {
    if (this.role === 'host' && this.game) {
      this.game.startNewRound();
    } else if (this.role === 'guest' && this.conn && this.conn.open) {
      this.conn.send({ type: 'REQUEST_REMATCH' });
    }
  }

  destroy() {
    if (this.conn) {
      try { this.conn.close(); } catch {}
      this.conn = null;
    }
    if (this.peer) {
      try { this.peer.destroy(); } catch {}
      this.peer = null;
    }
    this.game = null;
  }
}

/**
 * Offline Solo Session vs Bot (User is Host with Nhà Cái Peek enabled for instant testing)
 */
export class BotSession {
  constructor(playerName, callbacks) {
    this.callbacks = callbacks;
    this.botTimer = null;
    this.game = new AuthoritativeGame(playerName || 'Nhà Cái', 'Máy (Bot)', (hostView) => {
      this.callbacks.onState(hostView);
      if (hostView.phase === 'playing' && hostView.turn === 'guest') {
        this.scheduleBotTurn();
      }
    });
  }

  start() {
    this.callbacks.onConnected();
    this.game.startNewRound();
  }

  scheduleBotTurn() {
    clearTimeout(this.botTimer);
    this.botTimer = setTimeout(() => {
      if (!this.game || this.game.phase !== 'playing' || this.game.turn !== 'guest') return;
      const move = chooseBotMove(this.game.guestHand, this.game.tableCards);
      if (move && move.length > 0) {
        this.game.handlePlay('guest', move.map(c => c.id));
      } else {
        this.game.handlePass('guest');
      }
    }, 900);
  }

  playCards(cardIds) {
    const res = this.game.handlePlay('host', cardIds);
    if (!res.ok) this.callbacks.onToast(res.error, true);
  }

  passTurn() {
    const res = this.game.handlePass('host');
    if (!res.ok) this.callbacks.onToast(res.error, true);
  }

  newRound() {
    clearTimeout(this.botTimer);
    this.game.startNewRound();
  }

  destroy() {
    clearTimeout(this.botTimer);
    this.game = null;
  }
}
