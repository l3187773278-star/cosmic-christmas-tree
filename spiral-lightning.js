import * as THREE from 'three';

// Each channel is a 3D polyline in the star disk's local coordinates. Offset
// its two edges in camera space to retain a fine white core at oblique angles.
const discharge = /* glsl */`
  uniform float uAge,uPower;
  varying vec3 vChannel;
  float current(){
    float distance=vChannel.x;
    // A leader travels along connected branches, followed by a brief return
    // current along the same path and a much softer residual glow.
    float age=uAge-.134*distance;
    float front=smoothstep(0.,.054,age);
    float stroke=1.-smoothstep(.11,.56,age);
    float echo=exp(-pow(abs(age-.39)*12.5,2.));
    return front*(stroke+.22*echo+.18*exp(-max(0.,age)*3.6))*
           (1.-smoothstep(.51,.84,age))*uPower*vChannel.z;
  }
`;

function filamentMaterial(uniforms){
  return new THREE.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    side:THREE.DoubleSide,forceSinglePass:true,
    vertexShader:`
      uniform float uHeight,uPixelRatio;
      attribute vec3 aTangent;
      attribute vec4 aPulse;
      varying vec3 vChannel;
      varying float vAcross;
      void main(){
        vec4 eye=modelViewMatrix*vec4(position,1.);
        vec3 tangent=mat3(modelViewMatrix)*aTangent;
        vec2 axis=tangent.xy+eye.xy*tangent.z/max(.1,-eye.z);
        vec2 normal=vec2(-axis.y,axis.x)/max(length(axis),.0001);
        float pixels=clamp(uHeight/uPixelRatio/850.,.72,1.56);
        float breadth=(2.7+6.*aPulse.y)*pixels;
        vec4 clip=projectionMatrix*eye;
        normal.x*=projectionMatrix[0][0]/projectionMatrix[1][1];
        clip.xy+=aPulse.w*normal*breadth*clip.w*2.*uPixelRatio/uHeight;
        gl_Position=clip;
        vChannel=aPulse.xyz;
        vAcross=aPulse.w*breadth/pixels;
      }`,
    fragmentShader:`
      ${discharge}
      varying float vAcross;
      void main(){
        float w=vChannel.y;
        float x=abs(vAcross);
        float radius=.57*w+.087;
        float width2=radius*radius+.095*pow(fwidth(vAcross),2.);
        float core=radius*inversesqrt(width2)*exp(-x*x/width2);
        float corona=exp(-x*(1.58-.72*w));
        float haze=exp(-x*(.89-.47*w));
        vec3 light=vec3(3.18,3.64,4.57)*core
             +vec3(.09,.54,1.82)*corona+vec3(.22,.052,.75)*haze;
        gl_FragColor=vec4(light,current()*(.29+.71*w));
      }`,
  });
}

function bankMaterial(uniforms){
  return new THREE.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:`
      uniform float uHeight,uPixelRatio;
      attribute vec3 aPulse;
      varying vec3 vChannel;
      void main(){
        vChannel=aPulse;
        vec4 eye=modelViewMatrix*vec4(position,1.);
        float scale=length(modelViewMatrix[0].xyz);
        float projected=.5*uHeight*projectionMatrix[1][1]*scale/max(.1,-eye.z);
        gl_PointSize=clamp(projected*aPulse.y,2.,152.*uPixelRatio);
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      ${discharge}
      void main(){
        vec2 p=2.*gl_PointCoord-1.;
        float r2=dot(p,p);
        float warm=exp(-r2*69.);
        float glow=exp(-r2*6.)*(1.-smoothstep(.62,1.,r2));
        vec3 light=vec3(.085,.191,.92)*glow+vec3(.43,.62,1.)*warm;
        gl_FragColor=vec4(light,current());
      }`,
  });
}

// Unequal bisection creates large changes of direction and finer jagged
// detail at each scale. Altitude is displaced independently from the disk.
function fracture(points,levels,random){
  for(let pass=0;pass<levels;pass++){
    const next=[points[0]];
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i];
      const mid=a.clone().lerp(b,.31+.37*random());
      const amount=(random()-.5)*(.66-.08*pass);
      mid.x+=(a.y-b.y)*amount;
      mid.y+=(b.x-a.x)*amount;
      mid.z+=(random()-.5)*.26*a.distanceTo(b);
      next.push(mid,b);
    }
    points=next;
  }
  return points;
}

function makeBolt(arm,variant,phase,armAngle,shared){
  let seed=861197+arm*29731+variant*7933;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const positions=[],tangents=[],signals=[],indices=[],cloud=[],scatter=[];
  function append(path,width,offset,extent){
    for(let i=0;i<path.length;i++){
      const pos=path[i],s=i/(path.length-1);
      const prev=path[Math.max(i-1,0)],next=path[Math.min(i+1,path.length-1)];
      const tangent=next.clone().sub(prev).normalize();
      const pathTime=offset+extent*s;
      const diameter=width*(1.-.54*s)*(.76+.42*random());
      const flux=(.79+.37*random())*(1-THREE.MathUtils.smoothstep(s,.79,1))*
        THREE.MathUtils.lerp(.69,1.08,THREE.MathUtils.smoothstep(pos.z,-.08,.21));
      const base=positions.length/3;
      for(const edge of [-1,1]){
        positions.push(pos.x,pos.y,pos.z);
        tangents.push(tangent.x,tangent.y,tangent.z);
        signals.push(pathTime,diameter,flux,edge);
      }
      if(i>0)indices.push(base-2,base-1,base,base,base-1,base+1);
      if(width>.8 && i%3===0){
        cloud.push(pos.x,pos.y,pos.z);
        scatter.push(pathTime,.42+.82*random(),flux*(.092+.126*random()));
      }
    }
  }
  function fork(path,at,angle,length,offset,width){
    const from=path[at],to=path[at+1];
    const theta=Math.atan2(to.y-from.y,to.x-from.x)+angle;
    const direction=new THREE.Vector3(Math.cos(theta),Math.sin(theta),.43*(random()-.5));
    const end=from.clone().addScaledVector(direction,length);
    const branch=fracture([from,end],width>.3?4:3,random);
    append(branch,width,offset,.29*length);
    if(width>.3 && length>.49){
      const split=3+Math.floor(7*random());
      fork(branch,split,-Math.sign(angle)*(.57+.72*random()),length*.43,
        offset+.29*length*split/(branch.length-1),.21);
    }
  }
  const waypoints=[];
  const start=1.17+variant*.51+.31*random(),span=1.43+.34*random();
  for(let i=0;i<=8;i++){
    const s=i/8;
    const r=start+s*span+(random()-.5)*.13;
    const theta=armAngle(r,phase)+(-.085+.18*random())+variant*.08;
    waypoints.push(new THREE.Vector3(r*Math.cos(theta),r*Math.sin(theta),.046+.16*random()));
  }
  const path=fracture(waypoints,3,random);
  append(path,1,0,1);
  for(let i=0;i<8;i++){
    const at=3+Math.floor((i+random())*6.7);
    const size=.21+.74*random()**1.48;
    fork(path,at,(i%2?1:-1)*(.44+.87*random()),size,at/(path.length-1),.32+.21*random());
  }

  const lines=new THREE.BufferGeometry(),banks=new THREE.BufferGeometry();
  lines.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  lines.setAttribute('aTangent',new THREE.Float32BufferAttribute(tangents,3));
  lines.setAttribute('aPulse',new THREE.Float32BufferAttribute(signals,4));
  lines.setIndex(indices);
  banks.setAttribute('position',new THREE.Float32BufferAttribute(cloud,3));
  banks.setAttribute('aPulse',new THREE.Float32BufferAttribute(scatter,3));
  const uniforms={...shared,uAge:{value:0},uPower:{value:0}};
  const bolt=new THREE.Mesh(lines,filamentMaterial(uniforms));
  const haze=new THREE.Points(banks,bankMaterial(uniforms));
  bolt.renderOrder=4;
  haze.renderOrder=3;
  const group=new THREE.Group();
  group.add(bolt,haze);
  group.visible=false;
  return {group,uniforms,arm};
}

export function createSpiralLightning(spin,{uHeight,uPixelRatio},armAngle,phases){
  const bolts=[];
  for(let variant=0;variant<2;variant++){
    phases.forEach((phase,arm)=>{
      const bolt=makeBolt(arm,variant,phase,armAngle,{uHeight,uPixelRatio});
      spin.add(bolt.group);
      bolts.push(bolt);
    });
  }

  // A sparse, uneven sequence with quiet intervals. All timing is analytic,
  // so gesture reversals, frame drops and deterministic seeks require no reset.
  const storm=[
    // onset, duration, channel, intensity, optional secondary channel
    [0,1.12,1,.99,6],
    [2.18,1.19,0,1.10,7],
    [3.57,.75,8,.78],
    [6.36,1.13,3,.94,10],
    [8.04,.91,5,.77],
    [10.13,1.36,7,1.03,2],
    [13.61,.84,9,.92],
    [15.48,1.14,4,.90,11],
  ];
  function strike(index,age,power){
    if(age<0 || age>1 || power<=.001)return;
    const {group,uniforms}=bolts[index];
    group.visible=true;
    uniforms.uAge.value=age;
    uniforms.uPower.value=power;
  }
  return {
    update(time,progress){
      for(const bolt of bolts)bolt.group.visible=false;
      if(progress<=.815)return;
      if(progress<.984){
        strike(0,(progress-.819)/.153,1.11);
        strike(1,(progress-.843)/.14,.90);
      }
      const strength=THREE.MathUtils.smoothstep(progress,.949,1);
      if(!strength)return;
      const cycle=Math.floor((time-15.76)/17.47);
      const t=time-15.76-17.47*cycle;
      const shift=THREE.MathUtils.euclideanModulo(cycle*5,bolts.length);
      for(const [begin,duration,index,gain,other] of storm){
        const age=(t-begin)/duration;
        if(age<0 || age>1)continue;
        strike((index+shift)%bolts.length,age,gain*strength);
        if(other!==undefined)strike((other+shift)%bolts.length,(age-.102)/.87,gain*strength*.72);
      }
    },
    inspect(){
      return bolts.filter(b=>b.group.visible).map(({arm,uniforms})=>({
        arm:arm+1,age:uniforms.uAge.value,power:uniforms.uPower.value,
      }));
    },
  };
}
