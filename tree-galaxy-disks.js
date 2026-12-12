import * as THREE from 'three';
import { BASE_HEIGHT } from './sequence-timing.js?v=11.1';

export const DISK_WINDING=4.30;
export const BASE_RADIUS=13.65;
export const BASE_ASPECT=.65;

// Spiral dust and emission share coordinates. The narrow dust ridges absorb
// light on one side of each arm, leaving the opposite bank bright and ragged.
const diskFragment = /* glsl */`
  uniform float uReveal;
  uniform float uMiniature;
  uniform float uTime;
  varying vec2 vDisk;

  float hash(vec2 p) {
    vec3 q = fract(p.xyx * vec3(.1031,.1030,.0973));
    q += dot(q, q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }
  float noise(vec2 p) {
    vec2 i=floor(p), f=fract(p);
    vec2 u=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),
               mix(hash(i+vec2(0,1)),hash(i+1.),u.x),u.y);
  }
  float clouds(vec2 p) {
    mat2 turn=mat2(.81,.59,-.59,.81);
    float sum=0.;
    float weight=.54;
    for(int o=0;o<4;o++) {
      sum+=weight*noise(p);
      p=turn*p*2.08+vec2(13.7,6.2);
      weight*=.49;
    }
    return sum;
  }
  float band(float phase,float width) {
    float arc = abs(fract(phase/6.2831853+.5)-.5)*6.2831853;
    return exp(-arc*arc/(width*width));
  }
  float starField(vec2 p,float cells) {
    vec2 uv=p*cells, id=floor(uv);
    float seed=hash(id+6.8);
    vec2 offset=vec2(hash(id+.7),hash(id+19.))* .72+.14;
    float radius=length(fract(uv)-offset);
    float footprint=max(.055,.36*length(fwidth(uv)));
    return exp(-radius*radius/(footprint*footprint))*pow(seed,11.)*
           min(1.,.018/(footprint*footprint));
  }
  void main(){
    vec2 p=vDisk;
    float r=length(p);
    float envelope=1.-smoothstep(.68,1.,r);
    float theta=atan(p.y,p.x);
    float knot=clouds(p*10.);
    float grain=noise(p*164.+knot*4.);
    float wisps=clouds(p*42.+vec2(knot*5.,grain*.7));
    float twist=theta+${DISK_WINDING}*log(.14+r);
    float phase=2.*twist+.30*sin(theta*3.+r*5.)+
                (knot-.50)*.88+(wisps-.50)*.28;
    float broad=band(phase,1.20);
    float lane=band(phase-.32,.27+.20*knot);
    float ridge=band(phase+.38,.24);
    float spur=band(phase+1.49+.52*sin(r*13.),.42)*smoothstep(.14,.43,r);
    float fragmentation=.28+1.55*pow(smoothstep(.16,.78,wisps),1.65);
    float armGas=(broad*.52+ridge*.34+spur*.29)*fragmentation;
    float attenuation=1.-lane*mix(.66,.97,smoothstep(.24,.71,wisps));
    float body=exp(-r*2.7);
    float glow=exp(-r*r*31.);
    float bulge=exp(-r*r*260.);
    float heart=exp(-r*r*1750.);
    vec3 young=mix(vec3(.15,.37,1.02),vec3(.76,.30,1.29),smoothstep(.30,.76,wisps));
    vec3 hot=vec3(1.34,.74,.43);
    float warmFraction=glow*.85+smoothstep(.53,.83,knot)*.52;
    vec3 bank=mix(young,hot,clamp(warmFraction,0.,1.));
    float absorption=attenuation*(.79+.21*grain);
    vec3 light=bank*armGas*absorption*(.88+.66*body);
    light+=vec3(.135,.092,.25)*body*(.36+wisps*.49);
    light+=vec3(.83,.50,.29)*glow*(.33+.47*absorption);
    light+=vec3(1.58,.86,.45)*bulge*.54+vec3(1.86,1.52,1.18)*heart*.91;
    float dots=starField(p,139.)+.65*starField(p+8.2,258.);
    float pulse=pow(.5+.5*cos(r*12.-uTime*.924+sin(theta)*.63),5.);
    float clusters=smoothstep(.37,.70,wisps*.6+grain*.24+knot*.16)*attenuation;
    vec3 colours=mix(vec3(.40,.67,1.84),vec3(1.57,.78,.46),smoothstep(.46,.66,knot));
    light+=colours*dots*(.13+1.27*broad+.30*body)*(.72+1.15*pulse);
    float wispyLane=band(phase-.85+.25*(grain-.5)+.14*sin(theta*13.),.19);
    light+=colours*(.31+.32*pulse)*clusters*(ridge+.59*spur+.42*broad);
    light*=1.-wispyLane*.68*smoothstep(.11,.38,r);
    // Wind the blue-white inner bank around the core. A narrow shadow on
    // its leading edge keeps the gas ridges separated as the disk turns.
    float inner=smoothstep(.032,.119,r)*(1.-smoothstep(.19,.53,r));
    float split=phase+2.26+.32*sin(theta*4.+.31)+.53*(wisps-.5);
    float innerBank=band(split,.33);
    float shadow=band(split-.48,.22);
    light*=1.-.60*shadow*inner;
    light+=mix(vec3(1.65,.87,.48),colours,smoothstep(.077,.22,r))*
           (.28+.78*wisps)*innerBank*inner;
    float crest=band(phase+.75+.34*(wisps-.5),.20);
    light+=vec3(.55,.70,1.20)*(.27+.34*pulse)*crest*fragmentation;
    light+=colours*(.075+.28*clusters)*broad*attenuation;

    // Blend dark lanes into background starlight as well as the disk itself.
    float opacity=envelope*clamp(.18+body*.73+armGas*.50+lane*.24+.21*innerBank*inner,0.,.98);
    light*=mix(1.,1.54,uMiniature);
    gl_FragColor=vec4(light,opacity*uReveal);
  }
`;

function makeStellarClusters(radius, miniature, {uReveal,uTime},uPixelRatio) {
  let seed=miniature ? 374 : 1723;
  const random=()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  };
  const positions=[], colors=[], sizes=[];
  const tint=new THREE.Color();
  const patches=miniature ? 33 : 98;
  for (let patch=0;patch<patches;patch++){
    const center=.08+.84*Math.sqrt(random());
    const offset=(random()-.5)*.44;
    const warm=random()>.56;
    for(let i=0;i<38;i++) {
      const r=center+(random()-random())*.046;
      const a=(patch%2)*Math.PI-DISK_WINDING*Math.log(.14+r)+offset+(random()-random())*.38;
      positions.push(radius*r*Math.cos(a),radius*r*Math.sin(a),
                     radius*(.008+(random()-random())*.015));
      tint.setHex(warm ? 0xffd3a7 : random()<.45 ? 0xc4dcff : 0xe5cdff);
      tint.multiplyScalar(.44+random()*.82);
      colors.push(tint.r,tint.g,tint.b);
      const beacon=!miniature && i===0 && patch%3===0;
      sizes.push((beacon ? 15. : .7)+Math.pow(random(),9)*3.9);
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.setAttribute('size',new THREE.Float32BufferAttribute(sizes,1));
  return new THREE.Points(geometry,new THREE.ShaderMaterial({
    uniforms:{uReveal,uTime,uPixelRatio,uExtent:{value:radius}},
    transparent:true,depthWrite:false,vertexColors:true,blending:THREE.AdditiveBlending,
    vertexShader:`
      attribute float size;uniform float uExtent,uTime,uPixelRatio;varying vec3 vTint;varying float vBeacon;
      void main(){
        vec4 mv=modelViewMatrix*vec4(position,1.);
        float diameter=size*uExtent*3./max(-mv.z,.1);
        vBeacon=step(10.,size);
        float shimmer=pow(.5+.5*cos(uTime*1.21+position.x*4.+position.y),5.);
        gl_PointSize=uPixelRatio*clamp(diameter*(1.+vBeacon*shimmer*.43),1.,mix(5.,66.,vBeacon));
        vTint=color*min(1.,diameter*diameter)*(1.+vBeacon*(.75+1.54*shimmer));
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader:`
      uniform float uReveal;varying vec3 vTint;varying float vBeacon;
      void main(){vec2 p=gl_PointCoord*2.-1.;float r2=dot(p,p);
        float intensity=exp(-3.8*r2)*.71;
        if(vBeacon>.5){
          vec2 axis=abs(p);
          float rays=exp(-axis.x*49.-axis.y*4.4)+exp(-axis.y*49.-axis.x*4.4);
          intensity=1.9*exp(-r2*178.)+.57*rays+.12*exp(-r2*7.);
        }
        gl_FragColor=vec4(vTint,intensity*uReveal);
      }`,
  }));
}

function makeDisk(radius, miniature, pixelRatio) {
  const material=new THREE.ShaderMaterial({
    uniforms:{uReveal:{value:0},uMiniature:{value:Number(miniature)},uTime:{value:0}},
    transparent:true,depthWrite:false,side:THREE.DoubleSide,
    vertexShader:`
      varying vec2 vDisk;
      void main() {
        vDisk=(uv-.5)*2.;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,
    fragmentShader:diskFragment,
  });
  // The parent supplies the inclination, so spinning the disk never changes
  // the view angle. This also keeps the orb galaxy slanted across the glass.
  const parent=new THREE.Group();
  const disk=new THREE.Mesh(new THREE.CircleGeometry(radius,128),material);
  const stars=makeStellarClusters(radius,miniature,material.uniforms,pixelRatio);
  stars.renderOrder=1;
  disk.add(stars);
  parent.add(disk);
  return {parent,disk,material};
}

export const CROWN_DISK_RADIUS=.79;

export function createCrownDisk(pixelRatio) {
  return makeDisk(CROWN_DISK_RADIUS,true,pixelRatio);
}

export function createTreeBaseDisk(world,pixelRatio,flow) {
  const base=makeDisk(BASE_RADIUS,false,pixelRatio);
  base.parent.scale.set(1.08,BASE_ASPECT,1);
  base.parent.position.y=BASE_HEIGHT;
  base.parent.rotation.x=-Math.PI/2+.035;
  world.add(base.parent);
  const target=new THREE.Vector3();
  return (t,light)=>{
    const p=flow.uniforms.uEvolution.value;
    const peel=THREE.MathUtils.smoothstep(p,.137,.347);
    const radius=1-.987*peel;
    base.parent.position.set(0,BASE_HEIGHT,0);
    if(peel>0)base.parent.position.lerp(flow.base(target),peel);
    base.parent.scale.set(1.08*radius,BASE_ASPECT*radius**1.28,radius);
    base.parent.rotation.x=-Math.PI/2+.035+.18*peel;
    base.disk.rotation.z=.59+t*.036+peel*2.74;
    base.material.uniforms.uTime.value=t;
    base.material.uniforms.uReveal.value=THREE.MathUtils.smoothstep(t,4,8)*light;
    base.parent.visible=base.material.uniforms.uReveal.value>0;
  };
}
