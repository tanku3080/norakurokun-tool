import {test} from 'node:test';import assert from 'node:assert/strict';
import {PRESETS,partialCurve,convertScore,evaluateNotes,summarize9,scoringRanges,sliceNotes} from './scoring-v9.mjs';
const fill=(n,v)=>Array(n).fill(v);
const notes=[{start:0,end:.5,midi:69},{start:.6,end:1.1,midi:72},{start:1.2,end:2.2,midi:67}];
function sing(map){const v=fill(220,null);for(const n of notes){const a=Math.round(n.start/.01),b=Math.round(n.end/.01);for(let i=a;i<b;i++)v[i]=map(n,i-a,b-a);}return v;}
test('exact singing scores near the top and silence scores zero',()=>{
 const perfect=summarize9({...evaluateNotes(notes,sing(n=>n.midi)),coverage:1});
 assert.equal(perfect.pitch,100);assert.ok(perfect.overall>=93,'perfect: '+perfect.overall);
 const silent=summarize9({...evaluateNotes(notes,fill(220,null)),coverage:0});
 assert.equal(silent.overall,0);assert.equal(silent.pitch,0);
});
test('the conversion curve gives ordinary accuracy a singable score',()=>{
 assert.equal(partialCurve(.5),1);assert.equal(partialCurve(1),.5);assert.equal(partialCurve(1.5),0);
 assert.ok(Math.abs(convertScore(60)-82)<.01);assert.equal(convertScore(0),0);assert.equal(convertScore(100),100);
 // Constant 80-cent error: partial credit per note, overall in the 70s-80s, not a failing grade.
 const off=summarize9({...evaluateNotes(notes,sing(n=>n.midi+.8)),coverage:1});
 assert.ok(off.pitch>=65&&off.pitch<=75,'pitch: '+off.pitch);
 assert.ok(off.rhythm>=95,'on-time but sharp singing keeps rhythm points');
 assert.ok(off.overall>=70,'overall: '+off.overall);
 // Precision preset is stricter on the same singing.
 const strict=summarize9({...evaluateNotes(notes,sing(n=>n.midi+.8),null,true,PRESETS.precision),coverage:1},PRESETS.precision);
 assert.ok(strict.overall<off.overall);
});
test('vibrato and shakuri are expression, not pitch errors',()=>{
 const v=sing((n,i,len)=>{
  if(n.midi===67)return n.midi+.6*Math.sin(2*Math.PI*5.5*i*.01); // 5.5 Hz vibrato, +-60 cents
  if(n.midi===72&&i<15)return n.midi-2+2*(i/15); // shakuri up from -200 cents
  return n.midi;
 });
 const r=evaluateNotes(notes,v);
 assert.equal(r.expression.vibrato,1);assert.equal(r.expression.shakuri,1);
 const s=summarize9({...r,coverage:1});
 assert.ok(s.pitch>=90,'pitch: '+s.pitch);assert.ok(s.stability>=85,'stability: '+s.stability);assert.ok(s.expression>0);
});
test('wild wobble around the target is not perfect pitch',()=>{
 const wobble=summarize9({...evaluateNotes(notes,sing((n,i)=>n.midi+Math.sin(i*1.7)*1.3)),coverage:1});
 assert.ok(wobble.pitch<85,'pitch: '+wobble.pitch);assert.ok(wobble.overall<85,'overall: '+wobble.overall);
 assert.equal(wobble.stability,0);
});
test('octave singing matches with octave folding and fails without it',()=>{
 const low=sing(n=>n.midi-12);
 assert.equal(summarize9({...evaluateNotes(notes,low,null,true),coverage:1}).pitch,100);
 assert.equal(summarize9({...evaluateNotes(notes,low,null,false),coverage:1}).pitch,0);
});
test('late onsets lose rhythm points and partial coverage is guarded',()=>{
 const late=fill(220,null);for(const n of notes){const a=Math.round(n.start/.01)+40,b=Math.round(n.end/.01);for(let i=a;i<b;i++)late[i]=n.midi;}
 const r=summarize9({...evaluateNotes(notes,late),coverage:.8});
 assert.ok(r.rhythm<=30,'rhythm: '+r.rhythm);
 const firstOnly=fill(220,null);for(let i=0;i<50;i++)firstOnly[i]=69;
 const partial=summarize9({...evaluateNotes(notes,firstOnly),coverage:.25});
 const full=summarize9({...evaluateNotes(notes,sing(n=>n.midi)),coverage:1});
 assert.ok(partial.overall<full.overall-10,'guard: '+partial.overall+' vs '+full.overall);
});

test('notes across 8s boundary and seek are retained',()=>{const n=[{start:0,end:7.8,midi:69},{start:7.9,end:8.5,midi:72},{start:8.6,end:10,midi:67}];assert.deepEqual(scoringRanges(n),[[0,780],[790,1000]]);assert.deepEqual(sliceNotes(n,800,830,800),[{start:0,end:.3,midi:72,clippedStart:true,clippedEnd:true}]);});
test('DTW cannot hide actual late onset; silence gaps cannot create vibrato',()=>{const n=[{start:0,end:1,midi:69}],v=Array.from({length:100},(_,i)=>i<40?null:69),map=Array.from({length:100},(_,i)=>Math.min(99,i+40));assert.equal(evaluateNotes(n,v,map).onsetSum,evaluateNotes(n,v).onsetSum);assert.ok(evaluateNotes(n,v,map).onsetSum<.4);const broken=Array.from({length:100},(_,i)=>i%10<5?null:69+.6*Math.sin(i*.35));assert.equal(evaluateNotes(n,broken).expression.vibrato,0);});
test('coverage guard prevents high scores for sparse singing, same note across octaves in both presets',()=>{const perfect=evaluateNotes(notes,sing(n=>n.midi-12));assert.ok(summarize9({...perfect,coverage:.1}).overall<=30);assert.equal(summarize9({...perfect,coverage:0}).overall,0);for(const p of Object.values(PRESETS))assert.equal(summarize9({...evaluateNotes(notes,sing(n=>n.midi-12+.45),null,true,p),coverage:1},p).pitch,100);});
