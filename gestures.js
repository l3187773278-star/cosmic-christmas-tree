const commands = new Map([
  ['Closed_Fist', 'showTree'],
  ['Open_Palm', 'enterGalaxy'],
  ['Victory', 'viewPhotos'],
  ['Pointing_Up', 'selectPhoto'],
]);
const sceneHoldMs = 190;
const victoryHoldMs = 260;
const photoHoldMs = 520;
const recognitionGapMs = 200;
const victoryReleaseMs = 380;
const fingerKnuckles = [5, 9, 13, 17];

export function readHandPose(result, pinching, aspect = 1) {
  const hand = result.landmarks[0];
  if (!hand) return 'None';
  const gesture = result.gestures[0]?.[0];
  const label = gesture?.categoryName;
  const score = gesture?.score ?? 0;
  const pose = score >= .6 && commands.has(label) ? label : 'None';
  const world = result.worldLandmarks?.[0];
  const landmarks = world ?? hand;
  const yScale = world ? 1 : 1 / aspect;
  const distance = (a, b) => Math.hypot(a.x - b.x, (a.y - b.y) * yScale, a.z - b.z);
  const palmLength = distance(landmarks[0], landmarks[9]);
  if (!(palmLength > 0)) return pose;
  const gap = distance(landmarks[4], landmarks[8]) / palmLength;
  const wrist = landmarks[0];
  const indexReach = distance(wrist, landmarks[8]) / palmLength;

  const fingers = fingerKnuckles.map(index => {
    const knuckle = landmarks[index];
    const middleJoint = landmarks[index + 1];
    const tip = landmarks[index + 3];
    const proximal = distance(knuckle, middleJoint);
    if (proximal < palmLength * .08) return {};
    const length = distance(knuckle, tip);
    const extension = distance(wrist, tip) - distance(wrist, middleJoint);
    return {
      folded: length < 1.58 * proximal && extension < palmLength * .08,
      straight: length > 1.70 * proximal && extension > palmLength * .12,
    };
  });
  const folded = fingers.filter(finger => finger.folded).length;
  const straight = fingers.filter(finger => finger.straight).length;
  const [index,middle,ring,pinky] = fingers;
  // A fist often leaves the thumb touching the index finger. A raised thumb
  // with folded fingers can also be a thumbs-up, which has no assigned action.
  const thumbRaised = (label==='Thumb_Up' || label==='Thumb_Down') && score>=.55;
  if (folded===4 && !thumbRaised) return 'Closed_Fist';
  if (label==='Closed_Fist' && score>=.43 && folded>=3 && !index.straight && indexReach<1.12) {
    return 'Closed_Fist';
  }
  if ((straight===4 || (label==='Open_Palm' && score>=.43 && straight>=3 && folded===0)) && gap>.43) {
    return 'Open_Palm';
  }
  const pinchTarget = pose === 'Closed_Fist' ? .17 : .28;
  const minimumReach = pose === 'Closed_Fist' ? 1.12 : .90;
  if (pinching && gap<.44) return 'Pinch';
  if (gap < pinchTarget && indexReach > minimumReach) return 'Pinch';
  if (index.straight && middle.straight && ring.folded && pinky.folded) {
    const separation=distance(landmarks[8],landmarks[12])/palmLength;
    if (separation>.27 || (label==='Victory' && score>=.43)) return 'Victory';
  }
  if (index.straight && middle.folded && ring.folded && pinky.folded) return 'Pointing_Up';
  if ((pose==='Open_Palm' && folded>=2) || (pose==='Closed_Fist' && straight>=2)) return 'None';
  return pose;
}

export class GestureState {
  constructor(actions) {
    this.actions = actions;
    this.reset();
  }

  reset() {
    this.actions.clearPhotoAim?.();
    this.clearPose();
    this.victoryLatched = false;
    this.lastVictoryAt = -Infinity;
  }

  clearPose() {
    this.pose = 'None';
    this.heldMs = 0;
    this.matched = false;
    this.lastMatch = -Infinity;
    this.fired = false;
    this.pinchSamples = 0;
    this.anchor = null;
    this.photoTarget = null;
  }

  update(pose, hand, now) {
    if (now-this.lastVictoryAt>victoryReleaseMs) this.victoryLatched=false;
    if (hand && pose==='Victory') this.lastVictoryAt=now;
    if (this.pose !== 'None' && now-this.lastMatch>recognitionGapMs) {
      if (this.pose==='Pointing_Up') this.actions.clearPhotoAim?.();
      this.clearPose();
    }
    if (!hand) {
      this.matched = false;
      this.anchor = null;
      this.pinchSamples = 0;
      if (this.pose==='Pointing_Up') this.resetAim();
      return;
    }

    if (pose==='None') {
      // Ignore one uncertain label, but give it no time toward a command.
      this.matched=false;
      if (this.pose==='Pointing_Up') {
        this.heldMs=0;
        this.photoTarget=null;
      }
      return;
    }
    if (this.pose==='Pointing_Up' && pose!=='Pointing_Up') this.resetAim();
    if (pose === 'Pinch') {
      if (this.pose !== 'Pinch') {
        this.clearPose();
        this.pose = 'Pinch';
      }
      this.lastMatch = now;
      this.pinchSamples++;
      if (this.pinchSamples < 2) return;
      const point = {
        x: 1 - (hand[4].x + hand[8].x) / 2,
        y: (hand[4].y + hand[8].y) / 2,
      };
      const dx = point.x - (this.anchor?.x ?? point.x);
      const dy = point.y - (this.anchor?.y ?? point.y);
      const distance = Math.hypot(dx, dy);
      if (distance > .20 || !this.anchor) {
        this.anchor = point;
      } else if (distance >= .006) {
        this.actions.move(dx, dy);
        this.anchor = point;
      }
      return;
    }

    const command = commands.get(pose);
    if (!command) return;
    const pointing=pose==='Pointing_Up';
    const photoTarget=pointing ? this.actions.aimPhoto?.(hand[8],now) ?? null : null;
    if (this.pose !== pose || photoTarget!==this.photoTarget) {
      this.clearPose();
      this.pose = pose;
      this.photoTarget=photoTarget;
    }
    if (this.matched) this.heldMs+=Math.min(110,now-this.lastMatch);
    this.matched=true;
    this.lastMatch = now;
    if (pointing && photoTarget===null) return;
    const holdMs=pointing ? photoHoldMs : pose==='Victory' ? victoryHoldMs : sceneHoldMs;
    if (!this.fired && this.heldMs>=holdMs && !(pose==='Victory' && this.victoryLatched)) {
      this.fired = true;
      if (pose==='Victory') this.victoryLatched=true;
      if (pointing) this.actions.selectPhoto?.(photoTarget);
      else this.actions[command]?.();
    }
  }

  resetAim() {
    this.actions.clearPhotoAim?.();
    this.photoTarget=null;
    this.heldMs=0;
    this.fired=false;
  }
}

// Keep the user's selected input. On recovery ask for the camera's own
// default format, since some virtual devices cannot produce a 640×480 stream.
export function requestGestureCamera(devices,recovering=false) {
  const preferred={width:{ideal:640},height:{ideal:480},frameRate:{ideal:30},facingMode:{ideal:'user'}};
  return devices.getUserMedia({video:recovering ? true : preferred,audio:false});
}

export function isCameraRetryable(error){
  return ['NotReadableError','AbortError','OverconstrainedError','NotFoundError'].includes(error?.name);
}

export async function startGestures(actions, report, recovering=false) {
  let stream, track, recognizer, video, timer, watchdog, frameCallback;
  let stopped = false;
  let lastFrameAt = 0;
  let lastInferenceAt = -Infinity;
  let lastVideoTime = -1;
  let cameraReady = false;
  let cameraFrames = 0;
  let tracking = false;
  let pollFrames = false;
  const state = new GestureState(actions);
  const clearTracking = () => {
    state.reset();
    tracking=false;
    report({ tracking: false, pose: 'None' });
  };
  const onVisibility = () => {
    lastFrameAt = performance.now();
    clearTracking();
  };
  const stop = () => {
    if (stopped) return;
    stopped = true;
    state.reset();
    removeEventListener('pagehide', stop);
    document.removeEventListener('visibilitychange', onVisibility);
    clearTimeout(timer);
    clearInterval(watchdog);
    if (frameCallback !== undefined) video.cancelVideoFrameCallback(frameCallback);
    stream?.getTracks().forEach(track => track.stop());
    recognizer?.close();
    video?.remove();
  };
  const fail = (camera, error, retryable) => {
    if (stopped) return;
    stop();
    report({ camera, error: String(error), tracking: false, pose: 'None', retryable });
  };
  addEventListener('pagehide', stop, { once: true });
  try {
    report({ camera: 'requesting', tracking: false });
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access requires a secure, camera-enabled browser context.');
    stream = await requestGestureCamera(navigator.mediaDevices,recovering);
    if (stopped) { stream.getTracks().forEach(t => t.stop()); return stop; }
    track = stream.getVideoTracks()[0];
    track.addEventListener('ended', () => {
      fail('unavailable', 'Camera stream ended.', true);
    }, { once: true });
    track.addEventListener('mute', clearTracking);
    report({ camera: 'loading', tracking: false });
    video = document.createElement('video');
    video.muted = true;
    video.autoplay = true;
    video.playsInline = true;
    video.srcObject = stream;
    document.body.append(video);
    await video.play();
    if (stopped) return stop;
    const { FilesetResolver, GestureRecognizer } = await import('./vendor/vision/vision_bundle.mjs');
    const vision = await FilesetResolver.forVisionTasks(new URL('./vendor/vision/wasm', import.meta.url).href);
    recognizer = await GestureRecognizer.createFromOptions(vision, {
      baseOptions: { modelAssetPath: new URL('./assets/gesture_recognizer.task', import.meta.url).href, delegate: 'CPU' },
      runningMode: 'VIDEO',
      numHands: 1,
      minHandDetectionConfidence: .50,
      minHandPresenceConfidence: .50,
      minTrackingConfidence: .50,
    });
    if (stopped) { recognizer.close(); return stop; }
    document.addEventListener('visibilitychange', onVisibility);
    lastFrameAt = performance.now();
    watchdog = setInterval(() => {
      if (document.hidden) return;
      const now=performance.now();
      const gap=now-lastFrameAt;
      if (gap>300) {
        if (tracking) clearTracking();
        // A video element can keep advancing after frame callbacks stall.
        if (!pollFrames && frameCallback!==undefined && video.currentTime!==lastVideoTime && !track.muted) {
          video.cancelVideoFrameCallback(frameCallback);
          frameCallback=undefined;
          pollFrames=true;
          detect(now);
        }
      }
      if (now-lastFrameAt>2600) fail('inference-error', 'Camera stopped delivering frames.', true);
    }, 250);
    const sample = (now, videoTime) => {
      if (stopped || document.hidden || track.muted || video.readyState<2 || videoTime===lastVideoTime) return;
      lastVideoTime=videoTime;
      lastFrameAt=now;
      if (now-lastInferenceAt<26) return;
      lastInferenceAt=now;
      try {
        const result=recognizer.recognizeForVideo(video,now);
        const hand=result.landmarks[0];
        const pinching=state.pose==='Pinch' && now-state.lastMatch<=recognitionGapMs;
        const pose=readHandPose(result,pinching,video.videoWidth/video.videoHeight || 1);
        state.update(pose,hand,now);
        tracking=Boolean(hand);
        if (!cameraReady) {
          cameraReady=true;
          report({ camera: 'ready', error: null });
        }
        report({ tracking, pose, cameraFrames: ++cameraFrames });
      } catch (error) {
        fail('inference-error', error, true);
      }
    };
    const detect = (now) => {
      frameCallback=undefined;
      sample(now,video.currentTime);
      if (!stopped) schedule();
    };
    const schedule = () => {
      if (!pollFrames && video.requestVideoFrameCallback) frameCallback = video.requestVideoFrameCallback(detect);
      else timer = setTimeout(() => detect(performance.now()), document.hidden ? 200 : 30);
    };
    schedule();
  } catch (error) {
    fail('unavailable', error, isCameraRetryable(error));
  }
  return stop;
}
