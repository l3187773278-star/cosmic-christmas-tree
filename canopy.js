import * as THREE from 'three';
import { formationGLSL } from './sequence-timing.js?v=11.1';

const canopySurfaceGLSL = /* glsl */`
  vec3 canopySurface(float a,float v,vec4 shape,float t,out float tip) {
    float hem=1.-v, span=shape.y, seed=shape.w;
    float breeze=t*.24+seed;
    float twist=a+v*.48+.055*sin(breeze+v*3.);
    float folds=cos(5.*twist+seed+.44*sin(3.*a+seed));
    float ruffle=sin(11.*twist+seed+.70*sin(3.*a+breeze));
    tip=pow(.5+.5*folds,3.);
    float radius=span*pow(hem,1.26)*(.94+.112*tip+.017*ruffle);
    float sweep=.08*hem*sin(2.*a+seed+breeze*.3);
    float arch=sin(a+.26*sin(seed)+.065*sin(breeze));
    float y=shape.x+v*shape.z+span*pow(hem,1.86)*.357*arch*arch;
    y+=span*pow(hem,1.7)*(.035*folds+.015*ruffle+.04*cos(a+seed));
    y+=span*hem*.011*sin(16.*twist+1.3*sin(v*4.3+breeze));
    return vec3(radius*cos(a+sweep),y,radius*sin(a+sweep));
  }
  vec3 growingBranch(vec3 p,float growth) {
    p.y=mix(baseHeight,p.y,growth);
    float turn=.85*(1.-growth);
    p.xz=mat2(cos(turn),sin(turn),-sin(turn),cos(turn))*p.xz;
    return p;
  }
`;

// The wave travels in world height, crossing adjacent skirts in sequence.
const canopyWaveGLSL = /* glsl */`
  float canopyWave(float y,float a,float t) {
    float depth=clamp((5.75-y)/10.25,0.,1.);
    float age=fract((t-14.2)/6.8-depth*.76+.053*sin(2.*a+depth*5.)+.5)-.5;
    return exp(-age*age*138.)*smoothstep(12.5,14.6,t);
  }
`;

const tiers = [
  [-3.16, 6.98, 5.09, 0.59],
  [-1.03, 5.49, 4.72, 4.47],
  [ 1.18, 4.10, 3.95, 2.10],
  [ 3.29, 2.46, 2.48, 5.56],
];

// Evaluate a point on the same rippled hem as canopySurface. The attachment
// travels inward over the surface as the outside of the bough is stripped.
export function branchSource(out,upper,world,t,p){
  const [base,span,rise,seed]=tiers[upper?3:0];
  const v=.098+.49*THREE.MathUtils.smoothstep(p,.15,.317);
  const a=world.rotation.y+.16,hem=1-v,breeze=t*.24+seed;
  const {sin,cos}=Math;
  const twist=a+v*.48+.055*sin(breeze+v*3);
  const folds=cos(5*twist+seed+.44*sin(3*a+seed));
  const ruffle=sin(11*twist+seed+.70*sin(3*a+breeze));
  const radius=span*hem**1.26*(.94+.112*(.5+.5*folds)**3+.017*ruffle);
  const sweep=.08*hem*sin(2*a+seed+breeze*.3);
  const arch=sin(a+.26*sin(seed)+.065*sin(breeze));
  const y=base+v*rise+span*hem**1.86*.357*arch*arch
    +span*hem**1.7*(.035*folds+.015*ruffle+.04*cos(a+seed))
    +span*hem*.011*sin(16*twist+1.3*sin(v*4.3+breeze));
  return out.set(radius*cos(a+sweep),y,radius*sin(a+sweep)).applyMatrix4(world.matrixWorld);
}

// The luminous skin and its embedded stars start on exactly the same fold.
// The skin thins out after a short stretch. Individual stars keep travelling.
const peelGLSL = /* glsl */`
  vec3 peel(vec3 vertex,vec4 shape,float grain,float distanceAlong,out float pulled){
    vec3 point=(modelMatrix*vec4(vertex,1.)).xyz;
    pulled=0.;
    if(uEvolution<=0.) return point;
    float side=shape.x>0. ? 1. : -1.;
    vec3 source=onTrack(0.,side);
    float front=clamp(.55-.52*point.x/shape.y,0.,1.);
    float gap=abs(point.y-source.y);
    // Stagger the four skirts by their actual height. A luminous tip is
    // pulled first, then the material on the far side follows it.
    float tier=clamp((3.29-shape.x)/6.45,0.,1.);
    float start=.005+.105*tier+.124*front+.009*min(gap,2.)+.022*grain;
    pulled=smoothstep(start,start+.141,uEvolution);
    vec3 stream=onTrack(pulled*distanceAlong,side);
    float arc=sin(pulled*3.14159265);
    vec3 swing=vec3(.43+.16*grain,.27*side+.19*sin(point.z*1.4),.57);
    return mix(point,stream,pulled)+arc*swing;
  }
`;

// Each skirt has its own attachment, drop and bough tips. The underside of one
// skirt can therefore be seen through the gaps above the skirt below.
export function createCanopy(world, time, treeLight, height, pixelRatio, flow) {
  const geometry = new THREE.PlaneGeometry(1, 1, 256, 70);

  for (const [base, span, rise, phase] of tiers) {
    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...flow.uniforms,
        uTime: time,
        uTreeLight: treeLight,
        uShape: { value: new THREE.Vector4(base, span, rise, phase) },
      },
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        ${formationGLSL}
        ${canopySurfaceGLSL}
        ${flow.glsl}
        ${peelGLSL}
        varying float vPull;
        varying float vGrowth;
        uniform float uTime;
        uniform vec4 uShape;
        varying vec2 vSheet;
        varying vec3 vLocal;
        varying float vFold;
        varying float vNearSide;
        void main() {
          float a=uv.x*6.2831853, v=uv.y, tip;
          vec3 p=canopySurface(a,v,uShape,uTime,tip);
          vLocal=p;
          vGrowth=growFromDisk((p.y-baseHeight)/10.,uTime);
          p=growingBranch(p,vGrowth);
          vSheet=vec2(a,v);
          vFold=tip;
          vec3 normal=normalMatrix*vec3(cos(a),0.,sin(a));
          vNearSide=smoothstep(-.7,.65,normal.z);
          vec3 point=peel(p,uShape,.18*tip,.39+.09*tip,vPull);
          gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
        }`,
      fragmentShader: `
        ${canopyWaveGLSL}
        varying float vPull;
        varying float vGrowth;
        uniform float uTreeLight;
        uniform vec4 uShape;
        uniform float uTime;
        varying vec2 vSheet;
        varying vec3 vLocal;
        varying float vFold;
        varying float vNearSide;
        float hash(vec2 p) {
          vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
          q+=dot(q,q.yzx+33.33);
          return fract((q.x+q.y)*q.z);
        }
        float noise(vec2 p) {
          vec2 i=floor(p), f=fract(p);
          f=f*f*(3.-2.*f);
          return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
                     mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
        }
        float cloud(vec2 p) {
          return .56*noise(p)+.28*noise(2.09*p+7.)+
                 .12*noise(4.23*p+19.)+.04*noise(8.4*p+3.);
        }
        void main() {
          float a=vSheet.x, v=vSheet.y, seed=uShape.w;
          // A cylindrical domain avoids a texture seam in a rotated view.
          vec2 cylinder=vec2(cos(a),sin(a));
          vec2 domain=cylinder*3.4+seed;
          float mass=cloud(domain + v*vec2(1.7,2.3));
          float warp=cloud(domain*2.2+vec2(v*3.,uTime*.028));
          float eddy=cloud(cylinder*12.+vec2(v*8.,warp*4.));
          float grain=noise(vLocal.xy*58.+vLocal.z*8.);
          float wisps=cloud(domain*8.+vec2(v*5.,eddy*1.7)+mass*1.5);
          float edge=v-.092*(warp-.14)-.015*sin(7.*a+seed)-.027*(wisps-.5);
          float rim=exp(-abs(edge)*44.);
          float wake=exp(-abs(edge-.064-.065*(mass-.5))*8.);
          float strands=.5+.5*sin(105.*v+warp*8.+mass*6.+wisps*2.+.4*sin(uTime*.5));
          float filament=pow(strands,4.)*wake;
          float gaps=smoothstep(.19,.57,mass*.64+eddy*.36);
          float breakup=.20+.80*gaps;
          float interior=.072*smoothstep(.25,.7,eddy)*(1.-v);
          float light=(interior+.31*rim+.18*wake+.15*filament)*breakup;
          float flare=pow(smoothstep(.43,.79,eddy),2.)*rim;
          vec3 lavender=vec3(.85,.31,1.68), ice=vec3(.24,.67,1.53);
          vec3 col=mix(lavender,ice,smoothstep(.33,.64,warp));
          col=mix(col,vec3(1.42,1.18,1.34),rim*.44);
          col=mix(col,vec3(1.70,.90,.44),flare*.91);
          float sparks=pow(grain,15.)*(.38*rim+.18*wake)*gaps;
          float shimmer=pow(.5+.5*cos(3.*a+uTime*.78+seed),5.);
          float ridge=filament*(.45+.55*eddy);
          vec3 glow=col*(light+.36*flare)+vec3(1.34,.90,.59)*sparks;
          glow+=mix(vec3(.37,.60,1.24),vec3(1.24,.96,.76),flare)*ridge*(.28+.85*shimmer);
          float wave=canopyWave(vLocal.y,a,uTime);
          float warpLine=sin(3.*a+seed+1.9*v+.65*sin(a-v*2.+seed));
          float crease=exp(-abs(warpLine)*13.)*smoothstep(.02,.15,v)*(1.-smoothstep(.55,.90,v));
          float edgeLight=(.20+.80*gaps)*(.30+.70*vNearSide);
          glow+=ice*crease*(.12+.40*wave)*edgeLight;
          vec3 rimLight=mix(vec3(.64,.80,1.45),vec3(1.90,1.04,.42),wave);
          glow+=rimLight*edgeLight*(rim*(.32+.63*wave)+filament*.26*wave);
          float feather=exp(-abs(edge-.03-.05*sin(5.*a+seed)-.03*wisps)*29.);
          glow+=vec3(.59,.36,1.19)*feather*(.19+.32*eddy)*(.60+.74*wave);
          float wispyEdge=smoothstep(-.052,.01,edge)*smoothstep(0.,.045,v);
          float reveal=smoothstep(.24,.94,vGrowth)*wispyEdge*smoothstep(0.,.29,1.-v);
          float cloudDetail=.21+1.24*smoothstep(.24,.78,wisps+.19*(grain-.5));
          vec3 tint=uShape.x>0. ? vec3(.32,.78,1.8) : vec3(1.8,.91,.3);
          glow+=tint*vPull*(rim+.42*wake)*(.53+wisps);
          reveal*=1.-smoothstep(.2,.79,vPull+.12*(grain-.5)*vPull);
          gl_FragColor=vec4(glow*(.29+.71*vNearSide)*(.75+.40*vFold)*cloudDetail,reveal*uTreeLight);
        }`,
    });
    const sheet = new THREE.Mesh(geometry, material);
    sheet.frustumCulled = false;
    world.add(sheet);
  }
  addBranchStars(world,tiers,time,treeLight,height,pixelRatio,flow);
}

// Store a point's location on the moving bough instead of baking its world position.
function addBranchStars(world,tiers,time,treeLight,height,uPixelRatio,flow) {
  let seed=41279;
  function random() {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  }
  const coordinates=[],seeds=[];
  tiers.forEach(([,span],tier)=>{
    const clusters=Math.round(32*span);
    for(let i=0;i<clusters;i++){
      const a=(i+random())*Math.PI*2/clusters;
      const v=.035+.52*random()**2.1;
      const width=.015+.14*random();
      const hue=random();
      const count=28+Math.floor(94*random());
      for(let j=0;j<count;j++){
        const angle=a+width*(random()-random());
        const offset=(random()-random())*(.05+width*.48);
        const onTip=j===0 && i%8===0;
        coordinates.push(angle,THREE.MathUtils.clamp(v+offset-.27*(angle-a),.003,.70),tier);
        seeds.push(random(),hue,random()-random(),onTip ? 1 : random()**8*.85);
      }
    }
  });
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(coordinates,3));
  geometry.setAttribute('aSeed',new THREE.Float32BufferAttribute(seeds,4));
  const material=new THREE.ShaderMaterial({
    uniforms:{
      ...flow.uniforms,
      uTime:time,uHeight:height,uTreeLight:treeLight,uPixelRatio,
      uTiers:{value:tiers.map(values=>new THREE.Vector4(...values))},
    },
    blending:THREE.AdditiveBlending,transparent:true,depthWrite:false,
    vertexShader:`
      ${formationGLSL}
      ${canopySurfaceGLSL}
      ${canopyWaveGLSL}
      ${flow.glsl}
      ${peelGLSL}
      uniform float uTime,uHeight,uTreeLight,uPixelRatio;
      uniform vec4 uTiers[${tiers.length}];
      attribute vec4 aSeed;
      varying vec3 vLight;
      varying float vFlare;
      void main(){
        float a=position.x,tip;
        vec3 p=canopySurface(a,position.y,uTiers[int(position.z)],uTime,tip);
        float wave=canopyWave(p.y,a,uTime);
        float tierDensity=mix(1.07,.53,position.z/3.);
        float growth=growFromDisk((p.y-baseHeight)/10.,uTime);
        float twinkle=pow(.5+.5*sin(aSeed.x*91.+uTime*(.72+aSeed.x*.93)),4.);
        float scatter=.06+.17*aSeed.x;
        p.y+=scatter*aSeed.z+.034*sin(uTime*.78+aSeed.x*57.);
        p.xz+=vec2(cos(a),sin(a))*scatter*aSeed.z;
        float pull;
        float span=.12+.75*aSeed.x;
        vec3 point=peel(growingBranch(p,growth),uTiers[int(position.z)],aSeed.x,span,pull);
        point.yz+=pull*vec2(.30*aSeed.z+.15*sin(11.*aSeed.x+a),.89*(aSeed.y-.5));
        vec4 mv=viewMatrix*vec4(point,1.);
        gl_Position=projectionMatrix*mv;
        float scale=uHeight*length(modelViewMatrix[0].xyz)/max(1.,-mv.z);
        vFlare=step(.95,aSeed.w);
        float size=mix(.031+.097*aSeed.w,.79+.49*twinkle,vFlare);
        float diameter=scale*size*(.88+.41*wave);
        gl_PointSize=clamp(diameter,1.,82.*uPixelRatio);
        vec3 ice=mix(vec3(.18,.48,1.75),vec3(.84,.27,1.67),aSeed.x);
        float gold=smoothstep(.52,.67,aSeed.y+.28*wave);
        vec3 tint=mix(ice,vec3(1.67,.80,.32),gold);
        tint=mix(tint,position.z>1.5 ? vec3(.37,.78,1.86) : vec3(1.94,.91,.37),pull*.81);
        float reveal=smoothstep(.44,.98,growth)*uTreeLight*(1.+.64*sin(3.14159*pull));
        float depth=.34+.66*smoothstep(-.4,.65,(normalMatrix*vec3(cos(a),0.,sin(a))).z);
        float energy=.13+.30*aSeed.w+.26*twinkle+.18*wave;
        vLight=tint*reveal*depth*min(1.,diameter*diameter)*mix(energy*tierDensity,.90+.79*wave+twinkle,vFlare);
      }`,
    fragmentShader:`
      varying vec3 vLight;
      varying float vFlare;
      void main(){
        vec2 p=gl_PointCoord*2.-1.;
        float r2=dot(p,p);
        if(r2>1.)discard;
        float light=exp(-r2*5.);
        if(vFlare>.5) {
          vec2 axis=abs(p);
          float spikes=exp(-axis.x*56.-axis.y*3.7)+exp(-axis.y*56.-axis.x*3.7);
          float rays=exp(-abs(axis.x-axis.y)*70.-(axis.x+axis.y)*5.);
          light=3.3*exp(-r2*238.)+.23*exp(-r2*22.)+.043*exp(-r2*5.);
          light+=spikes*.89+.62*rays;
        }
        gl_FragColor=vec4(vLight,light*(1.-smoothstep(.67,1.,r2)));
      }`,
  });
  const stars=new THREE.Points(geometry,material);
  stars.frustumCulled=false;
  world.add(stars);
}
