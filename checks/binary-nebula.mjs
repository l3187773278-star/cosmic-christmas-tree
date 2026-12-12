// Run on /?inspect=1&camera=0&time=16&gallery=1&transition=1 in a browser.
// await (await import('./checks/binary-nebula.mjs')).checkSpiral()
// Exercises the live scene and gesture state machine. No photo reads or writes.
import { GestureState } from '../gestures.js?v=9.0';

function assert(condition,message){
  if(!condition)throw new Error(message);
}

function fingertip(ndc){
  const distance=(Math.sqrt(.96**2+4*.94*Math.abs(ndc))-.96)/(4*.94);
  return .5-Math.sign(ndc)*distance;
}

export function checkSpiral(){
  const app=window.treeTest;
  assert(app?.state.camera==='disabled-for-inspection' && app.state.galleryProgress===1,
    'Open the camera-disabled inspection page with gallery=1 and transition=1');
  const actions=app.actions, hand=Array.from({length:21},()=>({x:.5,y:.5,z:0}));
  const start=app.state.time;
  let minimum=Infinity,samples=0,confirmed=0;
  actions.clearPhotoAim();
  try{
    // Cover more than a full turn of the disk.
    for(let time=12;time<=261;time+=3){
      app.seek(time);
      const {slots,previews,loadedPreviews}=app.photos();
      assert(!previews.length && !loadedPreviews.length,'A projection outlived its ribbon');
      assert(slots.length===60 && new Set(slots.map(s=>s.id)).size===60,'Photo IDs must be unique');
      assert(app.state.nuclei.length===1,'Only one spiral centre is allowed');
      for(const [i,s] of slots.entries()){
        assert(s.id===i+1 && s.world.every(Number.isFinite),'Invalid star '+s.id);
        assert(Math.abs(s.x)<1 && Math.abs(s.y)<1 && Math.abs(s.z)<1,'Star outside viewport '+s.id+' at '+time);
        for(let j=0;j<i;j++){
          const other=slots[j];
          minimum=Math.min(minimum,Math.hypot((s.x-other.x)*innerWidth,(s.y-other.y)*innerHeight)/2);
        }
      }
      samples++;
    }
    assert(minimum>.026*Math.min(innerWidth,innerHeight),'Photo markers too close');
    app.seek(16);
    for(const star of app.photos().slots){
      const controller=new GestureState(actions);
      hand[8]={x:fingertip(star.x),y:fingertip(star.y),z:0};
      const previous=app.photos().selected;
      for(let i=0;i<=10;i++)controller.update('Pointing_Up',hand,40*i);
      const interim=app.photos();
      assert(interim.hovered===star.id && interim.selected===previous,'Premature or incorrect target '+star.id);
      for(let i=11;i<=16;i++)controller.update('Pointing_Up',hand,40*i);
      assert(app.photos().selected===star.id,'Failed to select '+star.id);
      actions.clearPhotoAim();
      confirmed++;
    }
    const target=app.photos().slots[0];
    actions.aimPhoto({x:fingertip(target.x),y:fingertip(target.y)},900);
    app.seek(17);
    const locked=app.photos().slots[0];
    assert(Math.hypot(target.x-locked.x,target.y-locked.y)<1e-6,'Drift during aim');
    actions.clearPhotoAim();
    app.seek(18);
    const moved=app.photos().slots[0];
    assert(Math.hypot(target.x-moved.x,target.y-moved.y)>1e-4,'Orbit did not resume');
    assert(!app.state.errors.length,app.state.errors.join(', '));
    return {viewport:[innerWidth,innerHeight],samples,confirmed,minimumSpacingPx:+minimum.toFixed(2)};
  }finally{
    actions.clearPhotoAim();
    app.seek(start);
  }
}

// Run with a free transition on /?inspect=1&camera=0&time=16.
// Sample the real requestAnimationFrame loop at a fixed stellar clock. This
// checks the physical camera, not just a separate copy of the path formulas.
export async function checkFlight(){
  const app=window.treeTest;
  const state=app?.state;
  assert(state?.camera==='disabled-for-inspection' && state.galleryProgress===0 &&
    !new URLSearchParams(location.search).has('transition'),'Start on the inspection tree with no fixed transition');
  const start=state.time,eye=state.eye.slice(),sky=state.background.slice();
  const next=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  const deadline=performance.now()+40000;
  let frames=0,peak=0,first=null,last=null,shock=false;
  let attached=0,turning=0,contact=0,wide=0;
  function track(){
    assert(performance.now()<deadline,'Timed out during flight');
    const p=state.galleryProgress;
    const previews=app.photos().previews.length;
    peak=Math.max(previews,peak);
    wide=Math.max(wide,state.fov);
    if(p<.34 || p>.62)assert(state.rush===0 && state.fov===40,'Camera rush outside gap');
    if(p<.815)assert(!state.lightning.length,'Premature lightning');
    if(p>.805)assert(!previews,'Projection left in orbit');
    if(p>.815 && p<1 && state.lightning.length)shock=true;
    if(p>.132 && p<.224){
      assert(state.treeLight>.40 && state.sources.length===2,'Tree vanished before launch');
      for(const [i,{bough,tail}] of state.sources.entries()){
        const gap=Math.hypot(...tail.map((n,j)=>n-bough[j]));
        assert(gap<1e-5 && state.flow[i][2][0]>tail[0]+1,'Detached stream '+i);
      }
      attached++;
    }
    if(p>.29 && p<.55){
      const [low,high]=state.flow;
      assert(high[1][1]-low[1][1]>1,'Streams collapsed into one');
      for(const path of state.flow){
        assert(path[0][0]<path[1][0] && path[1][0]<path[2][0],'Stream turned back');
      }
      // A bough recedes towards its trunk while feeding the stream.
      // Follow the moving brightness peaks, not the midpoint of its changing length.
      const sample=[state.energy[0][0],state.energy[1][0],state.eye[0]];
      if(!first)first=sample;
      last=sample;
    }
    if(p>.737 && p<.791){
      const center=state.nuclei[0];
      for(const position of state.energy){
        assert(Math.hypot(...position.map((v,j)=>v-center[j]))<1e-5,'Energy did not reach nucleus');
      }
      contact++;
    }
    if(p>=.842 && p<.94){
      // The two opposite primary arms must be wound around the same nucleus.
      const center=state.nuclei[0];
      const [gold,blue]=state.flow;
      for(let i=0;i<3;i++){
        const error=Math.hypot(...gold[i].map((v,j)=>.5*(v+blue[i][j])-center[j]));
        assert(error<.15,'The main arms lost their common center');
      }
      turning++;
    }
    frames++;
  }
  try{
    app.seek(16);
    app.actions.enterGalaxy();
    while(state.galleryProgress<1){await next();track();}
    assert(wide>61,'Camera did not widen during flight');
    assert(contact>0,'Missing energy transfer');
    assert(turning>0,'Missing winding interval');
    assert(attached>0,'No visible interval with both streams connected');
    assert(first && last.every((x,i)=>x>first[i]+2),'Tracks and camera must travel to the right');
    assert(peak>0 && shock,'Missing photos or formation lightning');
    assert(Math.abs(state.background[2]-sky[2])>.18,'Sky did not turn');
    assert(state.lightning.length>0,'Missing lightning at 16 seconds');
    app.seek(20.5);
    assert(!state.lightning.length,'Lightning never subsided');
    const shift=last.map((x,i)=>+(x-first[i]).toFixed(2));
    app.actions.showTree();
    while(state.galleryProgress>0){await next();track();}
    app.seek(start);
    assert(state.eye.every((x,i)=>Math.abs(x-eye[i])<.01),'Camera drifted on return');
    assert(!state.errors.length,state.errors.join(', '));
    return {frames,attached,contact,turning,wide,peak,shock,shift,returned:state.galleryProgress===0};
  }finally{
    app.actions.showTree();
    app.seek(start);
  }
}
