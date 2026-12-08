// One clock for the ribbon, apex flash, expanding particles and final orb.
export const CROWN_TIMING = Object.freeze({
  flightStart: 7.2, flightEnd: 11.2, gatherEnd: 11.85,
  spreadEnd: 13.65, galaxyStart: 13.1, galaxyEnd: 14.5,
  apexY: 5.95, orbY: 6.65, radius: .82,
  wrapStart: 14.5, wrapDuration: 10, wrapStagger: .55, wrapCount: 3,
});

function smooth(a, b, t) {
  const x = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
}

export function getCrownState(t) {
  const k = CROWN_TIMING;
  const flight = smooth(k.flightStart, k.flightEnd, t);
  const gather = smooth(k.flightEnd, k.gatherEnd, t);
  const spread = smooth(k.gatherEnd, k.spreadEnd, t);
  const flash = smooth(10.9, k.gatherEnd, t) * (1 - smooth(k.gatherEnd, 12.4, t));
  const galaxy = smooth(k.galaxyStart, k.galaxyEnd, t);
  const phase = t < k.flightStart ? 'waiting' : t < k.flightEnd ? 'ascending'
    : t < k.gatherEnd ? 'gathering' : t < k.spreadEnd ? 'spreading'
      : t < k.galaxyEnd ? 'settling'
        : t < k.wrapStart+k.wrapDuration+(k.wrapCount-1)*k.wrapStagger ? 'wrapping' : 'formed';
  return { flight, gather, spread, flash, galaxy, phase,
    wraps: Array.from({length:k.wrapCount},(_,layer)=>getWrapState(t,layer)),
    centerY: k.apexY + (k.orbY - k.apexY) * spread,
    radius: k.radius * spread + .2 * Math.sin(Math.PI * spread),
  };
}

export function getWrapState(t,layer) {
  const k=CROWN_TIMING,start=k.wrapStart+layer*k.wrapStagger;
  const progress=smooth(start,start+k.wrapDuration,t);
  return {progress,headHeight:1-progress,reveal:smooth(start,start+.45,t)};
}

const f = n => Number(n).toFixed(5);
export const crownTransitionGLSL = /* glsl */`
float crownFlight(float t){return smoothstep(${f(CROWN_TIMING.flightStart)},${f(CROWN_TIMING.flightEnd)},t);}
float crownGather(float t){return smoothstep(${f(CROWN_TIMING.flightEnd)},${f(CROWN_TIMING.gatherEnd)},t);}
float crownSpread(float t){return smoothstep(${f(CROWN_TIMING.gatherEnd)},${f(CROWN_TIMING.spreadEnd)},t);}
float crownFlash(float t){return smoothstep(10.9,${f(CROWN_TIMING.gatherEnd)},t)*(1.-smoothstep(${f(CROWN_TIMING.gatherEnd)},12.4,t));}
vec3 crownApex(){return vec3(0.,${f(CROWN_TIMING.apexY)},0.);}
vec3 crownParticle(float a,float b,float t){
 float spread=crownSpread(t),lat=acos(clamp(b*2.-1.,-1.,1.));
 float angle=a+t*.3+(1.-spread)*1.6;
 vec3 direction=vec3(sin(lat)*cos(angle),cos(lat),sin(lat)*sin(angle));
 float radius=${f(CROWN_TIMING.radius)}*spread+.2*sin(3.14159265*spread);
 vec3 center=vec3(0.,mix(${f(CROWN_TIMING.apexY)},${f(CROWN_TIMING.orbY)},spread),0.);
 return center+direction*radius;
}
float crownRibbonLight(float h,float t){
 float distance=crownFlight(t)-h;
 float head=exp(-pow(distance/.052,2.));
 float tail=exp(-max(0.,distance)*12.)*step(0.,distance);
 return (head+tail*.48)*smoothstep(7.2,7.6,t)*(1.-crownGather(t));
}
float crownWrapProgress(float t,float layer){
 float start=${f(CROWN_TIMING.wrapStart)}+layer*${f(CROWN_TIMING.wrapStagger)};
 return smoothstep(start,start+${f(CROWN_TIMING.wrapDuration)},t);
}
float crownWrapHead(float h,float t,float layer){
 float progress=crownWrapProgress(t,layer),head=1.-progress;
 return exp(-pow((h-head)/.044,2.))*(1.-smoothstep(.94,1.,progress));
}
float crownWrapLight(float h,float t,float layer){
 float start=${f(CROWN_TIMING.wrapStart)}+layer*${f(CROWN_TIMING.wrapStagger)};
 float head=1.-crownWrapProgress(t,layer);
 float grown=smoothstep(head-.008,head+.032,h);
 float caps=smoothstep(0.,.025,h)*(1.-smoothstep(.988,1.,h));
 return grown*caps*smoothstep(start,start+.45,t)*(.82+crownWrapHead(h,t,layer)*.65);
}
`;
