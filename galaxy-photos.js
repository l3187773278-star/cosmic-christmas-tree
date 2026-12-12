import * as THREE from 'three';

export const SLOTS_PER_ARM = 10;
const supportedImages = /^(image\/(jpeg|png|webp|avif|gif|bmp|x-ms-bmp))$/;
const photosFolder = new URL('./photos/',import.meta.url);
const aimDeadZone = .015;

function mapAimCoordinate(coordinate,edge) {
  const offset=1-2*coordinate;
  // Give small movements near the camera center less gain while keeping both edges reachable.
  const mapped=offset*(.96+.94*Math.abs(offset));
  return THREE.MathUtils.clamp(mapped,-edge,edge);
}

let databasePromise;
function openPhotoDatabase() {
  databasePromise ??= new Promise((resolve,reject) => {
    const request=indexedDB.open('cosmic-christmas-tree-photos',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('photos');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  }).catch(error=>{
    databasePromise=undefined;
    throw error;
  });
  return databasePromise;
}

async function withPhotos(mode,readOrWrite) {
  const database=await openPhotoDatabase();
  return new Promise((resolve,reject)=>{
    const transaction=database.transaction('photos',mode);
    const request=readOrWrite(transaction.objectStore('photos'));
    transaction.oncomplete=()=>resolve(request.result);
    transaction.onabort=()=>reject(transaction.error ?? request.error);
  });
}

const markerVertex = /* glsl */`
  attribute vec2 aState;
  uniform float uHeight,uPixelRatio;
  varying vec2 vState;
  void main() {
    // The position buffer contains world coordinates from rotating spiral arms.
    gl_Position=projectionMatrix*(viewMatrix*vec4(position,1.));
    vState=aState;
    float focused=step(.5,vState.x),confirmed=step(1.5,vState.x);
    float scale=mix(.52,1.,smoothstep(400.,760.,min(uHeight,uHeight*projectionMatrix[1][1]/projectionMatrix[0][0])/uPixelRatio));
    float diameter=(26.+10.*vState.y)*scale+17.*focused+4.*confirmed;
    gl_PointSize=clamp(diameter*uHeight/850.,(11.+13.*focused)*uPixelRatio,68.*uPixelRatio);
  }
`;

const markerFragment = /* glsl */`
  uniform float uOpacity;
  varying vec2 vState;
  void main() {
    vec2 p=2.*gl_PointCoord-1.;
    vec2 axis=abs(p);
    float distanceSquared=dot(p,p);
    float core=exp(-distanceSquared*126.);
    float halo=.25*exp(-distanceSquared*19.)+.075*exp(-distanceSquared*4.6);
    float cross=exp(-dot(axis,vec2(33.,3.0)))+exp(-dot(axis,vec2(3.6,33.)));
    float diagonal=.16*exp(-abs(axis.x-axis.y)*38.-(axis.x+axis.y)*5.);
    float focused=step(.5,vState.x),confirmed=step(1.5,vState.x);
    // Empty stars keep an icy corona. Stored memories have warm, longer rays.
    vec3 glow=mix(vec3(.12,.47,1.68),vec3(1.95,.78,.18),vState.y);
    float ringDistance=(sqrt(distanceSquared)-.55)*24.;
    float rim=confirmed*exp(-ringDistance*ringDistance);
    vec3 light=vec3(.83,.94,1.38)*core*mix(2.45,3.50,confirmed)
      +glow*(halo*(1.25+.72*focused)+.95*cross+diagonal*(1.+vState.y*3.)+.42*rim);
    float alpha=uOpacity*(1.-smoothstep(.62,1.,sqrt(distanceSquared)));
    gl_FragColor=vec4(light*(1.+.66*focused),alpha);
  }
`;

const aimMarkerVertex = /* glsl */`
  uniform vec2 uAim;
  uniform float uHeight,uPixelRatio;
  void main() {
    gl_Position=vec4(uAim,0.,1.);
    gl_PointSize=clamp(25.*uHeight/850.,17.*uPixelRatio,38.*uPixelRatio);
  }
`;

const aimMarkerFragment = /* glsl */`
  void main() {
    float r=length(gl_PointCoord*2.-1.);
    float ring=1.-smoothstep(.047,.125,abs(r-.59));
    float center=1.-smoothstep(.085,.16,r);
    vec3 light=vec3(.33,.70,1.20)*ring+vec3(.95,1.,1.20)*center;
    gl_FragColor=vec4(light,max(ring,center));
  }
`;

// The card travels in world space. Its reserved border lets the glints
// dissolve into the HDR scene without a visible cut at the edge of a quad.
const projectionFragment = /* glsl */`
  varying vec2 vPane;
  uniform sampler2D uImage;
  uniform float uAspect,uPhotoAspect,uOpacity,uSide,uTime,uSeed;
  float grain(vec2 p){
    vec3 q=fract(p.xyx*vec3(.1031,.11369,.13787));
    q+=dot(q,q.yzx+19.19);
    return fract((q.x+q.y)*q.z);
  }
  float stardust(vec2 p,float cells,float seed){
    vec2 q=p*cells+seed;
    vec2 cell=floor(q);
    float light=grain(cell);
    vec2 delta=fract(q)-(.13+.74*vec2(grain(cell+21.),grain(cell+75.)));
    float size=.038+.063*light;
    float life=.68+.32*cos(light*213.+uTime*1.83);
    return smoothstep(.69,.99,light)*life*exp(-dot(delta,delta)/(size*size));
  }
  void main(){
    // Work in units of frame height so the filaments are equally thin on all sides.
    vec2 p=vPane*vec2(uAspect,1.);
    vec2 corner=abs(p)-.5*vec2(uAspect,1.);
    float sd=length(max(corner,0.))+min(max(corner.x,corner.y),0.);
    float pixel=clamp(fwidth(sd),.001,.014);
    float pane=1.-smoothstep(-pixel,pixel,sd);
    float phase=uTime*.89+uSeed;
    vec3 tint=mix(vec3(1.51,.59,.17),vec3(.13,.51,1.72),step(0.,uSide));
    vec3 pearl=mix(vec3(1.,.94,1.09),tint,.39);
    float shine=.5+.5*cos(p.x*4.7+p.y*3.1-phase);
    float diagonal=p.x-.36*p.y-.93*sin(.61*phase);
    float caustic=exp(-diagonal*diagonal*42.);
    float scan=.5+.5*cos(151.*p.y-3.1*phase);
    float grains=stardust(p+vec2(0.,uTime*.017),11.,uSeed)
                +.55*stardust(p+vec2(0.,uTime*.042),24.,uSeed+13.);
    vec3 glass=vec3(.013,.012,.047)+tint*(.025+.026*shine+.070*caustic+.011*scan);
    glass+=pearl*(.57+caustic)*grains;

    // Contain very wide and very tall originals inside the projection.
    vec2 uv=.5+vPane*max(vec2(1.),vec2(uAspect/uPhotoAspect,uPhotoAspect/uAspect));
    vec4 photo=texture2D(uImage,clamp(uv,0.,1.));
    float mask=step(max(abs(uv.x-.5),abs(uv.y-.5)),.5)*step(.001,uPhotoAspect)*photo.a;
    float coverage=pane*mix(.36,.91,mask);
    vec3 light=mix(glass,photo.rgb*(.91+.09*scan)+tint*caustic*.046,mask)*coverage;

    float edge=abs(sd);
    float line=1.-smoothstep(.0011,.0022+pixel,edge);
    float gleam=.39+.66*shine+.94*caustic;
    light+=gleam*(pearl*line*.79+tint*(.21*exp(-edge*64.)+.052*exp(-edge*13.)));
    // One bright and one quiet diffraction spike on opposite glass corners.
    vec2 d=abs(corner);
    float distance2=dot(d,d);
    float ray=exp(-d.x*308.-d.y*28.)+exp(-d.x*28.-d.y*308.);
    float side=step(0.,p.x*p.y*uSide);
    float strength=mix(.14,mix(.61,1.,step(0.,p.x*uSide)),side)*(.87+.13*sin(phase*2.9));
    light+=strength*(pearl*(3.7*exp(-distance2*8500.)+.86*ray)+tint*.29*exp(-distance2*330.));
    float fade=uOpacity*(1.-smoothstep(.10,.17,sd));
    gl_FragColor=vec4(light,coverage)*fade;
  }
`;

function createProjector(scene,time) {
  const geometry=new THREE.PlaneGeometry(1.38,1.38);
  const cards=Array.from({length:6},()=>{
    const material=new THREE.ShaderMaterial({
      uniforms:{uImage:{value:null},uAspect:{value:1},uPhotoAspect:{value:1},
        uOpacity:{value:0},uSide:{value:1},uTime:time,uSeed:{value:0}},
      transparent:true,depthWrite:false,premultipliedAlpha:true,
      vertexShader:`
        varying vec2 vPane;
        void main(){
          vPane=position.xy;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader:projectionFragment,
    });
    const mesh=new THREE.Mesh(geometry,material);
    mesh.visible=false;
    mesh.renderOrder=70;
    scene.add(mesh);
    return mesh;
  });
  const eye=new THREE.Vector3();
  const visible=[],loaded=[];
  function draw(frames,camera,images){
    visible.length=loaded.length=0;
    for(let i=0;i<cards.length;i++){
      const mesh=cards[i], frame=frames[i], fx=mesh.material.uniforms;
      mesh.visible=false;
      fx.uImage.value=null;
      if(!frame || frame.opacity<=.001 || frame.scale<=0)continue;
      const {id,position,scale,turn=0,roll=0,side=1,opacity}=frame;
      const depth=-eye.copy(position).applyMatrix4(camera.matrixWorldInverse).z;
      if(depth<=camera.near)continue;
      const photo=images?.get(id);
      const aspect=photo ? photo.image.width/photo.image.height : 1.38;
      const paneAspect=THREE.MathUtils.clamp(aspect,.62,1.82);
      const height=2*depth*scale/camera.projectionMatrix.elements[5];
      mesh.position.copy(position);
      mesh.quaternion.copy(camera.quaternion);
      mesh.rotateZ(roll);
      mesh.rotateY(turn);
      mesh.scale.set(height*paneAspect,height,1);
      fx.uImage.value=photo??null;
      fx.uAspect.value=paneAspect;
      fx.uPhotoAspect.value=photo ? aspect : -1;
      fx.uSide.value=side;
      fx.uSeed.value=id*7.731;
      fx.uOpacity.value=THREE.MathUtils.clamp(opacity,0,1);
      mesh.visible=true;
      visible.push(id);
      if(photo)loaded.push(id);
    }
  }
  return {draw,visible,loaded};
}

export function createGalaxyPhotos(scene,slots,{uHeight,uPixelRatio,uTime={value:0}}) {
  const parents=new Set(slots.map(slot=>slot.parent));
  const points=slots.map(slot=>({slot,world:new THREE.Vector3(),screen:new THREE.Vector3()}));
  const byId=new Map(points.map(point=>[point.slot.id,point]));
  const geometry=new THREE.BufferGeometry();
  const positions=new THREE.BufferAttribute(new Float32Array(slots.length*3),3).setUsage(THREE.DynamicDrawUsage);
  const markerStates=new THREE.BufferAttribute(new Float32Array(slots.length*2),2).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position',positions);
  geometry.setAttribute('aState',markerStates);
  const markerMaterial=new THREE.ShaderMaterial({
    uniforms:{uHeight,uPixelRatio,uOpacity:{value:0}},
    vertexShader:markerVertex,fragmentShader:markerFragment,
    transparent:true,depthWrite:false,depthTest:false,blending:THREE.AdditiveBlending,
  });
  const markerCloud=new THREE.Points(geometry,markerMaterial);
  markerCloud.frustumCulled=false;
  markerCloud.renderOrder=80;
  scene.add(markerCloud);

  // Draw after the HDR postprocessing pass, preserving the image's own colours.
  const overlay=new THREE.Scene();
  const overlayCamera=new THREE.OrthographicCamera(-1,1,1,-1,0,2);
  const photoSprite=new THREE.Sprite(new THREE.SpriteMaterial({
    depthTest:false,depthWrite:false,toneMapped:false,transparent:true,opacity:0,
  }));
  photoSprite.position.z=-1;
  // Scatter the light from the selected star just outside the photograph.
  // The original image is drawn last and never goes through bloom or ACES.
  const aura=new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.ShaderMaterial({
    uniforms:{uCenter:{value:new THREE.Vector2()},uHalfSize:{value:new THREE.Vector2()},
      uAspect:{value:1},uProgress:{value:0},uTime:{value:0}},
    transparent:true,depthTest:false,depthWrite:false,toneMapped:false,
    vertexShader:`
      varying vec2 vScreen;
      void main(){vScreen=position.xy;gl_Position=vec4(position.xy,0.,1.);}
    `,
    fragmentShader:`
      varying vec2 vScreen;
      uniform vec2 uCenter,uHalfSize;
      uniform float uProgress,uTime,uAspect;
      void main(){
        vec2 p=vScreen-uCenter;
        vec2 edge=(abs(p)-uHalfSize)*vec2(uAspect,1.);
        float d=length(max(vec2(0.),edge));
        float arc=atan(p.y,p.x);
        float flash=pow(.5+.5*cos(2.*arc-uTime*1.43),8.);
        vec3 tint=mix(vec3(.18,.45,1.),vec3(1.,.49,.19),.5+.5*sin(arc+uTime*.37));
        float light=(.24*exp(-d*16.)+.51*exp(-d*118.))*(.35+.65*flash);
        gl_FragColor=vec4(vec3(.006,.007,.028)+tint*light,.67*uProgress);
      }`,
  }));
  aura.frustumCulled=false;
  aura.renderOrder=-1;
  overlay.add(aura,photoSprite);
  const loader=new THREE.TextureLoader();
  const packaged=new Map();
  const stored=new Set();
  const cursor=new THREE.Vector2();
  const aimGeometry=new THREE.BufferGeometry();
  aimGeometry.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0],3));
  // Use the same filtered screen coordinates for the visible reticle and hit testing.
  const aimMarker=new THREE.Points(aimGeometry,new THREE.ShaderMaterial({
    uniforms:{uAim:{value:cursor},uHeight,uPixelRatio},
    vertexShader:aimMarkerVertex,fragmentShader:aimMarkerFragment,
    transparent:true,depthWrite:false,depthTest:false,blending:THREE.AdditiveBlending,
  }));
  aimMarker.frustumCulled=false;
  aimMarker.renderOrder=90;
  aimMarker.visible=false;
  scene.add(aimMarker);
  const holdOrigin=new THREE.Vector2();
  let camera;
  let canAim=false;
  let aimActive=false;
  let lastAimTime=0;
  let hovered=null;
  let readyTarget=null;
  let selected=null;
  let shown=null;
  let pending=null;
  let viewRequest=0;
  let openedAt=0;
  let closingAt=null;
  const photoOrigin=new THREE.Vector2();

  function refreshMarkers() {
    slots.forEach(({id},i)=>{
      markerStates.setXY(i,id===selected ? 2 : id===hovered ? 1 : 0,Number(stored.has(id)||packaged.has(id)));
    });
    markerStates.needsUpdate=true;
  }

  function projectStars() {
    // Cache one snapshot per rendered frame. Hand samples between frames hit
    // exactly the last visible stars, even while the arms are turning.
    camera.updateWorldMatrix(true,false);
    for (const parent of parents) parent.updateWorldMatrix(true,false);
    points.forEach(({slot,world,screen},i)=>{
      world.copy(slot.position).applyMatrix4(slot.parent.matrixWorld);
      positions.setXYZ(i,world.x,world.y,world.z);
      screen.copy(world).project(camera);
    });
    positions.needsUpdate=true;
  }

  const manifestReady=fetch(new URL('./photos.json',import.meta.url)).then(response=>response.json()).then(entries=>{
    if (!Array.isArray(entries)) return false;
    entries.slice(0,slots.length).forEach((path,index)=>{
      if (typeof path!=='string' || !path.startsWith('./photos/')) return;
      const url=new URL(path,import.meta.url);
      if (url.origin===photosFolder.origin && url.pathname.startsWith(photosFolder.pathname)) {
        packaged.set(index+1,url.href);
      }
    });
    refreshMarkers();
    return true;
  }).catch(()=>false);
  const storedReady=withPhotos('readonly',store=>store.getAllKeys()).then(keys=>{
    keys.forEach(id=>stored.add(id));
    refreshMarkers();
  }).catch(()=>{});

  function clearAim() {
    aimActive=false;
    aimMarker.visible=false;
    readyTarget=null;
    if (hovered===null) return;
    hovered=null;
    refreshMarkers();
  }

  function releaseTexture() {
    closingAt=null;
    photoSprite.material.opacity=0;
    if (photoSprite.material.map) {
      photoSprite.material.map.dispose();
      photoSprite.material.map=null;
      photoSprite.material.needsUpdate=true;
    }
  }

  function closePhoto(immediate=false) {
    viewRequest++;
    pending=null;
    if (shown!==null) {
      photoOrigin.copy(byId.get(shown).screen);
      closingAt=performance.now();
    }
    shown=null;
    if (immediate) releaseTexture();
  }

  function updatePhoto() {
    const texture=photoSprite.material.map;
    if (!texture) return;
    const now=performance.now();
    const opening=THREE.MathUtils.smoothstep((closingAt??now)-openedAt,0,460);
    const closing=closingAt===null ? 0 : THREE.MathUtils.smoothstep(now-closingAt,0,260);
    if (closing===1) {
      releaseTexture();
      return;
    }
    const progress=opening*(1-closing);
    const aspect=texture.image.width/texture.image.height;
    const width=Math.min(.84,.81*aspect/camera.aspect)*2*(.13+.87*progress);
    photoSprite.scale.set(width,width*camera.aspect/aspect,1);
    photoSprite.position.set(photoOrigin.x*(1-progress),photoOrigin.y*(1-progress),-1);
    photoSprite.material.opacity=progress;
    const fx=aura.material.uniforms;
    fx.uCenter.value.copy(photoSprite.position);
    fx.uHalfSize.value.copy(photoSprite.scale).multiplyScalar(.5);
    fx.uAspect.value=camera.aspect;
    fx.uProgress.value=progress;
    fx.uTime.value=now*.001;
  }

  async function loadTexture(source) {
    const url=typeof source==='string' ? source : URL.createObjectURL(source);
    try {
      const texture=await loader.loadAsync(url);
      texture.colorSpace=THREE.SRGBColorSpace;
      return texture;
    } finally {
      if (typeof source!=='string') URL.revokeObjectURL(url);
    }
  }

  const projector=createProjector(scene,uTime);
  let thumbnails=null;
  function previewIds(){
    return [...new Set([...stored,...packaged.keys()])].filter(id=>byId.has(id));
  }
  async function warmPreviews(batch){
    await Promise.all([manifestReady,storedReady]);
    // Decode sequentially to bound peak memory, releasing each original as
    // soon as a small sRGB canvas is available. Never upload the full photo.
    for(const id of previewIds().slice(0,6)){
      if(batch!==thumbnails)return;
      const blob=stored.has(id) ? await withPhotos('readonly',store=>store.get(id)).catch(()=>null) : null;
      const source=blob??packaged.get(id);
      if(!source || batch!==thumbnails)continue;
      let original;
      try{
        original=await loadTexture(source);
        if(batch!==thumbnails)return;
        const {width,height}=original.image;
        const scale=Math.min(1,448/Math.max(width,height));
        const canvas=document.createElement('canvas');
        canvas.width=Math.max(1,Math.round(width*scale));
        canvas.height=Math.max(1,Math.round(height*scale));
        canvas.getContext('2d').drawImage(original.image,0,0,canvas.width,canvas.height);
        const star=new THREE.CanvasTexture(canvas);
        star.colorSpace=THREE.SRGBColorSpace;
        batch.set(id,star);
      }catch{
        // Missing or undecodable photographs retain their transparent glass.
      }finally{
        original?.dispose();
      }
    }
  }

  return {
    previewIds,
    projectFrames(frames,viewCamera){
      projector.draw(frames,viewCamera,thumbnails);
    },
    get aiming() { return aimActive; },
    aim(tip,now=performance.now()) {
      if (!canAim || shown!==null || pending!==null || !tip) {
        clearAim();
        return null;
      }
      const horizontalEdge=1-.028/camera.aspect;
      const x=mapAimCoordinate(tip.x,horizontalEdge);
      const y=mapAimCoordinate(tip.y,.972);
      if (aimActive) {
        const gap=Math.hypot((x-cursor.x)*camera.aspect,y-cursor.y);
        if (gap>aimDeadZone) {
          const elapsed=THREE.MathUtils.clamp((now-lastAimTime)/1000,.012,.12);
          const travel=THREE.MathUtils.smoothstep(gap,.12,.58);
          const response=THREE.MathUtils.lerp(.16,.078,travel);
          const blend=(1-Math.exp(-elapsed/response))*(1-aimDeadZone/gap);
          cursor.x=THREE.MathUtils.lerp(cursor.x,x,blend);
          cursor.y=THREE.MathUtils.lerp(cursor.y,y,blend);
        }
      } else {
        cursor.set(x,y);
        aimActive=true;
      }
      lastAimTime=now;
      aimMarker.visible=true;
      let closest=null;
      let best=Infinity;
      let second=Infinity;
      let previousDistance=Infinity;
      for (const {slot:{id},screen:projected} of points) {
        if (projected.z < -1 || projected.z > 1 || Math.abs(projected.x)>1 || Math.abs(projected.y)>1) continue;
        const distance=Math.hypot((projected.x-cursor.x)*camera.aspect,projected.y-cursor.y);
        if (id===hovered) previousDistance=distance;
        if (distance<best) {
          second=best;
          best=distance;
          closest=id;
        } else if (distance<second) {
          second=distance;
        }
      }
      const separates=second-best>.026 || (best<.026 && second>best*1.65+.004);
      const next=best<.116 && separates ? closest : previousDistance<.126 ? hovered : null;
      const changed=next!==hovered;
      if (changed) {
        hovered=next;
        refreshMarkers();
      }
      // A sticky highlight can survive a small wobble, but only an unambiguous,
      // stationary fingertip may advance the confirmation hold.
      const drift=Math.hypot((x-holdOrigin.x)*camera.aspect,y-holdOrigin.y);
      const settling=Math.hypot((x-cursor.x)*camera.aspect,y-cursor.y);
      if (changed || !separates || hovered!==closest || best>.076 || drift>.047 || settling>.052) {
        holdOrigin.set(x,y);
        readyTarget=null;
      } else {
        readyTarget=hovered;
      }
      return readyTarget;
    },
    clearAim,
    select(id) {
      if (!canAim || shown!==null || pending!==null || id===null || id!==readyTarget) return false;
      if (id===selected) return true;
      selected=id;
      refreshMarkers();
      return true;
    },
    async view() {
      if (shown!==null || pending!==null) {
        closePhoto();
        return false;
      }
      if (!canAim || selected===null) return false;
      const slot=selected;
      const request=++viewRequest;
      pending=slot;
      clearAim();
      try {
        await manifestReady;
        const blob=await withPhotos('readonly',store=>store.get(slot)).catch(()=>null);
        const source=blob??packaged.get(slot);
        if (request!==viewRequest || !source) return false;
        const texture=await loadTexture(source);
        if (request!==viewRequest) {
          texture.dispose();
          return false;
        }
        releaseTexture();
        photoSprite.material.map=texture;
        photoSprite.material.needsUpdate=true;
        photoOrigin.copy(byId.get(slot).screen);
        openedAt=performance.now();
        shown=slot;
        return true;
      } finally {
        if (request===viewRequest) pending=null;
      }
    },
    async attach(file) {
      if (!canAim || selected===null || !supportedImages.test(file?.type??'')) return false;
      const slot=selected;
      const texture=await loadTexture(file);
      texture.dispose();
      await withPhotos('readwrite',store=>store.put(file,slot));
      stored.add(slot);
      refreshMarkers();
      return true;
    },
    async attachMany(files) {
      if (!canAim || selected===null) return [];
      const start=selected;
      // FileList from a drop may become inaccessible after this event handler.
      const incoming=Array.from(files).filter(file=>supportedImages.test(file.type));
      if (!incoming.length || !await manifestReady) return [];
      const valid=[];
      for (const file of incoming) {
        if (valid.length===slots.length) break;
        try {
          const texture=await loadTexture(file);
          texture.dispose();
          valid.push(file);
        } catch {
          // A corrupt image takes no space and does not shift later files into occupied stars.
        }
      }
      if (!valid.length) return [];
      const written=[];
      // Re-read keys inside the write transaction so another tab or a previous
      // drop cannot be overwritten. add() also refuses to replace a record.
      await withPhotos('readwrite',store=>{
        const keys=store.getAllKeys();
        keys.onsuccess=()=>{
          const occupied=new Set([...keys.result,...packaged.keys()]);
          for (let i=0; i<slots.length && written.length<valid.length; i++) {
            const id=1+(start-1+i)%slots.length;
            if (occupied.has(id)) continue;
            store.add(valid[written.length],id);
            written.push(id);
          }
        };
        return keys;
      });
      written.forEach(id=>stored.add(id));
      refreshMarkers();
      return written;
    },
    close() {
      const wasOpen=shown!==null || pending!==null;
      closePhoto();
      return wasOpen;
    },
    reset() {
      closePhoto(true);
      clearAim();
      selected=null;
      refreshMarkers();
    },
    update(amount,viewCamera) {
      camera=viewCamera;
      if(amount>0 && amount<1){
        if(!thumbnails){
          thumbnails=new Map();
          warmPreviews(thumbnails);
        }
      }else if(thumbnails){
        thumbnails.forEach(texture=>texture.dispose());
        thumbnails=null;
        projector.draw([],viewCamera,null);
      }
      markerMaterial.uniforms.uOpacity.value=.86*THREE.MathUtils.smoothstep(amount,.73,.94);
      markerCloud.visible=amount>.73;
      projectStars();
      canAim=amount>.995;
      if (!canAim) clearAim();
      updatePhoto();
    },
    renderOverlay(renderer) {
      if (!canAim || !photoSprite.material.opacity) return;
      const autoClear=renderer.autoClear;
      try {
        renderer.autoClear=false;
        renderer.render(overlay,overlayCamera);
      } finally {
        renderer.autoClear=autoClear;
      }
    },
    inspect() {
      return {
        selected,hovered,readyTarget,aiming:aimActive,pointer:aimMarker.visible?cursor.toArray():null,
        shown,stored:[...stored],opacity:photoSprite.material.opacity,
        previews:[...projector.visible],loadedPreviews:[...projector.loaded],
        slots:points.map(({slot:{id},world,screen:{x,y,z}})=>({
          id,x,y,z,world:world.toArray(),filled:stored.has(id)||packaged.has(id),
        })),
      };
    },
  };
}
