import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { startGestures } from './gestures.js?v=9.0';
import { treeShapeGLSL, ribbonShapeGLSL, createIllustrationDetails } from './illustration-details.js?v=12.1';
import { crownTransitionGLSL, getCrownState } from './crown-transition.js?v=1.9';
import { getSceneTime, getIntroState, formationGLSL } from './sequence-timing.js?v=11.1';
import { createBigBang } from './big-bang.js?v=8.2';
import { DISK_WINDING, BASE_RADIUS, BASE_ASPECT } from './tree-galaxy-disks.js?v=12.1';

import { createReferenceSky, createParallaxStars, createFlightStars } from './reference-sky.js?v=12.1';
import { createPhotoGalaxy, evolutionGLSL } from './photo-galaxy.js?v=12.1';

const params = new URLSearchParams(location.search), inspect = params.get('inspect') === '1';
const stepped=inspect && params.get('step')==='1' && params.get('camera')==='0';
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: inspect });
renderer.setClearColor(0x000000);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.03;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene(), world = new THREE.Group(); scene.add(world);
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, .1, 260);
// Keep the compositor in physical pixels. The CSS canvas always fills the
// viewport, even when rendering several samples per display pixel.
const composer = new EffectComposer(renderer);
composer.setPixelRatio(1);
composer.addPass(new RenderPass(scene,camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth,innerHeight), .43, .36, .82);
composer.addPass(bloom);
const output=new OutputPass();
const detailStep={value:new THREE.Vector2()};
const rush={value:0},direction={value:1};
output.uniforms.uDetailStep=detailStep;
output.uniforms.uRush=rush;
// Recover small brightness differences before ACES, limiting the correction
// at deep shadows and saturated stars to avoid black rims or colour shifts.
output.material.fragmentShader=output.material.fragmentShader
 .replace('uniform sampler2D tDiffuse;',`uniform sampler2D tDiffuse;
   uniform vec2 uDetailStep;
   uniform float uRush;`)
 .replace('gl_FragColor = texture2D( tDiffuse, vUv );',`
   vec4 source=texture2D(tDiffuse,vUv);
   vec2 dx=vec2(uDetailStep.x,0.),dy=vec2(0.,uDetailStep.y);
   vec3 mean=.25*(texture2D(tDiffuse,vUv+dx).rgb+texture2D(tDiffuse,vUv-dx).rgb+
                  texture2D(tDiffuse,vUv+dy).rgb+texture2D(tDiffuse,vUv-dy).rgb);
   vec3 weights=vec3(.2126,.7152,.0722);
   float brightness=dot(source.rgb,weights);
   float nearby=dot(mean,weights);
   float detail=(brightness-nearby)/(.021+brightness+.46*nearby);
   float amount=clamp(.55*detail,-.18,.35)*(1.-smoothstep(.7,2.,brightness));
   vec3 finalColor=source.rgb*(1.+amount);
   if(uRush>.001){
     vec2 ray=vUv-vec2(.59,.5);
     float periphery=smoothstep(.21,.66,length(ray));
     vec3 passing=vec3(0.);
     for(int k=1;k<=7;k++){
       float travel=float(k)*.013*uRush*periphery;
       passing+=texture2D(tDiffuse,vUv-ray*travel).rgb;
     }
     finalColor=mix(finalColor,passing/7.,.61*periphery*uRush);
   }
   gl_FragColor=vec4(finalColor,source.a);`);
composer.addPass(output);
const uniforms = { uTime:{value:0},uElapsed:{value:0},uHeight:{value:1},uPixelRatio:{value:1},uGain:{value:1} };
const maxDimension=Math.min(renderer.capabilities.maxTextureSize,renderer.getContext().getParameter(renderer.getContext().MAX_RENDERBUFFER_SIZE));
let pixelBudget=6_144_000;
let displayRatio=0;
function resizeDrawingBuffer(){
 // A recorded frame retains its exact aspect and sample count even when
 // the preview pane is resized while the animation is being read back.
 const width=stepped ? 1280 : Math.max(1,innerWidth);
 const height=stepped ? 720 : Math.max(1,innerHeight);
 displayRatio=devicePixelRatio||1;
 const nativePixels=width*height*displayRatio**2;
 const budget=Math.max(pixelBudget,Math.min(nativePixels,3840*2160));
 const ratio=stepped ? 2 : Math.min(Math.max(2,displayRatio),Math.sqrt(budget/(width*height)),maxDimension/Math.max(width,height));
 renderer.setDrawingBufferSize(width,height,ratio);
 const {width:pxWidth,height:pxHeight}=renderer.domElement;
 composer.setSize(pxWidth,pxHeight);
 uniforms.uHeight.value=pxHeight;
 uniforms.uPixelRatio.value=ratio;
 detailStep.value.set(1.04/width,1.04/height);
 camera.aspect=width/height;
 camera.updateProjectionMatrix();
}
resizeDrawingBuffer();

const nebula = createReferenceSky(uniforms,camera.aspect);
scene.add(nebula,createParallaxStars(uniforms),
  createFlightStars({...uniforms,uRush:rush,uDirection:direction}));
const crownRoot=new THREE.Group();
scene.add(crownRoot);
const photoGalaxy = createPhotoGalaxy(scene,world,crownRoot,{...nebula.material.uniforms,uHeight:uniforms.uHeight,uPixelRatio:uniforms.uPixelRatio});
let seed = 19761207;
function random() { seed = (Math.imul(seed,1664525)+1013904223) >>> 0; return seed / 4294967296; }

const vertex = /* glsl */`
${treeShapeGLSL}
${ribbonShapeGLSL}
${crownTransitionGLSL}
${formationGLSL}
${evolutionGLSL}
attribute vec4 aSeed;
uniform float uTime;
uniform float uElapsed;
uniform float uHeight,uPixelRatio;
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
   float h=fract(b+max(0.,t-11.1)*.012*ease(11.1,15.,t));
   float layer=floor(c*6.); float angle=a+t*(.045+.012*layer)+h*1.6;
   vec3 tree=treePoint(h,angle,layer,t);
   tree.xz*=mix(.32,1.,smoothstep(.10,.77,q));
   float growth=growFromDisk(b,t);
   p=tree;
   if(growth<1.){
     // Trace the two logarithmic arms in the base mesh's inclined plane.
     float r=.08+.83*pow(1.-b,.76);
     float arm=${DISK_WINDING}*log(.14+r)-floor(c*2.)*PI-.59
              +(q-.5)*(.38+.52*c)+.10*sin(r*23.+c*4.);
     float az=arm-t*.018;
     vec2 disk=${BASE_RADIUS.toFixed(2)}*r*vec2(1.08*cos(az),${BASE_ASPECT}*sin(az));
     vec3 start=vec3(disk.x,baseHeight-disk.y*sin(.035)+(c-.5)*.12,disk.y*cos(.035));
     // Unwrap once per seed so twinkling stars never reverse at the angle seam.
     float sweep=mod(a+b*1.6-arm,2.*PI)+t*(.045+.012*layer+.018);
     float radialOffset=atan(sin(az)*start.x-cos(az)*start.z,
                              cos(az)*start.x+sin(az)*start.z);
     float theta=az-radialOffset+(sweep+radialOffset)*growth;
     float radius=mix(length(start.xz),length(tree.xz),growth);
     vec3 rising=vec3(radius*cos(theta),mix(start.y,tree.y,growth),radius*sin(theta));
     float burst=max(0.,uElapsed-.32); float rr=(1.-exp(-burst*3.8))*(1.2+pow(b,.55)*24.);
     float latitude=c*2.-1.;
     float ring=sqrt(max(0.,1.-latitude*latitude));
     vec3 direction=vec3(cos(a)*ring,latitude,sin(a)*ring);
     vec3 axis=normalize(vec3(1.,.34,.25));
     vec3 jet=axis*dot(direction,axis);
     float concentration=.74*(1.-smoothstep(.18,.79,q));
     vec3 explosion=mix(direction,jet,concentration)*rr;
     // Each group of fragments settles at its own time along the spiral.
     float arrival=ease(3.32+.48*q,5.73+.27*q,t);
     p=mix(explosion,rising,arrival);
   }
   vec3 galaxyColour=mix(gold,vec3(.65,.47,1.),smoothstep(.02,.42,1.-b));
   vec3 blastColour=mix(vec3(.37,.24,1.12),vec3(.38,.68,1.33),c);
   blastColour=mix(blastColour,vec3(1.52,.79,.34),smoothstep(.80,.99,q));
   galaxyColour=mix(blastColour,galaxyColour,ease(3.8,6.,t));
   vColor=mix(galaxyColour,vColor,growth);
   alpha=mix(.45,.72,ease(7.,11.,t))*(.48+.52*pow(sin(q*147.+t*(.65+c))*.5+.5,3.));
   alpha*=ease(.32,.43,uElapsed)*mix(.87+1.05*pow(q,6.),1.,ease(3.8,6.,t))*mix(1.,.23,growth);
   float knots=.27+.73*pow(.5+.5*sin(35.*b+5.*sin(13.*b)+floor(c*2.)*2.),2.);
   alpha*=mix(1.,(.16+.52*knots),ease(3.8,6.,t)*(1.-growth));
   float spiral=pow(.5+.5*cos(a*3.-b*18.+t*.56+sin(b*37.)),5.);
   float glimmer=spiral*pow(.5+.5*sin(7.*a+t*.64+q*9.),3.);
   float dust=growth*ease(.01,.16,h)*(1.-ease(.78,1.,h));
   vColor=mix(vColor,mix(vec3(.32,.64,1.58),vec3(1.42,.66,.34),step(.64,q)),spiral*dust);
   alpha*=1.+dust*(1.7*spiral+4.9*glimmer);
   size=mix(mix(.050,.018,growth),.041,pow(q,12.))+dust*glimmer*.045;
   vStar=step(.995,q);
 }else if(uKind<1.5){
   float flight=crownFlight(t),gather=crownGather(t),spread=crownSpread(t),flash=crownFlash(t);
   float h=max(0.,flight-b*mix(.26,.07,flight)),ribbon=floor(c*2.);
   vec3 strip=ribbonPoint(h,(c*2.-ribbon)-.5,ribbon,t);
   strip.y=mix(baseHeight,strip.y,growFromDisk(h,t));
   strip+=vec3(cos(a),sin(a),sin(a*.7))*.018*(1.-gather);
   p=mix(strip,crownApex(),gather)+crownParticle(a,b,t)-crownApex();
   float spectral=.5+.5*sin(h*31.+ribbon*2.4);
   vec3 fringe=mix(vec3(.45,.16,.90),vec3(.22,.64,1.),spectral);
   fringe=mix(fringe,vec3(1.35,.85,.49),pow(.5+.5*sin(h*53.+t*.1),16.)*.65);
   vColor=mix(fringe,silver,smoothstep(.55,.96,q)*.60+flash*.35)*(.95+q*.50+flash*1.2);
   float settled=ease(13.1,14.5,t);
   alpha=ease(7.2,7.6,t)*mix(.13+q*.18,.004+q*.006,settled)*(1.+flash*.65);
   alpha*=1.-.83*smoothstep(.6,.999,gather)*(1.-ease(.0,.27,spread));
   size=mix(.022+q*.018,.009+q*.012,spread);
   vStar=step(.991,q);
 }else if(uKind<2.5){
   float r=pow(b,.7)*6.2, ang=floor(c*3.)*2.094+log(r+.4)*3.5+t*.065+(a-PI)*.16;
   float settle=ease(6.3,10.8,t),diskY=baseHeight+.03,tilt=mix(.035,.13,settle);
   p=vec3(cos(ang)*r,diskY-sin(ang)*r*tilt+(c-.5)*(.10+.10*b),sin(ang)*r); alpha=ease(4.,8.,t)*pow(1.-b,.40)*(.35+.65*q)*mix(.65,.066,settle);
   vColor=mix(vec3(.32,.12,.60),vec3(.75,.55,.98),q); vColor=mix(vColor,gold,step(.985,q)*.8); size=.016+q*.022;vStar=step(.997,q);
 }else if(uKind<3.5){
   p=crownParticle(a,b,t);
   alpha=ease(11.85,13.,t)*(.07+q*.20)*(1.-.95*ease(13.5,14.8,t)); vColor=mix(vec3(.45,.23,.95),vec3(.65,.8,1.),c); size=.009+q*.018;
 }else if(uKind<4.5){
   float r=18.+b*64.; p=vec3(cos(a)*r,(c-.5)*r*1.5,sin(a)*r);
   float twinkle=pow(.5+.5*cos(t*(.4+.35*b)+a*2.+q*59.),3.);
   alpha=(.08+q*.26+.21*twinkle)*ease(.32,1.,uElapsed);
   vColor=mix(vec3(.25,.38,.92),silver,c);
   vColor=mix(vColor,gold,step(.82,b)*.72);
   size=.019+pow(q,19.)*(.12+.25*twinkle);vStar=step(.992,q);
 }else if(uKind<5.5){
   // An ascending, tapered current links the nucleus to the lit crown.
   float h=fract(b+.075*t);
   float ang=floor(c*5.)*1.2566+4.8*h+.63*t+sin(11.*h)*.33+(q-.5)*.63;
   float r=(.07+.84*pow(sin(PI*h),.86))*(.85+.60*cos(a));
   p=vec3(cos(ang)*r,baseHeight+10.1*h,sin(ang)*r);
   alpha=ease(5.45,7.3,t)*growFromDisk(h,t)*(.032+.32*pow(q,3.))*ease(0.,.055,h)*(1.-ease(.88,1.,h));
   size=.025+.077*pow(q,10.);
   vColor=mix(mix(violet,blue,c),vec3(1.8,.78,.27),step(.65,c));vStar=step(.984,q);
 }else{
   float layer=floor(c*3.),width=fract(c*3.)-.5;
   p=ribbonPoint(b,width,layer,t)+vec3(cos(a),sin(a),sin(a*.7))*.018;
   float leading=crownWrapHead(b,t,layer);
   float spectral=.5+.5*sin(b*31.+layer*2.4);
   vec3 fringe=mix(vec3(.45,.16,.90),vec3(.22,.64,1.),spectral);
   float highlight=pow(.5+.5*cos(16.*b+1.5*t+2.2*layer),10.);
   vColor=mix(mix(fringe,silver,.35+q*.35),vec3(1.72,1.04,.55),.33+.64*highlight)*(.95+leading*.35);
   float knot=pow(.5+.5*cos(b*52.+t*2.2+layer*2.1),6.);
   alpha=crownWrapLight(b,t,layer)*(.054+q*.10+knot*.18);
   size=.020+q*.022+.055*pow(q,16.);
   vColor=mix(vColor,vec3(1.94,1.00,.37),.32+knot*.62);
   vStar=step(.986,q);
 }
 vec3 current=(modelMatrix*vec4(p,1.)).xyz;
 if(uEvolution>0. && abs(uKind-4.)>.5){
   current=evolve(current,aSeed,uKind,vColor,alpha,size,vStar);
 }
 vec4 mv=viewMatrix*vec4(current,1.);
 gl_Position=projectionMatrix*mv;
 float projectedSize=size*uHeight*length(modelViewMatrix[0].xyz)/max(1.,-mv.z);
 gl_PointSize=clamp(projectedSize,.96*uPixelRatio,12.*uPixelRatio); vAlpha=alpha;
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
  const material=new THREE.ShaderMaterial({uniforms:{...uniforms,...photoGalaxy.field,uGain:{value:1},uKind:{value:kind}},vertexShader:vertex,fragmentShader:fragment,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending});
  const points=new THREE.Points(geometry,material); points.frustumCulled=false; (kind===4 ? scene : world).add(points); particleSystems.push(points);
});

const treeSurfaces=new THREE.Group();
world.add(treeSurfaces);
const illustrationDetails=createIllustrationDetails(treeSurfaces,uniforms.uTime,uniforms.uGain,uniforms.uHeight,uniforms.uPixelRatio,photoGalaxy.branchFlow);
const bigBang=createBigBang(treeSurfaces,uniforms.uElapsed);
// Transparent, hollow top orb; the internal galaxy remains visible.
const orb=new THREE.Mesh(new THREE.SphereGeometry(1.13,96,64),new THREE.ShaderMaterial({
 uniforms:{
   uTime:uniforms.uTime,uGlassLight:{value:1},uGlint:{value:1},
   uSky:nebula.material.uniforms.uBackgroundPlate,uSkyReady:nebula.material.uniforms.uPlateReady,
 },transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
 vertexShader:`varying vec3 vN;varying vec3 vV;void main(){vec4 p=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=normalize(-p.xyz);gl_Position=projectionMatrix*p;}`,
 fragmentShader:`uniform float uTime,uGlassLight,uGlint,uSkyReady;
 uniform sampler2D uSky;
 varying vec3 vN; varying vec3 vV;
 void main(){
   vec3 n=normalize(vN),v=normalize(vV);
   float grazing=1.-abs(dot(n,v));
   float rim=pow(grazing,4.6);
   vec3 reflected=reflect(-v,n);
   float drift=.078*sin(.39*uTime);
   vec2 skyUv=.5+reflected.xy*vec2(.44,.42)+vec2(.03*drift,.018*cos(uTime*.27));
   vec3 sky=texture2D(uSky,skyUv).rgb*uSkyReady;
   float glint=pow(max(dot(n,normalize(vec3(-.51+drift,.63,.53))),0.),132.);
   float second=pow(max(dot(n,normalize(vec3(.72,-.44+drift,.38))),0.),193.);
   float sheen=pow(max(dot(n,normalize(vec3(-.42,.45,.78))),0.),8.);
   float spectrum=.5+.5*sin(n.x*4.+n.y*3.6+uTime*.48);
   vec3 glass=mix(vec3(.27,.54,1.31),vec3(1.27,.74,.52),spectrum);
   float caustic=exp(-abs(grazing-.49-.08*sin(4.*n.x+.4*uTime))*32.);
   vec3 light=glass*(1.84*rim+.12*grazing);
   light+=uGlint*(sky*(.26+1.55*grazing)+vec3(.54,.65,1.40)*(.13*sheen+.22*caustic));
   light+=uGlint*(vec3(.50,1.2,2.5)*glint+vec3(1.4,.81,1.64)*second);
   gl_FragColor=vec4(light,smoothstep(12.25,13.7,uTime)*uGlassLight);
 }`
})); crownRoot.add(orb);

function glowTexture(){const c=document.createElement('canvas');c.width=c.height=128;const ctx=c.getContext('2d');const g=ctx.createRadialGradient(64,64,0,64,64,64);g.addColorStop(0,'rgba(255,250,239,1)');g.addColorStop(.05,'rgba(212,213,255,.9)');g.addColorStop(.22,'rgba(112,105,255,.2)');g.addColorStop(1,'rgba(0,0,0,0)');ctx.fillStyle=g;ctx.fillRect(0,0,128,128);return new THREE.CanvasTexture(c);}
const glow=glowTexture();
function sprite(y,sx,sy,color){const s=new THREE.Sprite(new THREE.SpriteMaterial({map:glow,color,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));s.position.y=y;s.scale.set(sx,sy,1);world.add(s);return s;}
const topGlow=sprite(6.65,1.,1.,0xffe9dc),topStreak=sprite(6.65,3.,.07,0xc8a9ed),coreGlow=sprite(0,1.3,1.3,0xffedcf),coreStreak=sprite(0,12,.10,0xd3b7ee);
crownRoot.add(topGlow,topStreak);
topGlow.position.y=topStreak.position.y=0;
// A compact white core, narrow diffraction spikes, and broader rays use
// different falloffs so the surrounding glass and dust remain legible.
function stellarFlare(parent,colour){
 const material=new THREE.ShaderMaterial({
  uniforms:{uTint:{value:new THREE.Color(colour)},uTime:uniforms.uTime,uStrength:{value:0}},
  transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
  vertexShader:`
    varying vec2 vPoint;
    void main(){
      vPoint=uv*2.-1.;
      vec4 center=modelViewMatrix*vec4(0.,0.,0.,1.);
      center.xy+=position.xy*vec2(length(modelMatrix[0].xyz),length(modelMatrix[1].xyz));
      gl_Position=projectionMatrix*center;
    }`,
  fragmentShader:`
    uniform vec3 uTint;
    uniform float uTime,uStrength;
    varying vec2 vPoint;
    void main(){
      float r=length(vPoint);
      if(r>=1.)discard;
      float theta=atan(vPoint.y,vPoint.x);
      float flare=pow(.5+.5*cos(8.*theta),64.)*.64;
      float shafts=pow(.5+.5*sin(19.*theta+.21*uTime+sin(theta*5.)),8.);
      float rays=pow(.5+.5*sin(37.*theta+sin(theta*9.)+.08*uTime),12.);
      float core=exp(-r*r*1750.);
      float halo=exp(-13.*r)*.68+.070*exp(-4.4*r);
      float glow=flare*exp(-r*5.)+(.14*shafts+.09*rays)*exp(-r*3.7);
      vec3 emission=vec3(3.1,2.8,2.44)*core+uTint*(halo+glow);
      gl_FragColor=vec4(emission,uStrength*(1.-smoothstep(.6,1.,r)));
    }`,
 });
 const quad=new THREE.Mesh(new THREE.PlaneGeometry(1,1),material);
 parent.add(quad);
 return (y,width,height,strength)=>{
  quad.visible=strength>.001;
  quad.position.y=y;
  quad.scale.set(width,height,1);
  material.uniforms.uStrength.value=strength;
 };
}
const crownFlare=stellarFlare(crownRoot,0xffbc81);
const baseFlare=stellarFlare(world,0xffb479);
const launchFlare=stellarFlare(world,0xc8b4ff);
let particleCount=0;
scene.traverse(object=>{
 if(object.isPoints)particleCount+=object.geometry.getAttribute('position').count;
});
const runtime={time:0,sceneTime:0,paused:false,yaw:0,pitch:0,zoom:0,camera:'not-started',tracking:false,frames:0,fps:0,frameMs:0,errors:[],particleCount,seed:19761207,version:'12.2-opening',crown:{},intro:{}};
let targetYaw=0,targetPitch=0,targetZoom=0,holdTime=null;
// Deterministic screenshots work without a browser debugger connection.
if(inspect&&params.has('time')){
 const requestedTime=Number(params.get('time'));
 if(Number.isFinite(requestedTime))holdTime=Math.max(0,requestedTime);
}
// Only the gallery shortcut starts with a mature tree. The camera-free
// demo uses the same cues as the full recording, starting at the big bang.
const demo=params.get('demo')==='1';
const demoCues={depart:12.5,returnAt:27.2,fade:40,restart:40.85};
let galleryOpen = !demo && params.get('gallery') === '1';
if(galleryOpen)runtime.time=11;
let galleryProgress=0,galleryVelocity=0,playbackRate=1;
const previewProgress=inspect&&params.has('transition')?Number(params.get('transition')):null;
let galleryZoom = 0;
let renderedGalleryZoom=0;
if(inspect&&params.has('zoom')){
 const requestedZoom=Number(params.get('zoom'));
 if(Number.isFinite(requestedZoom))galleryZoom=renderedGalleryZoom=THREE.MathUtils.clamp(requestedZoom,-24,35);
}
const scenePan = new THREE.Vector2();
const renderedScenePan = new THREE.Vector2();
const panOffset = new THREE.Vector3();
const cameraRight = new THREE.Vector3();
const cameraUp = new THREE.Vector3();
const sceneFocus = new THREE.Vector3();
function leaveGallery(){
 galleryOpen=false;
 targetZoom=galleryZoom=0;
 photoGalaxy.photos.reset();
 scenePan.set(0,0);
}
const actions={
 showTree(){
  if(galleryOpen)leaveGallery();
  runtime.paused=false;
 },
 enterGalaxy(){
  if(galleryOpen)return;
  galleryOpen=true;
  runtime.paused=false;
  scenePan.set(0,0);
 },
 move(dx,dy){
  scenePan.x=THREE.MathUtils.clamp(scenePan.x+dx*1.25,-.44,.44);
  scenePan.y=THREE.MathUtils.clamp(scenePan.y-dy*1.25,-.37,.37);
 },
 aimPhoto(tip,now){ return galleryOpen ? photoGalaxy.photos.aim(tip,now) : null; },
 clearPhotoAim(){ photoGalaxy.photos.clearAim(); },
 viewPhotos(){
  return galleryOpen ? photoGalaxy.photos.view().catch(error=>{
   console.warn('Photo could not be opened:',error);
   return false;
  }) : false;
 },
 selectPhoto(id){ return galleryOpen && photoGalaxy.photos.select(id); },
 pause(){
  if(galleryOpen){if(!photoGalaxy.photos.close())leaveGallery();}
  else runtime.paused=!runtime.paused;
 },
 replay(){
  if(galleryOpen){actions.viewPhotos();return;}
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

 },
};
renderer.domElement.addEventListener('dragover',event=>{
 if(event.dataTransfer.types.includes('Files'))event.preventDefault();
});
renderer.domElement.addEventListener('drop',event=>{
 if(!event.dataTransfer.types.includes('Files'))return;
 event.preventDefault();
 if(!galleryOpen)return;
 const files=Array.from(event.dataTransfer.files);
 const photos=photoGalaxy.photos;
 const saving=files.length===1 ? photos.attach(files[0]) : photos.attachMany(files);
 saving.catch(error=>console.warn('Photo could not be stored:',error));
});
function render(dt){
 const catchUp=galleryOpen ? 1+1.8*(1-THREE.MathUtils.smoothstep(runtime.time,4.5,6.7)) : 1;
 playbackRate=THREE.MathUtils.lerp(playbackRate,catchUp,1-Math.exp(-dt*5));
 if(holdTime!==null)runtime.time=holdTime; else if(!runtime.paused)runtime.time+=dt*playbackRate;
 if(demo && holdTime===null && !runtime.paused){
   if(runtime.time>=demoCues.restart){
     runtime.time-=demoCues.restart;
     galleryProgress=galleryVelocity=0;
     playbackRate=1;
   }
   const inGalaxy=runtime.time>=demoCues.depart && runtime.time<demoCues.returnAt;
   if(inGalaxy!==galleryOpen){
     if(inGalaxy)actions.enterGalaxy();
     else actions.showTree();
   }
   // Fade the restored tree into the same black sky as the first frame.
   const canvas=renderer.domElement;
   if(runtime.time>demoCues.fade){
     canvas.style.opacity=1-THREE.MathUtils.smoothstep(runtime.time,demoCues.fade,demoCues.restart);
   }else if(canvas.style.opacity)canvas.style.opacity='';
 }
 const elapsed=runtime.time,t=getSceneTime(elapsed);runtime.sceneTime=t;
 const crown=getCrownState(t);runtime.crown=crown;
 uniforms.uTime.value=t;uniforms.uElapsed.value=elapsed;
 const f=1-Math.exp(-dt*6); runtime.yaw=THREE.MathUtils.lerp(runtime.yaw,targetYaw,f);runtime.pitch=THREE.MathUtils.lerp(runtime.pitch,targetPitch,f);runtime.zoom=THREE.MathUtils.lerp(runtime.zoom,targetZoom,f);
 const reveal=THREE.MathUtils.smoothstep(t,6,13); const idle=THREE.MathUtils.smoothstep(t,13,18);
 const orbit=.20*Math.sin(t*.10)*(1-idle)+idle*.046*Math.sin(t*.43);
 const introPush=THREE.MathUtils.smoothstep(elapsed,.3,1.65)*(1-THREE.MathUtils.smoothstep(elapsed,1.65,4.6));
 const fitTree=Math.max(1,1.085/camera.aspect);
 const distance=(THREE.MathUtils.lerp(25,21.12,reveal)+runtime.zoom-2.45*introPush+.29*idle*Math.sin(t*.73))*fitTree;
 camera.position.set(Math.sin(orbit+runtime.yaw)*distance,3.1+runtime.pitch*12,Math.cos(orbit+runtime.yaw)*distance);
 // Integrate velocity so reversing a gesture follows through for a few frames.
 // Leave time for the last bough to drain, accelerate only in the
 // gap between the two subjects and brake before the spiral unrolls.
 const sprint=THREE.MathUtils.smoothstep(galleryProgress,.333,.43)*
   (1-THREE.MathUtils.smoothstep(galleryProgress,.524,.617));
 const speed=(galleryOpen ? crown.galaxy : -1)*(1+.68*sprint)/10.65;
 const response=.14,velocityBlend=1-Math.exp(-dt/response);
 galleryProgress=THREE.MathUtils.clamp(galleryProgress+speed*dt+(galleryVelocity-speed)*response*velocityBlend,0,1);
 galleryVelocity=THREE.MathUtils.lerp(galleryVelocity,speed,velocityBlend);
 if((galleryProgress===0 && galleryVelocity<0) || (galleryProgress===1 && galleryVelocity>0))galleryVelocity=0;
 if(Number.isFinite(previewProgress))galleryProgress=THREE.MathUtils.clamp(previewProgress,0,1);
 renderedGalleryZoom=THREE.MathUtils.lerp(renderedGalleryZoom,galleryZoom,f);
 const focus=sceneFocus;
 rush.value=THREE.MathUtils.smoothstep(galleryProgress,.341,.46)*(1-THREE.MathUtils.smoothstep(galleryProgress,.493,.616));
 direction.value=galleryVelocity<0 ? -1 : 1;
 const travel=photoGalaxy.composeFlight(camera,focus,galleryProgress,reveal,renderedGalleryZoom,fitTree,rush.value);
 const viewHeight=2*camera.position.distanceTo(focus)*Math.tan(THREE.MathUtils.degToRad(camera.fov*.5));
 cameraRight.set(1,0,0).applyQuaternion(camera.quaternion);
 cameraUp.set(0,1,0).applyQuaternion(camera.quaternion);
 renderedScenePan.lerp(scenePan,1-Math.exp(-dt*18));
 panOffset.copy(cameraRight).multiplyScalar(-renderedScenePan.x*viewHeight*camera.aspect);
 panOffset.addScaledVector(cameraUp,-renderedScenePan.y*viewHeight);
 camera.position.add(panOffset);
 camera.updateMatrixWorld();
 const sky=nebula.material.uniforms;
 sky.uGalaxy.value=THREE.MathUtils.smoothstep(galleryProgress,.12,.9);
 sky.uSkyTravel.value=travel;
 nebula.rotation.set(-.109+.009*idle*Math.sin(t*.34),-.24*travel+.018*idle*Math.sin(t*.28),-.24*travel-.116*Math.sin(Math.PI*travel)+.029*idle*Math.sin(t*.31),'YXZ');
 const treeLight=1-THREE.MathUtils.smoothstep(galleryProgress,.142,.356);
 uniforms.uGain.value=treeLight;
 treeSurfaces.visible=treeLight>.0001;
 const glassLight=1-THREE.MathUtils.smoothstep(galleryProgress,.069,.219);
 photoGalaxy.update(galleryProgress,camera,elapsed,t,crown,glassLight);
 orb.material.uniforms.uGlassLight.value=glassLight;
 orb.material.uniforms.uGlint.value=glassLight;
 orb.scale.setScalar(Math.max(.0001,crown.spread*(.34+.66*glassLight)));
 orb.visible=glassLight>.0001 && crown.spread>0;
 if(inspect){
   runtime.galleryProgress=galleryProgress;
   runtime.nuclei=[photoGalaxy.field.uDisk.value.elements.slice(12,15)];
   runtime.eye=camera.position.toArray();
   runtime.rush=rush.value;
   runtime.fov=camera.fov;
   runtime.background=[...nebula.rotation.toArray().slice(0,3),travel];
   runtime.lightning=photoGalaxy.storm.inspect();
   runtime.treeLight=treeLight;
   runtime.energy=galleryProgress>0 && galleryProgress<.83 ? photoGalaxy.inspectEnergy() : [];
   runtime.sources=galleryProgress>0 && galleryProgress<.36 ? photoGalaxy.inspectSources() : [];
   runtime.flow=galleryProgress>0 && galleryProgress<.99 ? photoGalaxy.inspectFlow() : [];
 }
 const intro=getIntroState(elapsed);runtime.intro=intro;
 const ignition=THREE.MathUtils.smoothstep(elapsed,.22,.43)*(1-THREE.MathUtils.smoothstep(elapsed,.65,2.55));
 const landing=THREE.MathUtils.smoothstep(elapsed,1.34,2.66);
 launchFlare(-4.48*landing,14+9*ignition,12+6*ignition,2.2*ignition+1.9*intro.flash);
 const radiance=.5+.5*Math.sin(.92*t);
 baseFlare(-4.41,5.8,5.3,treeLight*landing*(.69+.37*radiance)*(1-THREE.MathUtils.smoothstep(galleryProgress,.147,.285)));
 crownFlare(-1.06*crown.spread*glassLight,6.4+crown.flash*6.,5.7+crown.flash*5.,
   glassLight*(crown.flash*2.18+crown.galaxy*(1.45+.38*radiance)));
 coreGlow.material.opacity=treeLight*(.06+intro.flash*1.4+intro.afterglow*.35);
 coreGlow.scale.setScalar(.12+intro.flash*5.+intro.afterglow*2.);
 coreStreak.material.opacity=treeLight*(intro.flash*.9+intro.afterglow*.25);
 coreStreak.scale.set(2.+intro.flash*16.,.055+intro.flash*.08,1);
 bigBang.update(elapsed);
 topGlow.material.opacity=glassLight*(crown.flash*.95+crown.galaxy*.10);
 topGlow.scale.setScalar(.55+crown.flash*2.5+crown.spread*.45);
 topStreak.material.opacity=glassLight*(crown.flash*.75+crown.galaxy*.13);
 topStreak.scale.set(3.+crown.flash*2.,.07+crown.flash*.035,1);
 if(treeSurfaces.visible)illustrationDetails.update(t);
 composer.render();
 photoGalaxy.photos.renderOverlay(renderer);
 runtime.frames++;
}
let last=performance.now(),sample=last,frameCount=0,sumDt=0,slowSamples=0;
function loop(now){
 const rawDt=Math.max(0,(now-last)/1000);
 last=now;
 if(!document.hidden){
  if(displayRatio!==devicePixelRatio)resizeViewport();
  render(Math.min(rawDt,.12));
  frameCount++;
  sumDt+=rawDt*1000;
  if(now-sample>1000){
   runtime.fps=frameCount*1000/(now-sample);
   runtime.frameMs=sumDt/frameCount;
   // Ignore occasional compile stalls. Drop only excess supersampling after
   // sustained slow frames. Keep the display's native resolution whenever possible.
   slowSamples=runtime.fps<44 ? slowSamples+1 : 0;
   if(slowSamples>=3 && renderer.getPixelRatio()>displayRatio*1.025){
    pixelBudget=Math.floor(renderer.domElement.width*renderer.domElement.height*.70);
    resizeDrawingBuffer();
    slowSamples=0;
   }
   sample=now;frameCount=0;sumDt=0;
  }
 }
 requestAnimationFrame(loop);
}
if(!stepped)requestAnimationFrame(loop);
document.addEventListener('visibilitychange',()=>{last=sample=performance.now();frameCount=0;sumDt=0;});
function resizeViewport(){
 if(stepped)return;
 slowSamples=0;
 resizeDrawingBuffer();
 nebula.material.uniforms.uAspect.value=camera.aspect;
}
addEventListener('resize',resizeViewport);
addEventListener('error',e=>runtime.errors.push(e.message));
addEventListener('unhandledrejection',e=>runtime.errors.push(String(e.reason)));
renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();runtime.errors.push('WebGL context lost');});
if(demo || (inspect && params.get('camera')==='0')){
 runtime.camera=demo?'disabled-for-demo':'disabled-for-inspection';
}else{
 let retryTimer, retries=0;
 let retryable=false, lastCameraError=null;
 const connectCamera=()=>{
  if(!['not-started','unavailable','inference-error'].includes(runtime.camera))return;
  clearTimeout(retryTimer);
  const recovering=retryable;
  startGestures(actions,data=>{
   Object.assign(runtime,data);
   if(data.camera){
    retryable=Boolean(data.retryable);
    if(data.camera==='ready'){
     lastCameraError=null;
     // Reset the retry budget only after sustained capture.
     clearTimeout(retryTimer);
     retryTimer=setTimeout(()=>{retries=0;},15000);
    }else if(retryable&&!document.hidden){
     clearTimeout(retryTimer);
     retryTimer=setTimeout(connectCamera,700*2**Math.min(retries++,4));
    }
   }
   if(data.error && data.error!==lastCameraError){
    lastCameraError=data.error;
    console.warn('Gesture controller:',data.error);
   }
  },recovering);
 };
 // Retry immediately when a camera becomes available instead of waiting
 // for the next backoff timer. Never re-prompt on an explicit denial.
 navigator.mediaDevices?.addEventListener?.('devicechange',()=>{
  if(!document.hidden && retryable){retries=0;connectCamera();}
 });
 // A click supplies browser activation if autoplay or the initial request was blocked.
 addEventListener('click',()=>{retries=0;connectCamera();});
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden)clearTimeout(retryTimer);
  else if(retryable){retries=0;connectCamera();}
 });
 addEventListener('pagehide',()=>{clearTimeout(retryTimer);runtime.camera='not-started';});
 addEventListener('pageshow',event=>{if(event.persisted)connectCamera();});
 connectCamera();
}
if(inspect){
 const gl=renderer.getContext(),debug=gl.getExtension('WEBGL_debug_renderer_info');
 window.treeTest={state:runtime,actions,photos:photoGalaxy.photos.inspect,rendererInfo:{three:THREE.REVISION,webgl:gl.getParameter(gl.VERSION),gpu:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),
   get dpr(){return renderer.getPixelRatio();},get renderSize(){return [composer.readBuffer.width,composer.readBuffer.height];}},
  // Render a fixed 1/60s step for frame-accurate capture on slower GPUs.
  step(){if(!stepped)throw Error('Enable camera-free stepped inspection');holdTime=null;render(1/60);},
  seek(t){holdTime=Math.max(0,Number(t));render(1/60);},resume(){holdTime=null;},view(yaw,pitch=0,zoom=0){targetYaw=runtime.yaw=yaw;targetPitch=runtime.pitch=pitch;targetZoom=runtime.zoom=zoom;render(1/60);},capture(){return renderer.domElement.toDataURL('image/png');}};
}
