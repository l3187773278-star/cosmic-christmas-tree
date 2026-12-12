import * as THREE from 'three';
import { branchSource } from './canopy.js?v=12.1';
import { createSpiralLightning } from './spiral-lightning.js?v=11.0';
import { baseGalaxyMaterial, GALAXY_WINDING, galaxyRiftsGLSL } from './illustration-details.js?v=12.1';
import { createGalaxyPhotos, SLOTS_PER_ARM } from './galaxy-photos.js?v=11.0';
import { createCrownDisk } from './tree-galaxy-disks.js?v=12.1';


// The dense dust ridge is in front of the mid-plane. Project distant stars
// through it along their own sight lines and leave foreground stars clear.
const dustShadowGLSL = /* glsl */`
  ${galaxyRiftsGLSL}
  uniform vec3 uLocalEye;
  float starTransmission(vec3 star){
    vec3 toEye=uLocalEye-star;
    float distanceToRidge=max(.102-star.z,0.);
    vec2 hit=star.xy+toEye.xy*distanceToRidge/max(.01,toEye.z);
    float lane=galaxyDustTransmission(hit/4.65);
    float front=smoothstep(.026,.172,star.z);
    float back=1.-smoothstep(-.34,.055,star.z);
    float shadow=galaxyDustTransmission(star.xy/4.65);
    float attenuation=1.-back*(.19+.69*(1.-shadow));
    return mix(lane*attenuation,1.,front);
  }
`;

// Unwind each cluster's original position into a distance along its own arm.
// The same light front reaches a cluster and its beacon together.
const spiralLightGLSL = /* glsl */`
  uniform float uStellarTime, uExpansion;
  float armPulse(vec2 diskPosition) {
    float radius=length(diskPosition);
    float angle=atan(diskPosition.y,diskPosition.x)
      +galaxyWinding*log((max(radius,.225)+.08)/.305);
    float arm=mod(floor(angle*6./6.2831853+.5),6.);
    float offset=fract(arm*.381966);
    float beat=.5+.5*cos(6.2831853*(radius*.83+offset-uStellarTime*.191));
    float passing=pow(beat,9.);
    float front=mix(-.08,1.26,smoothstep(.387+.054*offset,.964,uExpansion));
    float ahead=(radius-front)/.145;
    float arrival=exp(-ahead*ahead)*(1.-smoothstep(.86,1.,uExpansion));
    return smoothstep(.075,.20,radius)*(1.18*passing+3.08*arrival);
  }
`;

// Diffuse stellar associations span both faces of the dusty arms. Store
// individual 3D grains so even faint outliers have perspective and parallax.
function createStardust(phases,armAngle,{uHeight,uPixelRatio},expansion,clock,localEye){
  const clusters=262, grains=64, coreCount=17400, total=clusters*grains*phases.length+coreCount;
  const xyz=new Float32Array(total*3), seeds=new Float32Array(total*4);
  let seed=37659,index=0;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const spread=()=>random()+random()+random()-1.5;
  function grain(x,y,z,hue,weight){
    const i=index*3,j=index*4;
    xyz[i]=x;xyz[i+1]=y;xyz[i+2]=z;
    seeds[j]=hue;
    seeds[j+1]=random()**6;
    seeds[j+2]=random()*6.2831853;
    seeds[j+3]=weight;
    index++;
  }
  phases.forEach((phase,arm)=>{
    const from=[.62,1.05,1.44][Math.floor(arm/2)];
    // Broken filaments are stretched along, not across, the logarithmic arms.
    for(let cluster=0;cluster<clusters;cluster++){
      const fraction=(cluster+random())/clusters;
      const radius=from+(4.34-from)*Math.pow(fraction,.81);
      const bank=(random()<.58 ? -.13 : .11)+spread()*.12;
      const size=.022+random()**2*.17;
      const length=.075+random()*.37;
      const hue=random();
      const elevation=spread()*.155;
      for(let i=0;i<grains;i++){
        const offset=spread()*length;
        const r=Math.max(.38,radius+offset);
        const angle=armAngle(r,phase)+bank+(size*spread()+.05*Math.sin(17*offset+arm))/Math.max(.78,r);
        const spine=.063*Math.sin(3*angle-r*1.94);
        const halo=i%6===0;
        const z=spine+elevation+spread()*(halo ? .46 : .051+.62*size)+offset*.23;
        const fade=1-THREE.MathUtils.smoothstep(r,3.73,4.73);
        grain(r*Math.cos(angle),r*Math.sin(angle),z,hue+.18*spread(),fade*(halo ? .36 : 1));
      }
    }
  });
  for(let i=0;i<coreCount;i++){
    const a=random()*Math.PI*2,r=Math.pow(random(),.62);
    const ellipsoid=i%3===0;
    const x=r*Math.cos(a)*(ellipsoid ? .83 : 1.29);
    const y=r*Math.sin(a)*(ellipsoid ? .69 : .28)+.08*Math.sin(x*3.2);
    grain(x,y,spread()*(.24+.39*(1-r)),.66+.35*random(),.38+.46*(1-r));
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(xyz,3));
  geometry.setAttribute('aSeed',new THREE.BufferAttribute(seeds,4));
  const material=new THREE.ShaderMaterial({
    uniforms:{uHeight,uPixelRatio,uExpansion:expansion,uStellarTime:clock,uLocalEye:localEye},
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:`
      ${dustShadowGLSL}
      uniform float uHeight,uPixelRatio,uExpansion,uStellarTime;
      attribute vec4 aSeed;
      varying vec3 vFlux;
      void main(){
        vec3 local=position;
        float radius=length(local.xy);
        float wave=sin(radius*6.35+uStellarTime*.43+aSeed.z*.26);
        local.z+=.023*wave+.011*sin(local.x*13.+local.y*5.+uStellarTime*.33);
        vec4 eye=modelViewMatrix*vec4(local,1.);
        gl_Position=projectionMatrix*eye;
        float distanceScale=uHeight*projectionMatrix[1][1]*.5*length(modelViewMatrix[0].xyz)/max(.1,-eye.z);
        float size=(.006+.014*aSeed.y)*distanceScale;
        gl_PointSize=clamp(size,1.,6.5*uPixelRatio);
        float visible=starTransmission(local);
        float nearSide=smoothstep(-.25,.27,local.z);
        float shade=mix(.25,1.15,nearSide)*mix(.035,1.,visible);
        vec3 light=mix(vec3(.12,.72,1.67),vec3(.43,.39,1.54),smoothstep(.25,.71,aSeed.x));
        light=mix(light,vec3(2.04,.84,.20),smoothstep(.75,.92,aSeed.x));
        float theta=atan(local.y,local.x)+galaxyWinding*log((max(radius/4.65,.225)+.08)/.305);
        float gold=smoothstep(-.48,.48,cos(theta));
        light=mix(light,mix(vec3(.17,.72,2.),vec3(2.04,.84,.24),gold),.62);
        light=mix(light,vec3(1.85,1.16,.60),1.-smoothstep(.34,1.38,radius));
        float pulse=.83+.17*cos(aSeed.z+uStellarTime*.56+radius*5.);
        float sparkle=pow(max(0.,cos(3.2*radius-.93*uStellarTime+aSeed.x)),8.);
        float gain=mix(.65,1.+1.33*sparkle*aSeed.y,smoothstep(.2,1.26,radius));
        float front=mix(-.08,1.26,smoothstep(.41,.964,uExpansion));
        float distanceToFront=(radius/4.65-front)/.101;
        gain*=1.+2.34*exp(-distanceToFront*distanceToFront);
        vFlux=light*shade*aSeed.w*(.24+.81*aSeed.y)*pulse*min(1.,size*size)*smoothstep(.07,.91,uExpansion)*gain;
      }`,
    fragmentShader:`
      varying vec3 vFlux;
      void main(){
        vec2 p=gl_PointCoord*2.-1.;
        float r=dot(p,p);
        gl_FragColor=vec4(vFlux,exp(-r*4.7));
      }`,
  });
  return new THREE.Points(geometry,material);
}

// One sampled 3D path drives the clouds, travelling particles, projections and
// launch stars. Linear interpolation is explicit so no float filtering is required.
const samples=384;
const trackGLSL=/* glsl */`
 uniform mat4 uDisk;
 uniform float uEvolution,uOrbit;
 uniform highp sampler2D uTracks;
 uniform vec2 uFronts;
 float transfer(float s,float side){
   float front=side>0.?uFronts.y:uFronts.x;
   float gap=s-front;
   float arc=gap/(gap>0.?.044:.147);
   return exp(-arc*arc)*smoothstep(.055,.14,uEvolution)*(1.-smoothstep(.674,.761,uEvolution));
 }
 vec3 onTrack(float s,float side){
   float q=clamp(s,0.,1.)*${samples}.;
   int i=min(int(q),${samples-1});
   int row=side<0.?0:1;
   return mix(texelFetch(uTracks,ivec2(i,row),0).xyz,
     texelFetch(uTracks,ivec2(i+1,row),0).xyz,q-float(i));
 }
 float throat(float s,float side){
   float opening=smoothstep(.015,.305,uEvolution+.012*side);
   float radius=.13+.76*smoothstep(.0,.71,s);
   return mix(radius*(.42+.58*opening),1.,smoothstep(.19,.392,uEvolution));
 }
 vec3 trailTint(float side){
   return side<0. ? vec3(1.89,.72,.175) : vec3(.138,.70,2.09);
 }
`;

export const evolutionGLSL=/* glsl */`
 ${trackGLSL}
 uniform float uSourceTime;
 vec3 evolve(vec3 start,vec4 seed,float kind,inout vec3 rgb,inout float opacity,inout float width,inout float flare){
   float p=uEvolution,a=seed.x,b=seed.y,c=seed.z,q=seed.w;
   float salt=fract(37.45*b+89.32*c+28.13*q);
   float speck=fract(42.34*b+13.12*a+32.21*c);
   // Freeze each seed's attachment when the tree starts to break apart.
   // The crown and lower disk must never exchange streams as the clock ticks.
   float height=kind<.5 ? fract(b+max(0.,uSourceTime-11.1)*.012*smoothstep(11.1,15.,uSourceTime))
              : kind<1.5 ? 1. : kind<2.5 ? 0. : kind<3.5 ? 1.
              : kind<5.5 ? fract(b+.075*uSourceTime) : b;
   float side=height>.456+.068*(salt-.5) ? 1. : -1.;
   float primary=side>0. ? 3.14159265 : 0.;
   float fork=(floor(c*3.)-1.)*1.04719755;
   float scatter=fract(10.53*c+7.57*q);

   // The head reaches the core first. Each grain keeps its order along
   // the stream and reaches the same radius as the gas around it.
   float feed=clamp((.74-p)/.74,0.,1.);
   float parcel=a/max(.001,a+(1.-a)*exp(1.86*feed*feed));
   float arrival=.689+.131*(1.-a);
   float settle=smoothstep(arrival-.085+.023*salt,arrival+.137+.032*q,p);

   float spark=pow(q,12.);
   float accent=step(.9984,q);
   vec3 tint=trailTint(side);
   vec3 position=start;
   if(settle<1.){
     // Grains flow into wind-swept pockets with a dense interior, extended
     // outskirts and sparse outliers. No discrete filaments or periodic pulses.
     // Start from the actual animated tree vertex. The right-hand tips
     // feed the current first, then the wave reaches the trunk and far side.
     vec3 source=onTrack(0.,side);
     float depth=clamp(.52-.115*start.x,0.,1.);
     float delay=.010+.032*step(0.,-side)+.121*depth+.048*salt+.013*min(abs(start.y-source.y),3.);
     if(kind>1.5 && kind<2.5)delay=.157+.078*depth+.034*salt;
     else delay+=.057*(.52-height);
     float release=smoothstep(delay,delay+.108+.051*speck,p);
     float peak=sin(3.14159265*release);
     float s=parcel*release;
     float flow=s-(p-.5)*.91;
     float yaw=6.2831853*b+flow*6.78;
     float wind=sin(13.27*flow+side)+.41*sin(31.55*flow+side*2.4+cos(7.7*flow));
     vec3 axis=onTrack(s,side);
     float taper=smoothstep(.0,.26,s)*(1.-smoothstep(.76,1.,s));
     float plume=(.40+.52*abs(wind))*(.23+1.68*pow(salt,2.4))*(.51+.49*taper);
     vec3 current=axis+vec3((speck-.5)*.77,sin(yaw),cos(yaw)*1.66)*plume;
     current.y+=.19*wind+.14*sin(67.*flow+side*4.+speck*.81);
     current.z+=.34*(speck-.5);
     current.x+=(.89-2.5*salt)*(.45+abs(wind))*(1.-.56*taper);
     current=mix(axis,current,throat(s,side)*(1.-.49*smoothstep(.48,.795,p)));
     vec3 curl=vec3(.35+.59*salt,side*(.16+.27*speck),sin(a*6.2831853)*.46);
     position=mix(start,current,release)+peak*curl;
     // Only crystals at the moving edge brighten. Unreleased points stay put.
     float flash=peak*step(.9984,speck);
     float head=smoothstep(-.33,1.19,wind+.21*sin(flow*69.17)+.57*scatter);
     float edge=smoothstep(0.,mix(.018,.095,smoothstep(.22,.40,p)),a)*(1.-smoothstep(.904,1.,a));
     float luminosity=(.038+.29*spark)*(.4+.95*head)*(.88-.51*salt)*edge;
     float throatLight=mix(.34,1.,smoothstep(.125,.38,p));
     opacity=mix(opacity,luminosity*throatLight,release)+peak*(.029+.134*spark);
     float fromOrb=(kind>.5 && kind<1.5 || kind>2.5 && kind<3.5) ? 1. : 0.;
     opacity*=1.-.67*fromOrb*peak;
     width=mix(width,.015+.044*spark+accent*.094,release)+peak*.016;
     float wake=transfer(s,side);
     luminosity*=1.+1.45*wake;
     opacity+=luminosity*release*.48*wake;
     width+=flash*.115+(accent*.14+.019*spark)*wake*release;
     opacity+=flash*.59+wake*accent*.56*release;
     flare=max(flash,mix(flare,accent,release));
     rgb=mix(rgb,tint+vec3(.47,.46,.63)*head,release);
   }
   if(settle>0.){
     float r=.065+.90*pow(1.-parcel,.81);
     float theta=primary-${GALAXY_WINDING.toFixed(3)}*log((max(r,.225)+.08)/.305);
     float spread=(speck+salt-1.)*(.38+.28*q);
     float branch=smoothstep(.0,.93,settle);
     float ang=theta+branch*(fork+spread+.061*sin(21.*r+primary));
     // Small local currents keep the arm alive without moving the photo targets.
     ang+=.048*sin(uOrbit*.87+13.*r+6.*speck)*branch;
     float elevation=(speck-.5)*(.28+.49*q)+.087*sin(theta*3.-r*9.);
     vec3 destination=(uDisk*vec4(4.65*r*vec2(cos(ang),sin(ang)),elevation,1.)).xyz;
     float front=.22+.78*smoothstep(-.18,.22,elevation);
     float glow=pow(max(0.,cos(11.*r+(primary+fork)*2.-uOrbit*1.12)),8.);
     float outgoing=(r-mix(-.04,1.12,smoothstep(.706,.973,p)))/.109;
     float charge=1.+1.38*exp(-outgoing*outgoing)*(1.-smoothstep(.93,1.,p));
     float flux=charge*(.075+.45*spark)*(.62+.86*glow)*(1.-smoothstep(.74,.97,r))*front;
     vec3 colour=mix(vec3(.37,.18,1.25),tint,.43+.57*speck);
     colour=mix(colour,vec3(1.41,1.04,.83),step(.95,salt)*.71);
     float lift=sin(3.14159265*settle);
     position=mix(position,destination,settle);
     position.z+=lift*(.05+.31*salt);
     width=mix(width,.017+.039*spark+accent*.08,settle);
     opacity=mix(opacity,flux,settle)+lift*(.019+.085*spark);
     rgb=mix(rgb,colour,settle);
     flare=mix(flare,accent,settle);
   }
   return position;
 }
`;

// A turbulent, light-absorbing body replaces the parallel streaks. Trace
// through a locally moving density field, using the same dust texture as
// the disk and the same illuminated cloud banks as the surrounding sky.
function makeCloudStream(side,field,sky,dustNoise){
  const material=new THREE.ShaderMaterial({
    uniforms:{...field,uSide:{value:side},uDustNoise:dustNoise,
      uPlate:sky.uBackgroundPlate,uPlateReady:sky.uPlateReady},
    transparent:true,premultipliedAlpha:true,depthWrite:false,
    side:THREE.DoubleSide,forceSinglePass:true,
    vertexShader:`
      ${trackGLSL}
      uniform float uSide;
      varying vec2 vBank;
      varying vec3 vEye;
      void main(){
        float s=uv.x;
        vec3 center=onTrack(s,uSide);
        float y=uv.y*2.-1.;
        // Project the tube across the local tangent once the stream begins
        // to wind. Reduce its width as the inner turns tighten.
        vec3 delta=onTrack(s+.012,uSide)-onTrack(s-.012,uSide);
        vec3 normal=cross(cameraPosition-center,delta);
        normal/=max(.001,length(normal));
        float turn=smoothstep(.454,.716,uEvolution);
        float width=mix(3.35,1.54-.81*s,turn)*throat(s,uSide);
        vec3 point=center+y*width*mix(vec3(0.,1.,0.),normal,turn);
        vBank=vec2(s,y);
        vEye=cameraPosition-point;
        gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
      }`,
    fragmentShader:`
      ${trackGLSL}
      varying vec2 vBank;
      varying vec3 vEye;
      uniform float uSide,uPlateReady;
      uniform highp sampler3D uDustNoise;
      uniform sampler2D uPlate;
      float mist(vec3 p){return textureLod(uDustNoise,p/64.,0.).r;}
      float hash(vec2 p){
        return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))));
      }
      vec3 bankLight(vec2 uv){
        vec3 col=texture2D(uPlate,uv).rgb;
        return max(col-vec3(.004,.005,.010),vec3(0.))/(.23+max(col.r,max(col.g,col.b)))*uPlateReady;
      }
      void main(){
        float p=uEvolution;
        float s=vBank.x;
        float flow=s-(p-.5)*.91;
        float d=vBank.y*3.35;
        float reveal=smoothstep(.013,.161,p+.013*uSide)*(1.-smoothstep(.616+.091*(1.-s),.834+.073*(1.-s),p));
        float free=smoothstep(.225,.418,p);
        float ends=smoothstep(.0,mix(.077,.302,free),s)*(1.-smoothstep(.797,1.,s));
        float fade=ends*reveal*(1.-smoothstep(.66,.99,abs(vBank.y)));
        vec2 slope=vEye.xy/max(.1,vEye.z);
        vec3 coord=vec3(flow*19.3+uSide*4.,d,11.12+uSide*6.04+p*.64);
        float wide=mist(coord*vec3(.55,.63,.79));
        float puff=mist(coord*vec3(1.15,1.71,1.94)+1.7*wide);
        float grit=mist(coord*vec3(4.8,7.7,7.8)+1.27*puff);
        float drift=(wide-.5)*1.54+(puff-.5)*.89+(grit-.5)*.34;
        float warp=d+.67*drift;
        float at=.065+.86*clamp(flow,-.060,1.059)+.041*drift;
        vec2 cloudUV=uSide<0.
           ? vec2(.042,.786)+at*vec2(.132,-.183)+vec2(.024,.048)*warp
           : vec2(.785,.423)+at*vec2(.168,.194)+vec2(-.039,.050)*warp;
        vec3 cloud=bankLight(cloudUV);
        vec3 knots=bankLight(vec2(.624,.791)+at*vec2(.316,.209)+vec2(-.022,.046)*warp);
        float reflection=dot(cloud,vec3(.29,.42,.29));
        float glint=dot(knots,vec3(.33,.40,.27));
        vec3 ion=uSide<0. ? vec3(1.85,.69,.24) : vec3(.14,.64,1.71);
        vec3 rim=uSide<0. ? vec3(1.75,1.17,.61) : vec3(.47,1.17,1.99);
        vec3 purple=vec3(.32,.084,.69);
        float spread=(.55+.99*wide+.45*puff)*(.49+.51*ends);
        float scallop=.059*drift+.033*(grit-.5);
        fade*=.35+.65*smoothstep(.01,mix(.065,.27,free),min(s,1.-s)+scallop);
        vec3 radiance=vec3(0.);
        float transmission=1.;
        float jitter=hash(gl_FragCoord.xy);
        for(int i=0;i<14;i++){
          float z=1.54-(float(i)+jitter)*.22;
          vec3 q=coord+vec3(slope*z,z);
          float swirl=mist(q*vec3(.80,1.13,1.17)+wide*1.5);
          float gas=mist(q*vec3(1.85,3.42,3.26)+1.87*swirl);
          float curl=mist(q*vec3(5.28,8.7,8.05)+gas*1.9);
          float dust=mist(q*vec3(15.21,25.7,21.2)+curl*1.45);
          float turbulence=swirl*.41+gas*.30+curl*.19+dust*.10;
          float fold=warp+slope.y*z+(swirl-.5)*1.14+(gas-.5)*.62+(curl-.5)*.225;
          float dz=z+.43*(puff-.5)+.31*(gas-.5);
          float radius2=fold*fold+2.05*dz*dz;
          float haze=exp(-radius2/(spread*spread));
          float bank=smoothstep(.28,.74,turbulence+.077*(grit-.5));
          float lane=fold+.18+.41*(curl-.5);
          float soot=exp(-lane*lane*4.36)*smoothstep(.24,.72,gas+.27*dust);
          float extinction=haze*(.47*bank+3.24*soot+1.94*smoothstep(.63,.81,turbulence))*.22;
          float veil=exp(-radius2*3.3);
          float nursery=pow(bank,3.)*(.34+glint*1.5+.73*reflection);
          vec3 light=mix(purple,ion,smoothstep(.10,.96,bank));
          vec3 emission=haze*(light*(.043+.46*nursery)+cloud*.28*(.21+bank));
          emission+=veil*(ion*(.096+.58*bank*bank)+rim*(.34+1.53*nursery)*(reflection+glint));
          radiance+=transmission*emission*.22*exp(-.5*extinction);
          transmission*=exp(-extinction);
        }
        // Bright torn edges retain their fine stars instead of blurring
        // when the near and far sides of the vapor overlap.
        float lace=mist(coord*vec3(31.,47.,39.)+grit*2.5);
        float flakes=mist(coord*vec3(78.,116.,81.)+lace*1.6);
        float detail=clamp(.69+.38*lace+.32*flakes+.48*(grit-.5),.32,1.62);
        float fold=exp(-warp*warp/(spread*spread));
        float wave=transfer(s,uSide);
        radiance*=.70+.30*smoothstep(.0,.33,p)+.73*wave;
        radiance+=rim*wave*fold*(.22+1.15*glint+.58*reflection)*puff;
        radiance+=fold*((.095+.35*grit)*cloud+ion*glint*(.068+.48*reflection));
        // Let the dark edge of a cool cloud cross the illuminated bank.
        float breakUp=mist(coord*vec3(3.81,6.04,4.91)+.91*grit);
        float lane=warp+.33+(.42*breakUp-.21)+.19*(flakes-.5);
        float dustVeil=exp(-lane*lane*16.)*smoothstep(.28,.77,.65*breakUp+.35*puff);
        radiance*=detail*(1.-.82*dustVeil)*(.73+.34*breakUp);
        transmission*=1.-.61*dustVeil;
        gl_FragColor=vec4(radiance,1.-transmission)*fade;
      }`,
  });
  const cloud=new THREE.Mesh(new THREE.PlaneGeometry(1,1,samples,1),material);
  cloud.frustumCulled=false;
  cloud.renderOrder=-1;
  return cloud;
}
const smooth=THREE.MathUtils.smoothstep, lerp=THREE.MathUtils.lerp;
const phases=[0,Math.PI,Math.PI/3,4*Math.PI/3,5*Math.PI/3,2*Math.PI/3];
const armAngle=(r,phase)=>phase-GALAXY_WINDING*Math.log((Math.max(r/4.65,.225)+.08)/.305);

function createTracks(scene,field,sky,dustNoise,destination,world){
  const data=new Float32Array((samples+1)*2*4);
  const map=new THREE.DataTexture(data,samples+1,2,THREE.RGBAFormat,THREE.FloatType);
  map.needsUpdate=true;
  field.uTracks={value:map};
  const rails=[-1,1].map(side=>makeCloudStream(side,field,sky,dustNoise));
  scene.add(...rails);
  const tip=new THREE.Vector3(),next=new THREE.Vector3();
  const sources=[new THREE.Vector3(),new THREE.Vector3()];
  const convergence=new THREE.Vector3(),packet=new THREE.Vector3();
  const centers=new THREE.BufferAttribute(new Float32Array(6),3);
  const lights=new THREE.BufferGeometry();
  lights.setAttribute('position',centers);
  // Two diffraction glints ride the same physical knots that light the dust.
  // Their separation shrinks continuously to zero at the shared nucleus.
  const pulses=new THREE.Points(lights,new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    uniforms:{uEvolution:field.uEvolution,uHeight:sky.uHeight},
    vertexShader:`
      uniform float uEvolution,uHeight;
      varying vec3 vColor;
      varying float vPower;
      void main(){
        float start=smoothstep(.055,.145,uEvolution);
        float impact=exp(-pow(abs(uEvolution-.743)/.036,2.));
        vPower=start*(1.-smoothstep(.739,.828,uEvolution))*(.72+.83*impact);
        vColor=gl_VertexID==0 ? vec3(1.78,.62,.14) : vec3(.19,.69,1.89);
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
        gl_PointSize=uHeight*(.122+.058*start+.106*impact);
      }`,
    fragmentShader:`
      varying vec3 vColor;
      varying float vPower;
      void main(){
        vec2 p=abs(gl_PointCoord*2.-1.);
        float r=dot(p,p);
        float tails=exp(-dot(p,vec2(3.9,100.)))+exp(-dot(p,vec2(100.,3.9)));
        vec3 flux=vColor*(.30*exp(-r*5.)+1.4*exp(-r*50.)+1.16*tails);
        flux+=vec3(3.1,2.95,2.7)*exp(-r*747.);
        gl_FragColor=vec4(flux,vPower*(1.-smoothstep(.57,1.,r)));
      }`,
  }));
  pulses.frustumCulled=false;
  pulses.renderOrder=3;
  scene.add(pulses);
  return {
    energy(){
      return [0,1].map(j=>new THREE.Vector3().fromBufferAttribute(centers,j).toArray());
    },
    inspect(){
      return sources.map((point,j)=>({bough:point.toArray(),tail:this.at(0,j*2-1,new THREE.Vector3()).toArray()}));
    },
    update(p,aspect,t){
      for(const rail of rails)rail.visible=p>.001 && p<.907;
      pulses.visible=p>.055 && p<.828;
      if(p<=0 || p>=.99)return;
      // The two fronts advance together in world space. The tail stays
      // attached to the tree until the last pieces are swept to the right.
      const length=destination.x;
      const height=Math.pow(Math.max(1,1.085/aspect),.61);
      const split=smooth(p,.089,.353);
      const collect=smooth(p,.50,.75);
      const shift=(p-.5)*.86;
      for(let j=0;j<2;j++){
        const side=j*2-1;
        const wind=p+side*.024;
        const root=branchSource(sources[j],j===1,world,t,p);
        const detach=smooth(p,.239,.369);
        const tail=lerp(root.x,-.53+.65*side,detach);
        const back=lerp(tail,length*.78,smooth(wind,.386,.863));
        const advance=p+(j ? .024 : .004);
        const lead=.67*smooth(advance,.018,.447)+.33*smooth(advance,.035,.696);
        const early=lerp(root.x+.01,length+1.16,lead);
        const nose=lerp(early,1.47+(length-.31)*smooth(wind,.051,.689),smooth(p,.215,.511));
        for(let i=0;i<=samples;i++){
          const s=i/samples;
          const x=lerp(back,nose,s);
          const q=s-shift;
          const drift=.19*Math.sin(12.63*q+side*2.8+Math.sin(q*6.14))+.109*Math.sin(q*21.3+.42);
          // Curl the leading end inward, then take up the rest of the plume.
          // Its winding, spin and radial ordering are shared with evolve().
          const delay=.136*(1-s);
          const flip=smooth(p,.464+delay,.704+delay);
          const radius=4.65*(.065+.90*Math.pow(1-s,.81));
          const angle=armAngle(radius,j*Math.PI);
          tip.set(radius*Math.cos(angle),radius*Math.sin(angle),.055).applyMatrix4(field.uDisk.value);
          // A swept upper plume and a deeper lower current are separated
          // until both enter the gravitational field of the same nucleus.
          const rise=j ? .94*Math.sin(q*5.03+.1)-.45*Math.sin(q*9.11)
                       : .72*Math.sin(q*6.1+1.71)+.39*Math.cos(10.82*q+.55);
          const lane=side*(2.22+.45*Math.cos(5.51*q+side)) + rise+drift;
          const bank=.68+height*lane*(.78+.22*smooth(p,.21,.39));
          const reach=lerp(smooth(s,0,.78)*smooth(wind,.016,.25),1,detach);
          const lift=Math.sin(s*5.3)*(.29*side+.09)*smooth(wind,.012,.207);
          const strand=(j ? 3.18 : -2.21)+.38*rise+.54*drift;
          const laneY=lerp(strand,bank,smooth(p,.135,.412));
          const y=lerp(root.y,laneY,reach)*(1-.61*collect*s)+(1-detach)*lift;
          const z=lerp(root.z,destination.z*x/length+(1.62*Math.sin(q*4.9+side*1.56)+.58*side)*split,reach);
          const n=4*(j*(samples+1)+i);
          const swing=Math.sin(Math.PI*flip)*(1-.61*s);
          data[n]=lerp(x,tip.x,flip)-side*1.38*swing;
          data[n+1]=lerp(y,tip.y,flip)+side*.76*swing;
          data[n+2]=lerp(z,tip.z,flip)+.86*swing;
          data[n+3]=1;
        }
      }
      convergence.setFromMatrixPosition(field.uDisk.value);
      for(let j=0;j<2;j++){
        const u=THREE.MathUtils.clamp((p-(j ? .076:.111))/(j ? .638:.612),0,1);
        const front=lerp(u,smooth(u,0,1),.38);
        field.uFronts.value.setComponent(j,front);
        this.at(front,j*2-1,packet).lerp(convergence,smooth(p,.66,.735));
        centers.setXYZ(j,packet.x,packet.y,packet.z);
      }
      centers.needsUpdate=true;
      map.needsUpdate=true;
    },
    front(side){return side>0 ? field.uFronts.value.y : field.uFronts.value.x;},
    at(s,side,out){
      const q=THREE.MathUtils.clamp(s,0,1)*samples;
      const i=Math.min(samples-1,Math.floor(q));
      const n=4*(i+(side<0 ? 0 : samples+1));
      return out.fromArray(data,n).lerp(next.fromArray(data,n+4),q-i);
    }
  };
}

function createMemories(scene,photos,tracks,slots,uHeight){
  // A projection and its outgoing point of light keep the same photo ID.
  const placement=[
    [.415, 1,.178,.329,.652], [.634,-1,.140,.398,.648],
    [.284,-1,.123,.353,.604], [.735, 1,.127,.39,.622],
    [.143, 1,.104,.398,.595], [.843,-1,.093,.411,.603],
  ];
  const frames=placement.map(([s,side,height,start,end])=>({
    s,side,height,start,end,id:0,position:new THREE.Vector3()
  }));
  const xyz=new THREE.BufferAttribute(new Float32Array(frames.length*3),3);
  const light=new THREE.BufferAttribute(new Float32Array(frames.length*2),2);
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',xyz);
  geometry.setAttribute('aLight',light);
  const sparks=new THREE.Points(geometry,new THREE.ShaderMaterial({
    transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,
    uniforms:{uHeight},
    vertexShader:`
      uniform float uHeight;
      attribute vec2 aLight;
      varying vec2 vLight;
      void main(){
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
        gl_PointSize=uHeight*(.024+.094*aLight.x);
        vLight=aLight;
      }`,
    fragmentShader:`
      varying vec2 vLight;
      void main(){
        vec2 p=abs(2.*gl_PointCoord-1.);
        float r=length(p);
        float rays=exp(-dot(p,vec2(79.,5.)))+exp(-dot(p,vec2(5.,79.)));
        vec3 tint=mix(vec3(2.13,.83,.23),vec3(.17,.78,1.98),step(0.,vLight.y));
        vec3 beam=vec3(3.,2.55,2.21)*exp(-r*r*620.)+tint*(.56*rays+exp(-r*10.));
        gl_FragColor=vec4(beam,vLight.x*(1.-smoothstep(.55,1.,r)));
      }`,
  }));
  sparks.frustumCulled=false;
  sparks.renderOrder=5;
  scene.add(sparks);
  const dest=new THREE.Vector3(),projected=new THREE.Vector3();
  return (p,camera)=>{
    sparks.visible=p>.49 && p<.962;
    if(!(p>.26 && p<.962)){
      photos.projectFrames([],camera);
      return;
    }
    const occupied=photos.previewIds().slice(0,6);
    const filled=occupied.length;
    for(const id of [1,34,16,47,25,57,8,39,22,51,12,54]){
      if(occupied.length===6)break;
      if(!occupied.includes(id))occupied.push(id);
    }
    const aspect=camera.aspect;
    const compact=1-smooth(aspect,.72,1.54);
    frames.forEach((frame,i)=>{
      const {s,side,start,end,height,position}=frame;
      // Show only two dim, transparent echoes when the album is nearly empty.
      if(i>=Math.max(3,filled)){
        frame.opacity=0;
        light.setXY(i,0,side);
        return;
      }
      frame.id=occupied[i];
      const slot=slots[frame.id-1];
      const growth=smooth(p,start,start+.086);
      const shrink=smooth(p,end-.033,end+.062);
      const flight=smooth(p,end+.013,.885+.012*i);
      const u=s+(p-.493)*(.69+.07*Math.sin(i*2.72));
      tracks.at(u,side,position);
      position.z+=.22;
      const rush=(camera.fov-40)/22;
      position.y-=side*rush*.80;
      const energy=Math.exp(-(((u-tracks.front(side))/.117)**2));
      frame.opacity=growth*(1-shrink)*(i<filled ? .83+.17*energy : .39+.58*energy);
      frame.scale=height*(1+.092*energy)*lerp(1,.45,compact)*(.18+.82*growth)*(1-.96*shrink);
      projected.copy(position).project(camera);
      // Reserve space for a landscape photograph and its glint close to the edges.
      const margin=Math.max(0,Math.min((.985-Math.abs(projected.x))*aspect/2.04,
        (.985-Math.abs(projected.y))/1.20));
      frame.scale=Math.min(frame.scale,margin);
      frame.roll=.068*Math.sin(8.*u+i)-.042*side;
      frame.turn=(.5-u)*.82+.1*side;
      dest.copy(slot.position).applyMatrix4(slot.parent.matrixWorld);
      position.lerp(dest,flight);
      position.z+=Math.sin(flight*Math.PI)*.99;
      xyz.setXYZ(i,position.x,position.y,position.z);
      const intensity=smooth(p,end-.038,end+.05)*(1-smooth(p,.813+.012*i,.900+.012*i));
      light.setXY(i,intensity,side);
    });
    xyz.needsUpdate=light.needsUpdate=true;
    photos.projectFrames(p<.78 ? frames : [],camera);
  };
}

// A seeded, jittered sample in each segment of an arm keeps the album stable
// between visits. Angular noise follows each arm's changing physical width.
function photoSlots(spin){
  let seed=1439953;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const slots=[];
  phases.forEach((phase,arm)=>{
    const from=[.91,.94,1.12,1.18,1.36,1.32][arm];
    for(let i=0;i<SLOTS_PER_ARM;i++){
      const id=slots.length+1;
      const r=lerp(from,3.62,(i+.08+.84*random())/SLOTS_PER_ARM);
      const theta=armAngle(r,phase)+(random()-.5)*.37;
      const position=new THREE.Vector3(r*Math.cos(theta),r*Math.sin(theta),.04+.21*random());
      slots.push({id,parent:spin,position,rest:position.clone(),projected:new THREE.Vector3()});
    }
  });
  return slots;
}

export function createPhotoGalaxy(scene,world,crownRoot,sky){
  const miniature=createCrownDisk(sky.uPixelRatio);
  miniature.parent.rotation.order='ZXY';
  miniature.parent.rotation.set(-1.02,0,.26);
  crownRoot.add(miniature.parent);
  const clock={value:0},expansion={value:0},orbit={value:0};
  const plane=new THREE.Group(),spin=new THREE.Group();
  plane.rotation.order='ZXY';
  plane.add(spin);
  const destination=new THREE.Vector3(),frame=new THREE.Group();
  frame.add(plane);
  scene.add(frame);
  const material=baseGalaxyMaterial(clock,expansion,sky,spiralLightGLSL);
  const cloud=new THREE.Mesh(new THREE.BoxGeometry(9.3,9.3,9.3*.13),material);
  cloud.renderOrder=-2;
  const eye={value:new THREE.Vector3()};
  const dust=createStardust(phases,armAngle,sky,expansion,clock,eye);
  spin.add(cloud,dust);
  const storm=createSpiralLightning(spin,sky,armAngle,phases);
  const field={uFronts:{value:new THREE.Vector2()},uSourceTime:{value:0},uDisk:{value:spin.matrixWorld},uEvolution:{value:0},uOrbit:orbit};
  const tracks=createTracks(scene,field,sky,material.uniforms.uDustNoise,destination,world);
  const slots=photoSlots(spin);
  const photos=createGalaxyPhotos(scene,slots,sky);
  const projections=createMemories(scene,photos,tracks,slots,sky.uHeight);
  const inverse=new THREE.Matrix4(),apexTarget=new THREE.Vector3();
  function separateStars(camera){
    for(const {rest,projected} of slots){
      projected.copy(rest).applyMatrix4(spin.matrixWorld).project(camera);
    }
    // Resolve close pairs around their common centre at their own depth,
    // always starting from rest so a pause or a reversal cannot cause drift.
    const gap=.069*Math.min(1,camera.aspect);
    for(let pass=0;pass<6;pass++){
      for(let i=0;i<slots.length;i++){
        const a=slots[i].projected;
        for(let j=i+1;j<slots.length;j++){
          const b=slots[j].projected;
          const dx=(a.x-b.x)*camera.aspect,dy=a.y-b.y;
          const d2=dx*dx+dy*dy;
          if(d2>=gap*gap || d2<1e-12)continue;
          const push=.5*(gap/Math.sqrt(d2)-1);
          a.x+=push*dx/camera.aspect;
          a.y+=push*dy;
          b.x-=push*dx/camera.aspect;
          b.y-=push*dy;
        }
      }
    }
    inverse.copy(spin.matrixWorld).invert();
    for(const {position,projected} of slots){
      position.copy(projected).unproject(camera).applyMatrix4(inverse);
    }
  }
  let turn=0,last=null,heldTime=0,launchAge=16;
  return {
    field,photos,storm,
    branchFlow:{glsl:trackGLSL,base(out){
      const root=tracks.at(.055,-1,out);
      return world.worldToLocal(root);
    },uniforms:{uTracks:field.uTracks,uEvolution:field.uEvolution,uFronts:field.uFronts}},
    inspectSources:()=>tracks.inspect(),
    inspectEnergy:()=>tracks.energy(),
    inspectFlow(){
      return [-1,1].map(side=>[.1,.5,.9].map(s=>tracks.at(s,side,new THREE.Vector3()).toArray()));
    },
    // Both ends live in the same coordinate system. Lead with the plumes,
    // pan across the gap, then catch up as the last particles fall into orbit.
    composeFlight(camera,focus,p,reveal,zoom,fitTree,rush){
      const travel=.174*smooth(p,.025,.395)+.615*smooth(p,.34,.62)+.211*smooth(p,.46,.842);
      const length=lerp(15.3,27,smooth(camera.aspect,1.05,1.7));
      destination.set(length,0,-.225*length);
      frame.position.copy(destination);
      frame.rotation.y=-.244;
      const yaw=.244*smooth(p,.315,.75)+.38*rush;
      const dolly=smooth(p,.285,.754);
      const framing=smooth(p,.524,.674)*(1-smooth(p,.771,1.));
      const rest=14.58*Math.exp(zoom*.027)*fitTree;
      const cruise=lerp(camera.position.z,rest,dolly)+2.16*framing*fitTree;
      const distance=lerp(cruise,7.75*fitTree,rush);
      // Move forward between the streams. Keep the head of the current in
      // frame during the bank and let the nucleus settle before the wave exits.
      const fov=40+22*rush;
      if(camera.fov!==fov){camera.fov=fov;camera.updateProjectionMatrix();}
      focus.set(length*travel,lerp(.79*reveal,.21,dolly)+.19*rush,destination.z*travel);
      camera.position.set(focus.x+camera.position.x*(1-dolly)-Math.sin(yaw)*distance,
        lerp(camera.position.y,1.18,dolly)-.91*rush,focus.z+Math.cos(yaw)*distance);
      camera.lookAt(focus);
      camera.rotateZ(.139*rush-.064*framing);
      return travel;
    },
    move(dx){turn+=dx*.75;},
    update(p,camera,time,t,crown,glassLight){
      if(last!==null && photos.aiming)heldTime+=time-last;
      last=time;
      const age=time-heldTime;
      if(!p)launchAge=age;
      clock.value=time;
      orbit.value=age;
      field.uEvolution.value=p;
      if(!p || !field.uSourceTime.value)field.uSourceTime.value=t;
      expansion.value=smooth(p,.531,.965);
      const lift=smooth(p,.025,.29);
      const idle=smooth(t,12.2,19.);
      world.rotation.set(.022*idle*Math.sin(t*.59),.08*Math.sin(t*.06)+.32*idle*Math.sin(t*.36)+lift*.25,
        .015*Math.sin(t*.41)-lift*.023);
      world.scale.setScalar(1+.072*lift);
      world.updateWorldMatrix(true,false);
      crownRoot.position.set(0,crown.centerY,0).applyMatrix4(world.matrixWorld);
      crownRoot.quaternion.copy(world.quaternion);
      miniature.parent.scale.setScalar((.70+.30*crown.galaxy)*(.34+.66*glassLight));
      miniature.disk.rotation.z=.38+time*.216;
      miniature.material.uniforms.uTime.value=time;
      miniature.material.uniforms.uReveal.value=crown.galaxy*glassLight;
      miniature.parent.visible=miniature.material.uniforms.uReveal.value>.0001;
      const open=smooth(p,.487,.990);
      const small=1-smooth(camera.aspect,1.045,1.695);
      plane.position.set(0,.53+.32*open-.44*small,0);
      plane.rotation.set(lerp(-.61,-1.103+.32*small,open)+.034*Math.cos(age*.115),
        .044*Math.sin(age*.071),lerp(.23,.097,open));
      plane.scale.setScalar(lerp(5.14,8.98-2.81*small,open)/4.65);
      spin.rotation.z=turn+2.196+.092*(age-launchAge)-.88*(1.-open);
      plane.visible=p>.499;
      material.uniforms.uHandoff.value=smooth(p,.507,.881);
      spin.updateWorldMatrix(true,false);
      if(plane.visible)spin.worldToLocal(eye.value.copy(camera.position));
      tracks.update(p,camera.aspect,t);
      // Draw the crown inward along the very same curve as its ice stars.
      if(p>0 && p<.24){
        const pull=smooth(p,.055,.221);
        const point=tracks.at(.176*pull,1,apexTarget);
        crownRoot.position.lerp(point,pull);
      }
      storm.update(time,p);
      if(p>.59)separateStars(camera);
      photos.update(p,camera);
      projections(p,camera);
    },
  };
}
