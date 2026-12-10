import * as THREE from 'three';
import { crownTransitionGLSL, getCrownState } from './crown-transition.js?v=1.9';

// Shared by particles, veils and luminous ribbon surfaces so their silhouettes agree.
export const treeShapeGLSL = /* glsl */`
vec3 treePoint(float h,float a,float layer,float t){
 float tier=fract(h*5.5+.018*sin(a*3.+h*12.-t*.18));
 float skirt=mix(.58+.40*pow(1.-tier,1.8),.98,smoothstep(.91,1.,tier));
 float radius=pow(max(.00001,1.-h),.78)*4.65*skirt*(.87+layer*.026);
 radius*=1.+.045*sin(a*5.+h*9.-t*.16)+.028*cos(a*3.-h*17.);
 radius+=.032*sin(a*12.+h*33.-t*.45)*(1.-smoothstep(.3,.98,h));
 float droop=.13*(1.-h)*sin(a*4.+h*15.+layer*.6);
 return vec3(cos(a)*radius,-4.25+h*10.+droop,sin(a)*radius);
}
`;
export const ribbonShapeGLSL = /* glsl */`
vec3 ribbonPoint(float h,float width,float layer,float t){
 float a=h*6.2831853*(2.05+layer*.24)+t*.13+layer*2.85+.12*sin(h*13.-t*.25);
 float r=pow(max(.0001,1.-h),.79)*4.85+.08*sin(h*34.-t*.5);
 float w=.32+.68*(1.-h)+.14*sin(h*18.+layer);
 float y=-4.2+h*9.95+width*w+.045*sin(a*3.+width*8.-t*.6);
 r+=width*.16*cos(a*2.+t*.22);
 return vec3(cos(a)*r,y,sin(a)*r);
}
`;

function galaxyMaterial(time, small=false){
 return new THREE.ShaderMaterial({uniforms:{uTime:time,uSmall:{value:small?1:0}},transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,
  vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:/* glsl */`
   uniform float uTime;uniform float uSmall;varying vec2 vUv;
   float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
   void main(){
    vec2 p=(vUv-.5)*2.;float r=length(p);if(r>1.)discard;
    float a=atan(p.y,p.x)+uTime*(.035+uSmall*.08);
    float wave=cos(a*2.-log(r+.075)*7.);
    float arms=pow(max(0.,wave),7.);
    float secondary=pow(max(0.,cos(a*3.-log(r+.10)*11.+1.2)),15.);
    float dust=hash(floor(p*350.));dust=pow(dust,5.);
    float core=exp(-r*r*(60.+uSmall*35.));
    float envelope=pow(1.-r,1.15)*smoothstep(0.,.035,r);
    float density=(arms*(.14+dust*.65)+secondary*.15+dust*.04)*envelope;
    vec3 lavender=mix(vec3(.37,.14,.80),vec3(.70,.65,1.25),arms);
    vec3 gold=vec3(1.8,1.05,.46);
    vec3 col=mix(lavender,gold,core*.85);
    float reveal=smoothstep(mix(4.,13.1,uSmall),mix(8.,14.5,uSmall),uTime);
    gl_FragColor=vec4(col,(density+core*(.44+uSmall*.05))*reveal*mix(1.,.60,uSmall));
   }`
 });
}

function starTexture(){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=128;
 const c=canvas.getContext('2d');
 const radial=c.createRadialGradient(64,64,0,64,64,64);
 radial.addColorStop(0,'rgba(255,250,233,1)');radial.addColorStop(.06,'rgba(255,239,197,.95)');radial.addColorStop(.2,'rgba(255,215,175,.3)');radial.addColorStop(1,'rgba(255,205,160,0)');
 c.fillStyle=radial;c.fillRect(0,0,128,128);
 for(const rotation of [0,Math.PI/2,Math.PI/4,-Math.PI/4]){
  c.save();c.translate(64,64);c.rotate(rotation);
  const ray=c.createLinearGradient(-60,0,60,0);ray.addColorStop(0,'rgba(255,244,223,0)');ray.addColorStop(.5,'rgba(255,249,235,.8)');ray.addColorStop(1,'rgba(255,244,223,0)');
  c.fillStyle=ray;c.beginPath();c.moveTo(-60,0);c.lineTo(0,-1.9);c.lineTo(60,0);c.lineTo(0,1.9);c.closePath();c.fill();c.restore();
 }
 const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;return texture;
}

// The base uses its own radiance and detail controls so the tree and top orb
// do not get washed out when the broad outer spiral arms are intensified.
export function baseGalaxyMaterial(time, photo=false){
 return new THREE.ShaderMaterial({uniforms:{uTime:time,uPhoto:{value:Number(photo)}},transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,
  vertexShader:`varying vec2 vUv;varying float vNear;void main(){vUv=uv;vec3 p=position;float r=length(uv-.5)*2.;p.z+=sin(r*26.-position.x*.7)*.035*r;vec4 mv=modelViewMatrix*vec4(p,1.);vNear=mv.z-modelViewMatrix[3].z;gl_Position=projectionMatrix*mv;}`,
  fragmentShader:/* glsl */`
   uniform float uTime;uniform float uPhoto;varying vec2 vUv;varying float vNear;
   float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
   float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
   void main(){
    vec2 p=(vUv-.5)*2.;float r=length(p);if(r>1.)discard;
    float a=atan(-p.y,p.x)-uTime*.065*(1.-uPhoto);
    float cloud=noise(p*19.+vec2(noise(p*7.)*3.));
    float winding=a-1.65*log((max(r,.225)+.08)/.305);
    float phase=mix(3.*(a-log(r*6.25+.4)*3.5),2.*winding,uPhoto)+(cloud-.5)*.52;
    float clumps=noise(p*73.+cloud*4.);
    float arm=pow(max(0.,cos(phase)),7.);
    float shoulder=pow(max(0.,cos(phase-.32)),2.);
    float filaments=pow(.5+.5*cos(phase*5.+cloud*5.),12.)*shoulder;
    float dustLane=pow(max(0.,cos(phase+.37+cloud*.16)),22.);
    float grain=pow(hash(floor(p*780.)),14.);
    float knots=pow(smoothstep(.47,.89,clumps),3.)*arm;
    float envelope=pow(max(0.,1.-r),.72)*smoothstep(0.,.055,r)*(1.-smoothstep(.83,1.,r));
    float outskirts=smoothstep(.07,.20,r)*(1.-smoothstep(.82,1.,r));
    float density=(arm*(.22+cloud*.46)+shoulder*.08+filaments*.18+knots*.75+grain*(.05+shoulder*.23))*envelope;
    density*=1.-dustLane*.72;
    float halo=exp(-r*r*4.)*outskirts*.045;
    float core=exp(-r*r*105.);
    vec3 silver=vec3(.70,.65,1.25),violet=vec3(.37,.14,.80),gold=vec3(1.8,1.05,.46);
    vec3 col=mix(violet,silver,clamp(arm*.72+filaments*.30+knots*.40,0.,1.));
    col=mix(col,mix(gold,vec3(1.55,.91,2.0),uPhoto),core*.90);
    float reveal=smoothstep(4.,8.,uTime),gain=mix(1.15,1.85,smoothstep(6.3,10.8,uTime));
    float nearSide=smoothstep(-12.,14.,vNear);
    float drift=noise(p*7.+vec2(8.,3.));
    float dominant=pow(.5+.5*cos(2.*winding),3.);
    float foreground=smoothstep(.30,.88,r)*nearSide;
    float width=mix(.46,1.08,smoothstep(.18,.83,drift))*(.74+dominant*.58+foreground*.38);
    float bentPhase=phase+(drift-.5)*.80;
    float crossArm=atan(sin(bentPhase),cos(bentPhase));
    float cloudBand=exp(-pow((crossArm-.18)/width,2.));
    float billows=noise(p*28.+vec2(drift*5.,cloud*3.));
    float clouds=cloudBand*(.12+smoothstep(.17,.89,billows)*.80);
    float channel=crossArm+.16+(cloud-.5)*.55;
    float darkLane=exp(-pow(channel/(.14+drift*.15),2.));
    float threads=pow(.5+.5*cos(crossArm*16.+drift*9.+cloud*7.),8.);
    float branch=exp(-pow((crossArm-1.1-drift*.45)/.34,2.));
    float flares=pow(smoothstep(.53,.92,clumps),2.5)*cloudBand;
    float clusters=pow(smoothstep(.48,.85,noise(p*42.+vec2(3.,7.))),4.)*cloudBand;
    float armLight=(clouds*(1.-darkLane*.94)+threads*cloudBand*.09+branch*billows*.14+flares*.43+clusters*.65)*envelope;
    float armStart=smoothstep(.174,.248,r);
    float secondary=exp(-pow(cos(winding)/.21,2.))*smoothstep(.34,.52,r)*(1.-smoothstep(.77,.96,r));
    float stars=pow(hash(floor(p*1000.)),27.)*cloudBand*envelope;
    float bar=exp(-pow(p.x/.242,4.)-pow(p.y/.046,2.));
    float bulge=exp(-pow(p.x/.095,2.)-pow(p.y/.071,2.));
    float diskGlow=exp(-r*4.7)*(1.-smoothstep(.76,1.,r));
    float diffuse=diskGlow*(.046+cloud*.08);
    float photoLight=armLight*armStart*(.64+nearSide*.18+dominant*.22+foreground*.18)+secondary*envelope*(.045+cloud*.14)+stars*.48
      +diffuse+bar*(.20+billows*.22)+bulge*.46+grain*.19*diskGlow;
    vec3 photoColor=mix(vec3(.18,.07,.65),vec3(.67,.46,1.48),clamp(billows*.44+flares+clusters,0.,1.));
    photoColor=mix(photoColor,vec3(1.18,.82,1.04),max(bar*.68,bulge*.82));
    float pulse=.5+.5*sin(uTime*.64);
    float nucleus=exp(-r*r*280.);
    vec3 baseColour=mix(col,vec3(1.80,1.22,.74),nucleus*.75);
    float baseLight=(density*gain+halo+core*.34+nucleus*(.24+.07*pulse))*reveal;
    gl_FragColor=vec4(mix(baseColour,photoColor,uPhoto),mix(baseLight,photoLight,uPhoto));
   }`
 });
}

export function createIllustrationDetails(world,time){
 const ribbonGeometry=new THREE.PlaneGeometry(1,1,14,320);
 for(let layer=0;layer<3;layer++){
  const material=new THREE.ShaderMaterial({uniforms:{uTime:time,uLayer:{value:layer}},transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,
   vertexShader:`${ribbonShapeGLSL}
    uniform float uTime;uniform float uLayer;varying vec2 vUv;
    void main(){vUv=uv;vec3 p=ribbonPoint(uv.y,uv.x-.5,uLayer,uTime);gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`,
   fragmentShader:/* glsl */`
    ${crownTransitionGLSL}
    uniform float uTime;uniform float uLayer;varying vec2 vUv;
    void main(){
     float across=vUv.x-.5,edge=pow(max(0.,1.-abs(across)*2.),.7);
     float thread=pow(.5+.5*sin(vUv.x*120.+sin(vUv.y*30.-uTime)*1.7),9.);
     float core=exp(-across*across*110.);
     float direction=mix(-1.,1.,step(14.5,uTime));
     float flow=.72+.28*sin(vUv.y*27.+direction*uTime*.6+uLayer*2.);
     float travelling=pow(.5+.5*sin(vUv.y*48.+direction*uTime*1.2+vUv.x*6.),8.);
     float spectral=.5+.5*sin(vUv.y*31.+uLayer*2.4);
     vec3 rim=mix(vec3(.66,.24,1.1),vec3(.28,.74,1.18),spectral);
     rim=mix(rim,vec3(1.35,.86,.43),pow(.5+.5*cos(vUv.y*43.+uLayer),12.)*.45);
     float crest=across-.21-.075*sin(vUv.y*19.-uTime*.20+uLayer);
     float selvedge=exp(-crest*crest*2100.);
     float glint=pow(.5+.5*cos(vUv.y*31.-uTime*.64+uLayer*2.1),6.);
     vec3 col=mix(rim,vec3(1.25,1.08,1.40),core*.65);
     col=mix(col,vec3(1.68,1.17,.76),selvedge*(.36+.56*glint));
     float ascent=crownRibbonLight(vUv.y,uTime)*(1.-step(1.5,uLayer));
     float wrapped=crownWrapLight(vUv.y,uTime,uLayer);
     float fade=(ascent+wrapped)*smoothstep(0.,.015,vUv.y);
     float leading=crownWrapHead(vUv.y,uTime,uLayer)*step(14.5,uTime);
     gl_FragColor=vec4(col*(1.+crownFlash(uTime)+leading*.35),edge*(.08+thread*.14+core*.09+travelling*.035+selvedge*(.19+.21*glint))*flow*fade);
    }`
  });
  world.add(new THREE.Mesh(ribbonGeometry,material));
 }

 // Two genuinely three-dimensional galaxy discs, one inside the transparent orb.
 const base=new THREE.Mesh(new THREE.CircleGeometry(6.25,160),baseGalaxyMaterial(time));
 base.rotation.x=-Math.PI/2+.13;base.position.y=-4.48;world.add(base);
 const miniature=new THREE.Mesh(new THREE.CircleGeometry(.72,96),galaxyMaterial(time,true));
 miniature.position.y=6.65;miniature.rotation.x=-.98;miniature.rotation.z=.35;world.add(miniature);
 const smallDust=new THREE.Group();smallDust.position.y=6.65;smallDust.rotation.copy(miniature.rotation);world.add(smallDust);

 let seed=81731;const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const dustPositions=[],dustColours=[];
 for(let i=0;i<4500;i++){
  const r=Math.pow(rng(),.7)*.68,a=i%2*Math.PI+Math.log(r+.07)*3.5+(rng()-.5)*.55;
  dustPositions.push(Math.cos(a)*r,Math.sin(a)*r,(rng()-.5)*.035);
  const warm=rng()>.7;dustColours.push(warm?1:.65,warm?.75:.4,warm?.37:1);
 }
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(dustPositions,3));g.setAttribute('color',new THREE.Float32BufferAttribute(dustColours,3));
 smallDust.add(new THREE.Points(g,new THREE.PointsMaterial({size:.012,vertexColors:true,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending})));
 const starMap=starTexture(),stars=[];
 for(let i=0;i<44;i++){
  const h=.08+rng()*.82,a=rng()*Math.PI*2,tier=(h*5.5)%1;
  const r=Math.pow(1-h,.78)*4.65*(.58+.40*Math.pow(1-tier,1.8))*(.92+rng()*.08);
  const mat=new THREE.SpriteMaterial({map:starMap,color:i%4===0?0xcadfff:0xffd9a5,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending});
  const star=new THREE.Sprite(mat);star.position.set(Math.cos(a)*r,-4.25+h*10,Math.sin(a)*r);
  const size=.22+Math.pow(rng(),4.)*.65;star.scale.setScalar(size);world.add(star);stars.push({star,phase:rng()*Math.PI*2});
 }
 const foot=new THREE.Sprite(new THREE.SpriteMaterial({map:starMap,color:0xffd8a0,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending}));
 foot.position.set(0,-4.25,.12);foot.scale.set(1.8,1.8,1);world.add(foot);
 const clusters=new THREE.Group();base.add(clusters);const clusterStars=[];
 for(let i=0;i<84;i++){
  const r=1.+Math.pow(rng(),.85)*5.,a=i%3*Math.PI*2/3+Math.log(r+.4)*3.5+(rng()-.5)*.10;
  const mat=new THREE.SpriteMaterial({map:starMap,color:i%7===0?0xffd9a5:0xd8c8ff,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending});
  const star=new THREE.Sprite(mat);star.position.set(Math.cos(a)*r,-Math.sin(a)*r,(rng()-.5)*.09);
  star.scale.setScalar(.09+Math.pow(rng(),3.)*.30);clusters.add(star);clusterStars.push({star,phase:rng()*Math.PI*2});
 }
 return {update(t){
  const settle=THREE.MathUtils.smoothstep(t,6.3,10.8);
  base.position.y=THREE.MathUtils.lerp(0,-4.48,settle);
  base.rotation.x=-Math.PI/2+THREE.MathUtils.lerp(.38,.13,settle);
  const reveal=THREE.MathUtils.smoothstep(t,8.5,12.);
  for(const {star,phase} of stars)star.material.opacity=reveal*(.42+.42*Math.pow(.5+.5*Math.sin(t*.85+phase),3.));
  foot.material.opacity=THREE.MathUtils.smoothstep(t,7.,10.)*.50;
  clusters.rotation.z=-t*.065;
  const clusterReveal=THREE.MathUtils.smoothstep(t,5.,9.);
  for(const {star,phase} of clusterStars)star.material.opacity=clusterReveal*(.38+.32*Math.pow(.5+.5*Math.sin(t*.65+phase),3.));
  const crown=getCrownState(t);
  miniature.visible=crown.galaxy>0.;smallDust.visible=crown.galaxy>0.;
  miniature.scale.setScalar(.65+.35*crown.galaxy);
  smallDust.children[0].material.opacity=crown.galaxy*.24;
  smallDust.rotation.z=miniature.rotation.z+t*.035;
 }};
}
