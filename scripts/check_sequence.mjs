import assert from 'node:assert/strict';
import { getSceneTime,getIntroState,SEQUENCE_KEYS,INTRO_TIMING } from '../sequence-timing.js';
import { getCrownState } from '../crown-transition.js';
for(const [elapsed,scene] of SEQUENCE_KEYS)assert.ok(Math.abs(getSceneTime(elapsed)-scene)<1e-10);
assert.equal(getCrownState(getSceneTime(6.7)).galaxy,1);
assert.ok(getCrownState(getSceneTime(10.71)).wraps.every(w=>w.progress===1));
assert.ok(getSceneTime(10.7)>25.59);
assert.ok(Math.abs(getSceneTime(11.7)-getSceneTime(10.7)-1)<1e-10);
assert.equal(getIntroState(INTRO_TIMING.flashPeak).flash,1);
assert.equal(getIntroState(3).active,false);
let previous=0;
for(let i=0;i<=1500;i++){
  const t=i/100,scene=getSceneTime(t),intro=getIntroState(t);
  assert.ok(Number.isFinite(scene)&&scene>=previous);
  assert.ok(intro.flash>=0&&intro.flash<=1);
  assert.ok(intro.afterglow>=0&&intro.afterglow<=1);
  previous=scene;
}
for(const [elapsed] of SEQUENCE_KEYS.slice(1)){
  assert.ok(Math.abs(getSceneTime(elapsed+1e-7)-getSceneTime(elapsed-1e-7))<1e-4,'Scene clock jumped');
  const d=1e-5,center=getSceneTime(elapsed);
  assert.ok(Math.abs((center-getSceneTime(elapsed-d))/d-(getSceneTime(elapsed+d)-center)/d)<.002,'Scene speed changed abruptly');
}
console.log('Sequence passed: continuous clock, 6.7s orb, 10.7s complete wraps, bounded single opening flash.');
