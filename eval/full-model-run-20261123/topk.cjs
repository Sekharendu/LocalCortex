const fs=require('fs');const jl=p=>fs.readFileSync(p,'utf8').split('\n').filter(Boolean).map(l=>JSON.parse(l));
const C=new Map(jl('candidates.jsonl').map(c=>[c.id,c]));const S=new Map(jl('scores.jsonl').map(s=>[s.id,s]));
const P=jl('prompts.jsonl');const K=[1,3,5,10,20];
const agg={};let mismatch=0,checked=0,excluded=0;
function add(g,o,rank){const a=(agg[g]??={});const c=(a[o]??={n:0,rr:0,hit:Object.fromEntries(K.map(k=>[k,0]))});c.n++;if(rank){c.rr+=1/rank;for(const k of K)if(rank<=k)c.hit[k]++}}
for(const p of P){const c=C.get(p.id),s=S.get(p.id);const rel=new Set(p.relevant??[]);
 const search=c.hybrid.map(String);const sc=s.scores;
 const rer=[...search].sort((a,b)=>sc[b]-sc[a]);
 const rr=Object.fromEntries(rer.map((x,i)=>[x,i+1])),sr=Object.fromEntries(search.map((x,i)=>[x,i+1]));
 const blend=[...search].sort((a,b)=>(0.5/(60+rr[b])+0.5/(60+sr[b]))-(0.5/(60+rr[a])+0.5/(60+sr[a]))||sr[a]-sr[b]);
 if(p.order==='blend'&&p.top10){checked++;if(blend.slice(0,10).join()!==p.top10.map(String).join())mismatch++}
 if(!rel.size){excluded++;continue}
 const groups=['All',p.set.startsWith('qasper')?'QASPER':'Ordinary PDFs',p.source==='qasper'?null:'  '+p.source].filter(Boolean);
 for(const [o,list] of [['search',search],['rerank',rer],['blend',blend]]){const i=list.findIndex(x=>rel.has(Number(x)));for(const g of groups)add(g,o,i<0?0:i+1)}}
console.log(`blend top10 matches saved prompts: ${checked-mismatch}/${checked}; excluded (no labelled answer chunk): ${excluded}`);
const pct=(x,n)=>(100*x/n).toFixed(1);
for(const g of ['All','QASPER','Ordinary PDFs','  financebench','  tat','  feta','  nq']){const a=agg[g];if(!a)continue;console.log(`\n${g.trim()} (n=${a.search.n})\n| order | R@1 | R@3 | R@5 | R@10 | R@20 | MRR |\n|---|---|---|---|---|---|---|`);
 for(const o of ['search','rerank','blend']){const c=a[o];console.log(`| ${o} | ${K.map(k=>pct(c.hit[k],c.n)).join(' | ')} | ${(c.rr/c.n).toFixed(3)} |`)}}
