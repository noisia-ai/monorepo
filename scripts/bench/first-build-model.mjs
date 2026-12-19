// Advance a virtual provider clock. No sleeping and no provider clients.
export function pacedSeconds(count, cost, latency, {rps,tokens,concurrency}) {
  if (![count,cost,rps,tokens,concurrency].every(Number.isSafeInteger) ||
      count<0 || cost<1 || tokens<cost || rps<1 || concurrency<1) throw Error("invalid rate");
  const limit=Math.min(rps,Math.floor(tokens/cost));
  let finish=0,now=0;
  const starts=[],free=[];
  for(let i=0;i<count;i++){
    now=Math.max(now,i>=limit?starts[i%limit]+1000:0,free[i%concurrency]??0);
    starts[i%limit]=now;
    free[i%concurrency]=now+latency;
    finish=Math.max(finish,now+latency);
  }
  return finish/1000;
}

export function model(roots,measured,limits,{voyageTpm=9_000_000}={}) {
  if(![100_000,1_000_000].includes(roots))throw Error("unsupported size");
  const factor=roots/100000;
  const budgets=factor===1?[3,1,8,12,25,10,2]:[10,5,25,15,30,12,3];
  const batches=Math.ceil(Math.min(roots,150000)*27/110000);
  const workers=Array(8).fill(0);
  for(let i=0;i<batches;i++){
    const first=workers.indexOf(Math.min(...workers));
    workers[first]+=30+(i*17)%41;
  }
  const jev=cost=>pacedSeconds(roots,cost,60,{rps:limits.requests_per_second,tokens:limits.input_tokens_per_second,
    concurrency:limits.max_in_flight});
  const voyage=pacedSeconds(Math.ceil(roots*2.6/107),29751,640,{rps:1000,tokens:Math.floor(voyageTpm/60),concurrency:8});
  const rows=[];
  function add(stage,names,seconds,bottleneck){
    const runner=names.reduce((total,name)=>{
      const row=measured.find(r=>r.stage===name);
      if(!row || !Number.isFinite(row.seconds+row.idle))throw Error("missing clock "+name);
      return total+row.seconds+row.idle;
    },0)*factor;
    const minutes=(seconds+runner)/60,budget=budgets[rows.length];
    rows.push({stage,runner,provider:seconds,minutes,budget,percent:100*minutes/budget,bottleneck});
  }
  add("Importación",["import"],0,"Registro del cierre, sin subida");
  add("Preparación",["preparation"],0,"Normalización sintética");
  add("Vectores",["vectors"],voyage,"Cuota supuesta de Voyage");
  add("Mapa",["map"],Math.max(...workers)+624,"Consolidación global de 624 s");
  // Separate passes today. 2,760 is the midpoint of 1,770–3,750. Also report the one-pass alternative.
  add("Clasificación y escucha",["classification","listening"],jev(2900)+jev(2760),"Tokens de entrada de JEV");
  add("Borrador",["study"],0,"Agrupación de respuestas guardadas");
  add("Proyección",["projection"],0,"Agregación local, sin publicación externa");
  const machine=rows.reduce((sum,r)=>sum+r.minutes,0);
  return {roots,rows,machine,withReview:machine+90,joined:machine+(jev(3500)-jev(2900)-jev(2760))/60,
    over:rows.filter(r=>r.percent>100).map(r=>r.stage)};
}

export function table({roots,rows,machine,withReview,joined,over}) {
  return [
    "### "+roots+" raíces "+(roots===100000?"(runner y simulación)":"(extrapolación)"),
    "| Etapa | Runner s | Proveedor simulado s | min | Objetivo min | % objetivo | Cuello o alcance |",
    "|---|---:|---:|---:|---:|---:|---|",
    ...rows.map(r=>"| "+[r.stage,r.runner.toFixed(3),r.provider.toFixed(2),r.minutes.toFixed(2),r.budget,r.percent.toFixed(1),r.bottleneck].join(" | ")+" |"),
    "Máquina en serie "+machine.toFixed(2)+" min. Con 90 min de revisión "+withReview.toFixed(2)+" min. "+
      (withReview>180?"Excede tres horas.":"Dentro de tres horas en este modelo.")+" Sobre presupuesto por etapa · "+(over.join(", ")||"ninguna")+".",
    "Con una pasada conjunta de 3500 tokens serían "+joined.toFixed(2)+" min de máquina.",
  ].join("\n");
}
