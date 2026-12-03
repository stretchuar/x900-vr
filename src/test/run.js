// node src/test/run.js [scenario|all]  - reads the workbook like the browser does and runs a week
global.XLSX=require('/tmp/xl/node_modules/xlsx');
const fs=require('fs'),path=require('path');
const XC=require('../xcfg.js'),XS=require('../sim.js');
const raw=XC.fromXlsx(fs.readFileSync(path.join(__dirname,'../../X900_Simulator_Config.xlsx')));
const arg=process.argv[2]||'all',names=arg==='all'?XC.scenarios(raw).map(s=>s.name):[arg];
console.log('active:',XC.active(raw));
for(const n of names){const t0=Date.now();const R=XC.resolve(raw,n);const M=XS.prepare(R.cfg,R.opts);const W=XS.runWeek(M);const S=XC.summary(M,W);
  const warns=R.checks.filter(c=>c.lvl==='warn');
  console.log(`\n== ${n}  (${Date.now()-t0} ms)  plan lines ${R.stats.planLines}  demand lines ${R.stats.demandLines}  warnings ${warns.length}`);
  warns.slice(0,6).forEach(c=>console.log('   ! '+c.msg));R.checks.filter(c=>c.lvl==='info').slice(0,4).forEach(c=>console.log('   i '+c.msg));
  console.log(`   att ${(S.att*100).toFixed(1)}%  good ${S.good}/${S.plan}  scrap ${S.scrap}  CO ${S.co} (${Math.round(S.coMin)} min)  customer short ${S.short}/${S.demQty}`);
  console.log('   heads',JSON.stringify(S.heads));
  console.log('   top run%',S.util.slice(0,5).map(u=>u.id+' '+Math.round(u.run*100)+'%'+(u.noop>.05?' noop'+Math.round(u.noop*100):'')+(u.down>0?' down'+Math.round(u.down*100):'')).join(' | '));
  console.log('   customers',Object.values(S.demand).map(d=>d.part+' '+d.got+'/'+d.qty).join(' | '));
}
