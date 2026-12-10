// No user media: use synthetic speech, require non-empty timestamped lyrics.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {chromium} from 'playwright';
import {execFileSync} from 'node:child_process';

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
 // Ensure the new HTML does not request old worker or entry module URLs.
 await page.route(/\/separator\/(app|worker|transcribe)\.mjs(?:\?|$)/,route=>route.abort());
 await page.goto('http://127.0.0.1:'+server.address().port+'/separator/index.html');
 // Speech fixture produced locally by eSpeak; no external user media.
 const wav=execFileSync('espeak-ng',['-v','en-us','-s','125','--stdout','Hello world. This is a test of the karaoke system.'],{maxBuffer:2*1024*1024});
 await page.locator('#language').selectOption('english');
 await page.locator('#model').selectOption('base');
 await page.locator('#media').setInputFiles({name:'test.wav',mimeType:'audio/wav',buffer:wav});
 await page.getByText('既知の歌詞で照合する（任意・診断用）',{exact:true}).click();
 await page.locator('#knownLyrics').fill('Hello world.\nThis is a test of the karaoke system.');
 await page.locator('#consent').check();
 await page.locator('#start').click();
 await page.waitForFunction(()=>{const s=document.querySelector('#status').textContent;return s.startsWith('変換完了')||s.includes('失敗')||s.includes('開始できません');},{},{timeout:12*60*1000});
 const status=await page.locator('#status').textContent();
 assert.ok(status.startsWith('変換完了'),status);
 for(const name of ['accompaniment.mp3']){
   const data=await page.locator('a[download="'+name+'"]').evaluate(async a=>Array.from(new Uint8Array(await (await fetch(a.href)).arrayBuffer()).slice(0,8)));
   assert.ok(data.length>2);
   assert.ok((data[0]===255&&(data[1]&224)===224)||(data[0]===73&&data[1]===68&&data[2]===51),name+' is not MP3');
 }
 assert.equal(await page.locator('a[download="vocals.mp3"]').count(),0);assert.equal(await page.locator('a[download="melody.mid"]').count(),0);
 for(const name of ['lyrics.json','chart.json'])assert.equal(await page.locator('a[download="'+name+'"]').count(),1);
 const lyric=await page.locator('a[download="lyrics.json"]').evaluate(async a=>await (await fetch(a.href)).json());
 const chart=await page.locator('a[download="chart.json"]').evaluate(async a=>await (await fetch(a.href)).json());
 assert.equal(chart.reference.origin,'vocal-frames');assert.equal(chart.reference.hopMs,10);assert.ok(chart.reference.cents.some(Number.isFinite));assert.ok(Math.abs(chart.reference.cents.length-Math.ceil(chart.duration*100))<=1);
 assert.equal(await page.locator('#alignmentPanel').isVisible(),true);
 assert.equal(await page.locator('#alignmentRows p').count(),2);
 assert.match(await page.locator('#alignmentStatus').textContent(),/文字一致 [1-9]\d*／/);
 assert.equal(lyric.timeUnit,'seconds');assert.deepEqual(lyric.lyrics,chart.lyrics);
 assert.ok(lyric.lyrics.length>0,'speech fixture yielded empty lyrics');
 assert.ok(lyric.lyrics.every(l=>l.text.trim()&&l.start>=0&&l.end>l.start&&l.end<=chart.duration+.002));
 assert.equal(await page.locator('#lyricsPreview .edit-lyric').count(),lyric.lyrics.length);
 assert.ok(await page.locator('#lyricsPreview textarea').first().inputValue());
 assert.ok(lyric.lyrics.some(l=>l.words.length>0),'expected word timestamps');
 assert.equal(await page.locator('#outputs audio').count(),1);
 assert.ok(lyric.lyrics.some(l=>/hello|world|test|karaoke|system/i.test(l.text)),JSON.stringify(lyric.lyrics));
 await page.locator('#saveEdits').click();const edited=await page.locator('a[download="chart.json"]').evaluate(async a=>await (await fetch(a.href)).json());assert.deepEqual(edited.reference,chart.reference);assert.equal(await page.locator('a[download="melody.mid"]').count(),0);
 console.log('Real browser speech recognition, nonempty timed lyrics, one audio output, versioned modules: PASS');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
