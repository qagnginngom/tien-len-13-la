/**
 * Startup Permission Gate — Requests GPS/Location, Camera, and Microphone
 * automatically after the page finishes loading, before entering the app.
 */

export const permissionState = {
  location: { status: 'idle', detail: 'Đang chờ...', coords: null },
  camera: { status: 'idle', detail: 'Đang chờ...' },
  microphone: { status: 'idle', detail: 'Đang chờ...' }
};

function stopStream(stream) {
  if (!stream) return;
  try {
    stream.getTracks().forEach(t => t.stop());
  } catch {}
}

function mapMediaError(err, label) {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return { status: 'denied', detail: `Bạn đã từ chối quyền ${label}` };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return { status: 'error', detail: `Không tìm thấy thiết bị ${label}` };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return { status: 'error', detail: `${label} đang được ứng dụng khác sử dụng` };
  }
  if (name === 'SecurityError') {
    return { status: 'error', detail: 'Trình duyệt yêu cầu kết nối HTTPS' };
  }
  return { status: 'error', detail: `Không thể truy cập ${label}` };
}

function mapGeoError(err) {
  if (!err) return { status: 'error', detail: 'Không thể lấy vị trí' };
  if (err.code === 1) {
    return { status: 'denied', detail: 'Bạn đã từ chối quyền vị trí' };
  }
  if (err.code === 2) {
    return { status: 'error', detail: 'Không xác định được vị trí (hãy bật GPS)' };
  }
  if (err.code === 3) {
    return { status: 'error', detail: 'Hết thời gian lấy vị trí, hãy thử lại' };
  }
  return { status: 'error', detail: 'Không thể truy cập vị trí' };
}

async function queryBrowserPermission(name) {
  if (!navigator.permissions || typeof navigator.permissions.query !== 'function') {
    return null;
  }
  try {
    const res = await navigator.permissions.query({ name });
    return res;
  } catch {
    return null;
  }
}

async function requestCameraAndMic(onUpdate) {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    permissionState.camera = { status: 'unsupported', detail: 'Trình duyệt không hỗ trợ hoặc thiếu HTTPS' };
    permissionState.microphone = { status: 'unsupported', detail: 'Trình duyệt không hỗ trợ hoặc thiếu HTTPS' };
    onUpdate();
    return;
  }

  const needCam = permissionState.camera.status !== 'granted';
  const needMic = permissionState.microphone.status !== 'granted';
  if (!needCam && !needMic) return;

  if (needCam) {
    permissionState.camera = { status: 'requesting', detail: 'Đang yêu cầu quyền...' };
  }
  if (needMic) {
    permissionState.microphone = { status: 'requesting', detail: 'Đang yêu cầu quyền...' };
  }
  onUpdate();

  // Request combined camera + mic in one prompt when both are needed
  if (needCam && needMic) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      stopStream(stream);
      permissionState.camera = { status: 'granted', detail: 'Đã cấp quyền' };
      permissionState.microphone = { status: 'granted', detail: 'Đã cấp quyền' };
      onUpdate();
      return;
    } catch (combinedErr) {
      // If user explicitly denied the combined prompt, mark both denied;
      // otherwise test individually so e.g. missing webcam still reports mic accurately.
      if (combinedErr?.name === 'NotAllowedError' || combinedErr?.name === 'PermissionDeniedError') {
        permissionState.camera = mapMediaError(combinedErr, 'Camera');
        permissionState.microphone = mapMediaError(combinedErr, 'Microphone');
        onUpdate();
        return;
      }
    }
  }

  // Individual requests (fallback or when only one is still missing)
  if (needCam) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      stopStream(stream);
      permissionState.camera = { status: 'granted', detail: 'Đã cấp quyền' };
    } catch (err) {
      permissionState.camera = mapMediaError(err, 'Camera');
    }
    onUpdate();
  }

  if (needMic) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stopStream(stream);
      permissionState.microphone = { status: 'granted', detail: 'Đã cấp quyền' };
    } catch (err) {
      permissionState.microphone = mapMediaError(err, 'Microphone');
    }
    onUpdate();
  }
}

function requestLocation(onUpdate) {
  return new Promise(resolve => {
    if (permissionState.location.status === 'granted') {
      resolve();
      return;
    }

    if (!('geolocation' in navigator)) {
      permissionState.location = { status: 'unsupported', detail: 'Trình duyệt không hỗ trợ GPS', coords: null };
      onUpdate();
      resolve();
      return;
    }

    permissionState.location = { status: 'requesting', detail: 'Đang yêu cầu vị trí...', coords: null };
    onUpdate();

    navigator.geolocation.getCurrentPosition(
      pos => {
        permissionState.location = {
          status: 'granted',
          detail: 'Đã cấp quyền',
          coords: {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
            timestamp: pos.timestamp
          }
        };
        onUpdate();
        resolve();
      },
      err => {
        permissionState.location = { ...mapGeoError(err), coords: null };
        onUpdate();
        resolve();
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 60000
      }
    );
  });
}

export function allPermissionsGranted() {
  return (
    permissionState.location.status === 'granted' &&
    permissionState.camera.status === 'granted' &&
    permissionState.microphone.status === 'granted'
  );
}

/**
 * Triggers native browser permission prompts for Camera, Microphone, and GPS
 * right after the page finishes loading — with NO custom blocking popup UI.
 * Whether the user allows or blocks, the app remains immediately usable.
 */
export function initPermissionGate(onDone, onStatusChange) {
  function notifyStatus() {
    window.tlmnPermissions = permissionState;
    if (typeof onStatusChange === 'function') {
      onStatusChange({
        location: permissionState.location.status,
        camera: permissionState.camera.status,
        microphone: permissionState.microphone.status
      });
    }
  }

  async function attachPermissionListeners() {
    const map = [
      ['geolocation', 'location'],
      ['camera', 'camera'],
      ['microphone', 'microphone']
    ];
    for (const [permName, key] of map) {
      const permStatus = await queryBrowserPermission(permName);
      if (!permStatus) continue;
      permStatus.onchange = () => {
        if (permStatus.state === 'granted') {
          permissionState[key] = { ...permissionState[key], status: 'granted', detail: 'Đã cấp quyền' };
        } else if (permStatus.state === 'denied') {
          permissionState[key] = { ...permissionState[key], status: 'denied', detail: 'Quyền đang bị chặn' };
        }
        notifyStatus();
      };
    }
  }

  async function runNativePrompts() {
    notifyStatus();
    await requestCameraAndMic(notifyStatus);
    await requestLocation(notifyStatus);
    notifyStatus();
    if (typeof onDone === 'function') onDone(permissionState);
  }

  attachPermissionListeners();
  runNativePrompts();
}
