// Real seconds map to the existing scene clock, keeping every linked effect in sync.
export const SEQUENCE_KEYS = Object.freeze([
  [0,0],[.32,1.9],[1.45,3.8],[2.65,6.3],
  [5,11.2],[5.35,11.85],[6.7,14.5],[10.7,25.6],
]);
export const INTRO_TIMING = Object.freeze({blastStart:.32,flashPeak:.36,flashWidth:.11,end:2.1});

export function getSceneTime(elapsed) {
  const t=Math.max(0,elapsed);
  for(let i=1;i<SEQUENCE_KEYS.length;i++){
    const [end,value]=SEQUENCE_KEYS[i],[start,previous]=SEQUENCE_KEYS[i-1];
    if(t<=end)return previous+(value-previous)*(t-start)/(end-start);
  }
  const [end,value]=SEQUENCE_KEYS.at(-1);
  return value+t-end;
}

export function getIntroState(t) {
  const k=INTRO_TIMING,age=Math.max(0,t-k.blastStart);
  const x=Math.max(0,Math.min(1,(t-.22)/.18)),charge=x*x*(3-2*x);
  const flash=Math.exp(-Math.pow((t-k.flashPeak)/k.flashWidth,2));
  const afterglow=charge*Math.exp(-Math.max(0,t-.4)*2.7);
  return {age,flash,afterglow,active:t<k.end};
}
