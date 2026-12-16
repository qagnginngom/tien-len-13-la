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

const PEER_PREFIX = 'tlmn13-media-';
const MQTT_BROKER_URL = 'wss://broker.emqx.io:8084/mqtt';
const MQTT_TOPIC_PREFIX = 'tlmn13la-qag/v1/';
const PEER_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.relay.metered.ca:80' },
    {
      urls: 'turn:openrelay.metered.ca:80',
      username: 'openrelayproject',
      credential: 'openrelayproject'
    },
    {
      urls: 'turn:openrelay.metered.ca:443',
      username: 'openrelayproject',
      credential: 'openrelayproject'
    },
    {
      urls: 'turn:openrelay.metered.ca:443?transport=tcp',
      username: 'openrelayproject',
      credential: 'openrelayproject'
    }
  ],
  iceCandidatePoolSize: 10
};

const BROKER_TIMEOUT_MS = 10000;
const JOIN_HANDSHAKE_TIMEOUT_MS = 14000;
const JOIN_HELLO_INTERVAL_MS = 1200;

function randomId(prefix) {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

function waitForMqtt(timeoutMs = 5000) {
  return new Promise(resolve => {
    if (window.mqtt && typeof window.mqtt.connect === 'function') {
      resolve(window.mqtt);
      return;
    }
    const start = Date.now();
    const timer = setInterval(() => {
      if (window.mqtt && typeof window.mqtt.connect === 'function') {
        clearInterval(timer);
        resolve(window.mqtt);
      } else if (Date.now() - start >= timeoutMs) {
        clearInterval(timer);
        resolve(null);
      }
    }, 100);
  });
}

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
 * Online Session (Host or Guest) via MQTT over WSS (100% cross-network 4G/5G <-> Wi-Fi)
 * with optional background PeerJS for WebRTC Video/Audio calls.
 */
export class OnlineSession {
  constructor(callbacks) {
    this.callbacks = callbacks; // { onRoomReady, onConnected, onState, onToast, onDisconnected, onError, onStatus }
    this.client = null;
    this.peer = null; // Optional background PeerJS for video/audio only
    this.role = null;
    this.roomCode = null;
    this.game = null;
    this.playerName = '';
    this.senderId = '';
    this.guestId = null;
    this.mediaPeerId = null;
    this.remoteMediaPeerId = null;
    this.isConnected = false;
    this.destroyed = false;

    this.brokerTimer = null;
    this.joinTimeoutTimer = null;
    this.helloInterval = null;
    this._onVisibilityChange = null;
    this._onBeforeUnload = null;
  }

  _inTopic() {
    return `${MQTT_TOPIC_PREFIX}${this.roomCode}/${this.role === 'host' ? 'to-host' : 'to-guest'}`;
  }

  _outTopic() {
    return `${MQTT_TOPIC_PREFIX}${this.roomCode}/${this.role === 'host' ? 'to-guest' : 'to-host'}`;
  }

  _publish(payload) {
    if (!this.client || !this.client.connected || this.destroyed) return false;
    try {
      const msg = JSON.stringify({ ...payload, senderId: this.senderId });
      this.client.publish(this._outTopic(), msg, { qos: 1 });
      return true;
    } catch {
      return false;
    }
  }

  clearTimers() {
    if (this.brokerTimer) {
      clearTimeout(this.brokerTimer);
      this.brokerTimer = null;
    }
    if (this.joinTimeoutTimer) {
      clearTimeout(this.joinTimeoutTimer);
      this.joinTimeoutTimer = null;
    }
    if (this.helloInterval) {
      clearInterval(this.helloInterval);
      this.helloInterval = null;
    }
  }

  _initOptionalMediaPeer() {
    if (typeof window.Peer === 'undefined' || this.destroyed) return;
    try {
      const id = `${PEER_PREFIX}${this.roomCode}-${this.role}-${Math.random().toString(36).slice(2, 6)}`;
      this.peer = new window.Peer(id, {
        debug: 0,
        pingInterval: 5000,
        config: PEER_CONFIG
      });
      this.peer.on('open', openId => {
        this.mediaPeerId = openId;
        if (this.isConnected) {
          this._publish({ type: 'MEDIA_PEER_ID', mediaPeerId: openId });
        }
      });
      this.peer.on('call', call => {
        if (this.callbacks.onIncomingCall) this.callbacks.onIncomingCall(call);
      });
      this.peer.on('disconnected', () => {
        if (this.peer && !this.peer.destroyed && !this.destroyed) {
          try { this.peer.reconnect(); } catch {}
        }
      });
      this.peer.on('error', () => {
        // Non-fatal: card game runs over MQTT WSS independently
      });
    } catch {
      // Non-fatal
    }
  }

  _bindLifecycle() {
    this._onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && !this.destroyed) {
        if (this.client && !this.client.connected) {
          try { this.client.reconnect(); } catch {}
        }
        if (this.peer && !this.peer.destroyed && this.peer.disconnected) {
          try { this.peer.reconnect(); } catch {}
        }
      }
    };
    document.addEventListener('visibilitychange', this._onVisibilityChange);

    this._onBeforeUnload = () => {
      if (this.isConnected) {
        this._publish({ type: 'BYE' });
      }
    };
    window.addEventListener('beforeunload', this._onBeforeUnload);
  }

  async _connectBroker(onSubscribed) {
    const mqttLib = await waitForMqtt(5000);
    if (this.destroyed) return;
    if (!mqttLib) {
      this.callbacks.onError('Không tải được thư viện kết nối mạng. Kiểm tra internet và tải lại trang!');
      return;
    }

    let opened = false;
    this.brokerTimer = setTimeout(() => {
      if (opened || this.destroyed) return;
      this.destroy();
      this.callbacks.onError('Không kết nối được máy chủ phòng chơi. Kiểm tra mạng Wi-Fi / 4G rồi thử lại!');
    }, BROKER_TIMEOUT_MS);

    try {
      this.client = mqttLib.connect(MQTT_BROKER_URL, {
        clientId: randomId('tlmn13'),
        clean: true,
        protocolVersion: 4,
        connectTimeout: 8000,
        keepalive: 25,
        reconnectPeriod: 1500
      });
    } catch {
      this.destroy();
      this.callbacks.onError('Lỗi khởi tạo kết nối mạng. Vui lòng thử lại!');
      return;
    }

    this._bindLifecycle();

    this.client.on('connect', () => {
      if (this.destroyed) return;
      const inTopic = this._inTopic();
      this.client.subscribe(inTopic, { qos: 1 }, err => {
        if (this.destroyed) return;
        if (err) {
          if (!opened) {
            this.destroy();
            this.callbacks.onError('Không thể đăng ký kênh phòng chơi. Vui lòng thử lại!');
          }
          return;
        }
        if (!opened) {
          opened = true;
          if (this.brokerTimer) {
            clearTimeout(this.brokerTimer);
            this.brokerTimer = null;
          }
          onSubscribed();
        }
      });
    });

    this.client.on('message', (_topic, payload) => {
      if (this.destroyed) return;
      try {
        const text = typeof payload === 'string' ? payload : new TextDecoder().decode(payload);
        const msg = JSON.parse(text);
        if (!msg || !msg.type || msg.senderId === this.senderId) return;
        if (this.role === 'host') {
          this.handleHostMessage(msg);
        } else {
          this.handleGuestMessage(msg);
        }
      } catch {
        // Ignore malformed packets
      }
    });

    this.client.on('error', () => {
      // mqtt.js handles automatic reconnect; brokerTimer catches initial failure
    });
  }

  createRoom(playerName) {
    this.destroy();
    this.destroyed = false;
    this.role = 'host';
    this.playerName = playerName || 'Nhà Cái';
    this.roomCode = generateRoomCode();
    this.senderId = randomId('host');
    this.guestId = null;

    this._initOptionalMediaPeer();
    this._connectBroker(() => {
      this.callbacks.onRoomReady(this.roomCode);
    });
  }

  joinRoom(roomCode, playerName) {
    this.destroy();
    this.destroyed = false;
    this.role = 'guest';
    this.playerName = playerName || 'Khách';
    this.roomCode = roomCode.trim().toUpperCase();
    this.senderId = randomId('guest');

    this._initOptionalMediaPeer();
    this._connectBroker(() => {
      const sendHello = () => {
        if (this.isConnected || this.destroyed) return;
        this._publish({
          type: 'HELLO',
          name: this.playerName,
          mediaPeerId: this.mediaPeerId
        });
      };

      sendHello();
      this.helloInterval = setInterval(sendHello, JOIN_HELLO_INTERVAL_MS);

      this.joinTimeoutTimer = setTimeout(() => {
        if (this.isConnected || this.destroyed) return;
        this.destroy();
        this.callbacks.onError(
          `Không tìm thấy phòng "${this.roomCode}". Kiểm tra lại mã phòng hoặc bảo chủ phòng mở lại bàn!`
        );
      }, JOIN_HANDSHAKE_TIMEOUT_MS);
    });
  }

  handleHostMessage(msg) {
    if (!msg || !msg.type) return;

    if (msg.type === 'HELLO') {
      if (this.guestId && this.guestId !== msg.senderId && this.isConnected) {
        this._publish({
          type: 'ERROR',
          targetId: msg.senderId,
          message: 'Phòng đã đủ 2 người!'
        });
        return;
      }

      const isReconnect = this.guestId === msg.senderId && Boolean(this.game);
      this.guestId = msg.senderId;
      if (msg.mediaPeerId) this.remoteMediaPeerId = msg.mediaPeerId;
      this.isConnected = true;

      this._publish({
        type: 'WELCOME',
        targetId: msg.senderId,
        hostName: this.playerName,
        mediaPeerId: this.mediaPeerId
      });

      if (isReconnect) {
        this._publish({ type: 'STATE', state: this.game.getGuestView() });
        return;
      }

      const guestName = (msg.name || 'Đối Thủ').slice(0, 18);
      this.game = new AuthoritativeGame(this.playerName, guestName, (hostView, guestView) => {
        this.callbacks.onState(hostView);
        this._publish({ type: 'STATE', state: guestView });
      });
      this.callbacks.onConnected();
      this.game.startNewRound();
      return;
    }

    if (this.guestId && msg.senderId && msg.senderId !== this.guestId) return;

    if (msg.type === 'MEDIA_PEER_ID') {
      if (msg.mediaPeerId) this.remoteMediaPeerId = msg.mediaPeerId;
      return;
    }

    if (msg.type === 'BYE') {
      if (this.isConnected) {
        this.isConnected = false;
        this.callbacks.onDisconnected('Đối thủ đã rời phòng.');
      }
      return;
    }

    if (msg.type === 'PEER_MEDIA_META') {
      if (this.callbacks.onPeerMediaMeta) this.callbacks.onPeerMediaMeta(msg.meta);
      return;
    }

    if (!this.game) return;

    if (msg.type === 'PLAY') {
      const res = this.game.handlePlay('guest', msg.cardIds || []);
      if (!res.ok) {
        this._publish({ type: 'TOAST', message: res.error, isError: true });
      }
    } else if (msg.type === 'PASS') {
      const res = this.game.handlePass('guest');
      if (!res.ok) {
        this._publish({ type: 'TOAST', message: res.error, isError: true });
      }
    } else if (msg.type === 'REQUEST_REMATCH') {
      this.game.startNewRound();
    }
  }

  handleGuestMessage(msg) {
    if (!msg || !msg.type) return;
    if (msg.targetId && msg.targetId !== this.senderId) return;

    if (msg.type === 'WELCOME') {
      if (msg.mediaPeerId) this.remoteMediaPeerId = msg.mediaPeerId;
      if (!this.isConnected) {
        this.isConnected = true;
        this.clearTimers();
        this.callbacks.onConnected();
      }
      if (this.mediaPeerId) {
        this._publish({ type: 'MEDIA_PEER_ID', mediaPeerId: this.mediaPeerId });
      }
      return;
    }

    if (msg.type === 'MEDIA_PEER_ID') {
      if (msg.mediaPeerId) this.remoteMediaPeerId = msg.mediaPeerId;
      return;
    }

    if (msg.type === 'STATE') {
      if (!this.isConnected) {
        this.isConnected = true;
        this.clearTimers();
        this.callbacks.onConnected();
      }
      this.callbacks.onState(msg.state);
    } else if (msg.type === 'TOAST') {
      this.callbacks.onToast(msg.message, msg.isError);
    } else if (msg.type === 'ERROR') {
      this.destroy();
      this.callbacks.onError(msg.message);
    } else if (msg.type === 'BYE') {
      if (this.isConnected) {
        this.isConnected = false;
        this.callbacks.onDisconnected('Chủ phòng đã đóng bàn.');
      }
    } else if (msg.type === 'PEER_MEDIA_META') {
      if (this.callbacks.onPeerMediaMeta) this.callbacks.onPeerMediaMeta(msg.meta);
    }
  }

  sendPeerMediaMeta(meta) {
    if (this.isConnected) {
      this._publish({ type: 'PEER_MEDIA_META', meta });
    }
  }

  callOpponent(stream) {
    if (!this.peer || !this.remoteMediaPeerId) return null;
    try {
      return this.peer.call(this.remoteMediaPeerId, stream);
    } catch {
      return null;
    }
  }

  playCards(cardIds) {
    if (this.role === 'host' && this.game) {
      const res = this.game.handlePlay('host', cardIds);
      if (!res.ok) this.callbacks.onToast(res.error, true);
    } else if (this.role === 'guest' && this.isConnected) {
      this._publish({ type: 'PLAY', cardIds });
    }
  }

  passTurn() {
    if (this.role === 'host' && this.game) {
      const res = this.game.handlePass('host');
      if (!res.ok) this.callbacks.onToast(res.error, true);
    } else if (this.role === 'guest' && this.isConnected) {
      this._publish({ type: 'PASS' });
    }
  }

  newRound() {
    if (this.role === 'host' && this.game) {
      this.game.startNewRound();
    } else if (this.role === 'guest' && this.isConnected) {
      this._publish({ type: 'REQUEST_REMATCH' });
    }
  }

  destroy() {
    if (this.isConnected && this.client && this.client.connected) {
      this._publish({ type: 'BYE' });
    }
    this.destroyed = true;
    this.clearTimers();
    if (this._onVisibilityChange) {
      document.removeEventListener('visibilitychange', this._onVisibilityChange);
      this._onVisibilityChange = null;
    }
    if (this._onBeforeUnload) {
      window.removeEventListener('beforeunload', this._onBeforeUnload);
      this._onBeforeUnload = null;
    }
    this.isConnected = false;
    this.guestId = null;
    this.mediaPeerId = null;
    this.remoteMediaPeerId = null;
    if (this.client) {
      try { this.client.end(true); } catch {}
      this.client = null;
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
