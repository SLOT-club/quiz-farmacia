// Test sincronizzazione con un finto extendsclass (nessuna richiesta reale)
const {chromium}=require('playwright');
const URL='file://'+require('path').resolve(__dirname,'../index.html');
const store={addeaae:'{"box":{},"due":{},"seen":{},"wrong":{},"stats":{},"streak":0,"last":"","who":"Laura Russo","code":"ex:addeaae","intro":"2026-11-30"}'};
let failGet=false, puts=0, gets=0;
const ok=(c,m)=>console.log((c?'PASS ':'FAIL ')+m);
async function device(b,name,initLS){
  const ctx=await b.newContext(); const p=await ctx.newPage();
  p.on('pageerror',e=>console.log(name,'PAGEERROR',e.message));
  await ctx.route(/extendsclass\.com|jsonblob\.com|kvdb\.io/,async r=>{
    const u=r.request().url(), m=r.request().method(), id=u.split('/').pop();
    if(!u.includes('extendsclass')) return r.fulfill({status:403,body:''});
    if(m==='GET'){ gets++; if(failGet) return r.fulfill({status:503,body:'<html>503</html>'});
      if(!(id in store)) return r.fulfill({status:404,body:'{"status":1}'});
      return r.fulfill({status:200,headers:{'access-control-allow-origin':'*'},body:store[id]+'<!doctypehtml><html>junk</html>'}) }
    if(m==='PUT'){ puts++; store[id]=r.request().postData(); return r.fulfill({status:200,headers:{'access-control-allow-origin':'*'},body:'{"status":0}'}) }
    if(m==='POST') return r.fulfill({status:503,body:'busy'});
    return r.fulfill({status:200,headers:{'access-control-allow-origin':'*','access-control-allow-methods':'GET,PUT,POST','access-control-allow-headers':'content-type'},body:''});
  });
  if(initLS) await ctx.addInitScript(v=>{ if(!localStorage.getItem('fp:v1')) localStorage.setItem('fp:v1',v) },initLS);
  await p.goto(URL); await p.waitForTimeout(1200); await p.click('#splashGo'); await p.waitForTimeout(200);
  return {p,ctx};
}
async function answerN(p,n,right){ // risponde a n domande di "Allenati 25 a caso"
  await p.evaluate(()=>go('study',{t:null,random:true}));
  for(let k=0;k<n;k++){
    const j=await p.evaluate(()=>DB.q[cur.list[cur.i]][2]);
    const pick= right? j : (j+1)%(await p.$$eval('.opt',x=>x.length));
    await p.click(`.opt[data-j="${pick}"]`);
    const s=await p.$('#sapevo'); if(s) await s.click();
    await p.click('#nb');
  }
  await p.click('#stop'); await p.waitForTimeout(500); // summary() -> sync
}
const tot=p=>p.evaluate(()=>DB.topics.map(t=>statTot(t.id)).reduce((a,b)=>({v:a.v+b.v,e:a.e+b.e}),{v:0,e:0}));
const remote=()=>JSON.parse(store.addeaae);
(async()=>{
  const b=await chromium.launch();
  // 1. Dispositivo A: 10 giuste + 5 sbagliate -> salvato online in formato v2
  const A=await device(b,'A');
  await answerN(A.p,10,true); await answerN(A.p,5,false);
  let R=remote(); ok(R.v===2 && R.q.replace(/\./g,'').length===15*8, 'A: online contiene 15 domande in formato compatto');
  ok(JSON.stringify(await tot(A.p))==='{"v":15,"e":5}','A: statistiche 15 risposte / 5 errori');
  await A.p.evaluate(()=>go('home')); ok((await A.p.innerText('#syncinfo')).includes('salvati online'),'A: home mostra "salvati online"');
  // 2. Dispositivo B nuovo: riceve i progressi di A
  const B=await device(b,'B');
  ok(JSON.stringify(await tot(B.p))==='{"v":15,"e":5}','B: vede le statistiche di A');
  ok((await B.p.evaluate(()=>dueIds().length))===5,'B: ha i 5 errori di A da ripassare oggi');
  // 3. B risponde a 6 domande; A torna in primo piano e somma (non max)
  await answerN(B.p,6,true);
  await A.p.evaluate(()=>sync()); await A.p.waitForTimeout(300);
  ok(JSON.stringify(await tot(A.p))==='{"v":21,"e":5}','A: statistiche sommate con B (21/5)');
  // 4. C nuovo con servizio giù: risponde, ma NON deve sovrascrivere l'online
  failGet=true; const before=store.addeaae; const putsBefore=puts;
  const C=await device(b,'C'); await answerN(C.p,3,true);
  ok(store.addeaae===before && puts===putsBefore,'C: con lettura fallita non scrive nulla online');
  await C.p.evaluate(()=>go('home')); ok((await C.p.innerText('#syncinfo')).includes('non riuscito'),'C: avviso "salvataggio online non riuscito" visibile');
  failGet=false; await C.p.evaluate(()=>sync()); await C.p.waitForTimeout(300);
  ok(JSON.stringify(await tot(C.p))==='{"v":24,"e":5}','C: tornata la rete, unisce tutto (24/5)');
  // 5. Domanda sbagliata su A poi risolta su B più tardi: vince la più recente
  const qi=await A.p.evaluate(()=>{ const i=Object.keys(S.box).map(Number)[0]; plan(i,'no'); return i });
  await A.p.evaluate(()=>sync()); await A.p.waitForTimeout(300);
  await B.p.evaluate(()=>sync()); await B.p.waitForTimeout(300);
  await B.p.waitForTimeout(1100); await B.p.evaluate(i=>{ plan(i,'sapevo') },qi); await B.p.evaluate(()=>sync()); await B.p.waitForTimeout(300);
  await A.p.evaluate(()=>sync()); await A.p.waitForTimeout(300);
  ok(await A.p.evaluate(i=>S.box[i]===1&&S.due[i]>Date.now()+DAY*0.9,qi),'A: la risposta più recente (di B) vince, niente ripasso oggi');
  // 6. Azzera su A -> anche B si azzera e non rimette i vecchi dati
  A.p.on('dialog',d=>d.accept()); await A.p.evaluate(()=>go('stats')); await A.p.click('#rst'); await A.p.waitForTimeout(500);
  await B.p.evaluate(()=>sync()); await B.p.waitForTimeout(300);
  ok(JSON.stringify(await tot(B.p))==='{"v":0,"e":0}' && (await B.p.evaluate(()=>Object.keys(S.box).length))===0,'B: azzeramento propagato');
  await A.p.evaluate(()=>sync()); await A.p.waitForTimeout(300);
  ok((await A.p.evaluate(()=>Object.keys(S.box).length))===0,'A: dopo l\'azzeramento i vecchi dati non tornano');
  // 7. Dimensione con tutte le 7496 domande viste
  const size=await A.p.evaluate(()=>{ for(let i=0;i<DB.q.length;i++){ S.box[i]=i%7; S.due[i]=Date.now()+i*1000; S.seen[i]=1; S.wrong[i]=i%40 } return JSON.stringify(codifica()).length });
  ok(size<100000,'tutte le '+7496+' domande viste: '+(size/1024).toFixed(1)+' KB (limite 100 KB)');
  // 8. Vecchio salvataggio locale (formato precedente) viene migrato e caricato online
  store.addeaae='{"box":{},"due":{},"seen":{},"wrong":{},"stats":{}}';
  const now=Date.now(); const old=JSON.stringify({box:{5:2,9:0},due:{5:now+2*86400000,9:now},seen:{5:1,9:1},wrong:{9:1},stats:{cardio:{v:4,e:1}},streak:3,last:'2026-11-30',who:'Laura Russo',code:'ex:addeaae'});
  const D=await device(b,'D',old); await D.p.waitForTimeout(300);
  R=remote(); ok(R.v===2 && R.q.replace(/\./g,'').length===16 && Object.values(R.dev).some(s=>s.cardio&&s.cardio.v===4),'D: vecchi progressi locali migrati e salvati online');
  ok((await D.p.evaluate(()=>S.streak))===3,'D: streak conservato');
  // 9. Backup su file: export + import su dispositivo nuovo
  const exp=await D.p.evaluate(()=>JSON.stringify(S));
  store.addeaae='{}'; const E=await device(b,'E');
  await E.p.evaluate(t=>{ mergeState(JSON.parse(t)); save() },exp);
  ok(JSON.stringify(await tot(E.p))==='{"v":4,"e":1}' && (await E.p.evaluate(()=>Object.keys(S.box).length))===2,'E: import da file funziona');
  console.log('richieste: GET',gets,'PUT',puts);
  await b.close();
})();
