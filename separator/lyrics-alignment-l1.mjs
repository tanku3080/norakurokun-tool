// L1 diagnostic only: never modifies audio, notes, chart or ASR lyrics.
function normalize(text){return String(text).normalize("NFKC").toLowerCase().replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96)).replace(/’/g,"'")}

export function tokens(text){return normalize(text).match(/[ぁ-ゖ][ゃゅょぁぃぅぇぉゎ]?|ー|[\p{Script=Latin}\p{N}]+(?:'[\p{Script=Latin}\p{N}]+)*|[\p{L}\p{N}]/gu)||[]}

export function moraCount(text){const t=tokens(text);return t.length&&t.every(x=>/^[ぁ-ゖー]+$/.test(x))?t.length:null}

export function parseInput(text,readings=""){
 const lines=String(text).split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 if(lines.length>300||String(text).length>6000||String(readings).length>6000)throw Error("歌詞・読み指定は各6000文字、歌詞は300行まで");
 const map=new Map();
 for(const row of String(readings).split(/\r?\n/)){
  if(!row.trim())continue;const m=row.match(/^\s*(\d+)\s*[:：]\s*(.+)$/);
  if(!m||+m[1]<1||+m[1]>lines.length||map.has(+m[1]))throw Error("読み指定は重複しない歌詞行番号:読み候補 の形式");
  const alternatives=m[2].split(/[|｜]/).map(x=>x.trim()).filter(Boolean);
  if(!alternatives.length||alternatives.length>4||alternatives.some(x=>moraCount(x)===null))throw Error("読み候補はかなで1～4個指定");map.set(+m[1],alternatives);
 }
 return lines.map((display,i)=>({line:i+1,display,role:"unknown",alternatives:[...new Set([display,...(map.get(i+1)||[])])]}))
}

function tokenCost(a,b){
 if(a===b)return 0;const kana=x=>/^[ぁ-ゖー]+$/.test(x),plain=x=>x.normalize("NFD").replace(/[\u3099\u309a]/g,"");return kana(a)&&kana(b)&&plain(a)===plain(b)?.65:1.8
}

export function alignLyrics(lines,lyrics,notes){
 const observed=[];
 for(const l of lyrics||[])for(const w of l.words||[]){
  if(!Number.isFinite(w.start)||!Number.isFinite(w.end)||w.start<0||w.end<=w.start)continue;
  for(const token of tokens(w.text))observed.push({token,start:w.start,end:w.end});
 }
 observed.sort((a,b)=>a.start-b.start||a.end-b.end);
 const graph=[{pred:[],token:null}],variants=[];let join=0;
 for(const line of lines){
  const exits=[];
  for(const text of line.alternatives){
   const id=variants.length;variants.push({line:line.line,text});let p=join;
   for(const token of tokens(text)){graph.push({pred:[p],token,variant:id});p=graph.length-1}
   if(p!==join)exits.push(p);
  }
  if(exits.length){graph.push({pred:exits,token:null});join=graph.length-1}
 }
 const cols=observed.length+1,cells=graph.length*cols;
 if(cells>12000000)throw Error("照合データが大きすぎます。歌詞を分割して確認してください");
 const cost=new Float32Array(cells),back=new Int32Array(cells);back[0]=-1;
 for(let j=1;j<cols;j++){cost[j]=j;back[j]=j-1}
 for(let i=1;i<graph.length;i++){
  const node=graph[i],row=i*cols;
  for(let j=0;j<cols;j++){
   let best=Infinity,prev=-1;
   if(node.token===null){for(const p of node.pred){const k=p*cols+j;if(cost[k]<best){best=cost[k];prev=k}}}
   else{const p=node.pred[0]*cols+j;if(j){best=cost[p-1]+tokenCost(node.token,observed[j-1].token);prev=p-1}
    if(cost[p]+1<best){best=cost[p]+1;prev=p}
    if(j&&cost[row+j-1]+1<best){best=cost[row+j-1]+1;prev=row+j-1}}
   cost[row+j]=best;back[row+j]=prev;
  }
 }
 const byLine=new Map(),extra=[];let k=join*cols+cols-1;
 while(k>0){
  const p=back[k],i=Math.floor(k/cols),j=k%cols,pi=Math.floor(p/cols),pj=p%cols,node=graph[i];
  if(i===pi&&j>pj)extra.push(observed[j-1]);
  else if(node.token!==null&&i!==pi){
   const v=variants[node.variant];if(!byLine.has(v.line))byLine.set(v.line,{variant:v.text,matches:[]});
   const o=j>pj?observed[j-1]:null,d=o?tokenCost(node.token,o.token):Infinity;
   if(o&&d>.65)extra.push(o);
   byLine.get(v.line).matches.push({token:node.token,status:d===0?"text-match":d<=.65?"near":"unconfirmed",...(d<=.65?{start:o.start,end:o.end}:{})});
  }
  if(p<0||p>=k)throw Error("照合経路が不正です");k=p;
 }
 const result=lines.map(line=>{
  const selected=byLine.get(line.line),matched=(selected?.matches||tokens(line.display).map(token=>({token,status:"unconfirmed"}))).slice().reverse();
  const evidence=matched.filter(t=>t.status!=="unconfirmed"),start=evidence.length?Math.min(...evidence.map(x=>x.start)):null,end=evidence.length?Math.max(...evidence.map(x=>x.end)):null;
  const exact=matched.filter(x=>x.status==="text-match").length,near=matched.filter(x=>x.status==="near").length;
  const count=start===null?null:(notes||[]).filter(n=>Number.isFinite(n.start)&&Number.isFinite(n.end)&&n.end>start&&n.start<end).length;
  return {line:line.line,display:line.display,role:line.role,selectedText:selected?.variant??line.display,moraCount:moraCount(selected?.variant??line.display),start,end,exact,near,unconfirmed:matched.length-exact-near,tokenCount:matched.length,notes:count,tokens:matched}
 });
 return {method:"asr-text-post-alignment",timing:"observed-word-intervals-not-phoneme-timestamps",lines:result,extra:extra.reverse(),matched:result.reduce((n,r)=>n+r.exact,0),unconfirmed:result.reduce((n,r)=>n+r.unconfirmed,0)}
}
