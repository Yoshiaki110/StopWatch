// カメラの取得、イン/アウト切替、ズーム
// ズームは端末がカメラ側のズーム(zoom制約)に対応していればそれを使い、
// 足りない分は映像の中央を切り出して拡大する（デジタルズーム）。

export class Camera {
  constructor(video) {
    this.video = video;
    this.stream = null;
    this.facing = 'environment'; // 'environment' = アウトカメラ, 'user' = インカメラ
    this.hwZoom = null;          // {min, max} 端末のズーム範囲。非対応なら null
  }

  get track() {
    return this.stream ? this.stream.getVideoTracks()[0] : null;
  }

  // インカメラの映像は鏡像で表示する
  get mirrored() {
    return this.facing === 'user';
  }

  async start(facing = this.facing) {
    this.stop();
    this.facing = facing;
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: facing },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
    });
    this.video.srcObject = this.stream;
    await this.video.play();

    const track = this.track;
    const caps = typeof track.getCapabilities === 'function' ? track.getCapabilities() : {};
    this.hwZoom = caps.zoom && caps.zoom.max > caps.zoom.min
      ? { min: caps.zoom.min, max: caps.zoom.max }
      : null;

    const settings = track.getSettings();
    if (settings.facingMode) this.facing = settings.facingMode;
  }

  stop() {
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  // 倍率 z を設定し、映像を切り出して拡大する倍率（1以上）を返す
  async setZoom(z) {
    let crop = z;
    if (this.hwZoom && this.track) {
      const hz = Math.min(Math.max(z, this.hwZoom.min), this.hwZoom.max);
      try {
        await this.track.applyConstraints({ advanced: [{ zoom: hz }] });
        crop = z / hz;
      } catch {
        crop = z;
      }
    }
    return Math.max(1, crop);
  }
}
