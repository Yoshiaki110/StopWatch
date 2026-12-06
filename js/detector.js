// MediaPipe Tasks Vision の ObjectDetector で「人」だけを検知する

const VERSION = '0.10.14';
const LIB_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/vision_bundle.mjs`;
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/wasm`;
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite';

export class PersonDetector {
  constructor() {
    this.detector = null;
    this.lastTs = 0;
  }

  async load(scoreThreshold) {
    const { FilesetResolver, ObjectDetector } = await import(LIB_URL);
    const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
    const options = (delegate) => ({
      baseOptions: { modelAssetPath: MODEL_URL, delegate },
      runningMode: 'VIDEO',
      scoreThreshold,
      maxResults: 30,
      categoryAllowlist: ['person'],
    });
    try {
      this.detector = await ObjectDetector.createFromOptions(fileset, options('GPU'));
    } catch (e) {
      console.warn('GPUで初期化できなかったためCPUで実行します', e);
      this.detector = await ObjectDetector.createFromOptions(fileset, options('CPU'));
    }
  }

  async setScoreThreshold(v) {
    if (this.detector) await this.detector.setOptions({ scoreThreshold: v });
  }

  // source（canvas）上の座標で {x, y, w, h, score} の配列を返す
  detect(source) {
    // VIDEO モードではタイムスタンプが単調増加である必要がある
    let ts = performance.now();
    if (ts <= this.lastTs) ts = this.lastTs + 1;
    this.lastTs = ts;

    const result = this.detector.detectForVideo(source, ts);
    return result.detections.map((d) => ({
      x: d.boundingBox.originX,
      y: d.boundingBox.originY,
      w: d.boundingBox.width,
      h: d.boundingBox.height,
      score: d.categories[0] ? d.categories[0].score : 0,
    }));
  }
}
