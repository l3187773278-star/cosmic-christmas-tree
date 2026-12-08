// Pure logic is shared by the camera controller and deterministic checks.
export class GestureState {
  constructor(actions) { this.actions = actions; this.reset(); }
  reset() { this.pose = ''; this.since = 0; this.fired = false; this.anchor = null; this.lastSeen = -Infinity; }
  update(pose, hand, now) {
    if (!hand || pose === 'None') { this.reset(); return; }
    if (now - this.lastSeen > 300) { this.pose = ''; this.anchor = null; this.fired = false; }
    this.lastSeen = now;
    if (pose !== this.pose) { this.pose = pose; this.since = now; this.fired = false; this.anchor = null; }
    if (pose === 'Closed_Fist' && now - this.since >= 650 && !this.fired) { this.actions.pause(); this.fired = true; }
    if (pose === 'Victory' && now - this.since >= 450 && !this.fired) { this.actions.replay(); this.fired = true; }
    if (pose === 'Open_Palm' || pose === 'Pinch') {
      const point = { x: 1 - hand[9].x, y: hand[9].y };
      if (this.anchor) {
        const dx = Math.max(-.06, Math.min(.06, point.x - this.anchor.x));
        const dy = Math.max(-.06, Math.min(.06, point.y - this.anchor.y));
        if (pose === 'Pinch') this.actions.zoom(dy * 36);
        else this.actions.rotate(dx * 3.8, dy * 2.6);
      }
      this.anchor = point;
    }
  }
}

export async function startGestures(actions, report) {
  let stream, recognizer, video, timer, stopped = false;
  const state = new GestureState(actions);
  const stop = () => { removeEventListener('pagehide', stop); stopped = true; clearTimeout(timer); stream?.getTracks().forEach(t => t.stop()); recognizer?.close(); video?.remove(); };
  addEventListener('pagehide', stop, { once: true });
  try {
    report({ camera: 'requesting', tracking: false });
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access requires a secure, camera-enabled browser context.');
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user', frameRate: { ideal: 24, max: 30 } }, audio: false });
    if (stopped) { stream.getTracks().forEach(t => t.stop()); return stop; }
    video = document.createElement('video'); video.muted = true; video.autoplay = true; video.playsInline = true; video.srcObject = stream; document.body.append(video); await video.play();
    const { FilesetResolver, GestureRecognizer } = await import('./vendor/vision/vision_bundle.mjs');
    const vision = await FilesetResolver.forVisionTasks(new URL('./vendor/vision/wasm', import.meta.url).href);
    recognizer = await GestureRecognizer.createFromOptions(vision, { baseOptions: { modelAssetPath: new URL('./assets/gesture_recognizer.task', import.meta.url).href, delegate: 'CPU' }, runningMode: 'VIDEO', numHands: 1, minHandDetectionConfidence: .6, minTrackingConfidence: .6 });
    if (stopped) { recognizer.close(); return stop; }
    report({ camera: 'ready', tracking: false, error: null });
    stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      stop();
      report({ camera: 'unavailable', tracking: false, retryable: true, error: 'Camera stream ended.' });
    }, { once: true });
    let last = -1;
    let lastFrameAt = performance.now();
    const detect = () => {
      if (stopped) return;
      if (document.hidden) { state.reset(); lastFrameAt=performance.now(); timer = setTimeout(detect, 200); return; }
      try {
        if (video.readyState >= 2 && last !== video.currentTime) {
          last = video.currentTime;
          lastFrameAt=performance.now();
          const now = performance.now(), result = recognizer.recognizeForVideo(video, now), hand = result.landmarks[0];
          let pose = result.gestures[0]?.[0]?.score >= .6 ? result.gestures[0][0].categoryName : 'None';
          if (hand && pose !== 'Closed_Fist' && pose !== 'Victory') {
            const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
            const gap = distance(hand[4],hand[8]) / Math.max(.02,distance(hand[0],hand[9]));
            if (gap < (state.pose === 'Pinch' ? .42 : .28)) pose = 'Pinch';
          }
          state.update(pose, hand, now); report({ tracking: !!hand, pose });
        } else if (performance.now()-lastFrameAt>4000) {
          throw new Error('Camera stopped delivering frames.');
        }
        timer = setTimeout(detect, 45);
      } catch (error) { stop(); report({ camera: 'inference-error', error: String(error), tracking: false, retryable: true }); }
    };
    detect();
  } catch (error) { if(stopped)return stop; stop(); report({ camera: 'unavailable', error: String(error), tracking: false, retryable: ['NotReadableError','AbortError'].includes(error.name) }); }
  return stop;
}
