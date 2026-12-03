const {chromium}=require('/opt/npm-tools/node_modules/playwright');
(async()=>{const b=await chromium.launch();
 for(const [w,h,n] of [[1500,900,'d'],[390,800,'m']]){const p=await b.newPage({viewport:{width:w,height:h}});const errs=[];p.on('pageerror',e=>errs.push(String(e)));p.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
 await p.route('**/fonts.g*/**',r=>r.abort());await p.goto('http://localhost:8765/plan.html');await p.waitForTimeout(2500);
 if(n==='d'){await p.selectOption('#scn','10T B down');await p.waitForTimeout(500);
   await p.evaluate(()=>{const s=document.getElementById('scrub');s.value='300';s.dispatchEvent(new Event('input'))});await p.waitForTimeout(400);
   await p.screenshot({path:'/tmp/b1.png'});
   await p.click('#bRes');await p.click('#cmpRun');await p.waitForTimeout(6000);await p.screenshot({path:'/tmp/b2.png'});
   await p.click('.tabs2 button[data-t="data"]');await p.waitForTimeout(300);
   const [dl]=await Promise.all([p.waitForEvent('download',{timeout:15000}).catch(()=>null),p.click('#dl')]);console.log('download',dl?await dl.suggestedFilename():'none');
   console.log('data:',(await p.textContent('#resBody')).slice(0,120));}
 else{await p.screenshot({path:'/tmp/b3.png'});await p.click('#bMore');await p.waitForTimeout(300);await p.screenshot({path:'/tmp/b4.png'})}
 console.log(n,errs)}
 await b.close()})();
