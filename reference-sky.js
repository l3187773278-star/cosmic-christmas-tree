import * as THREE from 'three';

// A repeating noise field supplies the turbulence. All visible clouds, stars,
// dust lanes and distant galaxies are evaluated from the camera ray.
function makeNoise() {
  const size = 256;
  const bytes = new Uint8Array(size * size);
  let state = 284756182;
  for (let i = 0; i < bytes.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    bytes[i] = state >>> 24;
  }
  const texture = new THREE.DataTexture(bytes, size, size, THREE.RedFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const skyFragment = /* glsl */ `
uniform sampler2D uNoise;
uniform sampler2D uBackgroundPlate;
uniform float uPlateReady;
uniform float uAspect;
uniform float uSkyTravel;
uniform float uTime, uElapsed, uGalaxy;
varying vec3 vViewDirection;

float noise(vec2 p) {
  vec2 f = fract(p);
  f = f*f*(3.-2.*f);
  return textureLod(uNoise, (floor(p)+f+.5)/256.,0.).r;
}
float fractal(vec2 p) {
  mat2 turn = mat2(1.66,1.21,-1.21,1.66);
  float a=.51, value=0.;
  for (int i=0;i<6;i++) {
    value += a*noise(p);
    p = turn*p+vec2(31.1,19.4);
    a *= .497;
  }
  return value;
}
float hashCell(vec2 p) {
  vec3 v=fract(vec3(p.xyx)*vec3(.1031,.11369,.13787));
  v+=dot(v,v.yxz+19.19);
  return fract((v.x+v.y)*v.z);
}

// Subpixel Gaussian profiles avoid square stars on both large and small displays.
vec3 starField(vec2 p, float scale, float threshold, float salt) {
  vec2 q=p*scale+salt, id=floor(q);
  float brightness=hashCell(id);
  vec2 center=vec2(hashCell(id+3.7),hashCell(id+17.1))*.68+.16;
  vec2 offset=fract(q)-center;
  float px=max(max(fwidth(q.x),fwidth(q.y)),.001);
  float sigma=.052+.056*brightness;
  float width=sigma*sigma+.17*px*px;
  float spot=sigma*sigma/width*exp(-dot(offset,offset)/width);
  vec3 colour=mix(vec3(.48,.63,1.),vec3(1.,.72,.49),hashCell(id+8.1));
  return colour*spot*smoothstep(threshold,.999,brightness);
}
vec3 giantStar(vec2 p, vec2 center, vec3 colour, float strength) {
  vec2 q=p-center;
  float r=length(q);
  float core=exp(-r*r/.000010);
  float streak=exp(-abs(q.x)*1050.-abs(q.y)*70.)+exp(-abs(q.y)*1050.-abs(q.x)*70.);
  return colour*strength*(core+streak*.31+exp(-r*140.)*.25);
}
vec3 nebulaColumn(vec2 p, vec2 start, vec2 tip, float radius, vec3 colour, float seed) {
  vec2 axis=tip-start;
  float along=dot(p-start,axis)/dot(axis,axis);
  float s=clamp(along,0.,1.);
  vec2 fromAxis=p-start-s*axis;
  if(length(fromAxis)>radius+.38)return vec3(0.);
  vec2 n=vec2(-axis.y,axis.x)/length(axis);
  float bend=sin(s*9.+seed)*.028*sin(s*3.14159);
  vec2 q=p+vec2(seed,seed*.3);
  float grit=fractal(q*30.);
  float distortion=(fractal(q*5.+grit*.42)-.5)*.20+(grit-.5)*.044;
  float width=mix(radius,.018,s)*(1.+.16*sin(s*19.+seed));
  float boundary=length(fromAxis-bend*n)-width+distortion;
  float fog=exp(-abs(boundary)*18.);
  float rim=exp(-abs(boundary)*125.);
  float veins=fractal(vec2(dot(q,n)*41.,dot(q,normalize(axis))*11.)+grit*1.3);
  float lit=smoothstep(.25,.72,veins)*(.46+.54*s);
  vec3 glow=colour*(fog*.28+rim*.91)*lit;
  glow+=mix(colour,vec3(.96,.64,.66),.41)*rim*pow(lit,2.)*1.28;
  return glow;
}
vec3 companion(vec2 p, vec2 center) {
  vec2 q=p-center;
  q=mat2(.897,-.442,.442,.897)*q;
  q.y*=2.35;
  float r=length(q),a=atan(q.y,q.x);
  float curl=pow(.5+.5*cos(2.*a-3.5*log(.01+r)),5.);
  return vec3(.48,.39,.58)*exp(-r*46.)*(.12+curl*.91)
       +vec3(1.35,.91,.52)*exp(-r*r/.00007);
}
// Cover the viewport at every aspect ratio with room for a small camera drift.
// The galaxy fly-through can change pitch freely without exposing a plate edge.
vec3 backgroundPlate(vec3 ray, out float rim) {
  const float imageAspect=1672./941.;
  vec2 projected=ray.xy/max(.4,-ray.z);
  vec2 frame=projected/(.7279405*vec2(uAspect,1.));
  vec2 crop=min(vec2(1.),vec2(uAspect/imageAspect,imageAspect/uAspect));
  float scale=.94-.236*uSkyTravel;
  vec2 uv=.5+frame*crop*scale;
  vec2 edge=abs(uv-.5);
  rim=max(smoothstep(.449,.499,max(edge.x,edge.y)),smoothstep(-.67,-.44,ray.z));
  vec3 linear=texture2D(uBackgroundPlate,uv).rgb;
  // Undo the neutral ACES transfer used by OutputPass for the background.
  // Limit the brightest sky texels so foreground tree lights own the bloom.
  vec3 target=min(linear,vec3(.85));
  vec3 a=1.-.983729*target;
  vec3 b=.0245786-.432951*target;
  vec3 c=-.000090537-.238081*target;
  vec3 hdr=.6/1.03*(-b+sqrt(b*b-4.*a*c))/(2.*a);
  // Limit the bright band behind the tree while retaining the textured banks
  // at the sides. The depth layers share a small, continuous celestial drift.
  float clearance=exp(-dot(frame*vec2(5.2,2.55),frame*vec2(5.2,2.55)));
  float falloff=1.-.24*smoothstep(.36,.71,length(frame));
  float treeContrast=1.-.47*clearance*smoothstep(3.5,9.,uTime);
  float breathe=.5+.5*sin(uTime*.45+uv.x*8.+uv.y*2.);
  vec3 tint=mix(vec3(.95,.98,1.08),vec3(1.08,.94,1.02),breathe);
  vec2 distant=frame*vec2(uAspect,1.)*(1.-.097*uSkyTravel);
  vec3 motes=starField(distant,19.,.89,3.9);
  float scintillation=pow(.5+.5*sin(uTime*1.14+dot(floor(distant*19.+3.9),vec2(9.,2.3))),4.);
  return hdr*tint*falloff*mix(.93*treeContrast,.50,uGalaxy)
       +motes*(.064+.28*scintillation)*mix(1.,.31,uGalaxy);
}
void main() {
  vec3 ray=normalize(vViewDirection);
  float reveal=mix(smoothstep(.60,4.3,uTime)*smoothstep(.18,.8,uElapsed),1.,uGalaxy);
  float rim=1.;
  vec3 distant=vec3(0.);
  if(uPlateReady>.5){
    distant=backgroundPlate(ray,rim);
    if(rim<=0.){
      gl_FragColor=vec4(distant*reveal,1.);
      return;
    }
  }
  float lon=atan(ray.x,-ray.z),lat=asin(clamp(ray.y,-1.,1.));
  // Coordinates are calibrated to the standing tree's 40-degree camera.
  vec2 p=vec2(lon/.60,lat/.36);
  float large=fractal(p*3.9+12.);
  float textureDetail=fractal(p*44.+large*2.);
  float fine=noise(p*370.);

  // Diagonal Milky Way: concentrated warm star-forming regions behind a
  // shredded, absorbing lane. The bright patches favour the upper right.
  float ridge=.43+.63*p.x+.020*sin(p.x*8.)+.056*(large-.49);
  float transverse=p.y-ridge;
  vec2 warped=vec2(p.x*13.,transverse*28.)+large*2.7;
  float filament=fractal(warped);
  float belt=exp(-pow(abs(transverse)/(.065+.043*large),1.65));
  float envelope=exp(-abs(transverse)*7.);
  float starbirth=clamp(.40+.53*large+.50*p.x, .16,1.38);
  float dustOffset=transverse+.021+.078*(filament-.5)+.022*(textureDetail-.5);
  float rift=exp(-pow(abs(dustOffset)/(.012+.019*filament),1.48));
  float transparency=1.-rift*(.68+.27*textureDetail);
  float knots=pow(smoothstep(.30,.77,filament*.74+textureDetail*.26),1.6);
  vec3 sky=vec3(.0026,.0032,.0068)*(1.+large*.83);
  vec3 dust=mix(vec3(.10,.14,.31),vec3(.31,.24,.44),filament);
  // Outside the textured sky, keep only the deep sky and faint scattered dust.
  float beltWeight=1.-.97*uPlateReady;
  sky+=beltWeight*dust*envelope*(.13+.33*textureDetail)*transparency;
  vec3 birthColour=mix(vec3(.34,.34,.60),vec3(1.24,.77,.50),smoothstep(.35,.74,filament));
  sky+=beltWeight*birthColour*belt*transparency*starbirth*(.075+1.56*knots)*(.62+.57*textureDetail+.21*fine);

  vec3 clouds=nebulaColumn(p,vec2(-1.24,.79),vec2(-.53,.25),.25,vec3(.46,.20,.80),4.);
  clouds+=nebulaColumn(p,vec2(-.31,1.22),vec2(-.56,.50),.17,vec3(.31,.25,.68),12.);
  clouds+=nebulaColumn(p,vec2(1.25,.07),vec2(.56,-.46),.18,vec3(.47,.27,.83),25.);
  clouds+=nebulaColumn(p,vec2(.99,-1.14),vec2(.83,-.41),.21,vec3(.26,.34,.68),36.);
  sky+=clouds*mix(1.,.22,uGalaxy);
  sky+=companion(p,vec2(-.80,-.04))*.77+companion(p,vec2(.80,-.02))*.85;
  sky+=starField(p,85.,.58,9.)*(.67+1.7*envelope)*mix(1.,.21,uGalaxy);
  sky+=starField(p,40.,.89,32.)*mix(1.54,.62,uGalaxy);
  sky+=giantStar(p,vec2(-.79,.73),vec3(1.,.72,.49),2.1);
  sky+=giantStar(p,vec2(-.62,.56),vec3(.26,.56,1.),2.5);
  sky+=giantStar(p,vec2(-.51,.89),vec3(1.,.76,.58),2.3);
  sky+=giantStar(p,vec2(.77,.30),vec3(1.,.77,.57),1.8);
  sky+=giantStar(p,vec2(.91,.47),vec3(.53,.69,1.),1.7);
  gl_FragColor=vec4(mix(distant,sky,rim)*reveal,1.);
}
`;

export function createReferenceSky(uniforms, aspect) {
  const plateReady={value:0};
  const plate=new THREE.TextureLoader().load(
    new URL('./assets/reference-sky.jpg',import.meta.url).href,
    ()=>{plateReady.value=1;},
    undefined,
    ()=>{plateReady.value=0;},
  );
  plate.colorSpace=THREE.SRGBColorSpace;
  plate.anisotropy=4;
  plate.wrapS=plate.wrapT=THREE.MirroredRepeatWrapping;
  const material=new THREE.ShaderMaterial({
    uniforms:{uTime:uniforms.uTime,uElapsed:uniforms.uElapsed,uGalaxy:{value:0},uNoise:{value:makeNoise()},
      uAspect:{value:aspect},uSkyTravel:{value:0},
      uBackgroundPlate:{value:plate},uPlateReady:plateReady},
    side:THREE.BackSide,depthWrite:false,depthTest:false,
    vertexShader:`
      varying vec3 vViewDirection;
      void main() {
        // Local direction on the celestial sphere, independent of camera orientation.
        vViewDirection=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:skyFragment,
  });
  const sky=new THREE.Mesh(new THREE.SphereGeometry(148,96,64),material);
  sky.position.set(0,3.1,21.12);
  sky.renderOrder=-100;
  sky.frustumCulled=false;
  return sky;
}

// A field of nearby stars at independent distances gives the flight depth.
// The stars stay in world space, including during a pinch or mid-flight reversal.
export function createParallaxStars({uElapsed,uTime,uHeight,uPixelRatio}){
  let seed=988611;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const count=24576;
  const xyz=new Float32Array(count*3),seeds=new Float32Array(count*3);
  for(let i=0;i<count;i++){
    const depth=random()**1.49;
    xyz[i*3]=(random()-.5)*(64+157*depth)+15;
    xyz[i*3+1]=(random()-.5)*(22+87*depth);
    xyz[i*3+2]=5-depth*115;
    seeds[i*3]=random();
    seeds[i*3+1]=random();
    seeds[i*3+2]=random()*6.2831853;
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(xyz,3));
  geometry.setAttribute('aSeed',new THREE.BufferAttribute(seeds,3));
  const material=new THREE.ShaderMaterial({
    uniforms:{uTime,uElapsed,uHeight,uPixelRatio},
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:`
      attribute vec3 aSeed;
      uniform float uElapsed,uTime,uHeight,uPixelRatio;
      varying vec3 vFlux;
      varying float vBeacon;
      void main(){
        vec4 eye=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*eye;
        float depth=max(3.,-eye.z);
        float power=pow(aSeed.y,8.);
        vBeacon=step(.996,aSeed.y);
        float size=uHeight*(.011+.086*power+.79*vBeacon)/depth;
        gl_PointSize=clamp(size,1.,(3.3+34.*vBeacon)*uPixelRatio);
        vec3 color=mix(vec3(.29,.55,1.23),vec3(1.14,.73,.45),smoothstep(.42,.94,aSeed.x));
        float pulse=.68+.32*sin(uElapsed*(.44+.61*aSeed.x)+aSeed.z);
        float light=smoothstep(.6,3.9,uTime)*smoothstep(.19,.83,uElapsed)*smoothstep(3.,13.,depth);
        vFlux=color*light*pulse*min(1.,.28+size*size)*(.069+.54*power);
      }`,
    fragmentShader:`
      varying vec3 vFlux;
      varying float vBeacon;
      void main(){
        vec2 p=abs(gl_PointCoord*2.-1.);
        float f=exp(-dot(p,p)*4.2);
        if(vBeacon>.5){
          float rays=exp(-dot(p,vec2(61.,4.6)))+exp(-dot(p,vec2(4.6,61.)));
          f=4.*exp(-dot(p,p)*381.)+.73*rays+1.12*exp(-length(p)*7.);
        }
        gl_FragColor=vec4(vFlux*f,1.);
      }`,
  });
  const field=new THREE.Points(geometry,material);
  field.renderOrder=-90;
  return field;
}

// Nearby grains stream through a flight corridor in camera space. Project the
// two shutter positions of each grain to give it its own streak length.
export function createFlightStars({uRush,uDirection,uElapsed,uHeight,uPixelRatio}){
  const count=1792;
  let seed=8394457;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const coordinates=new Float32Array(count*4),light=new Float32Array(count*3);
  for(let i=0;i<count;i++){
    coordinates.set([(rand()-.5)*27,(rand()-.5)*17,rand(),.76+.42*rand()],i*4);
    light.set([rand(),rand()**4,rand()**2],i*3);
  }
  const geometry=new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(
    [0,-1,0, 1,-1,0, 0,1,0, 1,1,0],3));
  geometry.setIndex([0,1,2,2,1,3]);
  geometry.setAttribute('aFlight',new THREE.InstancedBufferAttribute(coordinates,4));
  geometry.setAttribute('aLight',new THREE.InstancedBufferAttribute(light,3));
  geometry.instanceCount=count;
  const travel={value:0},velocity={value:0};
  const material=new THREE.ShaderMaterial({
    uniforms:{uRush,uHeight,uPixelRatio,uTravel:travel,uVelocity:velocity},
    transparent:true,depthTest:false,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:`
      attribute vec4 aFlight;
      attribute vec3 aLight;
      uniform float uRush,uHeight,uPixelRatio,uTravel,uVelocity;
      varying vec3 vTint,vShape;
      void main(){
        float phase=fract(aFlight.z+aFlight.w*uTravel/29.);
        float z=2.+29.*(1.-phase);
        float speed=abs(uVelocity);
        vec2 plane=aFlight.xy;
        float f=projectionMatrix[1][1];
        float aspect=f/projectionMatrix[0][0];
        float shutter=speed*aFlight.w*(.27+2.54*aLight.z);
        vec2 head=plane*f/z;
        vec2 tail=plane*f/max(1.,z+sign(uVelocity)*shutter);
        vec2 path=(tail-head)*(.5*uHeight);
        float extent=min(length(path),.146*uHeight);
        vec2 forward=sign(uVelocity)*plane/max(.0001,length(plane));
        vec2 lateral=vec2(forward.y,-forward.x);
        float width=max(.66,uPixelRatio*(.28+.42*aLight.y+.17*aLight.z)*(1.+3./z));
        float along=mix(-4.,4.+extent/width,position.x);
        float across=4.*position.y;
        vec2 screen=head+(lateral*across-forward*along)*(2.*width/uHeight);
        vec2 focus=vec2(.18+.064*uRush,-.034+.033*uRush);
        gl_Position=vec4(screen/vec2(aspect,1.)+focus,0.,1.);
        vShape=vec3(along,across,extent/width);
        // Fade through the depth wrap and reserve the vanishing point for the nebula.
        float fade=smoothstep(.0,.17,phase)*(1.-smoothstep(.84,1.,phase));
        float edge=smoothstep(.23,.94,length(head));
        vec3 tint=mix(vec3(.24,.56,1.42),vec3(.92,1.14,1.38),aLight.x);
        if(aLight.x>.76)tint=mix(vec3(.71,.38,1.35),vec3(1.62,.81,.32),smoothstep(.84,.97,aLight.x));
        vTint=tint*fade*uRush*edge*(.18+1.45*aLight.y)*(.5+.68*speed);
      }`,
    fragmentShader:`
      varying vec3 vTint,vShape;
      void main(){
        float along=vShape.x,across=vShape.y;
        float distance2=along*along+across*across;
        float top=exp(-.78*distance2);
        float falloff=1.-smoothstep(.0,1.,along/max(.1,vShape.z));
        float trail=smoothstep(-.4,1.,along)*falloff;
        float rays=trail*(.55*exp(-1.47*across*across)+.036*exp(-.28*across*across));
        gl_FragColor=vec4(vTint*(rays+1.33*top+.094*exp(-.19*distance2)),1.);
      }`,
  });
  const stars=new THREE.Mesh(geometry,material);
  stars.frustumCulled=false;
  stars.renderOrder=4;
  let last=null,enabled=true;
  Object.defineProperty(stars,'visible',{
    get:()=>enabled&&uRush.value>.0001,
    set:value=>{enabled=value;},
    configurable:true,
  });
  stars.onBeforeRender=()=>{
    const now=uElapsed.value;
    const dt=last===null ? 0 : THREE.MathUtils.clamp(now-last,0,.10);
    const target=uDirection.value*uRush.value;
    velocity.value=last===null || Math.abs(now-last)>.2 ? target
      : THREE.MathUtils.lerp(velocity.value,target,1-Math.exp(-dt*24));
    travel.value+=dt*velocity.value*38;
    last=now;
  };
  return stars;
}
