import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {chromium} from 'playwright';
const dir=path.dirname(fileURLToPath(import.meta.url));
const root=await mkdtemp(path.join(tmpdir(),'norakuro-mic-'));
function wave(seconds,amplitude=.2,hz=440){
 const rate=48000,n=rate*seconds,b=Buffer.alloc(44+n*2);
 b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);
 for(let i=0;i<n;i++)b.writeInt16LE(Math.round(amplitude*32767*Math.sin(2*Math.PI*hz*i/rate)),44+2*i);
 return b;
}
const server=createServer(async(req,res)=>{
 try{const name=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';if(!/^[a-zA-Z0-9._-]+$/.test(name))throw Error();
 const types={'.html':'text/html','.mjs':'text/javascript','.css':'text/css'};
 res.writeHead(200,{'Content-Type':types[path.extname(name)]||'application/octet-stream'});res.end(await readFile(path.join(dir,name)));
 }catch{res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
 const mic=path.join(root,'mic.wav');await writeFile(mic,wave(10,.2,220));
 browser=await chromium.launch({headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture='+mic]});
 const page=await browser.newPage({permissions:['microphone']});page.on('pageerror',e=>console.error(e.message));
 await page.goto('http://127.0.0.1:'+server.address().port);
 const audio=wave(8,0.04);
 const chart=Buffer.from(JSON.stringify({version:1,timeUnit:'seconds',duration:8,notes:[{start:.3,end:1,midi:69},{start:1,end:1.14,midi:70},{start:1.14,end:3,midi:69},{start:3,end:7,midi:72}],lyrics:[{start:0,end:3,text:'テスト',words:[]},{start:3,end:7,text:'次の歌詞',words:[]}]}));
 const head=Buffer.from(JSON.stringify({version:1,title:'CI test',audioName:'accompaniment.wav',audioLength:audio.length,chartLength:chart.length}));
 const prefix=Buffer.alloc(8);prefix.write('NRK1');prefix.writeUInt32BE(head.length,4);
 await page.locator('#bundle').setInputFiles({name:'karaoke.nrk',mimeType:'application/octet-stream',buffer:Buffer.concat([prefix,head,chart,audio])});
 await page.waitForFunction(()=>!document.querySelector('#start').disabled,{},{timeout:15000});
 assert.equal(await page.locator('#songTitle').textContent(),'CI test');
 assert.match(await page.locator('#assistInfo').textContent(),/旧素材.*表示 2本/);
 assert.equal(await page.locator('#scoring').isChecked(),true);assert.equal(await page.locator('#preset').count(),0);await page.locator('#scoring').uncheck();assert.equal(await page.locator('#scorePanel').isVisible(),false);
 await page.locator('#start').click();await page.waitForFunction(()=>document.querySelector('#audio').currentTime>1.5);assert.equal(await page.locator('#score').textContent(),'--点');assert.match(await page.locator('#micStatus').textContent(),/音程検出中/);
 const practiceYellow=await page.locator('#pitch').evaluate(c=>{const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let count=0;for(let i=0;i<d.length;i+=4)if(d[i]===246&&d[i+1]===217&&d[i+2]===78)count++;return count>c.height*4;});assert.ok(practiceYellow,'practice must color matched guide');await page.locator('#stop').click();await page.waitForFunction(()=>document.querySelector('#stop').disabled);await page.locator('#audio').evaluate(a=>a.currentTime=0);
 await page.locator('#scoring').check();assert.equal(await page.locator('#scorePanel').isVisible(),true);
 await page.getByText('音程バーの時刻補正（任意）',{exact:true}).click();await page.locator('#guideOffset').fill('200');await page.locator('#guideOffset').dispatchEvent('change');await page.locator('#guideEnd').fill('2');await page.locator('#guideEnd').dispatchEvent('change');assert.match(await page.locator('#assistInfo').textContent(),/表示 1本/);await page.locator('#bundle').setInputFiles({name:'second.nrk',mimeType:'application/octet-stream',buffer:Buffer.concat([prefix,head,chart,audio])});await page.waitForFunction(()=>!document.querySelector('#start').disabled,{},{timeout:15000});assert.equal(await page.locator('#guideOffset').inputValue(),'0');assert.equal(await page.locator('#guideEnd').inputValue(),'');assert.match(await page.locator('#assistInfo').textContent(),/表示 2本/);
 await page.locator('#key').selectOption('3');await page.locator('#applyKey').click();await page.waitForFunction(()=>document.querySelector('#keyStatus').textContent.startsWith('適用キー'),{},{timeout:90000});
 const shifted=await page.locator('#audio').evaluate(async a=>{const ctx=new OfflineAudioContext(1,1,16000),b=await ctx.decodeAudioData(await (await fetch(a.src)).arrayBuffer());const v=b.getChannelData(0);let crossings=0;for(let i=16001;i<32000;i++)if(v[i-1]<0&&v[i]>=0)crossings++;return {duration:b.duration,hz:crossings};});assert.ok(Math.abs(shifted.duration-8)<.02);assert.ok(Math.abs(shifted.hz-523)<15,JSON.stringify(shifted));
 await page.locator('#key').selectOption('0');await page.locator('#applyKey').click();await page.waitForFunction(()=>document.querySelector('#keyStatus').textContent==='適用キー 0');await page.waitForFunction(()=>!document.querySelector('#start').disabled);
 await page.locator('#difficulty').selectOption('original');assert.match(await page.locator('#assistInfo').textContent(),/表示 4本/);
 await page.locator('#difficulty').selectOption('easy');
 await page.locator('#start').click();
 assert.equal(await page.locator('#difficulty').isDisabled(),true);assert.equal(await page.locator('#guideOffset').isDisabled(),true);
 await page.waitForFunction(()=>document.querySelector('#audio').currentTime>1.5,{},{timeout:15000});
 assert.equal(await page.locator('#currentLyric').textContent(),'テスト');
 const early=parseInt(await page.locator('#score').textContent(),10);assert.ok(early>65,'expected matching pitch one octave lower: '+early);assert.ok(parseInt(await page.locator('#pitchScore').textContent(),10)>95);assert.equal(await page.locator('#pitchHint').textContent(),'音名一致');
 await page.waitForFunction(()=>document.querySelector('#audio').currentTime>4.5,{},{timeout:10000});
 assert.equal(await page.locator('#currentLyric').textContent(),'次の歌詞');
 const later=parseInt(await page.locator('#score').textContent(),10);assert.ok(later<early,'expected mismatching pitch: '+later);
 assert.ok(parseInt(await page.locator('#pitchScore').textContent(),10)<90);assert.ok(parseInt(await page.locator('#coverageScore').textContent(),10)>70);assert.match(await page.locator('#stabilityScore').textContent(),/^\d+%$/);assert.match(await page.locator('#expressionScore').textContent(),/^\d+%$/);
 assert.equal(await page.locator('#note').textContent(),'A');assert.equal(await page.locator('#actualNote').textContent(),'実際の高さ：A3');
 const colors=await page.locator('#pitch').evaluate(c=>{const {data}=c.getContext('2d').getImageData(0,0,c.width,c.height);let red=false,yellow=false,cyan=false;for(let i=0;i<data.length;i+=4){if(data[i]===233&&data[i+1]===106&&data[i+2]===96)red=true;if(data[i]===246&&data[i+1]===217&&data[i+2]===78)yellow=true;if(data[i]===98&&data[i+1]===228&&data[i+2]===241)cyan=true;}return{red,yellow,cyan};});
 assert.ok(colors.red&&colors.yellow&&colors.cyan,JSON.stringify(colors));
 await page.locator('#stop').click();
 await page.waitForFunction(()=>document.querySelector('#stop').disabled,{},{timeout:5000});
 assert.equal(await page.locator('#audio').evaluate(a=>a.paused),true);assert.match(await page.locator('#scoreLabel').textContent(),/途中/);
 console.log('AudioWorklet A3 input matches A4 guide, different note misses, separate scores and colors: PASS');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));await rm(root,{recursive:true,force:true});}
