import { Camera } from './camera.js';
import { PersonDetector } from './detector.js';
import { Tracker } from './tracker.js';
import { Stats } from './stats.js';
import { ScreenWakeLock } from './wakelock.js';

const $ = (id) => document.getElementById(id);

const MAX_DIM = 960; // 表示・検知用 canvas の長辺（px）
const SETTINGS_KEY = 'stopwatch.settings.v1';
const COLOR_MOVING = '#2f7df6';
const COLOR_STOPPED = '#f2453d';

// ---------------- 設定 ----------------
const defaults = {
  facing: 'environment',
  zoom: 1,
  stopSec: 3,
  tolerance: 0.3,
  score: 0.4,
  detFps: 10,
  csvInterval: 10,
};
let settings = { ...defaults };
try {
  settings = { ...defaults, ...JSON.parse(localStorage.getItem(SETTINGS_KEY)) };
} catch {
  /* 既定値を使う */
}
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

// ---------------- 部品 ----------------
const video = $('video');
const canvas = $('view');
const ctx = canvas.getContext('2d');

const camera = new Camera(video);
const detector = new PersonDetector();
const tracker = new Tracker();
const stats = new Stats();
const wakeLock = new ScreenWakeLock(showWakeStatus);

tracker.stopSec = settings.stopSec;
tracker.tolerance = settings.tolerance;
tracker.onPass = () => {
  stats.addPass();
  renderCounts();
};
tracker.onStop = () => {
  stats.addStop();
  renderCounts();
};

let crop = 1;          // 映像を切り出して拡大する倍率
let lastFrameAt = 0;
let lastDetectAt = 0;
let detectTimes = [];  // 直近1秒の検知時刻（fps表示用）

// ---------------- 表示 ----------------
function renderCounts() {
  $('stopCount').textContent = stats.counter.stops;
  $('passCount').textContent = stats.counter.passes;
}

function renderRecordInfo() {
  const r = stats.range;
  $('recordInfo').textContent = r ? `保存されている記録：${r.from} 〜 ${r.to}` : '保存されている記録はありません';
}

function showWakeStatus(state) {
  const el = $('wakeStatus');
  const labels = { on: '画面ON: 維持中', off: '画面ON: 解除', unsupported: '画面ON: 非対応', error: '画面ON: 失敗' };
  el.textContent = labels[state] || '画面ON: --';
  el.className = 'pill ' + (state === 'on' ? 'on' : 'warn');
  if (state === 'unsupported' || state === 'error') {
    toast('画面のスリープを止められませんでした。端末の設定で自動ロックをオフにしてください。', 6000);
  }
}

let toastTimer = 0;
function toast(text, ms = 3000) {
  const el = $('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), ms);
}

function drawOverlay() {
  const lw = Math.max(2, canvas.width / 300);
  const fs = Math.max(14, Math.round(canvas.width / 40));
  ctx.lineWidth = lw;
  ctx.font = `bold ${fs}px system-ui, sans-serif`;
  ctx.textBaseline = 'top';

  for (const t of tracker.visible) {
    const { x, y, w, h } = t.box;
    const stopped = t.stillSec >= tracker.stopSec;
    const color = stopped ? COLOR_STOPPED : COLOR_MOVING;

    ctx.strokeStyle = color;
    ctx.strokeRect(x, y, w, h);

    const label = `#${t.id} ${t.stillSec.toFixed(1)}s${t.counted ? ' ✓' : ''}`;
    const tw = ctx.measureText(label).width + fs * 0.6;
    const th = fs * 1.4;
    const ly = y - th >= 0 ? y - th : y;
    ctx.fillStyle = color;
    ctx.fillRect(x - lw / 2, ly, tw, th);
    ctx.fillStyle = '#fff';
    ctx.fillText(label, x + fs * 0.3 - lw / 2, ly + fs * 0.2);

    // 立ち止まり判定までの進み具合
    if (!stopped) {
      const p = Math.min(1, t.stillSec / tracker.stopSec);
      ctx.fillStyle = COLOR_STOPPED;
      ctx.fillRect(x, y + h - lw * 2, w * p, lw * 2);
    }
  }
}

// ---------------- メインループ ----------------
function frame() {
  requestAnimationFrame(frame);
  if (video.readyState < 2 || !video.videoWidth) return;

  const now = performance.now();
  // 画面が隠れていた後などで時間が飛んだら、追跡をやり直す
  if (now - lastFrameAt > 2000) tracker.reset();
  lastFrameAt = now;

  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const s = Math.min(1, MAX_DIM / Math.max(vw, vh));
  const cw = Math.round(vw * s);
  const ch = Math.round(vh * s);
  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = cw;
    canvas.height = ch;
    tracker.reset();
  }

  // 映像の中央を切り出して canvas いっぱいに描く（デジタルズーム）
  const sw = vw / crop;
  const sh = vh / crop;
  ctx.save();
  if (camera.mirrored) {
    ctx.translate(cw, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, cw, ch);
  ctx.restore();

  // 拡大した後の画像で人を検知する
  if (detector.detector && now - lastDetectAt >= 1000 / settings.detFps) {
    lastDetectAt = now;
    try {
      const dets = detector.detect(canvas);
      tracker.update(dets, now);
      stats.markActive();
    } catch (e) {
      console.error(e);
    }
    detectTimes.push(now);
    detectTimes = detectTimes.filter((t) => now - t < 1000);
    $('fps').textContent = `検知 ${detectTimes.length} 回/秒`;
    $('nowCount').textContent = tracker.visible.length;
  }

  drawOverlay();
}

// ---------------- 設定の変更（「決定」を押すまで反映しない） ----------------
// 誤ってスライダーに触れても計測に影響しないよう、変更はいったん pending に置き、
// 「決定」で反映、「取消」か一定時間操作がなければ元に戻す。
// ズームだけは画角を見ながら合わせられるよう、決定前でも映像に仮反映する。

const AUTO_CANCEL_SEC = 15;
const pending = {};
let autoCancelTimer = 0;
let autoCancelLeft = 0;

async function applyZoom() {
  const z = 'zoom' in pending ? pending.zoom : settings.zoom;
  crop = await camera.setZoom(z);
  tracker.reset();
}

const controls = [
  { id: 'zoom', key: 'zoom', format: (v) => `${v.toFixed(1)}倍`, preview: () => applyZoom(), apply: () => applyZoom() },
  { id: 'stopSec', key: 'stopSec', format: (v) => `${v.toFixed(1)}秒`, apply: (v) => (tracker.stopSec = v) },
  { id: 'tolerance', key: 'tolerance', format: (v) => v.toFixed(2), apply: (v) => (tracker.tolerance = v) },
  { id: 'score', key: 'score', format: (v) => v.toFixed(2), apply: (v) => detector.setScoreThreshold(v) },
  { id: 'detFps', key: 'detFps', format: (v) => `${v}回/秒` },
  { id: 'csvInterval', key: 'csvInterval' },
];

function showControl(c, value) {
  $(c.id).value = String(value);
  const out = $(c.id + 'Val');
  if (out && c.format) out.textContent = c.format(value);
  $(c.id).closest('.row').classList.toggle('pending', c.key in pending);
}

function renderConfirmBar() {
  const n = Object.keys(pending).length;
  $('confirmBar').hidden = n === 0;
  $('confirmMsg').textContent = `${n}件の変更が未決定です（${autoCancelLeft}秒後に元に戻ります）`;
}

function startAutoCancel() {
  autoCancelLeft = AUTO_CANCEL_SEC;
  clearInterval(autoCancelTimer);
  autoCancelTimer = setInterval(() => {
    autoCancelLeft--;
    if (autoCancelLeft <= 0) cancelPending(true);
    else renderConfirmBar();
  }, 1000);
}

function commitPending() {
  for (const c of controls) {
    if (!(c.key in pending)) continue;
    settings[c.key] = pending[c.key];
    delete pending[c.key];
    if (c.apply) c.apply(settings[c.key]);
    showControl(c, settings[c.key]);
  }
  saveSettings();
  clearInterval(autoCancelTimer);
  renderConfirmBar();
  toast('設定を変更しました');
}

function cancelPending(auto = false) {
  const hadZoom = 'zoom' in pending;
  for (const c of controls) {
    delete pending[c.key];
    showControl(c, settings[c.key]);
  }
  if (hadZoom) applyZoom();
  clearInterval(autoCancelTimer);
  renderConfirmBar();
  toast(auto ? '決定されなかったため、設定を元に戻しました' : '設定の変更を取り消しました');
}

for (const c of controls) {
  showControl(c, settings[c.key]);
  const eventName = $(c.id).tagName === 'SELECT' ? 'change' : 'input';
  $(c.id).addEventListener(eventName, () => {
    const v = Number($(c.id).value);
    if (v === settings[c.key]) delete pending[c.key];
    else pending[c.key] = v;
    showControl(c, v);
    if (c.preview) c.preview(v);
    startAutoCancel();
    renderConfirmBar();
  });
}

$('applyBtn').addEventListener('click', commitPending);
$('cancelBtn').addEventListener('click', () => cancelPending(false));

$('switchCam').addEventListener('click', async () => {
  const devices = await navigator.mediaDevices.enumerateDevices();
  if (devices.filter((d) => d.kind === 'videoinput').length < 2) {
    toast('この端末にはカメラが1台しかありません');
    return;
  }
  const next = camera.facing === 'user' ? 'environment' : 'user';
  try {
    await camera.start(next);
    settings.facing = next;
    saveSettings();
    await applyZoom();
    toast(next === 'user' ? 'インカメラに切り替えました' : 'アウトカメラに切り替えました');
  } catch (e) {
    console.error(e);
    toast('カメラを切り替えられませんでした');
  }
});

$('resetBtn').addEventListener('click', () => {
  if (!confirm('カウンタを0に戻しますか？\n（時間帯別の記録は残ります）')) return;
  stats.resetCounter();
  renderCounts();
});

$('csvBtn').addEventListener('click', () => {
  stats.save();
  if (!stats.range) {
    toast('まだ記録がありません');
    return;
  }
  stats.downloadCSV(settings.csvInterval);
});

$('clearBtn').addEventListener('click', () => {
  if (!confirm('時間帯別の記録をすべて消去します。\n先にCSVを出力しましたか？')) return;
  if (!confirm('本当に消去しますか？元に戻せません。')) return;
  stats.clearAll();
  renderCounts();
  renderRecordInfo();
  toast('記録を消去しました');
});

$('panel').querySelector('details').addEventListener('toggle', renderRecordInfo);

const fsBtn = $('fullscreenBtn');
if (!document.documentElement.requestFullscreen) {
  fsBtn.hidden = true; // iPhone の Safari などは非対応
} else {
  fsBtn.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => toast('全画面にできませんでした'));
  });
}

// 記録はこまめに保存する
setInterval(() => stats.save(), 5000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') stats.save();
});
window.addEventListener('pagehide', () => stats.save());

// ---------------- 開始 ----------------
renderCounts();

if (!window.isSecureContext || !navigator.mediaDevices) {
  $('startMsg').textContent = 'カメラを使うには https:// または localhost で開いてください。';
  $('startBtn').disabled = true;
}

$('startBtn').addEventListener('click', async () => {
  $('startBtn').disabled = true;
  $('startMsg').textContent = '';
  wakeLock.enable(); // ユーザー操作の直後に要求する

  try {
    await camera.start(settings.facing);
  } catch (e) {
    console.error(e);
    $('startMsg').textContent =
      e.name === 'NotAllowedError'
        ? 'カメラの使用が許可されませんでした。ブラウザの設定で許可してください。'
        : `カメラを起動できませんでした（${e.name}）`;
    $('startBtn').disabled = false;
    return;
  }

  $('startScreen').hidden = true;
  await applyZoom();
  requestAnimationFrame(frame);

  $('loading').hidden = false;
  try {
    await detector.load(settings.score);
    $('loading').hidden = true;
  } catch (e) {
    console.error(e);
    $('loading').textContent = '人の検知モデルを読み込めませんでした。ネット接続を確認して再読み込みしてください。';
  }
});
