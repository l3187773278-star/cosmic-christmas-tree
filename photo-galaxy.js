import * as THREE from 'three';
import { baseGalaxyMaterial } from './illustration-details.js?v=3.4-nebula1';

export function createPhotoGalaxy(scene) {
  const group = new THREE.Group();
  group.position.y = 6.65;
  group.visible = false;
  scene.add(group);
  const disk = new THREE.Mesh(new THREE.CircleGeometry(4.65,160),baseGalaxyMaterial({value:0},true));
  group.add(disk);
  const photoCount = 28;
  const shell = new THREE.Mesh(new THREE.SphereGeometry(1,64,40),new THREE.ShaderMaterial({
    uniforms:{uOpacity:{value:0}},transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:`varying vec3 n;varying vec3 v;void main(){vec4 p=modelViewMatrix*vec4(position,1.);n=normalize(normalMatrix*normal);v=normalize(-p.xyz);gl_Position=projectionMatrix*p;}`,
    fragmentShader:`uniform float uOpacity;varying vec3 n;varying vec3 v;void main(){float rim=pow(1.-abs(dot(normalize(n),normalize(v))),4.);gl_FragColor=vec4(.68,.49,1.,rim*uOpacity);}`,
  }));
  shell.position.y=6.65;
  scene.add(shell);
  const points = [];
  const colors = [];
  const color = new THREE.Color();
  let seed = 5628;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let arm = 0; arm < 4; arm++) {
    const phase = arm * Math.PI / 2;
    for (let i = 0; i < 10500; i++) {
      const radius = (arm%2===0?1.0:1.8) + random() * (arm%2===0?3.61:2.5);
      const drift = random();
      const angle = -phase - 1.65 * Math.log((Math.max(radius / 4.65, .225) + .08) / .305) + (random() - .5) * (.27 + drift ** 4 * 1.3);
      points.push(radius * Math.cos(angle), radius * Math.sin(angle), (random() - .5) * (.25 + drift ** 4 * .85));
      color.setHSL(.73 + random() * .075, .83, .23 + random() ** 4 * .67);
      const intensity=arm%2===0?1:.35;
      colors.push(color.r*intensity, color.g*intensity, color.b*intensity);
    }

  }
  const planetCount=128;
  const planetSeeds=new Float32Array(planetCount);
  const planetGeometry=new THREE.SphereGeometry(1,24,16);
  planetGeometry.setAttribute('aPlanet',new THREE.InstancedBufferAttribute(planetSeeds,1));
  const planets=new THREE.InstancedMesh(planetGeometry,new THREE.ShaderMaterial({
    vertexShader:`
      attribute float aPlanet; varying float vPlanet; varying vec3 vSurface;
      void main(){
        vSurface=normal;vPlanet=aPlanet;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying float vPlanet; varying vec3 vSurface;
      void main(){
        vec3 n=normalize(vSurface);
        float band=.5+.5*sin(n.y*31.+sin(n.x*8.+vPlanet*9.)*.9+n.z*3.);
        float terrain=.5+.5*sin(n.x*19.+sin(n.y*24.)*2.)*cos(n.z*31.);
        vec3 cold=mix(vec3(.14,.31,.66),vec3(.47,.23,.72),fract(vPlanet*3.9));
        vec3 warm=mix(vec3(.48,.22,.14),vec3(.88,.63,.38),fract(vPlanet*5.3));
        vec3 surface=mix(cold,warm,step(.55,vPlanet));
        float detail=mix(terrain,band,step(.38,vPlanet));
        float light=.11+.89*max(0.,dot(n,normalize(vec3(-.64,-.25,.72))));
        gl_FragColor=vec4(surface*(.45+detail*.65)*light,1.);
      }`,
  }),planetCount);
  planets.frustumCulled=false;
  const planetTransform=new THREE.Object3D();
  const planetOrbits=Array.from({length:planetCount},(_,index)=>{
    const arm=index%4,slot=Math.floor(index/4);
    const radius=.13+4.38*(slot/31)**1.45;
    const angle=-arm*Math.PI/2-1.65 * Math.log((Math.max(radius / 4.65, .225) + .08) / .305)+(random()-.5)*.22;
    planetSeeds[index]=random();
    return {radius,angle,size:.008+random()**2*.025,height:.22+random()*.18};
  });
  group.add(planets);
  let planetScale=-1, previousProminence=-1;

  const glow = document.createElement('canvas');
  glow.width = glow.height = 64;
  const ctx = glow.getContext('2d');
  const gradient = ctx.createRadialGradient(32,32,0,32,32,32);
  gradient.addColorStop(0,'white');
  gradient.addColorStop(.24,'rgba(255,255,255,.65)');
  gradient.addColorStop(1,'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0,0,64,64);
  const map = new THREE.CanvasTexture(glow);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  group.add(new THREE.Points(geometry,new THREE.PointsMaterial({
    map,vertexColors:true,size:.080,transparent:true,opacity:.75,depthWrite:false,blending:THREE.AdditiveBlending,
  })));
  const core = new THREE.Sprite(new THREE.SpriteMaterial({map,color:0xb375ff,blending:THREE.AdditiveBlending,depthWrite:false}));
  core.scale.setScalar(1.22);
  group.add(core);

  const image = new THREE.Sprite(new THREE.SpriteMaterial({depthTest:false,depthWrite:false}));
  image.renderOrder = 100;
  image.visible = false;
  scene.add(image);
  const loader = new THREE.TextureLoader();
  let textures = [];
  let selected = 0;
  let open = false;
  let turn = 0;
  let swipe = 0;
  const projected = new THREE.Vector3();
  fetch(new URL('./photos.json',import.meta.url)).then(response => response.json()).then(entries => {
    textures = entries.slice(0,photoCount).map(path => {
      if (typeof path !== 'string' || !path.startsWith('./photos/')) return null;
      const url = new URL(path,import.meta.url);
      if (!url.pathname.startsWith(new URL('./photos/',import.meta.url).pathname)) return null;
      return loader.load(url.href,texture => {texture.colorSpace = THREE.SRGBColorSpace;},undefined,() => {});
    });
  }).catch(() => {});
  return {
    move(dx){ if(open)return; turn += dx * .75; swipe += dx; if(Math.abs(swipe)>.24){selected=(selected+(swipe>0?1:-1)+photoCount)%photoCount;swipe=0;} },
    select(){ if(open){open=false;return;} const texture=textures[selected]; if(texture?.image){image.material.map=texture; image.material.needsUpdate=true;open=true;} },
    back(){ if(!open)return false;open=false;return true; },
    reset(){open=false;selected=0;swipe=0;},
    update(amount,camera,time,zoom){
      group.visible=amount>.02;
      // Grow from the existing orb size to twenty times the previous disk diameter.
      const previousRadiusScale = 5.45;
      const size = THREE.MathUtils.lerp(.16,previousRadiusScale,amount);
      const diskScale=size*THREE.MathUtils.lerp(1,20,amount**2);
      const depthScale=Math.min(diskScale,15);
      group.scale.set(diskScale,diskScale,depthScale);
      planets.visible=amount>.65;
      const prominence=.015+.44*THREE.MathUtils.smoothstep(-zoom,11,24);
      if(planets.visible&&(diskScale!==planetScale||prominence!==previousProminence)){
        planetScale=diskScale;
        previousProminence=prominence;
        const emergence=THREE.MathUtils.smoothstep(amount,.65,.98)*prominence;
        planetOrbits.forEach(({radius,angle,size,height},index)=>{
          planetTransform.position.set(radius*Math.cos(angle),radius*Math.sin(angle),height);
          planetTransform.scale.set(size*emergence,size*emergence,size*emergence*diskScale/depthScale);
          planetTransform.updateMatrix();
          planets.setMatrixAt(index,planetTransform.matrix);
        });
        planets.instanceMatrix.needsUpdate=true;
      }
      core.scale.setScalar(1.22/(1+amount*4));
      group.rotation.x=-Math.PI/2+.13;
      group.rotation.z=turn+time*.025;
      group.updateMatrixWorld(true);
      const cameraDistance=camera.position.distanceTo(shell.position);
      const radius=THREE.MathUtils.lerp(.84,cameraDistance*1.35,amount);
      shell.scale.setScalar(radius);
      shell.visible=amount>.01&&amount<.93;
      shell.material.uniforms.uOpacity.value=.46*THREE.MathUtils.smoothstep(amount,.01,.12)*(1-THREE.MathUtils.smoothstep(radius/cameraDistance,.89,1.02));
      image.visible=open&&amount>.95;
      if(image.visible){
        camera.getWorldDirection(projected);
        image.position.copy(camera.position).addScaledVector(projected,4);
        const photo=image.material.map.image;
        const aspect=photo.width/photo.height;
        const width=Math.min(2.65,2.65*camera.aspect,2.1*aspect);
        image.scale.set(width,width/aspect,1);
      }
    },
  };
}
