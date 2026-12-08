import {test} from 'node:test';import assert from 'node:assert/strict';import {simplifyNotes,createPitchFilter,judgePitch} from './assist-v5.mjs';
const note=(start,end,midi)=>({start,end,midi});
test('merge neighboring short ornaments, discard isolated spikes, keep long distinct pitches and rests',()=>{
 const original=[note(1,1.5,69),note(1.52,1.66,70),note(1.69,2.2,69),note(2.22,2.34,45),note(2.36,2.8,69),note(3,3.5,72),note(4,4.1,60),note(8,8.5,67)];
 const easy=simplifyNotes(original,'easy');assert.deepEqual(easy,[note(1,2.8,69),note(3,3.5,72),note(8,8.5,67)]);assert.equal(original[1].midi,70);assert.deepEqual(simplifyNotes(original,'original'),original);
 assert.deepEqual(simplifyNotes([note(1,1.14,67),note(1.2,1.36,68)],'easy'),[note(1,1.36,68)]);
 assert.deepEqual(simplifyNotes([note(1,1.4,60),note(1.42,1.9,62)],'easy'),[note(1,1.4,60),note(1.42,1.9,62)]);
});
test('ignore isolated input spike, accept sustained changes, do not hide prolonged silence',()=>{
 const f=createPitchFilter();assert.equal(f.push(69).pitch,69);assert.equal(f.push(81).omit,true);assert.equal(f.push(69).pitch,69);
 assert.equal(f.push(74).omit,true);assert.equal(f.push(74.1).pitch,74.1);
 assert.equal(f.push(null).omit,true);assert.equal(f.push(null).omit,true);assert.equal(f.push(null).omit,false);
 assert.equal(judgePitch(note(1,2,69),null,'easy',true,false),'miss');assert.equal(judgePitch(note(1,2,69),null,'easy',true,true),null);
 assert.equal(judgePitch(note(1,2,69),69.9,'easy',false),'match');assert.equal(judgePitch(note(1,2,69),69.9,'normal',false),'miss');assert.equal(judgePitch(note(1,2,69),57,'easy',true),'match');assert.equal(judgePitch(note(1,2,69),57,'easy',false),'miss');
 const original=createPitchFilter('original');assert.equal(original.push(null).omit,false);assert.equal(original.push(81).pitch,81);
});
