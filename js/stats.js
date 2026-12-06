// 人数の記録と CSV 出力
// 記録は1分単位で localStorage に保存し、CSV を出すときに指定の時間幅でまとめる。
//   minutes["2026-12-06 10:05"] = { s: 立ち止まり, p: 通過, a: 1(計測していた) }

const KEY = 'stopwatch.stats.v1';

const pad = (n) => String(n).padStart(2, '0');

function minuteKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export class Stats {
  constructor() {
    this.data = { minutes: {}, counter: { stops: 0, passes: 0 } };
    try {
      const saved = JSON.parse(localStorage.getItem(KEY));
      if (saved && saved.minutes) this.data = saved;
    } catch {
      /* 壊れていたら空から始める */
    }
    this.dirty = false;
  }

  get counter() {
    return this.data.counter;
  }

  _bucket() {
    const k = minuteKey();
    return (this.data.minutes[k] ||= { s: 0, p: 0, a: 0 });
  }

  addStop() {
    this._bucket().s++;
    this.data.counter.stops++;
    this.dirty = true;
  }

  addPass() {
    this._bucket().p++;
    this.data.counter.passes++;
    this.dirty = true;
  }

  // 計測していた時間を記録する（その分に1回でも呼ばれれば1分）
  markActive() {
    const b = this._bucket();
    if (!b.a) {
      b.a = 1;
      this.dirty = true;
    }
  }

  // 画面のカウンタだけを0に戻す（時間帯別の記録は残す）
  resetCounter() {
    this.data.counter = { stops: 0, passes: 0 };
    this.dirty = true;
    this.save();
  }

  clearAll() {
    this.data = { minutes: {}, counter: { stops: 0, passes: 0 } };
    this.dirty = true;
    this.save();
  }

  save() {
    if (!this.dirty) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
      this.dirty = false;
    } catch (e) {
      console.warn('記録を保存できませんでした', e);
    }
  }

  get range() {
    const keys = Object.keys(this.data.minutes).sort();
    return keys.length ? { from: keys[0], to: keys[keys.length - 1] } : null;
  }

  toCSV(intervalMin) {
    const groups = new Map();
    for (const [k, v] of Object.entries(this.data.minutes)) {
      const [date, time] = k.split(' ');
      const [h, m] = time.split(':').map(Number);
      const start = Math.floor((h * 60 + m) / intervalMin) * intervalMin;
      const gk = `${date} ${pad(Math.floor(start / 60))}:${pad(start % 60)}`;
      const g = groups.get(gk) || { date, start, s: 0, p: 0, a: 0 };
      g.s += v.s;
      g.p += v.p;
      g.a += v.a;
      groups.set(gk, g);
    }

    const fmt = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
    const lines = ['日付,時間帯,計測時間(分),立ち止まり人数,通過人数,立ち止まり率(%)'];
    for (const gk of [...groups.keys()].sort()) {
      const g = groups.get(gk);
      const rate = g.p > 0 ? ((g.s / g.p) * 100).toFixed(1) : '';
      lines.push([g.date, `${fmt(g.start)}-${fmt(g.start + intervalMin)}`, g.a, g.s, g.p, rate].join(','));
    }
    return lines.join('\r\n') + '\r\n';
  }

  downloadCSV(intervalMin) {
    const csv = this.toCSV(intervalMin);
    // Excel で文字化けしないように BOM を付ける
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
    const d = new Date();
    const name = `stopcount_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}.csv`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
}
