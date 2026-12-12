import { createTreeBaseDisk } from './tree-galaxy-disks.js?v=12.1';
import { createCanopy } from './canopy.js?v=12.1';
import { formationGLSL } from './sequence-timing.js?v=11.1';
import * as THREE from 'three';
import { crownTransitionGLSL } from './crown-transition.js?v=1.9';

// Shared by particles, veils and luminous ribbon surfaces so their silhouettes agree.
export const treeShapeGLSL = /* glsl */`
vec3 treePoint(float h,float a,float layer,float t){
 float tier=fract(h*5.5+.018*sin(a*3.+h*12.-t*.18));
 float skirt=mix(.58+.40*pow(1.-tier,1.8),.98,smoothstep(.91,1.,tier));
 float radius=pow(max(.00001,1.-h),.78)*5.6*skirt*(.87+layer*.026);
 radius*=1.+.045*sin(a*5.+h*9.-t*.16)+.028*cos(a*3.-h*17.);
 radius+=.032*sin(a*12.+h*33.-t*.45)*(1.-smoothstep(.3,.98,h));
 float droop=.46*(1.-h)*sin(a*4.+h*15.+layer*.6);
 return vec3(cos(a)*radius,-4.25+h*10.+droop,sin(a)*radius);
}
`;
export const ribbonShapeGLSL = /* glsl */`
vec3 ribbonPoint(float h,float width,float layer,float t){
 float a=h*6.2831853*(1.35+layer*.025)+t*.117+layer*2.15+.095*sin(h*13.-t*.25);
 float r=pow(max(.0001,1.-h),.70)*(8.77+.54*cos(layer*3.))+.11*sin(h*32.-t*.47)*(1.-h);
 float w=.046+.14*(1.-h)+.018*sin(h*18.+layer);
 float y=-3.5+h*9.25+width*w+.19*sin(a*2.+layer+.26*t)*sin(h*3.14159);
 y+=.138*r*sin(a);
 r+=width*.16*cos(a*2.+t*.22);
 return vec3(cos(a)*r,y,sin(a)*r);
}
`;

function starTexture(){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=128;
 const c=canvas.getContext('2d');
 const radial=c.createRadialGradient(64,64,0,64,64,64);
 radial.addColorStop(0,'rgba(255,255,255,1)');radial.addColorStop(.047,'rgba(255,246,239,.95)');radial.addColorStop(.12,'rgba(255,226,215,.32)');radial.addColorStop(.36,'rgba(255,228,217,.06)');radial.addColorStop(1,'rgba(255,205,180,0)');
 c.fillStyle=radial;c.fillRect(0,0,128,128);
 for(const rotation of [0,Math.PI/2,Math.PI/4,-Math.PI/4]){
  c.save();c.translate(64,64);c.rotate(rotation);
  const ray=c.createLinearGradient(-60,0,60,0);ray.addColorStop(0,'rgba(255,244,223,0)');ray.addColorStop(.5,'rgba(255,249,235,.8)');ray.addColorStop(1,'rgba(255,244,223,0)');
  c.fillStyle=ray;c.beginPath();c.moveTo(-60,0);c.lineTo(0,-1.3);c.lineTo(60,0);c.lineTo(0,1.3);c.closePath();c.fill();c.restore();
 }
 const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;return texture;
}

// Keep the dust, cloud ridges and star trajectories on the same spiral.
export const GALAXY_WINDING = 1.94;
export const galaxyRiftsGLSL = /* glsl */`
const float galaxyWinding = ${GALAXY_WINDING.toFixed(3)};
float riftHash(vec2 cell) {
  vec3 q=fract(vec3(cell.xyx)*vec3(.1031,.11369,.13787));
  q+=dot(q,q.yxz+19.19);
  return fract((q.x+q.y)*q.z);
}
float riftNoise(vec2 p) {
  vec2 cell=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(riftHash(cell),riftHash(cell+vec2(1,0)),f.x),
             mix(riftHash(cell+vec2(0,1)),riftHash(cell+1.),f.x),f.y);
}
float galaxyArmOnset(float arm) {
  return .08+.082*mod(-arm,3.);
}
float galaxyDustTransmission(vec2 p) {
  const float armSpacing=1.04719755;
  float radius=length(p);
  float winding=atan(-p.y,p.x)-galaxyWinding*log((max(radius,.225)+.08)/.305);
  float arm=floor(winding/armSpacing+.5);
  float across=winding-arm*armSpacing;
  float shape=riftNoise(p*12.+vec2(3.2,7.5));
  float detail=riftNoise(p*38.+vec2(8.4,1.1));
  float spine=-.04+(shape-.5)*.25+(detail-.5)*.095;
  float width=.035+.064*shape;
  float cut=1.-smoothstep(width*.46,width,abs(across-spine));
  float side=spine+.13+.055*sin(radius*23.+arm*2.0943951);
  float branch=(1.-smoothstep(.009,.044,abs(across-side)))*smoothstep(.38,.72,detail);
  float onset=galaxyArmOnset(arm);
  float radial=smoothstep(onset,onset+.14,radius)*(1.-smoothstep(.90,1.,radius));
  return 1.-max(cut*(.61+.35*shape),branch*.78)*radial;
}
`;

// Periodic 3D noise lives in the galaxy's frame. Zooming and rotating expose
// different sides of the same knots rather than scrolling a screen texture.
function makeDustNoise(){
 const size=64, voxels=new Uint8Array(size**3);
 let seed=817513;
 for(let i=0;i<voxels.length;i++){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  voxels[i]=seed>>>24;
 }
 const map=new THREE.Data3DTexture(voxels,size,size,size);
 map.format=THREE.RedFormat;
 map.minFilter=map.magFilter=THREE.LinearFilter;
 map.wrapS=map.wrapT=map.wrapR=THREE.RepeatWrapping;
 map.needsUpdate=true;
 return map;
}

const dustVolumeGLSL=/* glsl */`
 uniform highp sampler3D uDustNoise;
 float mist(vec3 p){return textureLod(uDustNoise,p/64.,0.).r;}
 // Distances are in galaxy radii. Trace a ray through the bulge, the
 // star-forming ridges, and the light-absorbing dust above and below them.
 vec4 integrateDust(vec2 mid,vec2 slope,vec3 midLight){
  const int steps=26;
  const float dz=.26/float(steps);
  float stepLength=dz*length(vec3(slope,1.));
  // Decouple adjacent rays so fine-grained clouds have no diagonal grid.
  float jitter=riftHash(gl_FragCoord.xy);
  vec3 sum=vec3(0.);
  float visibility=1.;
  for(int i=0;i<steps;i++){
   if(i==steps/2) sum+=visibility*midLight;
   float z=.13-(float(i)+jitter)*dz;
   vec2 q=mid+slope*z;
   float r=length(q);
   if(r>.995)continue;
   float a=atan(-q.y,q.x);
   float winding=a-galaxyWinding*log((max(r,.225)+.08)/.305);
   float arm=floor(winding/1.04719755+.5);
   float across=winding-arm*1.04719755;
   float onset=galaxyArmOnset(arm);
   float radial=smoothstep(onset,onset+.15,r)*(1.-smoothstep(.78,.99,r));
   float primary=1.-step(.5,mod(arm,3.));
   vec3 sampleP=vec3(q,z*1.52);
   float body=mist(sampleP*10.8+vec3(3.4,17.,2.));
   float wisp=mist(sampleP*30.+1.7*body);
   float fine=mist(sampleP*78.+wisp*1.53);
   float grit=mist(sampleP*182.+body*3.);
   float turb=.43*body+.30*wisp+.18*fine+.09*grit;
   float fold=-.014*sin(3.*a+r*9.)+.045*(body-.5)+.014*(wisp-.5);
   float height=z-fold;
   float width=(.015+.045*body)*(.86+.21*primary);
   float d=height/width;
   float density=exp(-d*d)*radial;
   float cloud=across-(body-.5)*.30-(wisp-.5)*.15;
   float edge=cloud/(.211+.076*primary);
   float ridge=exp(-edge*edge);
   float striation=smoothstep(.29,.77,turb);
   float gas=density*ridge*(.08+2.75*striation*striation*striation);
   float fissure=(cloud+.036+(fine-.5)*.097)/(.053+.055*wisp);
   float crack=exp(-fissure*fissure);
   float absorption=density*crack*(.48+1.52*striation);
   float darkPuff=smoothstep(.51,.76,turb+.18*(fine-.5));
   absorption+=density*darkPuff*exp(-edge*edge*.55)*.94;
   float inner=exp(-dot(q*vec2(5.1,14.),q*vec2(5.1,14.))-z*z*338.);
   float bulge=exp(-r*r*162.-z*z*236.);
   float shadow=exp(-abs(cloud+.16)*12.);
   float lit=exp(-abs(cloud-.116)*13.);
   // The exposed face scatters ice-blue light. The far side stays indigo
   // so the purple dust is still legible against the distant violet sky.
   float bank=smoothstep(-.15,.14,cloud+.13*(wisp-.5));
   vec3 blue=mix(vec3(.255,.065,.61),vec3(.066,.31,1.02),bank);
   blue=mix(blue,vec3(.17,.84,1.51),lit*striation);
   float warm=smoothstep(.59,.88,wisp)*(.16+.70*primary)*(1.-.64*bank);
   vec3 tint=mix(blue,vec3(1.39,.54,.15),warm);
   vec3 emission=tint*gas*(2.10+6.4*lit+1.18*primary)*(1.-.64*shadow);
   emission+=vec3(.16,.14,.71)*density*ridge*(.12+.86*grit);
   emission+=vec3(1.61,.68,.21)*(bulge*.82+inner*.44)*(.14+1.64*turb);
   float opticalDepth=stepLength*(absorption*35.+gas*3.+inner*1.5);
   float transmit=exp(-opticalDepth);
   sum+=emission*visibility*stepLength*sqrt(transmit);
   visibility*=transmit;
  }
  // Two narrow filaments on the observer side of the nucleus cast a
  // sharper shadow than the diffuse, turbulent material behind them.
  vec2 foreground=mid+slope*(.022+.012*(mist(vec3(mid*25.,4.))-.5));
  float strand=galaxyDustTransmission(foreground);
  float veil=mix(.31,1.,strand);
  float atmosphere=.31*(1.-smoothstep(.60,1.,length(mid)));
  return vec4(sum*veil,1.-visibility*veil*(1.-atmosphere));
 }
`;

// A closed proxy bounds the rays. The arms share coordinates with the star
// and photo data, including when the disk tilts or the camera is off centre.
export function baseGalaxyMaterial(time, expansion, {uBackgroundPlate,uPlateReady}, spiralLightGLSL){
 return new THREE.ShaderMaterial({
  uniforms:{uStellarTime:time,uExpansion:expansion,uHandoff:{value:1},uDustNoise:{value:makeDustNoise()},uBackgroundPlate,uPlateReady},
  transparent:true,depthWrite:false,premultipliedAlpha:true,
  vertexShader:`
   varying vec3 vLocal,vToEye;
   varying vec2 vOptics;
   void main(){
    vec3 eye=(inverse(modelViewMatrix)*vec4(0.,0.,0.,1.)).xyz;
    vLocal=position/4.65;
    vToEye=eye-position;
    vec4 view=modelViewMatrix*vec4(position,1.);
    vec3 center=modelViewMatrix[3].xyz;
    vOptics=(view.xy-center.xy*(view.z/center.z))/(4.65*length(modelViewMatrix[0].xyz));
    gl_Position=projectionMatrix*view;
   }`,
  fragmentShader:/* glsl */`
   uniform float uHandoff;
   varying vec2 vOptics;
   varying vec3 vLocal,vToEye;
   uniform sampler2D uBackgroundPlate;
   uniform float uPlateReady;
   ${galaxyRiftsGLSL}
   ${spiralLightGLSL}
   ${dustVolumeGLSL}
   float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
   float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
   vec3 nebulaDust(float winding,float radius,float billows,float drift,vec2 p){
    const float armSpacing=1.04719755;
    float arm=floor(winding/armSpacing+.5);
    float across=winding-arm*armSpacing+(billows-.5)*.10+(drift-.5)*.20;
    float start=galaxyArmOnset(arm);
    float radialFade=smoothstep(start,start+.12,radius)*(1.-smoothstep(.83,.98,radius));
    float edge=1.-smoothstep(.07,.36,abs(across));
    float dustStructure=.72*noise(p*13.+vec2(5.2,8.1))+.28*noise(p*31.+9.4);
    float dustGaps=.17+.83*smoothstep(.29,.71,dustStructure);
    float armOffset=(hash(vec2(mod(arm,6.),4.6))-.5)*.12;
    float along=clamp((radius-start)/(.98-start)+armOffset+(billows-.5)*.07,0.,1.);

    // Pull two thin strips from the same blue-violet nebula banks as the sky.
    // Each strip follows the local arc, so the dust rotates with the star clusters.
    vec2 left=vec2(.045,.770)+along*vec2(.109,-.154)+across*vec2(.13,.11);
    vec2 right=vec2(.816,.486)+along*vec2(.153,.177)+across*vec2(-.12,.15);
    float bank=step(3.,mod(arm,6.));
    vec3 sampleColor=texture2D(uBackgroundPlate,mix(left,right,bank)).rgb;
    vec3 dust=max(sampleColor-vec3(.006,.008,.016),vec3(0.));
    float peak=max(dust.r,max(dust.g,dust.b));
    return dust/(.38+peak)*vec3(1.09,.59,1.14)*radialFade*edge*dustGaps*.81*uPlateReady;
   }
   vec3 warmMilkyWay(vec2 uv) {
    vec3 source=texture2D(uBackgroundPlate,uv).rgb;
    vec3 light=max(source-vec3(.010,.012,.019),vec3(0.));
    float peak=max(light.r,max(light.g,light.b));
    return light/(.30+peak)*uPlateReady;
   }
   vec3 luminousCloudKnots(vec2 p,float winding,float radius){
    const float armSpacing=1.04719755;
    float arm=floor(winding/armSpacing+.5);
    float across=winding-arm*armSpacing;
    float start=galaxyArmOnset(arm);
    float armSalt=hash(vec2(mod(arm,6.),7.7));
    float along=clamp((radius-start)/(.94-start)+(armSalt-.5)*.21,0.,1.);
    // The source strip follows the warm knots and dark dust in the upper-right Milky Way.
    vec2 uv=mix(vec2(.691,.787),vec2(.927,.946),along)+across*vec2(-.12,.16);
    vec3 light=warmMilkyWay(uv);
    float ridge=1.-smoothstep(.07,.30,abs(across-.065));
    float patches=.12+.88*smoothstep(.29,.69,.68*noise(p*13.+7.1)+.32*noise(p*34.+4.6));
    float knotSpacing=.5+.5*cos(radius*32.+armSalt*6.28+noise(p*22.+4.8)*1.7);
    float knots=.25+.75*pow(knotSpacing,1.6);
    float envelope=smoothstep(start,start+.13,radius)*(1.-smoothstep(.83,.99,radius));
    return light*ridge*patches*knots*envelope*.72;
   }
   // Integrate a compact stellar core over the pixel footprint as the camera pulls back.
   float resolvedStars(vec2 p,float frequency,vec2 seed,float radius){
    vec2 grid=p*frequency+seed;
    vec2 cell=floor(grid);
    float flux=hash(cell+seed);
    vec2 center=.13+.74*vec2(hash(cell+17.2),hash(cell+91.7));
    vec2 delta=fract(grid)-center;
    float coreRadius=radius*(.62+.68*flux);
    vec2 variance=vec2(coreRadius*coreRadius)+pow(fwidth(grid),vec2(2.))*.11;
    float profile=exp(-dot(delta,delta/variance))*coreRadius*coreRadius/sqrt(variance.x*variance.y);
    return profile*(.15+4.0*pow(flux,3.));
   }
   void main(){
    vec2 slope=vToEye.xy/max(vToEye.z,.0001);
    vec2 p=vLocal.xy-slope*vLocal.z;
    float r=length(p);
    if(r>1.+length(slope)*.13)discard;
    float a=atan(-p.y,p.x);
    float cloud=noise(p*19.+vec2(noise(p*7.)*3.));
    float winding=a-galaxyWinding*log((max(r,.225)+.08)/.305);
    float phase=2.*winding+(cloud-.5)*.52;
    float clumps=noise(p*91.+cloud*.65);
    float grain=resolvedStars(p,756.,vec2(62.,17.),.164);
    float envelope=pow(max(0.,1.-r),.72)*smoothstep(0.,.055,r)*(1.-smoothstep(.83,1.,r));
    float outskirts=smoothstep(.07,.20,r)*(1.-smoothstep(.82,1.,r));
    float nearSide=smoothstep(-.21,.21,dot(p,slope));
    float drift=noise(p*7.+vec2(8.,3.));
    float dominant=pow(.5+.5*cos(2.*winding),3.);
    float foreground=smoothstep(.30,.88,r)*nearSide;
    float width=mix(.46,1.08,smoothstep(.18,.83,drift))*(.74+dominant*.58+foreground*.38);
    float bentPhase=phase+(drift-.5)*.47+.18*sin(a+r*10.);
    float crossArm=atan(sin(bentPhase),cos(bentPhase));
    float cloudBand=exp(-pow(abs(crossArm-.18)/width,2.));
    float billows=noise(p*28.+vec2(drift*5.,cloud*3.));
    float clouds=cloudBand*(.12+.25+smoothstep(.15,.92,billows)*.34);
    float channel=crossArm+.16+(cloud-.5)*.55;
    float darkLane=exp(-pow(abs(channel)/(.13+drift*.20),2.));
    float threads=pow(.5+.5*cos(crossArm*16.+drift*9.+cloud*7.),8.);
    float branch=exp(-pow(abs(crossArm-1.1-drift*.45)/.34,2.));
    float flares=pow(smoothstep(.53,.92,clumps),2.5)*cloudBand;
    float clusters=pow(smoothstep(.48,.85,noise(p*42.+vec2(3.,7.))),4.)*cloudBand;
    float armLight=(clouds*(1.-darkLane*.94)+threads*cloudBand*.025+branch*billows*.14+flares*.23+clusters*.25)*envelope;
    float armStart=smoothstep(.075,.164,r);
    float secondaryPhase=winding+.15*sin(r*14.)+(drift-.5)*.25;
    float innerArm=exp(-pow(abs(sin(secondaryPhase+1.02))/.19,2.));
    float outerArm=exp(-pow(abs(sin(secondaryPhase+2.08))/.16,2.));
    float secondary=innerArm*smoothstep(.16,.29,r)*(1.-smoothstep(.73,.96,r))
      +outerArm*smoothstep(.24,.40,r)*(1.-smoothstep(.85,1.,r))*.77;
    float barAxis=p.y-.027*sin(9.*p.x);
    float bar=exp(-pow(abs(p.x)/.207,2.)-pow(abs(barAxis)/.055,2.));
    float bulge=exp(-pow(abs(p.x)/.089,2.)-pow(abs(p.y)/.067,2.));
    float diskGlow=exp(-r*3.8)*(1.-smoothstep(.76,1.,r));
    float diffuse=diskGlow*(.045+cloud*.044);
    // Light is concentrated in broken knots along the existing six arms.
    float mottling=.40*clumps+.28*noise(p*155.+billows*.65)+.22*noise(p*320.)+.10*grain;
    float associations=smoothstep(.36,.75,mottling);
    float spiral=armLight*armStart+secondary*envelope*(.26+.78*associations);
    float pulse=.82+.18*cos(18.*r-uStellarTime*.72+drift*4.);
    float stellarField=resolvedStars(p,273.,vec2(12.,43.),.19)
                     +.47*resolvedStars(p,529.,vec2(37.,81.),.17);
    float armFlux=spiral*(.70+.75*associations)*pulse;
    float outer=smoothstep(.32,.84,r);
    float pockets=smoothstep(.22,.73,noise(p*13.+drift)*.6+billows*.4);
    float separated=mix(1.,.28+1.04*pockets,outer);
    float resolvedFlux=stellarField*(.24+.76*associations);
    float photoLight=armFlux*separated*(mix(.14,.055,outer)+mix(2.52,1.92,outer)*resolvedFlux)
      +diffuse*.56+bar*(.040+.065*billows+.49*resolvedFlux)
      +bulge*(.067+.36*resolvedFlux)+grain*.042*diskGlow;
    vec3 cool=mix(vec3(.31,.15,.91),vec3(.073,.63,1.46),smoothstep(.24,.73,drift));
    vec3 warm=mix(vec3(1.07,.58,.45),vec3(1.32,.78,.36),bar);
    vec3 photoColor=mix(cool,warm,clamp(.10*associations+bar*.48+bulge*.21,0.,1.));
    vec3 cloudEmission=nebulaDust(winding,r,billows,drift,p);
    float transmission=galaxyDustTransmission(p);
    vec3 warmKnots=luminousCloudKnots(p,winding,r);
    vec2 nuclearOffset=vec2(p.x/.059,barAxis/.032);
    float nuclearGlow=exp(-dot(nuclearOffset,nuclearOffset));
    vec3 coreCloud=warmMilkyWay(vec2(.811,.876)+p*vec2(.22,.42));
    float coreGrit=.45+.55*noise(p*66.+billows*4.);
    vec3 coreLight=vec3(1.95,1.11,.41)*(.36*nuclearGlow+.070*bulge)*coreGrit;
    coreLight+=coreCloud*vec3(1.67,.87,.42)*(.28*bar+.53*nuclearGlow);
    // Small-scale structure is evaluated in the disk plane so it stays pinned
    // to each star association even at the near edge of the tilted galaxy.
    float turbulent=noise(p*65.+3.2*billows)*.44+noise(p*142.+drift*2.)*.33+noise(p*288.)*.23;
    float banks=smoothstep(.30,.72,turbulent+.22*(billows-.5));
    float fractured=.28+.94*banks+.56*pow(max(0.,grain),.47);
    float clusterLight=smoothstep(.28,.86,billows*.48+drift*.26+turbulent*.26);
    vec3 starDust=mix(vec3(.06,.60,1.95),vec3(.56,.30,1.37),smoothstep(.36,.65,cloud));
    float bankMask=(.30+.70*banks)*(.78+.44*pulse)*cloudBand;
    float smallStars=resolvedStars(p,177.,vec2(74.,29.),.133);
    vec3 associationsLight=starDust*bankMask*clusterLight*(.115+1.08*smallStars)*armStart*outskirts;
    float nursery=pow(smoothstep(.39,.73,noise(p*21.+cloud)*.35+billows*.41+turbulent*.24),2.);
    vec3 warmCluster=vec3(2.04,.84,.21)*nursery*spiral*(.18+1.24*smallStars)*separated;
    float coreR=length(vec2(p.x,barAxis*1.42));
    float coreArc=2.*atan(barAxis*1.42,p.x)+5.2*log(.008+coreR)+.89*cloud+.63*turbulent;
    float coreSpiral=pow(.5+.5*cos(coreArc),6.);
    float dustArc=pow(.5+.5*cos(coreArc+.97+.47*billows),4.);
    float coreVeil=smoothstep(.014,.055,coreR)*(1.-smoothstep(.105,.21,coreR));
    float ignition=exp(-pow(abs(uExpansion-.62)*6.,2.));
    float flicker=.5+.5*cos(.83*uStellarTime);
    coreLight+=vec3(2.22,.96,.32)*exp(-coreR*18.)*(.086+.97*coreSpiral)*(.33+coreGrit);
    coreLight+=vec3(2.61,1.77,.84)*exp(-coreR*coreR*4400.)*(1.35+.45*flicker+2.1*ignition);
    coreLight+=vec3(1.37,.64,.12)*exp(-coreR*coreR*244.)*(.07+.46*ignition);
    // Re-light the existing ridges and individual clusters. A travelling
    // highlight is masked by their structure so it never draws a neon ring.
    float wave=armPulse(p);
    float bank=sin(6.*winding+1.7*(cloud-.5)+.42*(billows-.5));
    float rim=smoothstep(-.35,.78,bank);
    float frost=dot(cloudEmission,vec3(.24,.29,.47));
    vec3 reflected=mix(vec3(.49,.19,1.37),vec3(.17,1.02,1.85),rim)*frost;
    vec3 dust=mix(cloudEmission,reflected,.78)*fractured;
    float fire=smoothstep(.41,.79,billows*.74+turbulent*.26);
    vec3 peaks=warmKnots*mix(vec3(.29,1.,1.63),vec3(1.93,.91,.32),fire);
    vec3 armLightColour=photoColor*photoLight+dust+peaks*(.44+1.24*banks);
    vec3 embedded=(armLightColour+associationsLight+warmCluster)*transmission;
    embedded*=.92+(.46+1.01*associations)*wave;
    embedded+=vec3(.15,.75,1.63)*rim*wave*spiral*transmission*banks*(.21+1.13*smallStars);
    embedded+=coreLight*.90;
    vec4 volume=integrateDust(p,slope,embedded);
    // Local wisps stay locked to the rotating dust. Filter details smaller
    // than a pixel instead of letting them crawl across the arms on zoom.
    vec2 front=p+slope*.022;
    float warp=riftNoise(front*52.+billows*2.);
    float lace=riftNoise(front*146.+vec2(warp*3.,turbulent))* .64
              +riftNoise(front*370.+warp*2.1)*.36;
    float resolved=1.-smoothstep(.0016,.005,length(fwidth(front)));
    float contrast=clamp(1.22*(lace-.5)+.42*(warp-.5),-.54,.51);
    volume.rgb*=1.+contrast*resolved*smoothstep(.04,.26,r);
    volume.rgb*=1.-.66*coreVeil*dustArc;
    // The short glint stays aligned with the lens, even while the bar turns.
    vec2 lens=abs(vOptics);
    float glint=exp(-lens.x*15.-lens.y*465.)+.26*exp(-lens.y*31.-lens.x*516.);
    glint+=.26*exp(-abs(lens.x-lens.y)*490.-(lens.x+lens.y)*25.);
    volume.rgb+=vec3(1.52,.94,.43)*glint*(.38+.18*flicker+1.28*ignition);
    // The winding coordinate follows the luminous arms even when the
    // disk inclines. Both colour families share the same dusty mid-plane.
    float gold=smoothstep(-.43,.43,cos(winding)+(billows-.5)*.34);
    float energy=dot(volume.rgb,vec3(.24,.53,.23));
    float neutral=smoothstep(.058,.285,r);
    vec3 ice=volume.rgb*vec3(.63,.98,1.26)+energy*vec3(.04,.13,.19);
    vec3 honey=mix(volume.rgb*vec3(1.30,.89,.65),energy*vec3(1.90,.91,.38),.69);
    vec3 tinted=mix(ice,honey,gold);
    vec3 pearl=volume.rgb*vec3(1.02,1.03,1.15)+energy*vec3(.08,.07,.12);
    volume.rgb=mix(pearl,tinted,neutral);
    // The nucleus ignites first. Outer dust becomes visible behind the
    // arriving streams as their matching particles settle onto the arms.
    float growth=1.-smoothstep(.026+uExpansion*1.22,.28+uExpansion*1.22,r);
    gl_FragColor=volume*(growth*uHandoff);
   }`
 });
}

// The descending light travels on the same helical paths as the garlands.
function createRibbonLights(world,time,treeLight,height,uPixelRatio) {
 const geometry=new THREE.BufferGeometry();
 const lights=[];
 for(let layer=0;layer<3;layer++){
  for(let pass=0;pass<2;pass++){
   for(let i=0;i<72;i++)lights.push(layer,pass,i/72);
  }
 }
 geometry.setAttribute('position',new THREE.Float32BufferAttribute(lights,3));
 const material=new THREE.ShaderMaterial({
  uniforms:{uTime:time,uHeight:height,uTreeLight:treeLight,uPixelRatio},
  transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,
  vertexShader:`
   ${ribbonShapeGLSL}
   ${crownTransitionGLSL}
   uniform float uTime,uHeight,uTreeLight,uPixelRatio;
   varying vec3 vColor;
   varying float vLight,vHead;
   void main(){
     float layer=position.x, tail=position.z;
     float progress=crownWrapProgress(uTime,layer);
     float run=fract((uTime-14.5)*.105+position.y*.5+layer*.257);
     float front=1.-progress;
     float h=max(front,1.-run)+tail*.058;
     float side=sin(tail*79.+layer)*.19*tail;
     vec3 p=ribbonPoint(min(1.,h),side,layer,uTime);
     vec4 mv=modelViewMatrix*vec4(p,1.);
     gl_Position=projectionMatrix*mv;
     float scale=uHeight*length(modelMatrix[0].xyz)/max(1.,-mv.z);
     vHead=1.-step(.001,tail);
     float pulse=.5+.5*cos(uTime*2.1+layer*2.+position.y);
     gl_PointSize=clamp(scale*mix(.034+.057*(1.-tail),1.55+.64*pulse,vHead),1.,124.*uPixelRatio);
     vColor=mix(vec3(1.87,.81,.27),vec3(.38,.60,1.60),.50*position.y+.23*tail);
     float envelope=smoothstep(.025,.12,h)*(1.-smoothstep(.89,.983,h));
     float lead=smoothstep(front-.065,front+.015,1.-run)*smoothstep(0.,.025,1.-run);
     vLight=lead*uTreeLight*envelope*(1.-tail)*(1.-tail)*(.98+.64*pulse);
   }`,
  fragmentShader:`
   varying vec3 vColor;
   varying float vLight,vHead;
   void main(){
     vec2 p=gl_PointCoord*2.-1.;
     float r=length(p);
     if(r>1.) discard;
     vec2 axis=abs(p);
     float spike=exp(-axis.x*65.-axis.y*4.)+exp(-axis.y*65.-axis.x*4.);
     spike+=.46*exp(-abs(axis.x-axis.y)*73.-(axis.x+axis.y)*5.);
     float sun=.62*spike+.44*exp(-r*10.)+.053*exp(-r*3.);
     float light=mix(.63*exp(-r*r*6.),sun,vHead);
     vec3 core=vec3(2.18,1.81,1.45)*exp(-r*r*280.)*vHead;
     gl_FragColor=vec4(vColor*light+core,vLight*(1.-smoothstep(.74,1.,r)));
   }`,
 });
 const points=new THREE.Points(geometry,material);
 points.frustumCulled=false;
 world.add(points);
}

export function createIllustrationDetails(world,time,treeLight,height,pixelRatio,flow){
 createCanopy(world,time,treeLight,height,pixelRatio,flow);
 const wrapLight={value:1};
 createRibbonLights(world,time,wrapLight,height,pixelRatio);
 const ribbonGeometry=new THREE.PlaneGeometry(1,1,14,320);
 for(let layer=0;layer<3;layer++){
  const material=new THREE.ShaderMaterial({uniforms:{uTime:time,uTreeLight:wrapLight,uLayer:{value:layer}},transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,
   vertexShader:`${ribbonShapeGLSL}
    ${formationGLSL}
    uniform float uTime;uniform float uLayer;varying vec2 vUv;
    void main(){
     vUv=uv;
     vec3 p=ribbonPoint(uv.y,uv.x-.5,uLayer,uTime);
     p.y=mix(baseHeight,p.y,growFromDisk(uv.y,uTime));
     gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
    }`,
   fragmentShader:/* glsl */`
    ${crownTransitionGLSL}
    uniform float uTime;uniform float uTreeLight;uniform float uLayer;varying vec2 vUv;
    void main(){
     float across=vUv.x-.5,edge=pow(max(0.,1.-abs(across)*2.),.7);
     float thread=pow(.5+.5*sin(vUv.x*120.+sin(vUv.y*30.-uTime)*1.7),9.);
     float core=exp(-across*across*110.);
     float flowTime=abs(uTime-14.5)-14.5;
     float flow=.72+.28*sin(vUv.y*27.+flowTime*.6+uLayer*2.);
     float travelling=pow(.5+.5*sin(vUv.y*48.+flowTime*1.2+vUv.x*6.),8.);
     float spectral=.5+.5*sin(vUv.y*31.+uLayer*2.4);
     vec3 rim=mix(vec3(.66,.24,1.1),vec3(.28,.74,1.18),spectral);
     rim=mix(rim,vec3(1.48,1.05,.59),pow(.5+.5*cos(vUv.y*43.+uLayer),12.)*.45);
     vec3 col=mix(rim,vec3(1.25,1.08,1.40),core*.65);
     float ascent=crownRibbonLight(vUv.y,uTime)*(1.-step(1.5,uLayer));
     float wrapped=crownWrapLight(vUv.y,uTime,uLayer);
     float fade=(ascent+wrapped)*smoothstep(0.,.015,vUv.y)*uTreeLight;
     float leading=crownWrapHead(vUv.y,uTime,uLayer)*step(14.5,uTime);
     float pulse=pow(.5+.5*cos(16.*vUv.y+1.5*uTime+2.2*uLayer),18.);
     float gold=clamp(wrapped*(.33+.64*pulse)+ascent*.70,0.,1.);
     vec3 light=mix(col,vec3(1.72,1.04,.55),gold);
     float sparks=pow(.5+.5*sin(vUv.y*1810.+sin(vUv.y*299.)*4.+uLayer),16.);
     float intensity=.052+thread*.085+core*(.15+sparks*.42+pulse*.49)+travelling*.051;
     gl_FragColor=vec4(light*(1.+crownFlash(uTime)+leading*.42),edge*intensity*flow*fade);
    }`
  });
  world.add(new THREE.Mesh(ribbonGeometry,material));
 }

 const updateBase=createTreeBaseDisk(world,pixelRatio,flow);
 let seed=81731;const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const starMap=starTexture(),stars=[];
 for(let i=0;i<74;i++){
  const h=.08+rng()*.82,a=rng()*Math.PI*2,tier=(h*5.5)%1;
  const r=Math.pow(1-h,.78)*5.6*(.58+.40*Math.pow(1-tier,1.8))*(.92+rng()*.08);
  const mat=new THREE.SpriteMaterial({map:starMap,color:[0xc0dcff,0xffddb9,0xe1d0ff,0xffd6a3,0x9fcbff][i%5],transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending});
  const star=new THREE.Sprite(mat);star.position.set(Math.cos(a)*r,-4.25+h*10,Math.sin(a)*r);
  const size=.42+Math.pow(rng(),3.)*1.00;star.scale.setScalar(size);world.add(star);stars.push({star,phase:rng()*Math.PI*2});
 }
 const apex=new THREE.Sprite(new THREE.SpriteMaterial({map:starMap,color:0xffe2b4,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending}));
 apex.position.set(0,5.57,.10);
 apex.scale.setScalar(1.52);
 world.add(apex);
 const foot=new THREE.Sprite(new THREE.SpriteMaterial({map:starMap,color:0xffd8a0,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending}));
 foot.position.set(0,-4.25,.12);foot.scale.set(1.8,1.8,1);world.add(foot);
 return {update(t){
  const light=treeLight.value;
  const p=flow.uniforms.uEvolution.value;
  wrapLight.value=light*(1-THREE.MathUtils.smoothstep(p,.129,.259));
  updateBase(t,light);
  for(const {star,phase} of stars){
   const height=(star.position.y+4.25)/10;
   const start=8.3+2.15*height;
   const reveal=THREE.MathUtils.smoothstep(t,start,start+1.4);
   const released=THREE.MathUtils.smoothstep(p+.008*star.position.x+.032*height,.126,.244);
   star.material.opacity=light*(1-released)*reveal*(.50+1.30*Math.pow(.5+.5*Math.sin(t*.85+phase),4.));
  }
  apex.material.opacity=wrapLight.value*THREE.MathUtils.smoothstep(t,12.9,14.5)*.97;
  foot.material.opacity=light*THREE.MathUtils.smoothstep(t,7.,10.)*.50;
 }};
}
