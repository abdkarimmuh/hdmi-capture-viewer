(() => {
  "use strict";

  const RESOLUTIONS = [
    { label: "Otomatis (default device)" },
    { label: "1920x1080 @60", width: 1920, height: 1080, frameRate: 60 },
    { label: "1920x1080 @30", width: 1920, height: 1080, frameRate: 30 },
    { label: "1280x720 @60", width: 1280, height: 720, frameRate: 60 },
    { label: "1280x720 @30", width: 1280, height: 720, frameRate: 30 },
    { label: "720x480 @30", width: 720, height: 480, frameRate: 30 },
  ];

  const STORAGE_KEY = "hdmi-capture-viewer:prefs";

  const el = {
    setup: document.getElementById("setup"),
    viewer: document.getElementById("viewer"),
    permissionGate: document.getElementById("permission-gate"),
    grantBtn: document.getElementById("grant-btn"),
    form: document.getElementById("setup-form"),
    videoSelect: document.getElementById("video-select"),
    audioSelect: document.getElementById("audio-select"),
    resolutionSelect: document.getElementById("resolution-select"),
    setupError: document.getElementById("setup-error"),
    video: document.getElementById("video"),
    overlay: document.getElementById("overlay"),
    statusText: document.getElementById("status-text"),
    changeDeviceBtn: document.getElementById("change-device-btn"),
    rotationLockBtn: document.getElementById("rotation-lock-btn"),
    muteBtn: document.getElementById("mute-btn"),
    fullscreenBtn: document.getElementById("fullscreen-btn"),
    reconnectBanner: document.getElementById("reconnect-banner"),
    reconnectBtn: document.getElementById("reconnect-btn"),
  };

  let currentStream = null;
  let wakeLock = null;
  let hideOverlayTimer = null;
  let hasPermission = false;
  let rotationLockEnabled = loadPrefs().rotationLockEnabled !== false;

  function loadPrefs() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
    } catch {
      return {};
    }
  }

  function savePrefs(prefs) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      /* ignore storage errors (private mode, quota, etc.) */
    }
  }

  function showError(message) {
    el.setupError.textContent = message;
    el.setupError.classList.remove("hidden");
  }

  function clearError() {
    el.setupError.classList.add("hidden");
    el.setupError.textContent = "";
  }

  // ---------- Permission + device enumeration ----------

  async function requestPermission() {
    clearError();
    try {
      const tempStream = await navigator.mediaDevices.getUserMedia({ video: true });
      tempStream.getTracks().forEach((t) => t.stop());
      hasPermission = true;
      el.permissionGate.classList.add("hidden");
      el.form.classList.remove("hidden");
      await populateDevices();
    } catch (err) {
      showError("Tidak bisa mengakses kamera: " + describeError(err));
    }
  }

  async function populateDevices() {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const videoInputs = devices.filter((d) => d.kind === "videoinput");
    const audioInputs = devices.filter((d) => d.kind === "audioinput");

    const prefs = loadPrefs();

    el.videoSelect.innerHTML = "";
    videoInputs.forEach((d, i) => {
      const opt = document.createElement("option");
      opt.value = d.deviceId;
      opt.textContent = d.label || `Video device ${i + 1}`;
      el.videoSelect.appendChild(opt);
    });
    if (videoInputs.length === 0) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "Tidak ada video device ditemukan";
      el.videoSelect.appendChild(opt);
    } else if (prefs.videoDeviceId && videoInputs.some((d) => d.deviceId === prefs.videoDeviceId)) {
      el.videoSelect.value = prefs.videoDeviceId;
    }

    el.audioSelect.innerHTML = '<option value="">Tanpa audio</option>';
    audioInputs.forEach((d, i) => {
      const opt = document.createElement("option");
      opt.value = d.deviceId;
      opt.textContent = d.label || `Audio device ${i + 1}`;
      el.audioSelect.appendChild(opt);
    });
    if (prefs.audioDeviceId && audioInputs.some((d) => d.deviceId === prefs.audioDeviceId)) {
      el.audioSelect.value = prefs.audioDeviceId;
    }

    if (el.resolutionSelect.options.length === 0) {
      RESOLUTIONS.forEach((r, i) => {
        const opt = document.createElement("option");
        opt.value = String(i);
        opt.textContent = r.label;
        el.resolutionSelect.appendChild(opt);
      });
    }
    if (typeof prefs.resolutionIndex === "number") {
      el.resolutionSelect.value = String(prefs.resolutionIndex);
    }
  }

  navigator.mediaDevices.addEventListener("devicechange", () => {
    if (hasPermission && el.setup.classList.contains("hidden") === false) {
      populateDevices().catch(() => {});
    }
  });

  // ---------- Streaming ----------

  function buildConstraints({ videoDeviceId, audioDeviceId, resolution, exactDevice }) {
    const videoConstraint = {};
    if (videoDeviceId) {
      videoConstraint.deviceId = exactDevice ? { exact: videoDeviceId } : videoDeviceId;
    }
    if (resolution && resolution.width) {
      videoConstraint.width = { ideal: resolution.width };
      videoConstraint.height = { ideal: resolution.height };
      videoConstraint.frameRate = { ideal: resolution.frameRate };
    }
    return {
      video: Object.keys(videoConstraint).length ? videoConstraint : true,
      audio: audioDeviceId ? { deviceId: exactDevice ? { exact: audioDeviceId } : audioDeviceId } : false,
    };
  }

  async function startStream({ videoDeviceId, audioDeviceId, resolution }) {
    clearError();
    stopStream();

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia(
        buildConstraints({ videoDeviceId, audioDeviceId, resolution, exactDevice: true })
      );
    } catch (err) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(
          buildConstraints({ videoDeviceId, audioDeviceId, resolution, exactDevice: false })
        );
      } catch (err2) {
        showError("Gagal memulai stream: " + describeError(err2));
        return false;
      }
    }

    currentStream = stream;
    el.video.srcObject = stream;
    el.video.muted = true;
    updateMuteButton();

    stream.getVideoTracks().forEach((track) => {
      track.addEventListener("ended", onTrackEnded);
    });

    savePrefs({
      ...loadPrefs(),
      videoDeviceId,
      audioDeviceId,
      resolutionIndex: Number(el.resolutionSelect.value),
    });

    showViewer();
    updateStatusText(stream);
    requestWakeLock();
    return true;
  }

  function stopStream() {
    if (currentStream) {
      currentStream.getTracks().forEach((t) => {
        t.removeEventListener("ended", onTrackEnded);
        t.stop();
      });
      currentStream = null;
    }
    el.video.srcObject = null;
    releaseWakeLock();
  }

  function onTrackEnded() {
    el.reconnectBanner.classList.remove("hidden");
  }

  function updateStatusText(stream) {
    const track = stream.getVideoTracks()[0];
    if (!track) return;
    const settings = track.getSettings();
    const parts = [];
    if (settings.width && settings.height) parts.push(`${settings.width}x${settings.height}`);
    if (settings.frameRate) parts.push(`${Math.round(settings.frameRate)}fps`);
    el.statusText.textContent = parts.join(" · ");
  }

  function describeError(err) {
    if (err && err.name === "NotAllowedError") return "izin akses kamera ditolak.";
    if (err && err.name === "NotFoundError") return "device tidak ditemukan.";
    if (err && err.name === "OverconstrainedError") return "resolusi tidak didukung device ini.";
    return (err && err.message) || String(err);
  }

  // ---------- Screens ----------

  function showViewer() {
    el.setup.classList.add("hidden");
    el.viewer.classList.remove("hidden");
    el.reconnectBanner.classList.add("hidden");
  }

  function showSetup() {
    el.viewer.classList.add("hidden");
    el.setup.classList.remove("hidden");
  }

  // ---------- Fullscreen ----------

  async function toggleFullscreen() {
    if (!document.fullscreenElement) {
      try {
        await el.viewer.requestFullscreen();
      } catch (err) {
        showStatusFlash("Fullscreen tidak didukung: " + describeError(err));
      }
    } else {
      await document.exitFullscreen();
    }
  }

  document.addEventListener("fullscreenchange", async () => {
    if (document.fullscreenElement) {
      if (rotationLockEnabled) await lockOrientation();
    } else {
      unlockOrientation();
    }
  });

  function showStatusFlash(message) {
    el.statusText.textContent = message;
  }

  // ---------- Rotation lock ----------

  async function lockOrientation() {
    try {
      if (screen.orientation && screen.orientation.lock) {
        await screen.orientation.lock("landscape");
      }
    } catch {
      /* orientation lock not supported/allowed here (e.g. not in fullscreen, or iOS) — non-fatal */
    }
  }

  function unlockOrientation() {
    try {
      if (screen.orientation && screen.orientation.unlock) {
        screen.orientation.unlock();
      }
    } catch {
      /* ignore */
    }
  }

  function updateRotationLockButton() {
    el.rotationLockBtn.textContent = rotationLockEnabled ? "🔒 Rotasi" : "🔓 Rotasi";
    el.rotationLockBtn.classList.toggle("active", rotationLockEnabled);
    el.rotationLockBtn.title = rotationLockEnabled
      ? "Rotasi terkunci ke landscape (klik untuk lepas)"
      : "Kunci rotasi ke landscape";
  }

  el.rotationLockBtn.addEventListener("click", async () => {
    rotationLockEnabled = !rotationLockEnabled;
    savePrefs({ ...loadPrefs(), rotationLockEnabled });
    updateRotationLockButton();
    if (document.fullscreenElement) {
      if (rotationLockEnabled) await lockOrientation();
      else unlockOrientation();
    }
  });

  // ---------- Wake Lock ----------

  async function requestWakeLock() {
    if (!("wakeLock" in navigator)) return;
    try {
      wakeLock = await navigator.wakeLock.request("screen");
    } catch {
      wakeLock = null;
    }
  }

  function releaseWakeLock() {
    if (wakeLock) {
      wakeLock.release().catch(() => {});
      wakeLock = null;
    }
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && currentStream) {
      requestWakeLock();
    }
  });

  // ---------- Mute ----------

  function updateMuteButton() {
    el.muteBtn.textContent = el.video.muted ? "🔇 Suara" : "🔊 Suara";
  }

  el.muteBtn.addEventListener("click", () => {
    el.video.muted = !el.video.muted;
    updateMuteButton();
  });

  // ---------- Overlay auto-hide ----------

  function showOverlay() {
    el.overlay.classList.remove("hide");
    clearTimeout(hideOverlayTimer);
    hideOverlayTimer = setTimeout(() => {
      el.overlay.classList.add("hide");
    }, 3000);
  }

  el.viewer.addEventListener("pointermove", showOverlay);
  el.viewer.addEventListener("pointerdown", showOverlay);

  // ---------- Events ----------

  el.grantBtn.addEventListener("click", requestPermission);

  el.form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const videoDeviceId = el.videoSelect.value;
    const audioDeviceId = el.audioSelect.value;
    const resolution = RESOLUTIONS[Number(el.resolutionSelect.value)] || RESOLUTIONS[0];
    if (!videoDeviceId) {
      showError("Pilih video device terlebih dahulu.");
      return;
    }
    await startStream({ videoDeviceId, audioDeviceId, resolution });
    showOverlay();
  });

  el.fullscreenBtn.addEventListener("click", toggleFullscreen);

  el.changeDeviceBtn.addEventListener("click", () => {
    stopStream();
    showSetup();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  });

  el.reconnectBtn.addEventListener("click", async () => {
    const prefs = loadPrefs();
    if (!prefs.videoDeviceId) {
      showSetup();
      return;
    }
    const resolution = RESOLUTIONS[prefs.resolutionIndex] || RESOLUTIONS[0];
    const ok = await startStream({
      videoDeviceId: prefs.videoDeviceId,
      audioDeviceId: prefs.audioDeviceId,
      resolution,
    });
    if (!ok) showSetup();
  });

  updateRotationLockButton();

  // ---------- Service worker ----------

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    });
  }
})();
