import * as THREE from 'three';
import { INTRO_TIMING, getIntroState } from './sequence-timing.js?v=1.9';

export function createBigBang(world,elapsedUniform) {
  // Expanding three-dimensional ionisation shells, followed by radial light streaks.
  const shells=[];
  for(let layer=0;layer<2;layer++){
    const material=new THREE.ShaderMaterial({
      uniforms:{uOpacity:{value:0},uLayer:{value:layer}},transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
      vertexShader:`varying vec3 vN;varying vec3 vV;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=normalize(-mv.xyz);gl_Position=projectionMatrix*mv;}`,
      fragmentShader:`uniform float uOpacity;uniform float uLayer;varying vec3 vN;varying vec3 vV;void main(){float rim=pow(1.-abs(dot(normalize(vN),normalize(vV))),4.5);vec3 col=mix(vec3(.60,.48,1.25),vec3(.40,.78,1.3),uLayer);gl_FragColor=vec4(col,rim*uOpacity);}`,
    });
    const shell=new THREE.Mesh(new THREE.SphereGeometry(1,64,32),material);shell.visible=false;world.add(shell);shells.push(shell);
  }
  const count=1200,seeds=new Float32Array(count*2*4),ends=new Float32Array(count*2);
  let seed=89173;const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  for(let i=0;i<count;i++){
    const values=[rng(),rng(),rng(),rng()];
    seeds.set(values,i*8);seeds.set(values,i*8+4);ends[i*2+1]=1;
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(count*2*3),3));
  geometry.setAttribute('aSeed',new THREE.BufferAttribute(seeds,4));geometry.setAttribute('aEnd',new THREE.BufferAttribute(ends,1));
  const material=new THREE.ShaderMaterial({uniforms:{uElapsed:elapsedUniform},transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:`attribute vec4 aSeed;attribute float aEnd;uniform float uElapsed;varying vec3 vColor;varying float vAlpha;
    void main(){float age=max(0.,uElapsed-(.32+aSeed.y*.10)),lat=acos(aSeed.z*2.-1.),a=aSeed.x*6.2831853;
    vec3 direction=vec3(sin(lat)*cos(a),cos(lat),sin(lat)*sin(a));
    float head=(1.-exp(-age*2.3))*(5.+aSeed.w*28.);
    float tail=max(0.,head-(.3+aSeed.w*1.8)*smoothstep(0.,.10,age));
    vec3 p=direction*mix(tail,head,aEnd);gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
    vColor=mix(vec3(.50,.38,1.1),vec3(.90,.92,1.25),aSeed.w);
    vAlpha=smoothstep(0.,.05,age)*exp(-age*1.5)*(1.-smoothstep(1.1,2.1,uElapsed))*mix(.06,.9,aEnd);}`,
    fragmentShader:`varying vec3 vColor;varying float vAlpha;void main(){gl_FragColor=vec4(vColor*1.5,vAlpha);}`,
  });
  const streaks=new THREE.LineSegments(geometry,material);streaks.frustumCulled=false;world.add(streaks);
  return {update(elapsed){
    const state=getIntroState(elapsed);streaks.visible=state.active;
    shells.forEach((shell,layer)=>{
      const age=elapsed-INTRO_TIMING.blastStart-layer*.11;
      const radius=.03+32*(1-Math.exp(-Math.max(0,age)*2.3));
      shell.visible=age>0&&age<1.4&&radius<23;
      shell.scale.setScalar(radius);
      shell.material.uniforms.uOpacity.value=Math.min(1,Math.max(0,age)/.045)*Math.exp(-Math.max(0,age)*2.2)*(.7-layer*.2);
    });
  }};
}
