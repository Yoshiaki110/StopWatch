// 画面のスリープを止める（Screen Wake Lock API）
// 別のアプリに切り替えるなどして画面が隠れると解除されるので、戻ったときに取り直す。

export class ScreenWakeLock {
  constructor(onChange) {
    this.onChange = onChange; // 'on' | 'off' | 'unsupported' | 'error'
    this.lock = null;
    this.wanted = false;
    document.addEventListener('visibilitychange', () => {
      if (this.wanted && document.visibilityState === 'visible') this._request();
    });
  }

  get supported() {
    return 'wakeLock' in navigator;
  }

  async enable() {
    this.wanted = true;
    await this._request();
  }

  async _request() {
    if (!this.supported) {
      this.onChange('unsupported');
      return;
    }
    if (this.lock && !this.lock.released) return;
    try {
      this.lock = await navigator.wakeLock.request('screen');
      this.onChange('on');
      this.lock.addEventListener('release', () => this.onChange('off'));
    } catch (e) {
      console.warn('Wake Lock を取得できませんでした', e);
      this.onChange('error');
    }
  }
}
