// No user media: synthesize a short tone, run the deployed client path, check real MP3 output.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {chromium} from 'playwright';

const dir=path.dirname(fileURLToPath(import.meta.url));
const server=createServer(async(req,res)=>{
 try{
  const filename=new URL(req.url,'http://localhost').pathname.slice(1)||'separator/index.html';
  if(!/^(separator|karaoke)\/[a-zA-Z0-9._-]+$/.test(filename))throw Error('Invalid path');
  const data=await readFile(path.join(dir,'..',filename));
  const types={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'};
  res.writeHead(200,{'Content-Type':types[path.extname(filename)]||'application/octet-stream'});
  res.end(data);
 }catch{res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
 browser=await chromium.launch({headless:true,args:['--disable-gpu']});
 const page=await browser.newPage({acceptDownloads:true});
 page.on('console',m=>console.log('browser:',m.type(),m.text()));
 page.on('pageerror',e=>console.error('browser error:',e.message));
 page.on('requestfailed',r=>console.error('request failed:',r.url(),r.failure()?.errorText));
 await page.goto('http://127.0.0.1:'+server.address().port+'/separator/index.html');
 // PCM 16-bit mono WAV, 1 second.
 const rate=16000,n=rate,wav=Buffer.alloc(44+n*2);
 wav.write('RIFF',0);wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
 wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
 wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*2,28);wav.writeUInt16LE(2,32);
 wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(n*2,40);
 for(let i=0;i<n;i++)wav.writeInt16LE(Math.round(5000*Math.sin(2*Math.PI*440*i/rate)),44+2*i);
 await page.locator('#media').setInputFiles({name:'test.wav',mimeType:'audio/wav',buffer:wav});
 await page.locator('#consent').check();
 await page.locator('#start').click();
 await page.waitForFunction(()=>{const s=document.querySelector('#status').textContent;return s.startsWith('変換完了')||s.includes('失敗')||s.includes('開始できません');},{},{timeout:8*60*1000});
 const status=await page.locator('#status').textContent();
 assert.ok(status.startsWith('変換完了'),status);
 for(const name of ['accompaniment.mp3']){
   const data=await page.locator('a[download="'+name+'"]').evaluate(async a=>Array.from(new Uint8Array(await (await fetch(a.href)).arrayBuffer()).slice(0,8)));
   assert.ok(data.length>2);
   assert.ok((data[0]===255&&(data[1]&224)===224)||(data[0]===73&&data[1]===68&&data[2]===51),name+' is not MP3');
 }
 assert.equal(await page.locator('a[download="vocals.mp3"]').count(),0);
 for(const name of ['lyrics.json','chart.json','melody.mid'])assert.equal(await page.locator('a[download="'+name+'"]').count(),1);
 const lyric=await page.locator('a[download="lyrics.json"]').evaluate(async a=>await (await fetch(a.href)).json());
 const chart=await page.locator('a[download="chart.json"]').evaluate(async a=>await (await fetch(a.href)).json());
 assert.equal(lyric.timeUnit,'seconds');assert.deepEqual(lyric.lyrics,chart.lyrics);
 console.log('Real browser AI separation + ASR + karaoke files: PASS');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
