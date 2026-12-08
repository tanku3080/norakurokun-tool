import {test} from 'node:test';import assert from 'node:assert/strict';
import {makeLyrics,estimateNotes,makeMidi,metadataFiles,monoResample} from './metadata.mjs';
import {validateChart} from '../karaoke/core.mjs';
test('timestamped lyrics and chart use matching seconds, no invented timestamps',async()=>{
 const lyrics=makeLyrics([{timestamp:[.2,1.5],text:'テスト'},{timestamp:[2,null],text:'discard'}],2);
 assert.deepEqual(lyrics,[{start:.2,end:1.5,text:'テスト',words:[]}]);
 const notes=[{start:0,end:1,midi:69}];
 const files=metadataFiles(2,notes,lyrics,'japanese');
 const chart=validateChart(JSON.parse(await files.chart.text()));
 assert.deepEqual(chart.lyrics,JSON.parse(await files.lyrics.text()).lyrics);
 assert.equal(new TextDecoder().decode(makeMidi(notes).slice(0,4)),'MThd');
 assert.equal(monoResample({left:new Float32Array(44100),right:new Float32Array(44100)}).length,16000);
});
test('monophonic pitch estimates A4 and rejects silence',()=>{
 const input=Float32Array.from({length:16000},(_,i)=>.25*Math.sin(2*Math.PI*440*i/16000));
 const notes=estimateNotes(input);assert.ok(notes.some(n=>n.midi===69&&n.end-n.start>.5),JSON.stringify(notes));
 assert.deepEqual(estimateNotes(new Float32Array(16000)),[]);
});

test('open Whisper end timestamp uses audio end or next known timestamp, marked estimated',()=>{
 const lyrics=makeLyrics([{timestamp:[.2,null],text:'first'},{timestamp:[1.1,null],text:'last'}],2);
 assert.deepEqual(lyrics,[{start:.2,end:1.1,text:'first',words:[],endEstimated:true},{start:1.1,end:2,text:'last',words:[],endEstimated:true}]);
});
