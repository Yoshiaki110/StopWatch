// 検知結果をフレーム間で対応付けてIDを振り、立ち止まりを判定する
//
// 立ち止まりの判定：
//   人の枠の中心が「基準点」から 枠の高さ × tolerance 以上離れたら基準点を置き直す。
//   基準点を置いてから stopSec 秒たったら「立ち止まり」とし、そのIDを1回だけ数える。

const CONFIRM_HITS = 3;     // この回数続けて検知されたら人として確定し、IDを振る
const MAX_LOST_MS = 1500;   // この時間見失ったら追跡をやめる
const SMOOTH = 0.5;         // 枠の揺れを抑えるための平滑化係数

function iou(a, b) {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

function centerDist(a, b) {
  const dx = a.x + a.w / 2 - (b.x + b.w / 2);
  const dy = a.y + a.h / 2 - (b.y + b.h / 2);
  return Math.hypot(dx, dy) / Math.max(a.h, b.h, 1);
}

export class Tracker {
  constructor() {
    this.tracks = [];
    this.nextId = 1;
    this.stopSec = 3;
    this.tolerance = 0.3;
    this.onPass = null; // 新しい人を確定したとき
    this.onStop = null; // 立ち止まりを確定したとき
  }

  // 追跡中の人を消す（ズーム変更やカメラ切替のとき）。IDの番号は続きから振る
  reset() {
    this.tracks = [];
  }

  // 確定済みで、いま見えている人
  get visible() {
    return this.tracks.filter((t) => t.id !== null && t.missed === 0);
  }

  update(dets, now) {
    // 1. 既存の追跡と検知結果の組み合わせに点数をつけ、良い順に対応付ける
    const pairs = [];
    this.tracks.forEach((t, ti) => {
      dets.forEach((d, di) => {
        const o = iou(t.box, d);
        const dist = centerDist(t.box, d);
        if (o >= 0.1 || dist < 0.6) pairs.push({ ti, di, cost: (1 - o) + 0.5 * dist });
      });
    });
    pairs.sort((a, b) => a.cost - b.cost);

    const usedT = new Set();
    const usedD = new Set();
    for (const p of pairs) {
      if (usedT.has(p.ti) || usedD.has(p.di)) continue;
      usedT.add(p.ti);
      usedD.add(p.di);
      this._hit(this.tracks[p.ti], dets[p.di], now);
    }

    // 2. 対応付かなかった追跡は見失い扱い。一定時間たったら削除
    this.tracks.forEach((t, ti) => {
      if (!usedT.has(ti)) t.missed++;
    });
    this.tracks = this.tracks.filter((t) => now - t.lastSeen <= MAX_LOST_MS);

    // 3. 対応付かなかった検知結果は新しい候補として追加
    dets.forEach((d, di) => {
      if (usedD.has(di)) return;
      this.tracks.push({
        id: null,
        box: { ...d },
        score: d.score,
        hits: 1,
        missed: 0,
        lastSeen: now,
        anchor: null,
        stillSince: now,
        stillSec: 0,
        counted: false,
      });
    });

    // 4. 立ち止まりの判定
    for (const t of this.tracks) {
      if (t.id === null) continue;
      t.stillSec = (now - t.stillSince) / 1000;
      if (!t.counted && t.stillSec >= this.stopSec) {
        t.counted = true;
        if (this.onStop) this.onStop(t);
      }
    }
  }

  _hit(t, d, now) {
    const b = t.box;
    b.x += (d.x - b.x) * SMOOTH;
    b.y += (d.y - b.y) * SMOOTH;
    b.w += (d.w - b.w) * SMOOTH;
    b.h += (d.h - b.h) * SMOOTH;
    t.score = d.score;
    t.hits++;
    t.missed = 0;
    t.lastSeen = now;

    if (t.id === null && t.hits >= CONFIRM_HITS) {
      t.id = this.nextId++;
      t.stillSince = now;
      t.anchor = null;
      if (this.onPass) this.onPass(t);
    }

    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    if (!t.anchor || Math.hypot(cx - t.anchor.x, cy - t.anchor.y) > b.h * this.tolerance) {
      t.anchor = { x: cx, y: cy };
      t.stillSince = now;
    }
  }
}
