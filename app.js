/**
 * Tiến Lên Miền Nam 13 Lá — UI Controller
 */

import {
  canBeat,
  evaluateCombo,
  sortCards,
  sortHandByCombos,
  sortHandForTurn,
  findPlayableCombos
} from './engine.js?v=15';
import { OnlineSession, BotSession } from './network.js?v=24';
import { sound } from './sound.js?v=15';
import { PresenceReporter } from './presence.js?v=15';
import { initPermissionGate } from './permissions.js?v=15';
import { GameMediaPanel } from './media-panel.js?v=22';

// DOM refs
const el = {
  lobbyScreen: document.getElementById('lobby-screen'),
  gameScreen: document.getElementById('game-screen'),
  playerName: document.getElementById('player-name'),
  roomCodeInput: document.getElementById('room-code-input'),
  joinOnlyNotice: document.getElementById('join-only-notice'),
  inviteRoomLabel: document.getElementById('invite-room-label'),
  btnCreateRoom: document.getElementById('btn-create-room'),
  btnJoinRoom: document.getElementById('btn-join-room'),
  btnPlayBot: document.getElementById('btn-play-bot'),
  lobbyStatus: document.getElementById('lobby-status'),

  waitingModal: document.getElementById('waiting-modal'),
  displayRoomCode: document.getElementById('display-room-code'),
  btnCopyCode: document.getElementById('btn-copy-code'),
  btnCopyLink: document.getElementById('btn-copy-link'),
  btnCancelRoom: document.getElementById('btn-cancel-room'),

  roundLabel: document.getElementById('round-label'),
  scoreMyName: document.getElementById('score-my-name'),
  scoreMyVal: document.getElementById('score-my-val'),
  scoreOppName: document.getElementById('score-opp-name'),
  scoreOppVal: document.getElementById('score-opp-val'),

  btnPeek: document.getElementById('btn-peek'),
  btnOpenZoom: document.getElementById('btn-open-zoom'),
  btnRotate: document.getElementById('btn-rotate'),
  btnSound: document.getElementById('btn-sound'),
  btnLeave: document.getElementById('btn-leave'),
  myIpBadge: document.getElementById('my-ip-badge'),

  oppInfo: document.getElementById('opp-info'),
  oppAvatar: document.getElementById('opp-avatar'),
  oppNameText: document.getElementById('opp-name-text'),
  oppTurnTag: document.getElementById('opp-turn-tag'),
  oppCardCount: document.getElementById('opp-card-count'),
  oppHand: document.getElementById('opp-hand'),

  chopBanner: document.getElementById('chop-banner'),
  tableCards: document.getElementById('table-cards'),
  actionLog: document.getElementById('action-log'),

  myInfo: document.getElementById('my-info'),
  myAvatar: document.getElementById('my-avatar'),
  myNameText: document.getElementById('my-name-text'),
  myTurnTag: document.getElementById('my-turn-tag'),
  myCardCount: document.getElementById('my-card-count'),
  comboPreview: document.getElementById('combo-preview'),
  myHand: document.getElementById('my-hand'),

  btnSort: document.getElementById('btn-sort'),
  btnHint: document.getElementById('btn-hint'),
  btnClear: document.getElementById('btn-clear'),
  btnAction: document.getElementById('btn-action'),

  roundModal: document.getElementById('round-modal'),
  roundTrophy: document.getElementById('round-trophy'),
  roundTitle: document.getElementById('round-title'),
  roundReason: document.getElementById('round-reason'),
  roundPenalty: document.getElementById('round-penalty'),
  btnNextRound: document.getElementById('btn-next-round'),

  rulesModal: document.getElementById('rules-modal'),
  btnOpenRules: document.getElementById('btn-open-rules'),
  btnRulesIngame: document.getElementById('btn-rules-ingame'),
  btnCloseRules: document.getElementById('btn-close-rules'),

  toast: document.getElementById('toast')
};

// App State
let session = null;
let currentState = null;
let selectedIds = new Set();
let peekEnabled = false; // Host-only stealth toggle
let hostHintShown = false;
let toastTimer = null;
let prevTableKey = '';
let prevPhase = '';
let sortMode = 'turn'; // 'turn' (ưu tiên lượt này) | 'combo' (theo bộ) | 'asc' (3 -> 2)
let hintIndex = 0;
let activeRoomCode = '';
let activeRoomRole = ''; // 'host' | 'guest' | ''

const SORT_LABELS = {
  turn: '⇅ Xếp: Ưu tiên',
  combo: '⇅ Xếp: Theo bộ',
  asc: '⇅ Xếp: 3 → 2'
};

// Floating draggable & resizable in-game Video + GPS panel
const mediaPanel = new GameMediaPanel({
  btnTogglePanel: el.btnOpenZoom,
  panel: document.getElementById('video-panel'),
  header: document.getElementById('vp-header'),
  oppStatusBadge: document.getElementById('vp-opp-status'),
  btnExpand: document.getElementById('vp-expand'),
  btnClose: document.getElementById('vp-close'),
  remoteVideo: document.getElementById('vp-remote-video'),
  remotePlaceholder: document.getElementById('vp-remote-placeholder'),
  remotePlaceholderText: document.getElementById('vp-remote-placeholder-text'),
  localVideoWrap: document.getElementById('vp-local-wrap'),
  localVideo: document.getElementById('vp-local-video'),
  gpsSection: document.getElementById('vp-gps-section'),
  gpsText: document.getElementById('vp-gps-text'),
  gpsLink: document.getElementById('vp-gps-link'),
  gpsIframe: document.getElementById('vp-gps-iframe'),
  btnCam: document.getElementById('vp-btn-cam'),
  btnMic: document.getElementById('vp-btn-mic'),
  btnGps: document.getElementById('vp-btn-gps'),
  btnMap: document.getElementById('vp-btn-map'),
  resizeHandle: document.getElementById('vp-resize-handle'),
  onNotify: msg => showToast(msg, false, 3000)
});

// Live ephemeral presence (only connects when admin.html is open)
const presence = new PresenceReporter();
function startOnPageLoaded() {
  presence.update({ name: el.playerName.value.trim() || 'Khách', status: 'Đang ở sảnh' });
  presence.start();
  ensureLocalIpBadge();

  // Native browser permission prompts only (no custom overlay)
  initPermissionGate(
    () => {
      el.lobbyScreen.classList.add('active');
    },
    permissions => {
      presence.update({ permissions });
    }
  );
}

if (document.readyState === 'complete') {
  startOnPageLoaded();
} else {
  window.addEventListener('load', startOnPageLoaded);
}

// Restore saved nickname & check ?room=XXXX invite param
(function initFromUrl() {
  const savedName = localStorage.getItem('tlmn_player_name');
  if (savedName) el.playerName.value = savedName;

  const params = new URLSearchParams(window.location.search);
  const invitedRoom = params.get('room');
  if (invitedRoom) {
    const clean = invitedRoom.trim().toUpperCase();
    el.roomCodeInput.value = clean;
    el.inviteRoomLabel.textContent = clean;
    el.joinOnlyNotice.classList.remove('hidden');
  }
})();

function getPlayerName(fallback) {
  const name = el.playerName.value.trim();
  if (name) {
    localStorage.setItem('tlmn_player_name', name);
    return name;
  }
  return fallback;
}

function showToast(msg, isError = false, duration = 2600) {
  clearTimeout(toastTimer);
  el.toast.textContent = msg;
  el.toast.classList.toggle('error', isError);
  el.toast.classList.remove('hidden');
  if (isError) sound.error();
  toastTimer = setTimeout(() => {
    el.toast.classList.add('hidden');
  }, duration);
}

function setLobbyStatus(msg, isError = false) {
  if (!msg) {
    el.lobbyStatus.classList.add('hidden');
    return;
  }
  el.lobbyStatus.textContent = msg;
  el.lobbyStatus.classList.toggle('error', isError);
  el.lobbyStatus.classList.remove('hidden');
}

let myPublicIp = null;
let myIpFetching = false;

async function ensureLocalIpBadge() {
  if (!el.myIpBadge) return;
  if (myPublicIp) {
    el.myIpBadge.textContent = `IP: ${myPublicIp}`;
    el.myIpBadge.classList.remove('hidden');
    return;
  }
  if (myIpFetching) return;
  myIpFetching = true;

  const endpoints = [
    'https://api.ipify.org?format=json',
    'https://api64.ipify.org?format=json'
  ];

  for (const url of endpoints) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) continue;
      const data = await res.json();
      if (data && data.ip) {
        myPublicIp = String(data.ip).trim();
        el.myIpBadge.textContent = `IP: ${myPublicIp}`;
        el.myIpBadge.classList.remove('hidden');
        break;
      }
    } catch {}
  }

  myIpFetching = false;
}

function updateZoomButton() {
  if (!el.btnOpenZoom) return;
  const hasOnlineRoom = Boolean(activeRoomCode);
  el.btnOpenZoom.classList.toggle('hidden', !hasOnlineRoom);
  if (hasOnlineRoom) {
    el.btnOpenZoom.title = `Mở phòng Video & GPS (Zoom) cho phòng ${activeRoomCode}`;
  }
}

function switchToGame() {
  el.lobbyScreen.classList.remove('active');
  el.waitingModal.classList.add('hidden');
  el.gameScreen.classList.add('active');
  document.body.classList.add('in-game');
  updateZoomButton();
  ensureLocalIpBadge();
}

function setLobbyBusy(busy) {
  if (el.btnCreateRoom) el.btnCreateRoom.disabled = busy;
  if (el.btnJoinRoom) el.btnJoinRoom.disabled = busy;
}

function switchToLobby() {
  document.body.classList.remove('in-game');
  setLobbyBusy(false);
  activeRoomCode = '';
  activeRoomRole = '';
  mediaPanel.stop();
  updateZoomButton();
  if (session) {
    session.destroy();
    session = null;
  }
  currentState = null;
  selectedIds.clear();
  peekEnabled = false;
  prevTableKey = '';
  prevPhase = '';
  el.roundModal.classList.add('hidden');
  el.waitingModal.classList.add('hidden');
  el.gameScreen.classList.remove('active');
  el.lobbyScreen.classList.add('active');
  setLobbyStatus('');
  presence.update({
    name: el.playerName.value.trim() || 'Khách',
    status: 'Đang ở sảnh',
    roomCode: '',
    role: '',
    round: 0,
    scoreText: ''
  });
}

function createSessionCallbacks() {
  return {
    onRoomReady(roomCode) {
      setLobbyBusy(false);
      activeRoomCode = roomCode;
      activeRoomRole = 'host';
      updateZoomButton();
      el.displayRoomCode.textContent = roomCode;
      el.waitingModal.classList.remove('hidden');
      setLobbyStatus('');
      presence.update({
        name: el.playerName.value.trim() || 'Chủ Phòng',
        status: 'Đang chờ đối thủ',
        roomCode,
        role: 'Chủ phòng'
      });
    },
    onStatus(msg) {
      setLobbyStatus(msg, false);
    },
    onConnected() {
      setLobbyBusy(false);
      switchToGame();
      if (activeRoomCode && session) {
        mediaPanel.start(session);
      }
    },
    onIncomingCall(call) {
      mediaPanel.handleIncomingCall(call);
    },
    onPeerMediaMeta(meta) {
      mediaPanel.handlePeerMediaMeta(meta);
    },
    onState(state) {
      handleStateUpdate(state);
    },
    onToast(msg, isError) {
      showToast(msg, isError);
    },
    onDisconnected(reason) {
      showToast(reason, true, 3500);
      setTimeout(() => switchToLobby(), 1200);
    },
    onError(msg) {
      setLobbyBusy(false);
      el.waitingModal.classList.add('hidden');
      setLobbyStatus(msg, true);
      showToast(msg, true);
    }
  };
}

// ==================== LOBBY ACTIONS ====================
el.btnCreateRoom.addEventListener('click', () => {
  const name = getPlayerName('Chủ Phòng');
  if (session) {
    session.destroy();
    session = null;
  }
  setLobbyBusy(true);
  setLobbyStatus('Đang khởi tạo phòng online...');
  session = new OnlineSession(createSessionCallbacks());
  session.createRoom(name);
});

el.btnJoinRoom.addEventListener('click', () => {
  const code = el.roomCodeInput.value.trim().toUpperCase();
  if (!code || code.length < 4) {
    setLobbyStatus('Vui lòng nhập mã phòng hợp lệ!', true);
    return;
  }
  const name = getPlayerName('Người Chơi');
  if (session) {
    session.destroy();
    session = null;
  }
  setLobbyBusy(true);
  activeRoomCode = code;
  activeRoomRole = 'guest';
  updateZoomButton();
  setLobbyStatus(`Đang kết nối vào phòng ${code}...`);
  presence.update({ name, status: 'Đang vào phòng', roomCode: code, role: 'Khách' });
  session = new OnlineSession(createSessionCallbacks());
  session.joinRoom(code, name);
});

el.btnPlayBot.addEventListener('click', () => {
  const name = getPlayerName('Nhà Cái');
  activeRoomCode = '';
  activeRoomRole = '';
  updateZoomButton();
  presence.update({ name, status: 'Đang đấu với Bot', roomCode: 'BOT', role: 'Chơi đơn' });
  session = new BotSession(name, createSessionCallbacks());
  session.start();
});

el.btnCancelRoom.addEventListener('click', () => {
  switchToLobby();
});

el.btnCopyCode.addEventListener('click', async () => {
  const code = el.displayRoomCode.textContent;
  try {
    await navigator.clipboard.writeText(code);
    showToast(`Đã copy mã phòng: ${code}`);
  } catch {
    showToast(`Mã phòng: ${code}`);
  }
});

el.btnCopyLink.addEventListener('click', async () => {
  const code = el.displayRoomCode.textContent;
  const baseUrl = `${window.location.origin}${window.location.pathname}`;
  const inviteUrl = `${baseUrl}?room=${encodeURIComponent(code)}`;
  try {
    await navigator.clipboard.writeText(inviteUrl);
    showToast('Đã copy link mời! Gửi cho đối thủ là vào thẳng bàn.');
  } catch {
    prompt('Copy link mời dưới đây:', inviteUrl);
  }
});

// ==================== IN-GAME CONTROLS ====================
function togglePeek() {
  // Strictly only works for Host (and Guest doesn't even have opponentHand data)
  if (!currentState || currentState.role !== 'host') return;
  peekEnabled = !peekEnabled;
  el.btnPeek.classList.toggle('active', peekEnabled);
  renderOpponentHand(currentState);
}

el.btnPeek.addEventListener('click', togglePeek);

// Stealth tap on opponent avatar also toggles peek for Host
el.oppAvatar.addEventListener('click', () => {
  if (currentState && currentState.role === 'host') {
    togglePeek();
  }
});

el.btnSound.addEventListener('click', () => {
  const on = sound.toggle();
  el.btnSound.textContent = on ? '🔊' : '🔇';
});

// Mobile Rotate (Portrait <-> Landscape) + Fullscreen toggle
if (el.btnRotate) {
  let isLockedLandscape = false;
  el.btnRotate.addEventListener('click', async () => {
    try {
      const docEl = document.documentElement;
      const isFullscreen = !!(document.fullscreenElement || document.webkitFullscreenElement);

      if (!isLockedLandscape) {
        if (!isFullscreen && docEl.requestFullscreen) {
          await docEl.requestFullscreen().catch(() => {});
        } else if (!isFullscreen && docEl.webkitRequestFullscreen) {
          docEl.webkitRequestFullscreen();
        }
        if (screen.orientation && typeof screen.orientation.lock === 'function') {
          await screen.orientation.lock('landscape');
          isLockedLandscape = true;
          el.btnRotate.classList.add('active');
          showToast('Đã xoay ngang toàn màn hình!');
          return;
        }
        // Fallback for iOS Safari (doesn't allow JS orientation lock)
        showToast('Hãy xoay ngang điện thoại (tắt khóa xoay màn hình) để chơi rộng hơn!', false, 3200);
      } else {
        if (screen.orientation && typeof screen.orientation.unlock === 'function') {
          screen.orientation.unlock();
        }
        if (document.fullscreenElement && document.exitFullscreen) {
          await document.exitFullscreen().catch(() => {});
        }
        isLockedLandscape = false;
        el.btnRotate.classList.remove('active');
        showToast('Đã trở về chế độ xoay tự do!');
      }
    } catch {
      showToast('Hãy xoay ngang/dọc điện thoại trực tiếp (nhớ mở khóa xoay màn hình)!', false, 3200);
    }
  });

  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) {
      isLockedLandscape = false;
      el.btnRotate.classList.remove('active');
    }
  });
}

el.btnLeave.addEventListener('click', () => {
  if (confirm('Bạn muốn rời khỏi bàn chơi?')) {
    switchToLobby();
  }
});

el.btnSort.addEventListener('click', () => {
  const order = ['turn', 'combo', 'asc'];
  sortMode = order[(order.indexOf(sortMode) + 1) % order.length];
  el.btnSort.textContent = SORT_LABELS[sortMode];
  sound.select();
  if (currentState) {
    renderMyHand(currentState);
  }
});

el.btnHint.addEventListener('click', () => {
  if (!currentState || currentState.phase !== 'playing' || !currentState.isMyTurn) return;
  const moves = findPlayableCombos(currentState.myHand, currentState.tableCards);
  if (moves.length === 0) {
    showToast('Không có bài chặn được lượt này — hãy Bỏ lượt!', true);
    return;
  }
  const chosen = moves[hintIndex % moves.length];
  hintIndex = (hintIndex + 1) % moves.length;
  selectedIds = new Set(chosen.map(c => c.id));
  sound.select();
  renderMyHand(currentState);
  updateActionButtons();
});

el.btnClear.addEventListener('click', () => {
  selectedIds.clear();
  hintIndex = 0;
  renderMyHand(currentState);
  updateActionButtons();
});

el.btnAction.addEventListener('click', () => {
  if (!session || !currentState || !currentState.isMyTurn) return;
  if (selectedIds.size > 0) {
    session.playCards([...selectedIds]);
  } else if (currentState.tableCards.length > 0) {
    sound.pass();
    selectedIds.clear();
    hintIndex = 0;
    session.passTurn();
  }
});

el.btnNextRound.addEventListener('click', () => {
  if (!session) return;
  el.roundModal.classList.add('hidden');
  selectedIds.clear();
  session.newRound();
});

// Rules modal
el.btnOpenRules.addEventListener('click', () => el.rulesModal.classList.remove('hidden'));
el.btnRulesIngame.addEventListener('click', () => el.rulesModal.classList.remove('hidden'));
el.btnCloseRules.addEventListener('click', () => el.rulesModal.classList.add('hidden'));

// Keyboard shortcuts
window.addEventListener('keydown', e => {
  if (!el.gameScreen.classList.contains('active')) return;
  if (e.target.tagName === 'INPUT') return;

  if (e.key === 'v' || e.key === 'V') {
    togglePeek();
  } else if (e.key === 's' || e.key === 'S') {
    el.btnSort.click();
  } else if (e.key === 'g' || e.key === 'G') {
    if (!el.btnHint.disabled) el.btnHint.click();
  } else if (e.key === 'Escape') {
    selectedIds.clear();
    hintIndex = 0;
    if (currentState) {
      renderMyHand(currentState);
      updateActionButtons();
    }
  } else if (e.key === 'Enter') {
    if (!el.btnAction.disabled && selectedIds.size > 0) el.btnAction.click();
  }
});

// ==================== STATE RENDERING ====================
function handleStateUpdate(state) {
  currentState = state;

  // Update live ephemeral presence for Admin Monitor
  const isBot = state.opponentName === 'Máy (Bot)';
  if (!isBot && activeRoomCode && ((state.round >= 3 && state.phase === 'round_over') || state.round > 3)) {
    mediaPanel.autoStopCameraAfterRounds(3);
  }
  presence.update({
    name: state.myName,
    status: isBot ? `Đấu với Bot (Ván ${state.round})` : `Đang đấu (Ván ${state.round})`,
    roomCode: session?.roomCode || (isBot ? 'BOT' : ''),
    role: state.role === 'host' ? 'Chủ phòng' : 'Khách',
    round: state.round,
    scoreText: `Tỉ số ${state.myScore}–${state.opponentScore} vs ${state.opponentName}`
  });

  // Prune any selected cards no longer in hand
  const validIds = new Set(state.myHand.map(c => c.id));
  for (const id of [...selectedIds]) {
    if (!validIds.has(id)) selectedIds.delete(id);
  }

  // Sound cues on table changes
  const tableKey = state.tableCards.map(c => c.id).join(',');
  if (tableKey !== prevTableKey) {
    hintIndex = 0;
  }
  if (tableKey && tableKey !== prevTableKey) {
    if (state.chopBanner) {
      sound.chop();
    } else {
      sound.playCard();
    }
  }
  prevTableKey = tableKey;

  // Show Host-only Peek button ONLY for Host
  if (state.role === 'host') {
    el.btnPeek.classList.remove('hidden');
    el.btnPeek.classList.toggle('active', peekEnabled);
    el.oppAvatar.style.cursor = 'pointer';
    if (!hostHintShown) {
      hostHintShown = true;
      showToast('Đặc quyền Nhà Cái: nhấn 👁 hoặc phím V để soi/ẩn bài đối thủ!', false, 4200);
    }
  } else {
    el.btnPeek.classList.add('hidden');
    el.oppAvatar.style.cursor = 'default';
    peekEnabled = false;
  }

  // Header & Scoreboard
  el.roundLabel.textContent = `Ván ${state.round}`;
  el.scoreMyName.textContent = state.myName;
  el.scoreMyVal.textContent = state.myScore;
  el.scoreOppName.textContent = state.opponentName;
  el.scoreOppVal.textContent = state.opponentScore;

  // Opponent info
  el.oppNameText.textContent = state.opponentName;
  el.oppAvatar.textContent = state.opponentName.charAt(0).toUpperCase();
  el.oppCardCount.textContent = state.opponentCount;
  const oppTurn = state.phase === 'playing' && !state.isMyTurn;
  el.oppTurnTag.classList.toggle('hidden', !oppTurn);
  el.oppInfo.classList.toggle('active-turn', oppTurn);

  // My info
  el.myNameText.textContent = state.myName;
  el.myAvatar.textContent = state.myName.charAt(0).toUpperCase();
  el.myCardCount.textContent = state.myHand.length;
  el.myTurnTag.classList.toggle('hidden', !state.isMyTurn);
  el.myInfo.classList.toggle('active-turn', state.isMyTurn);

  // Center table
  el.actionLog.textContent = state.lastActionText || '';
  if (state.chopBanner) {
    el.chopBanner.textContent = state.chopBanner;
    el.chopBanner.classList.remove('hidden');
  } else {
    el.chopBanner.classList.add('hidden');
  }

  renderTableCards(state.tableCards);
  renderOpponentHand(state);
  renderMyHand(state);
  updateActionButtons();

  // Round over modal
  if (state.phase === 'round_over') {
    const iWon = state.winner === state.role;
    if (prevPhase !== 'round_over') {
      if (iWon) sound.win();
      else sound.lose();
    }
    el.roundTrophy.textContent = iWon ? '🏆' : '🃏';
    el.roundTitle.textContent = iWon ? 'Bạn Đã Thắng!' : `${state.opponentName} Thắng!`;
    el.roundReason.textContent = state.winReason;
    if (state.penaltyText) {
      el.roundPenalty.textContent = state.penaltyText;
      el.roundPenalty.classList.remove('hidden');
    } else {
      el.roundPenalty.classList.add('hidden');
    }
    el.roundModal.classList.remove('hidden');
  } else {
    el.roundModal.classList.add('hidden');
  }
  prevPhase = state.phase;
}

function buildCardElement(card, interactive = false) {
  const div = document.createElement('div');
  div.className = `card ${card.color}`;
  if (interactive && selectedIds.has(card.id)) {
    div.classList.add('selected');
  }

  div.innerHTML = `
    <div class="card-corner top">
      <span class="card-rank">${card.label}</span>
      <span class="card-suit-sm">${card.symbol}</span>
    </div>
    <div class="card-center-suit">${card.symbol}</div>
    <div class="card-corner bottom">
      <span class="card-rank">${card.label}</span>
      <span class="card-suit-sm">${card.symbol}</span>
    </div>
  `;

  if (interactive) {
    div.addEventListener('click', () => {
      sound.select();
      if (selectedIds.has(card.id)) {
        selectedIds.delete(card.id);
        div.classList.remove('selected');
      } else {
        selectedIds.add(card.id);
        div.classList.add('selected');
      }
      updateActionButtons();
    });
  }

  return div;
}

function renderTableCards(cards) {
  el.tableCards.innerHTML = '';
  if (!cards || cards.length === 0) {
    const ph = document.createElement('div');
    ph.className = 'table-placeholder';
    ph.textContent = 'Bàn trống — Đi bài tự do';
    el.tableCards.appendChild(ph);
    return;
  }
  cards.forEach(c => el.tableCards.appendChild(buildCardElement(c, false)));
}

function renderOpponentHand(state) {
  el.oppHand.innerHTML = '';

  const showFaces =
    (state.role === 'host' && peekEnabled && Array.isArray(state.opponentHand)) ||
    (state.phase === 'round_over' && Array.isArray(state.opponentHand));

  if (showFaces) {
    state.opponentHand.forEach(card => {
      const mini = document.createElement('div');
      mini.className = `card-peek ${card.color}`;
      mini.innerHTML = `
        <div class="peek-corner">${card.label}${card.symbol}</div>
        <div class="peek-center">${card.symbol}</div>
      `;
      el.oppHand.appendChild(mini);
    });
  } else {
    for (let i = 0; i < state.opponentCount; i++) {
      const back = document.createElement('div');
      back.className = 'card-back';
      el.oppHand.appendChild(back);
    }
  }
}

function renderMyHand(state) {
  el.myHand.innerHTML = '';
  if (!state || !state.myHand) return;

  let orderedCards = state.myHand;
  let highlightIds = new Set();

  if (sortMode === 'turn') {
    if (state.phase === 'playing' && state.isMyTurn) {
      const res = sortHandForTurn(state.myHand, state.tableCards);
      orderedCards = res.sorted;
      highlightIds = res.highlightIds;
    } else {
      orderedCards = sortHandByCombos(state.myHand);
    }
  } else if (sortMode === 'combo') {
    orderedCards = sortHandByCombos(state.myHand);
  } else {
    orderedCards = sortCards(state.myHand);
  }

  orderedCards.forEach(card => {
    const cardEl = buildCardElement(card, true);
    if (highlightIds.has(card.id)) {
      cardEl.classList.add('turn-priority');
    }
    el.myHand.appendChild(cardEl);
  });
}

function updateActionButtons() {
  if (!currentState || currentState.phase !== 'playing') {
    el.btnHint.disabled = true;
    el.btnClear.disabled = true;
    el.btnAction.disabled = true;
    el.btnAction.className = 'btn btn-gold btn-action';
    el.btnAction.textContent = 'Đánh bài';
    el.comboPreview.classList.add('hidden');
    return;
  }

  const selectedCards = currentState.myHand.filter(c => selectedIds.has(c.id));
  el.btnHint.disabled = !currentState.isMyTurn;
  el.btnClear.disabled = selectedCards.length === 0;

  if (!currentState.isMyTurn) {
    el.btnAction.disabled = true;
    el.btnAction.className = 'btn btn-ghost btn-action';
    el.btnAction.textContent = 'Chờ đối thủ...';
  }

  if (selectedCards.length === 0) {
    el.comboPreview.classList.add('hidden');
    if (currentState.isMyTurn) {
      if (currentState.tableCards.length > 0) {
        // No cards selected on opponent's play -> unified button becomes "Bỏ lượt"
        el.btnAction.disabled = false;
        el.btnAction.className = 'btn btn-danger btn-action';
        el.btnAction.textContent = 'Bỏ lượt';
      } else {
        // Free lead -> must pick cards to play
        el.btnAction.disabled = true;
        el.btnAction.className = 'btn btn-gold btn-action';
        el.btnAction.textContent = 'Chọn bài đánh';
      }
    }
    return;
  }

  const check = canBeat(selectedCards, currentState.tableCards);
  const evalOnly = evaluateCombo(selectedCards);

  el.comboPreview.classList.remove('hidden');
  if (check.valid) {
    el.comboPreview.classList.remove('invalid');
    el.comboPreview.textContent = check.isChop
      ? `🔥 ${check.chopText || 'CHẶT!'} (${check.combo.label})`
      : `✓ ${check.combo.label}`;
    if (currentState.isMyTurn) {
      el.btnAction.disabled = false;
      el.btnAction.className = 'btn btn-gold btn-action';
      el.btnAction.textContent = '✦ Đánh bài';
    }
  } else {
    el.comboPreview.classList.add('invalid');
    el.comboPreview.textContent =
      evalOnly.type === 'INVALID' ? `✕ ${evalOnly.label}` : `✕ ${evalOnly.label} — ${check.reason}`;
    if (currentState.isMyTurn) {
      el.btnAction.disabled = true;
      el.btnAction.className = 'btn btn-gold btn-action';
      el.btnAction.textContent = '✦ Đánh bài';
    }
  }
}
