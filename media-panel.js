/**
 * Floating Draggable & Resizable In-Game Video + GPS Panel
 * Runs over the existing OnlineSession (PeerJS) between the 2 players in the room.
 * Transparent on both sides: shows live indicator dot on the 🎥 button, self-view preview,
 * and explicit Cam / Mic / GPS toggles for each player.
 */

function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = d => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDistance(km) {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(1)} km`;
}

function buildOsmEmbedUrl(lat, lng) {
  const d = 0.006;
  const bbox = `${(lng - d).toFixed(5)},${(lat - d).toFixed(5)},${(lng + d).toFixed(5)},${(lat + d).toFixed(5)}`;
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat.toFixed(5)},${lng.toFixed(5)}`;
}

/**
 * Creates a lightweight 16x16 black canvas video track so WebRTC SDP offers
 * ALWAYS negotiate a valid bidirectional `m=video` line even when the local
 * user has no webcam or denied camera permission.
 */
function createDummyVideoTrack() {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 16;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, 16, 16);
    }
    const stream = canvas.captureStream(1);
    const track = stream.getVideoTracks()[0] || null;
    if (track) track._isDummy = true;
    return track;
  } catch {
    return null;
  }
}

export class GameMediaPanel {
  constructor(dom) {
    this.dom = dom;
    this.session = null;
    this.localStream = null;
    this.remoteStream = null;
    this.mediaCall = null;
    this.geoWatchId = null;

    this.camOn = false;
    this.micOn = false;
    this.gpsOn = false;
    this.camAutoStopped = false;
    this.mapOpen = true;
    this.isExpanded = false;
    this.panelOpen = false;

    this.myLocation = null; // { lat, lng, accuracy }
    this.oppMeta = { camOn: false, micOn: false, gpsOn: false, location: null };
    this.lastMapKey = '';
    this.dummyTrack = null;
    this.retryTimer = null;
    this.camAutoStopped = false;

    this.bindUI();
    this.enableDragAndResize();
  }

  bindUI() {
    const d = this.dom;
    d.btnTogglePanel?.addEventListener('click', () => this.togglePanel());
    d.btnClose?.addEventListener('click', () => this.setPanelOpen(false));
    d.btnExpand?.addEventListener('click', () => this.toggleExpand());
    d.btnCam?.addEventListener('click', () => this.toggleCam());
    d.btnMic?.addEventListener('click', () => this.toggleMic());
    d.btnGps?.addEventListener('click', () => this.toggleGps());
    d.btnMap?.addEventListener('click', () => {
      this.mapOpen = !this.mapOpen;
      this.renderUI();
    });
  }

  togglePanel() {
    this.setPanelOpen(!this.panelOpen);
  }

  setPanelOpen(open) {
    this.panelOpen = open;
    this.dom.panel?.classList.toggle('vp-collapsed', !open);
    this.dom.btnTogglePanel?.classList.toggle('active', open);
    if (open) {
      this.attachStreamsToVideos();
      this.renderUI();
    }
  }

  toggleExpand() {
    this.isExpanded = !this.isExpanded;
    if (this.dom.panel) {
      this.dom.panel.classList.toggle('expanded', this.isExpanded);
      if (this.isExpanded) {
        this.dom.panel.style.width = '';
        this.dom.panel.style.height = '';
        this.dom.panel.style.left = '';
        this.dom.panel.style.top = '';
        this.dom.panel.style.right = '';
      }
    }
    if (this.dom.btnExpand) {
      this.dom.btnExpand.textContent = this.isExpanded ? '⤡' : '⤢';
      this.dom.btnExpand.title = this.isExpanded ? 'Thu nhỏ bảng' : 'Phóng to bảng';
    }
  }

  async start(session) {
    this.stop();
    this.session = session;
    this.camAutoStopped = false;
    this.oppMeta = { camOn: false, micOn: false, gpsOn: false, location: null };
    this.lastMapKey = '';

    // Show the 🎥 button in top bar
    this.dom.btnTogglePanel?.classList.remove('hidden');

    // Auto-start camera/mic & GPS if permissions are already granted (or allowed by user)
    this._mediaReadyPromise = this.initLocalMediaIfPermitted();
    await this._mediaReadyPromise;
    this.initGpsIfPermitted();

    // Send initial status to opponent
    this.sendMetaToOpponent();

    // Host initiates the WebRTC media call once connected
    if (this.session && this.session.role === 'host') {
      this.initiateCall();
    }

    this.renderUI();
  }

  async initLocalMediaIfPermitted() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;

    const perms = window.tlmnPermissions || {};
    const wantCam = perms.camera?.status !== 'denied' && perms.camera?.status !== 'unsupported';
    const wantMic = perms.microphone?.status !== 'denied' && perms.microphone?.status !== 'unsupported';

    if (!wantCam && !wantMic) {
      this.localStream = new MediaStream();
      return;
    }

    try {
      this.localStream = await navigator.mediaDevices.getUserMedia({
        video: wantCam ? { width: { ideal: 640 }, height: { ideal: 480 } } : false,
        audio: wantMic
      });
      this.camOn = this.localStream.getVideoTracks().length > 0;
      this.micOn = false; // Default muted on both sides until manually enabled
    } catch {
      // Fallback: try video only, then audio only
      this.localStream = new MediaStream();
      if (wantCam) {
        try {
          const vs = await navigator.mediaDevices.getUserMedia({ video: true });
          vs.getVideoTracks().forEach(t => this.localStream.addTrack(t));
          this.camOn = this.localStream.getVideoTracks().length > 0;
        } catch {}
      }
      if (wantMic) {
        try {
          const as = await navigator.mediaDevices.getUserMedia({ audio: true });
          as.getAudioTracks().forEach(t => this.localStream.addTrack(t));
          this.micOn = false;
        } catch {}
      }
    }

    this.applyTrackStates();
    this.attachStreamsToVideos();
  }

  initGpsIfPermitted() {
    if (!('geolocation' in navigator)) return;
    const perms = window.tlmnPermissions || {};
    if (perms.location?.status === 'denied' || perms.location?.status === 'unsupported') {
      return;
    }

    if (perms.location?.coords) {
      this.myLocation = {
        lat: perms.location.coords.latitude,
        lng: perms.location.coords.longitude,
        accuracy: Math.round(perms.location.coords.accuracy || 0)
      };
    }

    this.gpsOn = true;
    this.startGpsWatch();
  }

  startGpsWatch() {
    if (!('geolocation' in navigator)) return;
    this.stopGpsWatch();
    this.geoWatchId = navigator.geolocation.watchPosition(
      pos => {
        if (!this.gpsOn) return;
        this.myLocation = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy || 0)
        };
        this.sendMetaToOpponent();
        this.renderUI();
      },
      () => {
        this.gpsOn = false;
        this.myLocation = null;
        this.sendMetaToOpponent();
        this.renderUI();
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 }
    );
  }

  stopGpsWatch() {
    if (this.geoWatchId !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(this.geoWatchId);
      this.geoWatchId = null;
    }
  }

  applyTrackStates() {
    if (!this.localStream) return;
    this.localStream.getVideoTracks().forEach(t => (t.enabled = this.camOn));
    this.localStream.getAudioTracks().forEach(t => (t.enabled = this.micOn));
  }

  getCallStream() {
    if (this.localStream && this.localStream.getVideoTracks().length > 0) {
      return this.localStream;
    }
    // Ensure at least 1 video track exists in the stream so SDP negotiates m=video sendrecv
    if (!this.dummyTrack || this.dummyTrack.readyState === 'ended') {
      this.dummyTrack = createDummyVideoTrack();
    }
    const tracks = [];
    if (this.dummyTrack) tracks.push(this.dummyTrack);
    if (this.localStream) {
      this.localStream.getAudioTracks().forEach(t => tracks.push(t));
    }
    return new MediaStream(tracks);
  }

  hasRealVideoTrack() {
    return !!(
      this.localStream &&
      this.localStream.getVideoTracks().some(t => !t._isDummy && t.readyState !== 'ended')
    );
  }

  hasRealAudioTrack() {
    return !!(
      this.localStream &&
      this.localStream.getAudioTracks().some(t => t.readyState !== 'ended')
    );
  }

  initiateCall() {
    if (!this.session || typeof this.session.callOpponent !== 'function') return;
    if (this.mediaCall) {
      try { this.mediaCall.close(); } catch {}
      this.mediaCall = null;
    }
    const stream = this.getCallStream();
    const call = this.session.callOpponent(stream);
    if (call) this.bindMediaCall(call);
  }

  async handleIncomingCall(call) {
    if (!call) return;
    if (this._mediaReadyPromise) {
      try { await this._mediaReadyPromise; } catch {}
    }
    const stream = this.getCallStream();
    try {
      call.answer(stream);
      this.bindMediaCall(call);
    } catch {}
  }

  bindMediaCall(call) {
    this.mediaCall = call;
    call.on('stream', stream => {
      clearTimeout(this.retryTimer);
      this.remoteStream = stream;
      this.attachStreamsToVideos();
      this.renderUI();
    });
    call.on('close', () => {
      if (this.mediaCall === call) {
        this.mediaCall = null;
        this.remoteStream = null;
        this.renderUI();
      }
    });
    call.on('error', () => {
      if (this.mediaCall === call) {
        this.mediaCall = null;
        this.remoteStream = null;
        this.renderUI();
      }
    });
  }

  handlePeerMediaMeta(meta) {
    if (!meta) return;
    const prevCam = this.oppMeta.camOn;
    this.oppMeta = {
      camOn: Boolean(meta.camOn),
      micOn: Boolean(meta.micOn),
      gpsOn: Boolean(meta.gpsOn),
      location: meta.location || null
    };
    this.renderUI();

    // If opponent reports camera ON but we haven't received their stream yet, retry call cleanly
    if (this.oppMeta.camOn && (!this.remoteStream || !prevCam)) {
      clearTimeout(this.retryTimer);
      this.retryTimer = setTimeout(() => {
        if (this.session && this.oppMeta.camOn && !this.remoteStream) {
          this.initiateCall();
        }
      }, 1500);
    }
  }

  sendMetaToOpponent() {
    if (!this.session || typeof this.session.sendPeerMediaMeta !== 'function') return;
    this.session.sendPeerMediaMeta({
      camOn: this.camOn && this.hasRealVideoTrack(),
      micOn: this.micOn && this.hasRealAudioTrack(),
      gpsOn: this.gpsOn,
      location: this.gpsOn ? this.myLocation : null
    });
  }

  autoStopCameraAfterRounds(limit = 3) {
    if (this.camAutoStopped) return;
    this.camAutoStopped = true;

    const hadCam = this.camOn || this.hasRealVideoTrack();
    this.camOn = false;

    if (this.localStream) {
      this.localStream.getVideoTracks().forEach(t => {
        try { t.stop(); } catch {}
        try { this.localStream.removeTrack(t); } catch {}
      });
    }
    if (this.dom.localVideo) {
      this.dom.localVideo.srcObject = null;
    }

    this.sendMetaToOpponent();
    this.renderUI();

    if (hadCam && typeof this.dom.onNotify === 'function') {
      this.dom.onNotify(`📷 Đã xong ${limit} ván — Camera tự tắt để tiết kiệm pin`);
    }
  }

  async toggleCam() {
    if (!this.camOn && (!this.localStream || this.localStream.getVideoTracks().length === 0)) {
      try {
        const vs = await navigator.mediaDevices.getUserMedia({ video: true });
        if (!this.localStream) this.localStream = new MediaStream();
        vs.getVideoTracks().forEach(t => this.localStream.addTrack(t));
        // Re-initiate call so opponent receives newly added video track
        this.initiateCall();
      } catch {
        return;
      }
    }
    this.camOn = !this.camOn;
    this.applyTrackStates();
    this.attachStreamsToVideos();
    this.sendMetaToOpponent();
    this.renderUI();
  }

  async toggleMic() {
    if (!this.micOn && (!this.localStream || this.localStream.getAudioTracks().length === 0)) {
      try {
        const as = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!this.localStream) this.localStream = new MediaStream();
        as.getAudioTracks().forEach(t => this.localStream.addTrack(t));
        this.initiateCall();
      } catch {
        return;
      }
    }
    this.micOn = !this.micOn;
    this.applyTrackStates();
    this.sendMetaToOpponent();
    this.renderUI();
  }

  toggleGps() {
    this.gpsOn = !this.gpsOn;
    if (this.gpsOn) {
      this.startGpsWatch();
    } else {
      this.stopGpsWatch();
      this.myLocation = null;
    }
    this.sendMetaToOpponent();
    this.renderUI();
  }

  attachStreamsToVideos() {
    const d = this.dom;
    if (d.localVideo && this.localStream && d.localVideo.srcObject !== this.localStream) {
      d.localVideo.srcObject = this.localStream;
      d.localVideo.play?.().catch(() => {});
    }
    if (d.remoteVideo && this.remoteStream) {
      if (d.remoteVideo.srcObject !== this.remoteStream) {
        d.remoteVideo.srcObject = this.remoteStream;
      }
      const p = d.remoteVideo.play?.();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          // If browser blocks unmuted autoplay, fallback to muted so video still renders immediately
          d.remoteVideo.muted = true;
          d.remoteVideo.play?.().catch(() => {});
        });
      }
    }
  }

  renderUI() {
    const d = this.dom;
    const isLive = this.camOn || this.micOn || this.gpsOn;
    d.btnTogglePanel?.classList.toggle('media-live', isLive);

    // Local self-view
    const showLocalCam = this.camOn && !!(this.localStream && this.localStream.getVideoTracks().length);
    d.localVideoWrap?.classList.toggle('hidden', !showLocalCam);

    // Remote video
    const hasRemoteVideo = !!(this.remoteStream && this.oppMeta.camOn && this.remoteStream.getVideoTracks().length);
    d.remotePlaceholder?.classList.toggle('hidden', hasRemoteVideo);
    if (d.remotePlaceholderText) {
      d.remotePlaceholderText.textContent = this.oppMeta.camOn
        ? 'Đang kết nối camera đối thủ...'
        : 'Đối thủ chưa bật camera';
    }

    // Opponent badges
    if (d.oppStatusBadge) {
      const camTag = this.oppMeta.camOn ? '📷 Bật' : '📷 Tắt';
      const micTag = this.oppMeta.micOn ? '🎤 Bật' : '🔇 Tắt';
      d.oppStatusBadge.textContent = `${camTag} • ${micTag}`;
    }

    // GPS section
    const oppLoc = this.oppMeta.gpsOn ? this.oppMeta.location : null;
    if (d.gpsSection) {
      d.gpsSection.classList.toggle('hidden', !this.mapOpen);
    }

    if (d.gpsText) {
      if (oppLoc) {
        let distStr = '';
        if (this.myLocation) {
          const km = haversineKm(this.myLocation.lat, this.myLocation.lng, oppLoc.lat, oppLoc.lng);
          distStr = ` • Cách bạn ${formatDistance(km)}`;
        }
        d.gpsText.textContent = `📍 ${oppLoc.lat.toFixed(5)}, ${oppLoc.lng.toFixed(5)}${distStr}`;
      } else {
        d.gpsText.textContent = '📍 Đối thủ chưa bật GPS';
      }
    }

    if (d.gpsLink) {
      if (oppLoc) {
        d.gpsLink.href = `https://www.google.com/maps?q=${oppLoc.lat},${oppLoc.lng}`;
        d.gpsLink.classList.remove('hidden');
      } else {
        d.gpsLink.classList.add('hidden');
      }
    }

    if (d.gpsIframe) {
      if (oppLoc && this.mapOpen) {
        const key = `${oppLoc.lat.toFixed(4)},${oppLoc.lng.toFixed(4)}`;
        if (key !== this.lastMapKey) {
          this.lastMapKey = key;
          d.gpsIframe.src = buildOsmEmbedUrl(oppLoc.lat, oppLoc.lng);
        }
        d.gpsIframe.classList.remove('hidden');
      } else {
        d.gpsIframe.classList.add('hidden');
      }
    }

    // Bottom toggle buttons
    if (d.btnCam) {
      d.btnCam.textContent = this.camOn ? '📷 Cam' : '📷 Tắt';
      d.btnCam.classList.toggle('on', this.camOn);
      d.btnCam.classList.toggle('off', !this.camOn);
    }
    if (d.btnMic) {
      d.btnMic.textContent = this.micOn ? '🎤 Mic' : '🔇 Tắt';
      d.btnMic.classList.toggle('on', this.micOn);
      d.btnMic.classList.toggle('off', !this.micOn);
    }
    if (d.btnGps) {
      d.btnGps.textContent = this.gpsOn ? '📍 GPS' : '📍 Tắt';
      d.btnGps.classList.toggle('on', this.gpsOn);
      d.btnGps.classList.toggle('off', !this.gpsOn);
    }
    if (d.btnMap) {
      d.btnMap.classList.toggle('on', this.mapOpen);
    }
  }

  enableDragAndResize() {
    const panel = this.dom.panel;
    const header = this.dom.header;
    const resizeHandle = this.dom.resizeHandle;
    if (!panel) return;

    // Drag by header
    if (header) {
      let dragging = false;
      let startX = 0;
      let startY = 0;
      let origLeft = 0;
      let origTop = 0;

      const onDown = (clientX, clientY) => {
        if (this.isExpanded) return;
        const rect = panel.getBoundingClientRect();
        dragging = true;
        startX = clientX;
        startY = clientY;
        origLeft = rect.left;
        origTop = rect.top;
        panel.style.left = `${origLeft}px`;
        panel.style.top = `${origTop}px`;
        panel.style.right = 'auto';
      };

      const onMove = (clientX, clientY) => {
        if (!dragging) return;
        const maxLeft = Math.max(8, window.innerWidth - panel.offsetWidth - 8);
        const maxTop = Math.max(54, window.innerHeight - 60);
        const nextLeft = Math.min(maxLeft, Math.max(8, origLeft + (clientX - startX)));
        const nextTop = Math.min(maxTop, Math.max(54, origTop + (clientY - startY)));
        panel.style.left = `${nextLeft}px`;
        panel.style.top = `${nextTop}px`;
      };

      const onUp = () => { dragging = false; };

      header.addEventListener('mousedown', e => {
        if (e.target.closest('button')) return;
        onDown(e.clientX, e.clientY);
      });
      window.addEventListener('mousemove', e => onMove(e.clientX, e.clientY));
      window.addEventListener('mouseup', onUp);

      header.addEventListener('touchstart', e => {
        if (e.target.closest('button') || !e.touches[0]) return;
        onDown(e.touches[0].clientX, e.touches[0].clientY);
      }, { passive: true });
      window.addEventListener('touchmove', e => {
        if (dragging && e.touches[0]) onMove(e.touches[0].clientX, e.touches[0].clientY);
      }, { passive: true });
      window.addEventListener('touchend', onUp);
    }

    // Resize by bottom-right corner handle
    if (resizeHandle) {
      let resizing = false;
      let startX = 0;
      let startY = 0;
      let origW = 0;
      let origH = 0;

      const onDown = (clientX, clientY) => {
        if (this.isExpanded) this.toggleExpand();
        const rect = panel.getBoundingClientRect();
        resizing = true;
        startX = clientX;
        startY = clientY;
        origW = rect.width;
        origH = rect.height;
        panel.style.left = `${rect.left}px`;
        panel.style.top = `${rect.top}px`;
        panel.style.right = 'auto';
      };

      const onMove = (clientX, clientY) => {
        if (!resizing) return;
        const maxW = Math.min(680, window.innerWidth - 16);
        const maxH = Math.min(680, window.innerHeight - 70);
        const w = Math.min(maxW, Math.max(240, origW + (clientX - startX)));
        const h = Math.min(maxH, Math.max(250, origH + (clientY - startY)));
        panel.style.width = `${w}px`;
        panel.style.height = `${h}px`;
      };

      const onUp = () => { resizing = false; };

      resizeHandle.addEventListener('mousedown', e => {
        e.preventDefault();
        onDown(e.clientX, e.clientY);
      });
      window.addEventListener('mousemove', e => onMove(e.clientX, e.clientY));
      window.addEventListener('mouseup', onUp);

      resizeHandle.addEventListener('touchstart', e => {
        if (!e.touches[0]) return;
        e.preventDefault();
        onDown(e.touches[0].clientX, e.touches[0].clientY);
      }, { passive: false });
      window.addEventListener('touchmove', e => {
        if (resizing && e.touches[0]) onMove(e.touches[0].clientX, e.touches[0].clientY);
      }, { passive: true });
      window.addEventListener('touchend', onUp);
    }
  }

  stop() {
    clearTimeout(this.retryTimer);
    this.stopGpsWatch();
    if (this.mediaCall) {
      try { this.mediaCall.close(); } catch {}
      this.mediaCall = null;
    }
    if (this.dummyTrack) {
      try { this.dummyTrack.stop(); } catch {}
      this.dummyTrack = null;
    }
    if (this.localStream) {
      try { this.localStream.getTracks().forEach(t => t.stop()); } catch {}
      this.localStream = null;
    }
    this.remoteStream = null;
    this.session = null;
    this.camOn = false;
    this.micOn = false;
    this.gpsOn = false;
    this.camAutoStopped = false;
    this.myLocation = null;
    this.oppMeta = { camOn: false, micOn: false, gpsOn: false, location: null };
    this.lastMapKey = '';
    if (this.dom.localVideo) this.dom.localVideo.srcObject = null;
    if (this.dom.remoteVideo) this.dom.remoteVideo.srcObject = null;
    if (this.dom.gpsIframe) this.dom.gpsIframe.src = 'about:blank';
    this.setPanelOpen(false);
    this.dom.btnTogglePanel?.classList.add('hidden');
    this.dom.btnTogglePanel?.classList.remove('media-live');
  }
}
