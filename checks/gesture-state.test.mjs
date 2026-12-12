import assert from 'node:assert/strict';
import { GestureState, readHandPose, requestGestureCamera, isCameraRetryable } from '../gestures.js';

const events = [];
let aimedSlot=null;
const controller = new GestureState({
  showTree: () => events.push('tree'),
  enterGalaxy: () => events.push('galaxy'),
  viewPhotos: () => events.push('photos'),
  aimPhoto: () => aimedSlot,
  selectPhoto: (id) => events.push(['select',id]),
  move: (x,y) => events.push(['move',x,y]),
});
const hand = Array.from({length:21}, () => ({x:.5,y:.5,z:0}));
function held(pose,start,duration) {
  for(let t=start;t<=start+duration;t+=50) controller.update(pose,hand,t);
}
held('Closed_Fist',0,150);
controller.update('None',hand,200);
controller.update('Closed_Fist',hand,280);
assert.equal(events.length,0);
held('Closed_Fist',330,600);
assert.deepEqual(events,['tree']);
controller.update('None',null,950);
held('Closed_Fist',1000,150);
assert.deepEqual(events,['tree']);
held('Open_Palm',1200,900);
assert.deepEqual(events,['tree','galaxy']);
controller.update('Open_Palm',hand,2150);
assert.equal(events.length,2);
held('Victory',2200,600);
assert.equal(events.at(-1),'photos');
aimedSlot=19;
held('Pointing_Up',2900,600);
assert.deepEqual(events.at(-1),['select',19]);
controller.update('Pinch',hand,3600);
controller.update('Pinch',hand,3650);
hand[4]={x:.501,y:.503,z:0};
hand[8]={x:.501,y:.503,z:0};
controller.update('Pinch',hand,3700);
assert.deepEqual(events.at(-1),['select',19]);
hand[4]={x:.55,y:.53,z:0};
hand[8]={x:.55,y:.53,z:0};
controller.update('Pinch',hand,3750);
assert.equal(events.at(-1)[0],'move');
assert(events.at(-1)[1]<0);
assert(events.at(-1)[2]>0);
const before=events.length;
controller.update('None',null,3800);
hand[4]={x:.1,y:.9,z:0};
hand[8]={x:.1,y:.9,z:0};
controller.update('Pinch',hand,3850);
controller.update('Pinch',hand,3900);
assert.equal(events.length,before);
held('Open_Palm',3950,150);
assert.equal(events.length,before);
held('Open_Palm',4150,200);
assert.equal(events.at(-1),'galaxy');
controller.update('None',null,4650);
held('Closed_Fist',4700,600);
assert.equal(events.at(-1),'tree');

// Construct positions in palm-length units to exercise the same classifier
// used with camera frames, including incorrect labels during a drag.
const landmarks = Array.from({length:21}, () => ({x:0,y:0,z:0}));
const point = (x,y) => ({x,y,z:0});
landmarks[0]=point(0,0);
landmarks[9]=point(0,1);
const read = (label, pinching = false, score = .93) => readHandPose({
  landmarks: [landmarks], worldLandmarks: [landmarks],
  gestures: [[{ categoryName: label, score }]],
},pinching);
landmarks[8]=point(.04,.74);
landmarks[4]=point(.01,.68);
assert.equal(read('Closed_Fist'),'Closed_Fist');
landmarks[8]=point(.24,1.24);
landmarks[4]=point(.33,1.25);
assert.equal(read('Closed_Fist'),'Pinch');
assert.equal(read('Pointing_Up'),'Pinch');
landmarks[4]=point(.56,1.25);
assert.equal(read('Closed_Fist',true),'Pinch');
landmarks[4]=point(.79,1.25);
assert.equal(read('Pointing_Up',true),'Pointing_Up');
assert.equal(read('Victory'),'Victory');

// Real fists can keep both tips touching while the other fingers fold.
for (const [index,x] of [[5,.25],[9,0],[13,-.24],[17,-.48]]) {
  landmarks[index]=point(x,1);
  landmarks[index+1]=point(x,1.30);
  landmarks[index+3]=point(x,.91);
}
landmarks[4]=point(.30,.88);
assert.equal(read('Closed_Fist',true),'Closed_Fist');
assert.equal(read('None',true),'Closed_Fist');
landmarks[8]=point(.25,1.52);
landmarks[4]=point(.33,1.51);
assert.equal(read('Closed_Fist',true),'Pinch');
const count = events.length;
controller.update(read('None'),hand,5400);
controller.update(read('None',true),hand,5450);
landmarks[8]=point(.25,.91);
landmarks[4]=point(.30,.88);
for (let now=5500; now<=6150; now+=50) {
  const label=now%100===0 ? 'Closed_Fist' : 'None';
  const pose=read(label,controller.pose==='Pinch');
  controller.update(pose,hand,now);
}
assert.deepEqual(events.slice(count),['tree']);
aimedSlot=null;
held('Pointing_Up',6250,450);
assert.equal(events.at(-1),'tree');
aimedSlot=18;
held('Pointing_Up',6750,200);
aimedSlot=19;
held('Pointing_Up',7000,200);
assert.equal(events.at(-1),'tree');
held('Pointing_Up',7250,350);
assert.deepEqual(events.slice(-1),[['select',19]]);
aimedSlot=20;
held('Pointing_Up',7650,450);
assert.deepEqual(events.slice(-1),[['select',19]]);
held('Pointing_Up',8150,100);
assert.deepEqual(events.slice(-1),[['select',20]]);
aimedSlot=21;
held('Pointing_Up',8300,450);
controller.update('None',hand,8800);
held('Pointing_Up',8850,350);
assert.deepEqual(events.slice(-1),[['select',20]]);
held('Pointing_Up',9250,200);
assert.deepEqual(events.slice(-1),[['select',21]]);
landmarks[8]=point(.25,1.75);
landmarks[4]=point(.62,1.08);
assert.equal(read('None'),'Pointing_Up');

// Joint geometry supplies an open palm and peace sign when the model wavers.
for (const [index,x] of [[5,.25],[9,0],[13,-.24],[17,-.48]]) {
  landmarks[index+3]=point(x*1.4,1.84);
}
assert.equal(read('None',true),'Open_Palm');
assert.equal(read('Open_Palm',false,.45),'Open_Palm');
landmarks[16]=point(-.24,.91);
landmarks[20]=point(-.48,.91);
assert.equal(read('None'),'Victory');
landmarks[12]=point(0,.91);
landmarks[8]=point(.25,.91);
assert.equal(read('Thumb_Up'),'None');
assert.equal(read('Closed_Fist',true,.45),'Closed_Fist');

const fastCommands=[];
const fast=new GestureState({
  showTree:()=>fastCommands.push('tree'),
  enterGalaxy:()=>fastCommands.push('galaxy'),
  viewPhotos:()=>fastCommands.push('photos'),
});
for(const t of [0,34,68,102]) fast.update('Open_Palm',hand,t);
fast.update('None',hand,136);
for(const t of [170,204,238]) fast.update('Open_Palm',hand,t);
assert.deepEqual(fastCommands,[]);
fast.update('Open_Palm',hand,272);
assert.deepEqual(fastCommands,['galaxy']);
fast.update('Pinch',hand,306);
fast.update('Pinch',hand,340);
for(let t=374;t<=578;t+=34) fast.update('Closed_Fist',hand,t);
assert.deepEqual(fastCommands,['galaxy','tree']);

for(let t=650;t<=950;t+=50) fast.update('Victory',hand,t);
fast.update('None',null,990);
for(let t=1170;t<=1520;t+=50) fast.update('Victory',hand,t);
assert.deepEqual(fastCommands,['galaxy','tree','photos']);
fast.update('None',null,1920);
for(let t=1960;t<=2260;t+=50) fast.update('Victory',hand,t);
assert.deepEqual(fastCommands,['galaxy','tree','photos','photos']);
console.log('PASS: scene commands tolerate brief uncertainty, fist exits pinch, Victory does not repeat, and photo selection still requires a stable target.');

// A failed format request can recover on the same camera without audio.
// Neither permission denial nor a blocked origin should cause a retry loop.
const requests=[];
const source={getUserMedia:async constraints=>{
  requests.push(constraints);
  if(requests.length===1) throw new DOMException('camera unavailable','NotReadableError');
  return 'stream';
}};
await assert.rejects(requestGestureCamera(source),isCameraRetryable);
assert.equal(await requestGestureCamera(source,true),'stream');
assert.equal(requests[0].video.width.ideal,640);
assert.equal(requests[0].audio,false);
assert.deepEqual(requests[1],{video:true,audio:false});
for(const name of ['NotAllowedError','SecurityError'])assert.equal(isCameraRetryable({name}),false);
for(const name of ['NotFoundError','OverconstrainedError','AbortError'])assert.equal(isCameraRetryable({name}),true);
console.log('PASS: camera recovery accepts native formats and respects denied access.');
