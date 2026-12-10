import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { startGestures } from './gestures.js?v=2.8';
import { treeShapeGLSL, ribbonShapeGLSL, createIllustrationDetails } from './illustration-details.js?v=3.4-nebula1';
import { crownTransitionGLSL, getCrownState } from './crown-transition.js?v=1.9';
import { getSceneTime, getIntroState } from './sequence-timing.js?v=1.9';
import { createBigBang } from './big-bang.js?v=1.9';

import { createPhotoGalaxy } from './photo-galaxy.js?v=3.4-nebula1';

const params = new URLSearchParams(location.search), inspect = params.get('inspect') === '1';
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: inspect });
renderer.setClearColor(0x000000); renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.03;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene(), world = new THREE.Group(); scene.add(world);
const photoGalaxy = createPhotoGalaxy(scene);
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, .1, 2400);
const composer = new EffectComposer(renderer); composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth,innerHeight), .80, .40, .65); composer.addPass(bloom); composer.addPass(new OutputPass());
const uniforms = { uTime: { value: 0 }, uElapsed: { value: 0 }, uHeight: { value: innerHeight * renderer.getPixelRatio() }, uGain: { value: 1 } };

// Sparse, procedural deep-space clouds. The black clear colour stays visible
// between the clouds; this is a three-dimensional sky, not a video or image.
const nebula = new THREE.Mesh(new THREE.SphereGeometry(105,24,16),new THREE.ShaderMaterial({
 uniforms:{uTime:uniforms.uTime,uElapsed:uniforms.uElapsed},side:THREE.BackSide,depthWrite:false,transparent:true,blending:THREE.AdditiveBlending,
 vertexShader:`varying vec3 vSky;void main(){vSky=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
 fragmentShader:/* glsl */`
 uniform float uTime;uniform float uElapsed;varying vec3 vSky;
 float hash(vec3 p){p=fract(p*.3183099+vec3(.11,.29,.47));p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
 float noise3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
 mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
 float fbm(vec3 p){float s=0.,a=.55;for(int i=0;i<4;i++){s+=noise3(p)*a;p=p*2.07+vec3(7.1,3.2,5.6);a*=.48;}return s;}
 void main(){
  vec3 d=normalize(vSky);float t=uTime*.012;
  vec3 p=d*8.+vec3(t*.42,-t*.17,t*.30);
  float gas=fbm(p+vec3(2.4,5.1,1.8));
  float billow=fbm(p*2.65+vec3(gas*2.3,1.7,5.));
  float grain=noise3(p*28.+billow*2.);
  // A tilted great circle keeps the Milky Way continuous when orbiting the tree.
  float lat=dot(d,normalize(vec3(-.34,1.,.025)))+.035*sin(d.x*6.+d.z*3.+t*.2);
  float bend=lat+(gas-.49)*.085;
  float band=exp(-abs(bend)*19.);
  float ridge=bend+.018+(billow-.5)*.070;
  float dark=exp(-ridge*ridge*2600.);
  float knots=smoothstep(.34,.76,billow)*(.22+.78*grain);
  float seam=exp(-abs(ridge-.033)*45.)*knots;
  // Thin folded wisps at the sides, leaving a dark window behind the trunk.
  float sides=smoothstep(.10,.56,abs(d.x));
  float fold=abs(gas-.51+.12*sin(d.y*8.+d.x*5.-t*.28));
  float lace=exp(-fold*43.)*sides*(.25+.75*billow);
  float contrast=mix(.58,1.,sides);
  vec3 diffuse=mix(vec3(.10,.045,.24),vec3(.17,.24,.51),billow);
  vec3 silver=mix(vec3(.56,.46,.86),vec3(1.16,.83,.57),smoothstep(.42,.69,gas));
  vec3 radiance=(diffuse*band*(.32+billow*.85)*(1.-dark*.78)+silver*(band*knots*.58+seam*.64)*(1.-dark*.80)+vec3(.36,.16,.62)*lace*.48)*contrast;
  radiance*=smoothstep(.8,5.,uTime)*smoothstep(.32,1.,uElapsed);
  gl_FragColor=vec4(radiance,1.);
 }`
}));nebula.renderOrder=-20;scene.add(nebula);
let seed = 19761207;
function random() { seed = (Math.imul(seed,1664525)+1013904223) >>> 0; return seed / 4294967296; }

const vertex = /* glsl */`
${treeShapeGLSL}
${ribbonShapeGLSL}
${crownTransitionGLSL}
attribute vec4 aSeed;
uniform float uTime;
uniform float uElapsed;
uniform float uHeight;
uniform float uKind;
varying vec3 vColor;
varying float vAlpha;
varying float vStar;
const float PI=3.14159265359;
float ease(float a,float b,float x){return smoothstep(a,b,x);}
void main(){
 float t=uTime, a=aSeed.x*PI*2., b=aSeed.y, c=aSeed.z, q=aSeed.w;
 vec3 p=vec3(0.); float alpha=1., size=.014; vStar=0.;
 // Working linear-light palette for this real-time visual approximation.
 vec3 silver=vec3(1.,.91,1.), violet=vec3(.48,.24,.82), blue=vec3(.25,.53,.95), gold=vec3(1.,.67,.30);
 float hueFlow=.5+.5*sin(b*24.+a*.6-t*.16);
 vColor=mix(violet,blue,hueFlow*.28); vColor=mix(vColor,silver,smoothstep(.82,.99,q)*.65);
 vColor=mix(vColor,gold,step(.992,q)*.72);
 if(uKind<.5){
   // Flowing curved veils; seeded particles stay in real three-dimensional space.
   float h=fract(b+t*.012), y=-4.25+h*10.;
   float layer=floor(c*6.); float angle=a+t*(.045+.012*layer)+h*1.6;
   vec3 tree=treePoint(h,angle,layer,t);
   float galR=.15+pow(b,.7)*8.5;
   float galAngle=floor(c*3.)*2.094+log(galR+.35)*3.2+t*.20+(a-PI)*.17;
   vec3 galaxy=vec3(cos(galAngle)*galR,-sin(galAngle)*galR*.38+(c-.5)*.22,sin(galAngle)*galR);
   float burst=max(0.,uElapsed-.32); float rr=(1.-exp(-burst*3.8))*(1.2+pow(b,.55)*24.);
   vec3 explosion=normalize(vec3(cos(a)*sqrt(1.-pow(c*2.-1.,2.)),c*2.-1.,sin(a)*sqrt(1.-pow(c*2.-1.,2.))))*rr;
   p=mix(explosion,galaxy,ease(3.8,6.0,t)); p=mix(p,tree,ease(6.3,10.8,t));
   vec3 galaxyColour=mix(gold,vec3(.65,.47,1.),smoothstep(.02,.42,b));
   vec3 blastColour=mix(vec3(.58,.42,1.1),silver,q);
   galaxyColour=mix(blastColour,galaxyColour,ease(3.8,6.,t));
   vColor=mix(galaxyColour,vColor,ease(6.3,10.8,t));
   alpha=mix(.45,.72,ease(7.,11.,t))*(.48+.52*pow(sin(q*147.+t*(.65+c))*.5+.5,3.));
   alpha*=ease(.32,.43,uElapsed)*mix(2.8,1.,ease(3.8,6.,t))*mix(1.,.66,ease(6.3,10.8,t));
   size=mix(mix(.050,.012,ease(6.3,10.8,t)),.032,pow(q,12.)); vStar=step(.995,q);
 }else if(uKind<1.5){
   float flight=crownFlight(t),gather=crownGather(t),spread=crownSpread(t),flash=crownFlash(t);
   float h=max(0.,flight-b*mix(.26,.07,flight)),ribbon=floor(c*2.);
   vec3 strip=ribbonPoint(h,(c*2.-ribbon)-.5,ribbon,t);
   strip+=vec3(cos(a),sin(a),sin(a*.7))*.018*(1.-gather);
   p=mix(strip,crownApex(),gather)+crownParticle(a,b,t)-crownApex();
   float spectral=.5+.5*sin(h*31.+ribbon*2.4);
   vec3 fringe=mix(vec3(.45,.16,.90),vec3(.22,.64,1.),spectral);
   fringe=mix(fringe,vec3(1.,.48,.26),pow(.5+.5*sin(h*53.+t*.1),16.)*.65);
   vColor=mix(fringe,silver,smoothstep(.55,.96,q)*.60+flash*.35)*(.95+q*.50+flash*1.2);
   float settled=ease(13.1,14.5,t);
   alpha=ease(7.2,7.6,t)*mix(.13+q*.18,.025+q*.025,settled)*(1.+flash*.65);
   size=mix(.022+q*.018,.009+q*.012,spread);
   vStar=step(.991,q);
 }else if(uKind<2.5){
   float r=pow(b,.7)*6.2, ang=floor(c*3.)*2.094+log(r+.4)*3.5+t*.065+(a-PI)*.16;
   float settle=ease(6.3,10.8,t),diskY=mix(0.,-4.45,settle),tilt=mix(.38,.13,settle);
   p=vec3(cos(ang)*r,diskY-sin(ang)*r*tilt+(c-.5)*(.10+.10*b),sin(ang)*r); alpha=ease(4.,8.,t)*pow(1.-b,.40)*(.35+.65*q)*mix(1.,1.35,settle);
   vColor=mix(vec3(.32,.12,.60),vec3(.75,.55,.98),q); vColor=mix(vColor,gold,step(.985,q)*.8); size=.016+q*.022;vStar=step(.997,q);
 }else if(uKind<3.5){
   p=crownParticle(a,b,t);
   alpha=ease(11.85,13.,t)*(.07+q*.20); vColor=mix(vec3(.45,.23,.95),vec3(.65,.8,1.),c); size=.009+q*.018;
 }else if(uKind<4.5){
   float r=18.+b*64.; p=vec3(cos(a)*r,(c-.5)*r*1.5,sin(a)*r);
   alpha=(.10+q*.35)*ease(.32,1.,uElapsed); vColor=mix(vec3(.29,.25,.38),silver,c); vColor=mix(vColor,gold,step(.97,b)*.5); size=.016+pow(q,13.)*.10; vStar=step(.995,q);
 }else if(uKind<5.5){
   float r=.06+pow(b,2.)*.76; float ang=a+t*.35;
   p=vec3(cos(ang)*r,6.65+(c-.5)*.04,sin(ang)*r); alpha=ease(13.1,14.5,t)*(.10+.25*q); size=.014; vColor=mix(violet,silver,c);vColor=mix(vColor,gold,step(.94,q)*.6);
 }else{
   float layer=floor(c*3.),width=fract(c*3.)-.5;
   p=ribbonPoint(b,width,layer,t)+vec3(cos(a),sin(a),sin(a*.7))*.018;
   float leading=crownWrapHead(b,t,layer);
   float spectral=.5+.5*sin(b*31.+layer*2.4);
   vec3 fringe=mix(vec3(.45,.16,.90),vec3(.22,.64,1.),spectral);
   vColor=mix(fringe,silver,.35+q*.35)*(.95+leading*.35);
   alpha=crownWrapLight(b,t,layer)*(.22+q*.32);
   size=.018+q*.016;vStar=step(.995,q);
 }
 vec4 mv=modelViewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv;
 gl_PointSize=clamp(size*uHeight/max(1.,-mv.z),.65,12.); vAlpha=alpha;
}`;
const fragment = /* glsl */`
uniform float uGain; varying vec3 vColor; varying float vAlpha; varying float vStar;
void main(){
 vec2 p=gl_PointCoord-.5; float r=length(p)*2.; if(r>1.)discard;
 float core=exp(-r*r*13.); float halo=pow(max(0.,1.-r),3.)*.16;
 float cross=(exp(-abs(p.x)*70.)*exp(-abs(p.y)*5.)+exp(-abs(p.y)*70.)*exp(-abs(p.x)*5.))*.3*vStar;
 gl_FragColor=vec4(vColor*(1.1+vStar*2.2),vAlpha*(core+halo+cross)*uGain);
}`;
const counts = [250000,35000,90000,12000,10000,9000,24000];
const particleSystems = [];
counts.forEach((count,kind)=>{
  const data=new Float32Array(count*4),originalLength=(kind===2?55000:count)*4;
  for(let i=0;i<originalLength;i++)data[i]=random();
  // Extra base dust must not shift the seeds of the orb and background stars.
  const continuationSeed=seed;for(let i=originalLength;i<data.length;i++)data[i]=random();seed=continuationSeed;
  const geometry=new THREE.BufferGeometry(); geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(count*3),3)); geometry.setAttribute('aSeed',new THREE.BufferAttribute(data,4));
  const material=new THREE.ShaderMaterial({uniforms:{...uniforms,uKind:{value:kind}},vertexShader:vertex,fragmentShader:fragment,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending});
  const points=new THREE.Points(geometry,material); points.frustumCulled=false; (kind===4 ? scene : world).add(points); particleSystems.push(points);
});

// Continuous, fine filaments fill the gaps between point particles. Six
// transparent curved veils add structure without turning the tree opaque.
const veilGeometry = new THREE.PlaneGeometry(1,1,144,256);
for(let layer=0;layer<6;layer++){
 const veilMaterial=new THREE.ShaderMaterial({uniforms:{uTime:uniforms.uTime,uLayer:{value:layer}},
 transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,
 vertexShader:/* glsl */`
 ${treeShapeGLSL}
 uniform float uTime;uniform float uLayer;varying vec2 vUv;varying float vFacing;
 void main(){vUv=uv;float h=uv.y,a=uv.x*6.2831853+uTime*(.045+.012*uLayer)+h*1.6;
 vec3 p=treePoint(h,a,uLayer,uTime);
 vec4 mv=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;
 vec3 n=normalize(normalMatrix*vec3(cos(a),.28,sin(a)));vFacing=pow(1.-abs(dot(n,normalize(-mv.xyz))),1.3);
 }`,
 fragmentShader:/* glsl */`
 uniform float uTime;uniform float uLayer;varying vec2 vUv;varying float vFacing;
 void main(){float t=uTime,h=vUv.y;
 float fine=pow(.5+.5*sin(vUv.x*850.+sin(h*71.-t*.8)*2.+uLayer*1.7),16.);
 float weave=pow(.5+.5*sin(vUv.x*237.+h*95.+sin(h*30.-t)*2.),8.);
 float waves=.5+.5*sin(h*43.-t*.7+uLayer*.7);
 float fade=smoothstep(6.8,10.8,t)*smoothstep(0.,.04,h)*(1.-smoothstep(.97,1.,h));
 float broad=pow(.5+.5*sin(vUv.x*67.+h*24.+sin(h*12.-t*.3)*2.+uLayer),4.);
 float alpha=(.014+fine*.09+weave*.027+broad*.012)*(.4+vFacing*.6)*(.55+waves*.45)*fade;
 vec3 col=mix(vec3(.43,.22,.80),vec3(.82,.74,1.),fine*.65+vFacing*.18);
 col=mix(col,vec3(.36,.66,1.),(.5+.5*sin(h*22.+uLayer))*.12);
 gl_FragColor=vec4(col,alpha);
 }`});
 world.add(new THREE.Mesh(veilGeometry,veilMaterial));
}

const illustrationDetails=createIllustrationDetails(world,uniforms.uTime);
const bigBang=createBigBang(world,uniforms.uElapsed);
// Transparent, hollow top orb; the internal galaxy remains visible.
const orb=new THREE.Mesh(new THREE.SphereGeometry(.86,48,32),new THREE.ShaderMaterial({
 uniforms:{uTime:uniforms.uTime},transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
 vertexShader:`varying vec3 vN;varying vec3 vV;void main(){vec4 p=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=normalize(-p.xyz);gl_Position=projectionMatrix*p;}`,
 fragmentShader:`uniform float uTime;varying vec3 vN;varying vec3 vV;void main(){vec3 n=normalize(vN);float f=pow(1.-abs(dot(n,normalize(vV))),3.);float a=smoothstep(12.25,13.7,uTime);float rimLight=.5+.5*dot(n,normalize(vec3(-.65,.7,.18)));vec3 edge=mix(vec3(.49,.54,1.12),vec3(1.55,1.04,.65),rimLight*rimLight);gl_FragColor=vec4(edge,f*(.32+rimLight*.18)*a);}`
})); orb.position.y=6.65; world.add(orb);

function glowTexture(){const c=document.createElement('canvas');c.width=c.height=128;const ctx=c.getContext('2d');const g=ctx.createRadialGradient(64,64,0,64,64,64);g.addColorStop(0,'rgba(255,250,239,1)');g.addColorStop(.05,'rgba(212,213,255,.9)');g.addColorStop(.22,'rgba(112,105,255,.2)');g.addColorStop(1,'rgba(0,0,0,0)');ctx.fillStyle=g;ctx.fillRect(0,0,128,128);return new THREE.CanvasTexture(c);}
const glow=glowTexture();
function sprite(y,sx,sy,color){const s=new THREE.Sprite(new THREE.SpriteMaterial({map:glow,color,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));s.position.y=y;s.scale.set(sx,sy,1);world.add(s);return s;}
const topGlow=sprite(6.65,1.,1.,0xffe9dc),topStreak=sprite(6.65,3.,.07,0xc8a9ed),coreGlow=sprite(0,1.3,1.3,0xffedcf),coreStreak=sprite(0,12,.10,0xd3b7ee);
const runtime={time:0,sceneTime:0,paused:false,yaw:0,pitch:0,zoom:0,camera:'not-started',tracking:false,frames:0,fps:0,frameMs:0,errors:[],particleCount:counts.reduce((a,b)=>a+b,0)+4500,seed:19761207,version:'release-3.4-photo-galaxy',visualRevision:'nebula1',crown:{},intro:{}};
let targetYaw=0,targetPitch=0,targetZoom=0,holdTime=null;
// Deterministic screenshots work without a browser debugger connection.
if(inspect&&params.has('time')){
 const requestedTime=Number(params.get('time'));
 if(Number.isFinite(requestedTime))holdTime=Math.max(0,requestedTime);
}
let galleryOpen = params.get('gallery') === '1';
if(galleryOpen)runtime.time=11;
let galleryProgress=0;
const transitionEffects=new THREE.Group();
transitionEffects.position.y=6.65;
scene.add(transitionEffects);
const transitionClock={value:0};
const galaxyBurst=createBigBang(transitionEffects,transitionClock);
const previewProgress=inspect&&params.has('transition')?Number(params.get('transition')):null;
let galleryZoom = 0;
let renderedGalleryZoom=0;
if(inspect&&params.has('zoom')){
 const requestedZoom=Number(params.get('zoom'));
 if(Number.isFinite(requestedZoom))galleryZoom=renderedGalleryZoom=THREE.MathUtils.clamp(requestedZoom,-24,35);
}
function leaveGallery(){
 galleryOpen=false;
 targetZoom=galleryZoom=0;
 photoGalaxy.reset();
}
const actions={
 pause(){
  if(galleryOpen){if(!photoGalaxy.back())leaveGallery();}
  else runtime.paused=!runtime.paused;
 },
 replay(){
  if(galleryOpen){photoGalaxy.select();return;}
  runtime.time=0;
  runtime.paused=false;
  targetZoom=0;
 },
 rotate(dx,dy){
  if(galleryOpen){photoGalaxy.move(dx);return;}
  targetYaw+=dx;
  targetPitch=THREE.MathUtils.clamp(targetPitch+dy,-.6,.6);
 },
 zoom(delta){
  if(galleryOpen){galleryZoom=THREE.MathUtils.clamp(galleryZoom+delta,-24,35);return;}
  targetZoom=THREE.MathUtils.clamp(targetZoom+delta,-8,12);
  if(targetZoom<=-7.4&&getCrownState(getSceneTime(runtime.time)).galaxy>=1)galleryOpen=true;
 },
};
function render(dt){
 if(holdTime!==null)runtime.time=holdTime; else if(!runtime.paused)runtime.time+=dt;
 const elapsed=runtime.time,t=getSceneTime(elapsed);runtime.sceneTime=t;
 uniforms.uTime.value=t;uniforms.uElapsed.value=elapsed;
 const f=1-Math.exp(-dt*6); runtime.yaw=THREE.MathUtils.lerp(runtime.yaw,targetYaw,f);runtime.pitch=THREE.MathUtils.lerp(runtime.pitch,targetPitch,f);runtime.zoom=THREE.MathUtils.lerp(runtime.zoom,targetZoom,f);
 const reveal=THREE.MathUtils.smoothstep(t,6,13); const orbit=.20*Math.sin(t*.10)*(1-THREE.MathUtils.smoothstep(t,13,15));
 const distance=THREE.MathUtils.lerp(25,24.,reveal)+runtime.zoom;
 camera.position.set(Math.sin(orbit+runtime.yaw)*distance,3.1+runtime.pitch*12,Math.cos(orbit+runtime.yaw)*distance);
 const direction=galleryOpen?1:-1;
 galleryProgress=THREE.MathUtils.clamp(galleryProgress+direction*Math.min(dt,.05)/3.8,0,1);
 if(Number.isFinite(previewProgress))galleryProgress=THREE.MathUtils.clamp(previewProgress,0,1);
 const galleryBlend=THREE.MathUtils.smoothstep(galleryProgress,0,1);
 transitionClock.value=.32+galleryProgress*1.79;
 transitionEffects.visible=galleryProgress>0&&galleryProgress<1;
 galaxyBurst.update(transitionClock.value);
 renderedGalleryZoom=THREE.MathUtils.lerp(renderedGalleryZoom,galleryZoom,f);
 const galleryDistance=29*Math.exp(renderedGalleryZoom*.037*galleryBlend)*Math.max(1,.94/camera.aspect);
 // Pull back partway as the disk grows so its central arms remain legible.
 const approach=THREE.MathUtils.smoothstep(galleryProgress,0,.47);
 const emergence=THREE.MathUtils.smoothstep(galleryProgress,.43,1);
 const flyThroughDistance=THREE.MathUtils.lerp(5.6,galleryDistance*12,emergence);
 nebula.scale.setScalar(Math.max(1,flyThroughDistance*emergence/65+1));
 camera.position.x*=1-approach;
 camera.position.y=THREE.MathUtils.lerp(camera.position.y,6.65+flyThroughDistance*.47*emergence,approach);
 camera.position.z=THREE.MathUtils.lerp(camera.position.z,flyThroughDistance,approach);
 camera.lookAt(0,THREE.MathUtils.lerp(THREE.MathUtils.lerp(0,.85,reveal),6.65,approach),0);
 const treeScale=1-THREE.MathUtils.smoothstep(galleryProgress,.09,.54);
 world.visible=treeScale>.012;
 world.scale.setScalar(Math.max(.001,treeScale));
 world.position.y=6.65*(1-treeScale);
 world.position.z=-6*galleryBlend;
 photoGalaxy.update(galleryBlend,camera,elapsed,renderedGalleryZoom);
 world.rotation.y=.08*Math.sin(t*.06); world.rotation.z=.012*Math.sin(t*.11);
 const intro=getIntroState(elapsed);runtime.intro=intro;
 coreGlow.material.opacity=.06+intro.flash*1.4+intro.afterglow*.35;
 coreGlow.scale.setScalar(.12+intro.flash*5.+intro.afterglow*2.);
 coreStreak.material.opacity=intro.flash*.9+intro.afterglow*.25;
 coreStreak.scale.set(2.+intro.flash*16.,.055+intro.flash*.08,1);
 bigBang.update(elapsed);
 const crown=getCrownState(t);runtime.crown=crown;
 orb.position.y=crown.centerY;orb.scale.setScalar(Math.max(.0001,crown.spread));
 topGlow.position.y=topStreak.position.y=crown.centerY;
 topGlow.material.opacity=crown.flash*.95+crown.galaxy*.10;
 topGlow.scale.setScalar(.55+crown.flash*2.5+crown.spread*.45);
 topStreak.material.opacity=crown.flash*.75+crown.galaxy*.13;
 topStreak.scale.set(3.+crown.flash*2.,.07+crown.flash*.035,1);
 illustrationDetails.update(t);
 composer.render();runtime.frames++;
}
let last=performance.now(),sample=last,frameCount=0,sumDt=0;
function loop(now){const rawDt=Math.max(0,(now-last)/1000);last=now;if(!document.hidden){render(rawDt);frameCount++;sumDt+=rawDt*1000;if(now-sample>1000){runtime.fps=frameCount*1000/(now-sample);runtime.frameMs=sumDt/frameCount;sample=now;frameCount=0;sumDt=0;}}else{sample=now;frameCount=0;sumDt=0;}requestAnimationFrame(loop);}
requestAnimationFrame(loop);
addEventListener('resize',()=>{renderer.setSize(innerWidth,innerHeight);composer.setSize(innerWidth,innerHeight);camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();uniforms.uHeight.value=innerHeight*renderer.getPixelRatio();});
addEventListener('error',e=>runtime.errors.push(e.message));
addEventListener('unhandledrejection',e=>runtime.errors.push(String(e.reason)));
renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();runtime.errors.push('WebGL context lost');});
if(inspect && params.get('camera')==='0'){
 runtime.camera='disabled-for-inspection';
}else{
 let retryTimer, retries=0;
 let retryable=false;
 const connectCamera=()=>{
  if(!['not-started','unavailable','inference-error'].includes(runtime.camera))return;
  clearTimeout(retryTimer);
  startGestures(actions,data=>{
   Object.assign(runtime,data);
   if(data.camera){
    retryable=Boolean(data.retryable);
    if(data.camera==='ready'){
     // Reset the retry budget only after sustained capture.
     clearTimeout(retryTimer);
     retryTimer=setTimeout(()=>{retries=0;},15000);
    }else if(retryable&&!document.hidden&&retries<3){
     clearTimeout(retryTimer);
     retryTimer=setTimeout(connectCamera,1000*2**retries++);
    }
   }
   if(data.error)console.warn('Gesture controller:',data.error);
  });
 };
 // A click supplies browser activation if autoplay or the initial request was blocked.
 addEventListener('click',()=>{retries=0;connectCamera();});
 addEventListener('visibilitychange',()=>{
  if(document.hidden)clearTimeout(retryTimer);
  else if(retryable){retries=0;connectCamera();}
 });
 addEventListener('pagehide',()=>{clearTimeout(retryTimer);runtime.camera='not-started';});
 addEventListener('pageshow',event=>{if(event.persisted)connectCamera();});
 connectCamera();
}
if(inspect){
 const gl=renderer.getContext(),debug=gl.getExtension('WEBGL_debug_renderer_info');
 window.treeTest={state:runtime,actions,rendererInfo:{three:THREE.REVISION,webgl:gl.getParameter(gl.VERSION),gpu:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),dpr:renderer.getPixelRatio()},
  seek(t){holdTime=Math.max(0,Number(t));render(1/60);},resume(){holdTime=null;},view(yaw,pitch=0,zoom=0){targetYaw=runtime.yaw=yaw;targetPitch=runtime.pitch=pitch;targetZoom=runtime.zoom=zoom;render(1/60);},capture(){return renderer.domElement.toDataURL('image/png');}};
}
