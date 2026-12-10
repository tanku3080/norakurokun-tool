import test from 'node:test';
import assert from 'node:assert/strict';
import {moraCount,parseInput,alignLyrics} from './lyrics-alignment-l1.mjs';
(function(check){
 const w=(text,start,end)=>({text,start,end}),asr=(...words)=>[{words}],run=(text,words,notes=[],readings="")=>alignLyrics(parseInput(text,readings),asr(...words),notes);
 check("kana mora and kanji unknown",()=>moraCount("きゃっぷ")===3&&moraCount("終焉")===null);
 check("special reading evidence",()=>{const r=run("終焉",[w("ジエンド",2,3)],[],"1:しゅうえん|じえんど");return r.lines[0].selectedText==="じえんど"&&r.lines[0].exact===4&&r.lines[0].start===2});
 check("surface does not establish pronunciation",()=>{const r=run("終焉",[w("終焉",2,3)],[],"1:じえんど");return r.lines[0].moraCount===null&&r.lines[0].exact===2});
 check("missing response stays unconfirmed",()=>{const r=run("hey (hey)",[w("hey",1,2)]);return r.lines[0].unconfirmed===1&&r.lines[0].tokens.filter(x=>x.status==="unconfirmed").every(x=>!("start" in x))});
 check("present response kept",()=>run("hey (hey)",[w("hey",1,2),w("hey",3,4)]).lines[0].exact===2);
 check("repetition ordered",()=>{const r=run("hey\nhey",[w("hey",1,2),w("hey",5,6)]);return r.lines[0].start===1&&r.lines[1].start===5});
 check("unspoken line and adlib",()=>{const r=run("hello\nmissing\nworld",[w("hello",1,2),w("oh",3,4),w("world",5,6)]);return r.lines[1].start===null&&r.extra.some(x=>x.token==="oh")});
 check("melisma preserves all three notes",()=>{const notes=[{start:1,end:1.3,midi:60},{start:1.3,end:1.6,midi:62},{start:1.6,end:2,midi:64}],before=JSON.stringify(notes);const r=run("あ",[w("あ",1,2)],notes);return r.lines[0].notes===3&&JSON.stringify(notes)===before});
 check("no timestamps invented",()=>{const r=run("あいう",[]);return r.lines[0].start===null&&r.lines[0].notes===null&&r.lines[0].unconfirmed===3});
 check("same sound different kanji not claimed",()=>run("橋",[w("箸",1,2)]).lines[0].unconfirmed===1);
 check("near kana distinct",()=>run("か",[w("が",1,2)]).lines[0].near===1);
 check("multiple mora one note",()=>run("あいう",[w("あいう",1,2)],[{start:1,end:2,midi:60}]).lines[0].notes===1);
 check("invalid reading rejected",()=>{try{parseInput("あ","2:あ");return false}catch{return true}});
})((name,fn)=>test(name,()=>assert.ok(fn())));
