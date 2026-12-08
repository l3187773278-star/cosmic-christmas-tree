import assert from 'node:assert/strict';
import { getCrownState, CROWN_TIMING as k } from '../crown-transition.js';

assert.equal(getCrownState(7).phase, 'waiting');
assert.equal(getCrownState(9).phase, 'ascending');
assert.equal(getCrownState(11.5).phase, 'gathering');
assert.equal(getCrownState(12.5).phase, 'spreading');
assert.equal(getCrownState(15).phase, 'formed');
const peak=getCrownState(k.gatherEnd);
assert.equal(peak.flash,1);
assert.equal(peak.spread,0);
assert.equal(peak.galaxy,0);
assert.equal(peak.centerY,k.apexY);
assert.equal(peak.radius,0);
const end=getCrownState(k.galaxyEnd);
assert.equal(end.spread,1);
assert.equal(end.flash,0);
assert.equal(end.centerY,k.orbY);
assert.ok(Math.abs(end.radius-k.radius)<1e-12);
let previous=getCrownState(0);
for(let i=1;i<=1800;i++){
  const current=getCrownState(i/100);
  for(const field of ['flight','gather','spread','galaxy']){
    assert.ok(current[field]>=previous[field],`${field} went backwards`);
    assert.ok(current[field]>=0&&current[field]<=1);
  }
  assert.ok(current.radius>=0&&Number.isFinite(current.radius));
  assert.ok(current.spread===0||current.gather===1,'Orb expanded before ribbon gathered');
  assert.ok(current.galaxy===0||current.spread>0,'Inner galaxy appeared before expansion');
  previous=current;
}
assert.ok(peak.flash>getCrownState(11.7).flash&&peak.flash>getCrownState(12).flash);
for(const field of ['flight','gather','spread','flash','galaxy','radius'])assert.equal(getCrownState(0)[field],0);
console.log('Crown timing passed: ascent, peak, expansion, monotonic progress and settled endpoints.');
