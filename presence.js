/**
 * Ephemeral Live Presence Reporter (PeerJS)
 * Connects ONLY when admin.html is currently open — stores nothing on any server.
 */

export const ADMIN_PEER_ID = 'tlmn13-admin-monitor-qagnginngom';

function parseBrowserFromUA(ua, brands = []) {
  const brandStr = brands.map(b => `${b.brand} ${b.version}`).join(' | ');

  // In-app browsers (common in Vietnam)
  if (/Zalo/i.test(ua)) return 'Zalo In-App';
  if (/Messenger|FB_IAB|FBAN|FBAV/i.test(ua)) {
    return /Messenger/i.test(ua) ? 'Messenger In-App' : 'Facebook In-App';
  }
  if (/Instagram/i.test(ua)) return 'Instagram In-App';
  if (/BytedanceWebview|TikTok|musical_ly/i.test(ua)) return 'TikTok In-App';
  if (/Telegram/i.test(ua)) return 'Telegram In-App';
  if (/GSA\//i.test(ua)) return 'Google App (iOS)';

  // Cốc Cốc
  const cocCoc = ua.match(/coc_coc_browser\/([\d.]+)/i);
  if (cocCoc || /CocCoc/i.test(brandStr)) {
    return `Cốc Cốc${cocCoc ? ' ' + cocCoc[1].split('.')[0] : ''}`;
  }

  // Samsung Internet
  const samsung = ua.match(/SamsungBrowser\/([\d.]+)/i);
  if (samsung) return `Samsung Internet ${samsung[1].split('.')[0]}`;

  // Opera / Opera GX
  const opr = ua.match(/(?:OPR|OPT|Opera)\/([\d.]+)/i);
  if (opr || /Opera/i.test(brandStr)) {
    return `Opera${opr ? ' ' + opr[1].split('.')[0] : ''}`;
  }

  // Edge
  const edge = ua.match(/(?:Edg|EdgA|EdgiOS)\/([\d.]+)/i);
  if (edge || /Microsoft Edge/i.test(brandStr)) {
    return `Edge${edge ? ' ' + edge[1].split('.')[0] : ''}`;
  }

  // Vivaldi
  const vivaldi = ua.match(/Vivaldi\/([\d.]+)/i);
  if (vivaldi) return `Vivaldi ${vivaldi[1].split('.')[0]}`;

  // UC Browser
  if (/UCBrowser/i.test(ua)) return 'UC Browser';

  // Firefox
  const ff = ua.match(/(?:Firefox|FxiOS)\/([\d.]+)/i);
  if (ff) return `Firefox ${ff[1].split('.')[0]}`;

  // Chrome
  const chrome = ua.match(/(?:Chrome|CriOS)\/([\d.]+)/i);
  if (chrome) return `Chrome ${chrome[1].split('.')[0]}`;

  // Safari
  const safari = ua.match(/Version\/([\d.]+).*Safari/i);
  if (/Safari/i.test(ua)) {
    return `Safari${safari ? ' ' + safari[1] : ''}`;
  }

  return 'Trình duyệt khác';
}

export function detectDeviceInfoSync() {
  const ua = navigator.userAgent || '';
  const brands = navigator.userAgentData?.brands || [];
  let os = 'Không rõ';
  let deviceType = 'PC';
  let model = '';

  if (/iPhone/i.test(ua)) {
    const m = ua.match(/OS (\d+[_\d]*)/);
    const ver = m ? m[1].replace(/_/g, '.') : '';
    os = ver ? `iPhone • iOS ${ver}` : 'iPhone (iOS)';
    deviceType = 'Mobile';
  } else if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) {
    os = 'iPad (iPadOS)';
    deviceType = 'Tablet';
  } else if (/Android/i.test(ua)) {
    const vMatch = ua.match(/Android\s([\d.]+)/i);
    const mMatch = ua.match(/Android[^;]+;\s*([^;)]+?)(?:\sBuild|\))/i);
    os = vMatch ? `Android ${vMatch[1]}` : 'Android';
    if (mMatch && mMatch[1] && mMatch[1].trim() !== 'K') {
      model = mMatch[1].trim();
    }
    deviceType = /Mobile/i.test(ua) ? 'Mobile' : 'Tablet';
  } else if (/Windows NT 10\.0/i.test(ua)) {
    os = 'Windows 10/11';
  } else if (/Windows NT/i.test(ua)) {
    os = 'Windows';
  } else if (/Mac OS X/i.test(ua)) {
    const m = ua.match(/Mac OS X (\d+[_\d]*)/);
    os = m ? `macOS ${m[1].replace(/_/g, '.')}` : 'macOS';
  } else if (/Linux/i.test(ua)) {
    os = 'Linux';
  }

  const browser = parseBrowserFromUA(ua, brands);
  const screenStr = `${window.screen?.width || 0}×${window.screen?.height || 0}`;
  const cores = navigator.hardwareConcurrency ? `${navigator.hardwareConcurrency} nhân` : '';
  const ram = navigator.deviceMemory ? `${navigator.deviceMemory}GB RAM` : '';
  const net = navigator.connection?.effectiveType ? navigator.connection.effectiveType.toUpperCase() : '';

  const specs = [deviceType, `MH ${screenStr}`, cores, ram, net].filter(Boolean).join(' • ');
  const osLabel = model ? `${model} (${os})` : os;

  return {
    deviceType,
    os: osLabel,
    browser,
    screen: screenStr,
    specs,
    label: `${osLabel} • ${browser}`
  };
}

export async function detectDeviceInfoDetailed() {
  const info = detectDeviceInfoSync();
  const ua = navigator.userAgent || '';

  // 1. Detect Brave accurately (Brave masks itself as Chrome in UA)
  try {
    if (navigator.brave && typeof navigator.brave.isBrave === 'function') {
      const isBrave = await navigator.brave.isBrave();
      if (isBrave) {
        const ver = ua.match(/Chrome\/([\d.]+)/i);
        info.browser = `Brave${ver ? ' ' + ver[1].split('.')[0] : ''}`;
      }
    }
  } catch {}

  // 2. High-Entropy Client Hints (exact Windows 11 vs 10, exact Android phone model, exact browser brand)
  try {
    if (navigator.userAgentData && typeof navigator.userAgentData.getHighEntropyValues === 'function') {
      const hi = await navigator.userAgentData.getHighEntropyValues([
        'platform',
        'platformVersion',
        'model',
        'architecture',
        'fullVersionList'
      ]);

      // Exact Windows 10 vs Windows 11
      if (hi.platform === 'Windows' && hi.platformVersion) {
        const major = parseInt(hi.platformVersion.split('.')[0], 10);
        if (!Number.isNaN(major)) {
          info.os = major >= 13 ? 'Windows 11' : 'Windows 10';
          if (hi.architecture) info.os += ` (${hi.architecture})`;
        }
      }

      // Exact Android model
      if (hi.platform === 'Android' && hi.model) {
        const ver = hi.platformVersion ? `Android ${hi.platformVersion.split('.')[0]}` : 'Android';
        info.os = `${hi.model} (${ver})`;
      }

      // Check fullVersionList for Brave / Cốc Cốc / Edge / Opera if not already matched
      if (Array.isArray(hi.fullVersionList)) {
        const bNames = hi.fullVersionList.map(b => b.brand);
        if (bNames.some(n => /Brave/i.test(n))) info.browser = 'Brave';
        else if (bNames.some(n => /CocCoc/i.test(n))) info.browser = 'Cốc Cốc';
        else if (bNames.some(n => /Opera/i.test(n))) info.browser = 'Opera';
        else if (bNames.some(n => /Microsoft Edge/i.test(n))) {
          const e = hi.fullVersionList.find(b => /Microsoft Edge/i.test(b.brand));
          info.browser = `Edge ${e?.version?.split('.')[0] || ''}`.trim();
        }
      }
    }
  } catch {}

  info.label = `${info.os} • ${info.browser}`;
  return info;
}

export class PresenceReporter {
  constructor() {
    this.peer = null;
    this.conn = null;
    this.joinedAt = Date.now();
    this.device = detectDeviceInfoSync();
    this.retryTimer = null;
    this.state = {
      name: 'Khách',
      status: 'Đang ở sảnh',
      roomCode: '',
      role: '',
      round: 0,
      scoreText: '',
      permissions: {
        location: 'idle',
        camera: 'idle',
        microphone: 'idle'
      }
    };
  }

  start() {
    // Enrich device/browser info asynchronously (Brave, Win 11 vs 10, phone model, etc.)
    detectDeviceInfoDetailed().then(detailed => {
      this.device = detailed;
      this.sendUpdate();
    }).catch(() => {});

    if (typeof window.Peer === 'undefined') return;
    try {
      this.peer = new window.Peer({ debug: 0 });
      this.peer.on('open', () => {
        this.connectToAdmin();
        this.retryTimer = setInterval(() => {
          if (!this.conn || !this.conn.open) {
            this.connectToAdmin();
          }
        }, 7000);
      });
      this.peer.on('error', () => {
        // Silently ignore when admin.html is not open
      });
    } catch {
      // Non-critical
    }

    window.addEventListener('beforeunload', () => {
      try {
        if (this.conn && this.conn.open) this.conn.close();
        if (this.peer) this.peer.destroy();
      } catch {}
    });
  }

  connectToAdmin() {
    if (!this.peer || this.peer.destroyed || this.peer.disconnected) return;
    if (this.conn && this.conn.open) return;

    try {
      const conn = this.peer.connect(ADMIN_PEER_ID, { reliable: true });
      this.conn = conn;

      conn.on('open', () => {
        this.sendUpdate();
      });

      conn.on('data', msg => {
        if (msg && msg.type === 'PING') {
          this.sendUpdate();
        }
      });

      conn.on('close', () => {
        if (this.conn === conn) this.conn = null;
      });

      conn.on('error', () => {
        if (this.conn === conn) this.conn = null;
      });
    } catch {
      this.conn = null;
    }
  }

  update(partial) {
    this.state = { ...this.state, ...partial };
    this.sendUpdate();
  }

  sendUpdate() {
    if (!this.conn || !this.conn.open) return;
    try {
      this.conn.send({
        type: 'PRESENCE',
        payload: {
          ...this.state,
          joinedAt: this.joinedAt,
          device: this.device,
          updatedAt: Date.now()
        }
      });
    } catch {}
  }
}
