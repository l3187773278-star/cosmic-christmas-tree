import * as THREE from 'three';
import { BASE_HEIGHT, INTRO_TIMING, getSceneTime } from './sequence-timing.js?v=11.1';
import { DISK_WINDING, BASE_RADIUS, BASE_ASPECT } from './tree-galaxy-disks.js?v=8.2';

const launch = INTRO_TIMING.blastStart;
const end = 3.24;

const ejectaVertex = /* glsl */`
  attribute vec4 aSpark;
  attribute float aAlong;
  uniform float uElapsed, uSceneTime, uPixelScale, uPixelRatio;
  varying vec3 vLight;
  varying float vAlpha;

  void main() {
    // Each knot supplies nearby stars with a common radius and launch time.
    float radial=position.x, arm=position.y, scatter=position.z;
    float strength=aSpark.z, life=uElapsed-${launch.toFixed(3)}-.04-.13*aSpark.w;
    float tail=(1.-aAlong)*(.022+.058*strength);
    float age=max(0.,life-tail);
    float spread=1.-exp(-age*3.15);
    float land=smoothstep(.95,2.41,age);
    float baseR=.10+.82*radial;
    float radius=mix((.19+radial*17.)*spread,${BASE_RADIUS.toFixed(2)}*baseR,land);
    float width=.4+.6*radial;
    float azimuth=.12+.31*radial+.32*spread-.95*radial*radial*spread+.27*scatter*width;
    float target=${DISK_WINDING.toFixed(2)}*log(.14+baseR)-.59-uSceneTime*.018+.23*scatter;
    float angle=mix(azimuth,target,land)-arm*3.14159;
    vec2 spiral=radius*vec2(cos(angle),sin(angle));
    float slope=.34*cos(angle)+.13*sin(2.*radial+arm*3.14159);
    float ripple=sin(9.*radial+2.*aSpark.y+2.*spread)*.17;
    float height=radius*(slope+(.12*aSpark.x+ripple)*width);
    float diskY=${BASE_ASPECT}*spiral.y;
    vec3 disk=vec3(1.08*spiral.x,${BASE_HEIGHT.toFixed(2)}-diskY*sin(.035)+.13*aSpark.x,
                   diskY*cos(.035));
    vec3 p=mix(vec3(spiral.x,height,spiral.y),disk,land);
    vec4 view=modelViewMatrix*vec4(p,1.);
    gl_Position=projectionMatrix*view;
    gl_PointSize=clamp((.042+.12*strength*strength+.12*pow(strength,9.))*uPixelScale/max(.5,-view.z),1.4*uPixelRatio,17.*uPixelRatio);
    float knot=.5+.5*cos(26.*radial+arm*1.72+2.*aSpark.y);
    float hot=smoothstep(.55,.99,knot)*smoothstep(.30,.85,strength);
    vec3 violet=vec3(.53,.20,1.19), ice=vec3(.23,.60,1.48);
    vec3 bank=mix(violet,ice,smoothstep(-.65,.65,scatter+.31*sin(radial*12.)));
    vLight=mix(bank,vec3(1.73,.76,.29),hot);
    vLight=mix(vLight,vec3(1.67,1.42,1.26),.54*pow(strength,7.)*aAlong);
    float emerge=smoothstep(.015,.15,age);
    float dissolve=1.-smoothstep(2.02+.23*aSpark.w,2.62+.10*strength,age);
    vAlpha=emerge*dissolve*(.32+.73*strength)*mix(.025,1.,aAlong);
  }
`;

function createEjecta(world, elapsedUniform) {
  const stars=[], sparks=[], tips=[], trails=[], trailSparks=[], along=[];
  let seed=89173;
  function random() {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  }
  for(let i=0;i<188;i++){
    const arm=i%2,center=random(),stride=.009+.043*random();
    const delay=random(),phase=random(),offset=random()-.5;
    const count=11+Math.floor(25*random());
    for(let j=0;j<count;j++){
      const radial=THREE.MathUtils.clamp(center+stride*(random()-random()),.006,.99);
      const point=[radial,arm,offset+.41*(random()-random())];
      const spark=[random()-random(),phase+.16*random(),random(),delay];
      stars.push(...point);
      sparks.push(...spark);
      tips.push(1);
      if(j%4===0){
        // Two short segments resolve the bend as the debris falls onto the disk.
        for(const t of [0,.5,.5,1]){
          trails.push(...point);
          trailSparks.push(...spark);
          along.push(t);
        }
      }
    }
  }

  const sceneTime={value:0};
  const pixelScale={value:720};
  const uniforms={uElapsed:elapsedUniform,uSceneTime:sceneTime,uPixelScale:pixelScale,uPixelRatio:{value:1}};
  const ejecta=new THREE.Group();
  ejecta.visible=false;
  world.add(ejecta);
  for(const heads of [true,false]){
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(heads ? stars : trails,3));
    geometry.setAttribute('aSpark',new THREE.Float32BufferAttribute(heads ? sparks : trailSparks,4));
    geometry.setAttribute('aAlong',new THREE.Float32BufferAttribute(heads ? tips : along,1));
    const material=new THREE.ShaderMaterial({
      uniforms,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
      vertexShader:ejectaVertex,
      fragmentShader:heads ? `
        varying vec3 vLight;varying float vAlpha;
        void main(){
          vec2 p=2.*gl_PointCoord-1.;
          float radius=dot(p,p);
          float core=exp(-radius*17.),halo=.18*exp(-radius*4.);
          gl_FragColor=vec4(vLight*1.56,(core+halo)*(1.-smoothstep(.7,1.,radius))*vAlpha);
        }` : `
        varying vec3 vLight;varying float vAlpha;
        void main(){gl_FragColor=vec4(vLight,.45*vAlpha);}`,
    });
    const cloud=heads ? new THREE.Points(geometry,material) : new THREE.LineSegments(geometry,material);
    cloud.frustumCulled=false;
    ejecta.add(cloud);
  }

  const viewport=new THREE.Vector2();
  ejecta.children[0].onBeforeRender=(renderer)=>{
    pixelScale.value=renderer.getDrawingBufferSize(viewport).y;
    uniforms.uPixelRatio.value=renderer.getPixelRatio();
  };
  return (elapsed)=>{
    ejecta.visible=elapsed>launch && elapsed<end;
    sceneTime.value=getSceneTime(elapsed);
  };
}

export function createBigBang(world,elapsedUniform) {
  const updateEjecta=createEjecta(world,elapsedUniform);
  const shells=[];
  const surface=new THREE.SphereGeometry(1,64,32);
  for(let layer=0;layer<2;layer++){
    const material=new THREE.ShaderMaterial({
      uniforms:{uOpacity:{value:0},uLayer:{value:layer},uElapsed:elapsedUniform},
      transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
      vertexShader:`
        varying vec3 vN,vV,vLocal;
        void main(){
          vec4 mv=modelViewMatrix*vec4(position,1.);
          vLocal=normal;vN=normalMatrix*normal;vV=-mv.xyz;
          gl_Position=projectionMatrix*mv;
        }`,
      fragmentShader:`
        uniform float uOpacity,uLayer,uElapsed;
        varying vec3 vN,vV,vLocal;
        void main(){
          vec3 n=normalize(vLocal);
          float rim=pow(1.-abs(dot(normalize(vN),normalize(vV))),4.);
          float folds=sin(n.y*11.+n.z*7.+uElapsed*3.+uLayer*2.)+.48*sin(dot(n,vec3(14.,6.,-17.)));
          float mottle=smoothstep(-.62,.68,folds);
          float seam=exp(-12.*abs(folds-.16));
          vec3 hue=mix(vec3(.53,.22,1.07),vec3(.39,.77,1.51),smoothstep(-.2,.8,n.x+uLayer*.3));
          hue=mix(hue,vec3(1.62,.83,.51),.60*seam);
          gl_FragColor=vec4(hue,rim*(.12+.82*mottle+.58*seam)*uOpacity);
        }`,
    });
    const shell=new THREE.Mesh(surface,material);
    shell.visible=false;
    world.add(shell);
    shells.push(shell);
  }
  return {update(elapsed){
    updateEjecta(elapsed);
    shells.forEach((shell,layer)=>{
      const age=elapsed-launch-layer*.11;
      const radius=.03+32*(1-Math.exp(-Math.max(0,age)*2.3));
      shell.visible=age>0 && radius<23;
      if(!shell.visible)return;
      shell.scale.setScalar(radius);
      const rimFade=1-THREE.MathUtils.smoothstep(radius,16,23);
      shell.material.uniforms.uOpacity.value=rimFade*Math.min(1,age/.045)*Math.exp(-age*2.2)*(.78-layer*.2);
    });
  }};
}
