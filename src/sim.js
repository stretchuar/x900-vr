/* X900 shift simulator. Pure JS, no DOM. Input: config object {SheetName:[rowObjects]} as read from the config workbook.
   XSim.prepare(cfg, scenario) -> model;  XSim.runWeek(model, {until:{day,shift}, trace:{day,shift}}) -> result */
(function(root){
var DAYS=['Mon','Tue','Wed','Thu','Fri'], SH=['S1','S2','S3'];
function num(v,d){var n=parseFloat(v);return isFinite(n)?n:d}
function str(v){return v==null?'':String(v).trim()}
function rng(seed){var a=seed>>>0;return function(){a|=0;a=a+0x6D2B79F5|0;var t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
function list(cfg,n){return (cfg&&cfg[n])||[]}

function prepare(cfg,scn){
  scn=scn||{};var M={cfg:cfg,warn:[]};
  var S={};list(cfg,'Settings').forEach(function(r){S[str(r.Key)]=r.Value});M.settings=S;
  M.baseScrap=num(S['Base scrap'],1.5)/100;
  M.oven={lanes:num(S['Oven lanes'],2),pos:num(S['Oven positions per lane'],2),dwell:num(S['Oven dwell per position'],6)*60,
    trolleys:num(S['Oven trolleys owned'],8),layers:num(S['Oven trolley layers'],4),perLayer:num(S['Oven car sets per layer'],1),unload:num(S['Oven unload and return'],4)*60};
  M.shifts={};list(cfg,'Shifts').forEach(function(r){M.shifts[str(r.Day)+' '+str(r.Shift)]={net:num(r['Net minutes'],0),start:str(r.Start),end:str(r.End)}});
  M.machines={};M.order=[];
  list(cfg,'Machines').forEach(function(r){var id=str(r.MachineID);if(!id)return;
    M.machines[id]={id:id,name:str(r.Name)||id,ids3d:str(r['3D ids']).split(/[;,]/).map(str).filter(Boolean),area:str(r.Area),mode:str(r.Mode)||'Plan',
      shifts:num(r['Shifts a day'],2),ops:num(r['Operators per shift'],0),crew:str(r['Crew group'])||id,par:Math.max(1,num(r['Parallel stations'],1)),
      side:str(r['Operator side']).toUpperCase(),co:num(r['Changeover default (min)'],0),pool:str(r.Pool),opAt:str(r['Operator at (3D ids)']).split(/[;,]/).map(str).filter(Boolean)};M.order.push(id)});
  M.pools={};M.order.forEach(function(id){var p=M.machines[id].pool;if(p&&M.machines[p])(M.pools[p]=M.pools[p]||[]).push(id)});
  M.tools={};list(cfg,'Tools').forEach(function(r){var id=str(r.ToolID);if(!id)return;var t=num(r['Target CT (s)'],null),m=num(r['Measured CT (s)'],null),use=str(r['Use CT'])||'Target';
    M.tools[id]={id:id,m:str(r.MachineID),name:str(r['Tool name'])||id,ct:(use==='Measured'?(m||t):(t||m)),co:r['Changeover min']==null||r['Changeover min']===''?null:num(r['Changeover min'],0)}});
  M.parts={};list(cfg,'Parts').forEach(function(r){var id=str(r.PartID);if(id)M.parts[id]={id:id,fam:str(r.Family),name:str(r['Part name'])||id,perLayer:num(r['Car sets per trolley layer'],null)}});
  M.route={};list(cfg,'Routing').forEach(function(r){var p=str(r.PartID);if(!p)return;(M.route[p]=M.route[p]||[]).push({part:p,step:num(r.Step,0),m:str(r.MachineID),tool:str(r.ToolID),
    ct:r['CT override (s)']==null||r['CT override (s)']===''?null:num(r['CT override (s)'],null),inp:str(r['Input stock']),out:str(r['Output stock']),
    extra:str(r['Also consumes']).split(/[;,]/).map(str).filter(Boolean).map(function(x){var m=x.match(/^([^@x]+?)@([^ x]+)(?:\s*x\s*([\d.]+))?$/);return m?{k:m[2].trim()+'|'+m[1].trim(),q:num(m[3],1)}:null}).filter(Boolean)})});
  Object.keys(M.route).forEach(function(p){var rs=M.route[p].sort(function(a,b){return a.step-b.step});
    rs.forEach(function(s,i){s.outKey=s.out||('WIP:'+p+':'+s.step);s.inKey=s.inp||(i?rs[i-1].outKey:'');s.first=i===0})});
  M.bom={};list(cfg,'BOM').forEach(function(r){var p=str(r['Parent part']);if(p)(M.bom[p]=M.bom[p]||[]).push({c:str(r['Child part']),q:num(r.Qty,1)})});
  M.stocks={};list(cfg,'Stocks').forEach(function(r){var id=str(r.StockID);if(id)M.stocks[id]={id:id,name:str(r.Name)||id,start:num(r['Start (car sets per part)'],0),min:num(r.Min,0),max:r.Max==null||r.Max===''?null:num(r.Max,null)}});
  M.stockStart={};list(cfg,'StockStart').forEach(function(r){M.stockStart[str(r.StockID)+'|'+str(r.PartID)]=num(r['Start (car sets)'],0)});
  M.plan=list(cfg,'Plan').map(function(r){return {day:str(r.Day),shift:str(r.Shift),seq:num(r.Seq,0),m:str(r.MachineID),part:str(r.PartID),tool:str(r.ToolID),qty:num(r['Qty (car sets)'],0)}}).filter(function(r){return r.m&&r.qty>0});
  M.demand=list(cfg,'Demand').map(function(r){return {day:str(r.Day),shift:str(r.Shift),stock:str(r.StockID),part:str(r.PartID),qty:num(r['Qty (car sets)'],0),cust:str(r.Customer)}});
  M.levels={};list(cfg,'SkillLevels').forEach(function(r){M.levels[num(r.Level,0)]={label:str(r.Label),ct:num(r['CT factor'],1),scrap:num(r['Scrap factor'],1),co:num(r['Changeover factor'],1),next:num(r['Weeks before next level'],0)}});
  if(!M.levels[3])M.levels[3]={label:'Skilled',ct:1,scrap:1,co:1,next:0};
  // people + skills, aged to the sim week, then the labour scenario
  var sk={};list(cfg,'Skills').forEach(function(r){var p=str(r.PersonID);if(!p)return;sk[p]={};Object.keys(r).forEach(function(k){if(k!=='PersonID')sk[p][k]=num(r[k],0)})});
  var wk0=Date.parse(str(S['Sim week start date'])||'2027-01-04');
  M.people=list(cfg,'People').map(function(r){var id=str(r.PersonID);return {id:id,name:str(r.Name),shift:str(r.Shift),type:str(r.Type),home:str(r['Home MachineID']),start:str(r['Start date']),wave:str(r['Hiring wave']),sk:Object.assign({},sk[id]||{})}}).filter(function(p){return p.id});
  M.people.forEach(function(p){ // ageing: temps and new starters move up a level after the weeks in SkillLevels
    if(!/temp|new/i.test(p.type)||!p.start)return;var w=(wk0-Date.parse(p.start))/6048e5;if(!(w>0))return;
    Object.keys(p.sk).forEach(function(m){var l=p.sk[m];if(!l)return;var left=w;while(l<3&&M.levels[l]&&M.levels[l].next>0&&left>=M.levels[l].next){left-=M.levels[l].next;l++}p.sk[m]=l});p.aged=Math.round(w)});
  var mode=scn.labour||'roster';
  M.autofill=!!scn.autofill;M.tempLevel=scn.tempLevel==null?2:scn.tempLevel;M.avail=cfg.__avail||null;
  if(mode!=='roster'){var frac=mode==='share'?Math.max(0,Math.min(1,scn.frac||0)):mode==='u25'?.25:mode==='u50'?.5:1,byHome={},k=0;
    M.people.forEach(function(p){if(p.home==='FLOAT')return;var g=p.home;byHome[g]=(byHome[g]||0)+1;
      var keepTrainer=mode==='new'&&byHome[g]===1;
      if(keepTrainer){Object.keys(p.sk).forEach(function(m){if(p.sk[m])p.sk[m]=4});return}
      k++;var hit=mode==='new'||Math.floor(k*frac+1e-9)!==Math.floor((k-1)*frac+1e-9);
      if(hit){p.type='Unskilled (scenario)';p.scn=true;Object.keys(p.sk).forEach(function(m){p.sk[m]=p.sk[m]?1:0})}});}
  M.scn=mode;
  return M;
}

function ctOf(M,step){var t=M.tools[step.tool];var c=step.ct!=null?step.ct:(t&&t.ct);if(!c){c=60}return c/M.machines[step.m].par}
function stepFor(M,row){var rs=M.route[row.part]||[];for(var i=0;i<rs.length;i++)if(rs[i].m===row.m&&rs[i].tool===row.tool)return rs[i];
  for(i=0;i<rs.length;i++)if(rs[i].m===row.m)return rs[i];return null}

function newState(M){
  var st={stock:{},tool:{},oven:{lanes:[],free:M.oven.trolleys,unload:[],loading:null,lastAdd:0},rand:rng(1234)};
  for(var i=0;i<M.oven.lanes;i++)st.oven.lanes.push(new Array(M.oven.pos).fill(null));
  function init(k,p){if(!k)return;var kk=k+'|'+p;if(st.stock[kk]==null)st.stock[kk]=start(M,k,p)}
  Object.keys(M.route).forEach(function(p){M.route[p].forEach(function(s){init(s.outKey,p);
    if(s.inKey){if(s.first&&M.bom[p])M.bom[p].forEach(function(b){init(s.inKey,b.c)});else init(s.inKey,p)}
    s.extra.forEach(function(e){var a=e.k.split('|');init(a[0],a[1])})})});
  M.demand.forEach(function(d){init(d.stock,d.part)});
  return st;
}
function start(M,k,p){var s=M.stockStart[k+'|'+p];if(s!=null)return s;var d=M.stocks[k];return d?(d.start||0):0}
function stockMax(M,k){var d=M.stocks[k];return d?d.max:null}

/* crews: who works where this shift */
function avail(M,id,day,shift){var a=M.avail&&M.avail[id];return !a||!!a[day+' '+shift]}
function crews(M,day,shift,rows){
  var need={},mach={};rows.forEach(function(r){if(M.pools[r.m])M.pools[r.m].forEach(function(x){if(avail(M,x,day,shift))mach[x]=1});else if(avail(M,r.m,day,shift))mach[r.m]=1});
  Object.keys(mach).forEach(function(id){var m=M.machines[id];if(!m)return;need[m.crew]=(need[m.crew]||0)+m.ops});
  // pull/1-shift machines with demand rows count too
  var pool=M.people.filter(function(p){return p.shift===shift}),used={},out={};
  var groups=Object.keys(need).map(function(g){return {g:g,n:Math.ceil(need[g]-1e-9),ms:M.order.filter(function(id){return M.machines[id].crew===g})}});
  groups.sort(function(a,b){return b.n-a.n});
  function lv(p,ms){var b=0;ms.forEach(function(m){b=Math.max(b,p.sk[m]||0)});return b}
  groups.forEach(function(G){var c=[];
    var home=pool.filter(function(p){return !used[p.id]&&G.ms.indexOf(p.home)>=0&&lv(p,G.ms)>0}).sort(function(a,b){return lv(b,G.ms)-lv(a,G.ms)});
    home.forEach(function(p){if(c.length<G.n){c.push(p);used[p.id]=1}});
    if(c.length<G.n){pool.filter(function(p){return !used[p.id]&&lv(p,G.ms)>0}).sort(function(a,b){return (a.home==='FLOAT')-(b.home==='FLOAT')||lv(b,G.ms)-lv(a,G.ms)})
      .forEach(function(p){if(c.length<G.n){c.push(p);used[p.id]=1}})}
    var auto=0;if(M.autofill)while(c.length<G.n){auto++;var tp={id:'TMP-'+G.g+'-'+shift+'-'+auto,type:'Agency temp (auto-fill)',home:G.ms[0],sk:{},auto:true};G.ms.forEach(function(m){tp.sk[m]=M.tempLevel});c.push(tp)}
    var ctf=0,scf=0,cof=0,trainer=false;c.forEach(function(p){var L=M.levels[lv(p,G.ms)]||M.levels[3];ctf+=L.ct;scf+=L.scrap;cof+=L.co;if(lv(p,G.ms)>=4)trainer=true});
    var n=c.length;ctf=n?ctf/n:1;scf=n?scf/n:1;cof=n?cof/n:1;
    var learners=c.filter(function(p){return lv(p,G.ms)===1}).length;if(learners&&!trainer){ctf*=1.25;scf*=1.3}
    var ratio=G.n?n/G.n:1;
    out[G.g]={need:G.n,auto:auto,people:c.map(function(p){return {id:p.id,lv:lv(p,G.ms),type:p.type,home:p.home,scn:!!p.scn,auto:!!p.auto}}),ct:ctf/Math.max(.25,Math.min(1,ratio)),scrap:scf,co:cof,stopped:G.n>0&&n===0,short:Math.max(0,G.n-n)}});
  var idle=pool.filter(function(p){return !used[p.id]}).map(function(p){return p.id});
  return {groups:out,idle:idle};
}

function runShift(M,st,day,shift,trace){
  var sh=M.shifts[day+' '+shift]||{net:0},T=sh.net*60,res={day:day,shift:shift,net:sh.net,mach:{},co:[],dem:[],crew:null,trace:trace?[]:null,trolleys:trace?[]:null};
  var rows=M.plan.filter(function(r){return r.day===day&&r.shift===shift}).sort(function(a,b){return a.m<b.m?-1:a.m>b.m?1:a.seq-b.seq});
  var dem=M.demand.filter(function(r){return r.day===day&&r.shift===shift}).map(function(d){return Object.assign({acc:0,got:0,short:0},d)});
  if(!T){res.idle=true;return res}
  var C=crews(M,day,shift,rows);res.crew=C;
  var ms={};function mk(id){return ms[id]=ms[id]||{rows:[],busy:0,phase:null,st:'IDLE',t:{RUN:0,CHG:0,STARVED:0,BLOCKED:0,NOOP:0,IDLE:0,DONE:0,DOWN:0},good:0,scrap:0,plan:0,cyc:null}}
  rows.forEach(function(r){var s=stepFor(M,r);if(!s){M.warn.push('No routing step for '+r.part+' on '+r.m+' ('+r.tool+')');return}
    var R={r:r,s:s,done:0,wip:0,scrap:0};
    if(M.pools[r.m]){var mem=M.pools[r.m].filter(function(x){return avail(M,x,day,shift)});var dn=!mem.length;if(dn)mem=[M.pools[r.m][0]];
      mem.forEach(function(x){var X=mk(x);X.rows.push(R);X.plan+=r.qty;X.pool=r.m;if(dn)X.down=true})}  // pool lines are shared by the available members
    else{var X=mk(r.m);X.rows.push(R);X.plan+=r.qty;if(!avail(M,r.m,day,shift))X.down=true}});
  Object.keys(ms).forEach(function(id){res.mach[id]=ms[id]});
  var dt=10,O=M.oven,ov=st.oven;
  function key(s,part,inp){return (inp?s.inKey:s.outKey)+'|'+part}
  function have(s){var p=s.part;if(!s.extra.every(function(e){return (st.stock[e.k]||0)>=e.q}))return false;if(!s.inKey)return true;if(s.first&&M.bom[p])return M.bom[p].every(function(b){return (st.stock[s.inKey+'|'+b.c]||0)>=b.q});return (st.stock[key(s,p,1)]||0)>=1}
  function take(s){var p=s.part;s.extra.forEach(function(e){st.stock[e.k]-=e.q});if(!s.inKey)return;if(s.first&&M.bom[p]){M.bom[p].forEach(function(b){st.stock[s.inKey+'|'+b.c]-=b.q});return}st.stock[key(s,p,1)]-=1}
  function room(s){var mx=stockMax(M,s.out);return mx==null||(st.stock[key(s,s.part,0)]||0)<mx}
  for(var t=0;t<T;t+=dt){
    Object.keys(ms).forEach(function(id){var X=ms[id],m=M.machines[id],G=C.groups[m.crew]||{ct:1,scrap:1,co:1,stopped:false};
      if(X.down){X.st='DOWN';X.t.DOWN+=dt;X.cur=X.rows[0];return}
      if(m.mode==='Oven'){X.st=ovenTick(t)?'RUN':'IDLE';X.t[X.st]+=dt;return}
      if(t<X.busy){X.t[X.st]+=dt;return}
      if(X.phase){var ph=X.phase;X.phase=null;
        if(ph.k==='CHG'){st.tool[id]=ph.to}
        else{var R=ph.row;R.wip--;if(st.rand()<M.baseScrap*G.scrap){R.scrap++;X.scrap++}else{R.done++;X.good++;st.stock[key(R.s,R.r.part,0)]=(st.stock[key(R.s,R.r.part,0)]||0)+1}}}
      // the operator works the first planned line that can run: same tool first, then the next line that has material
      var busyTools={};if(X.pool)M.pools[X.pool].forEach(function(o){if(o!==id&&ms[o]){var Y=ms[o];if(st.tool[o])busyTools[st.tool[o]]=1;if(Y.phase&&Y.phase.k==='CHG')busyTools[Y.phase.to]=1}});
      var open=X.rows.filter(function(q){return q.done+q.wip<q.r.qty&&!busyTools[q.r.tool]});
      if(!open.length){X.st=X.rows.length?'DONE':'IDLE';X.t[X.st==='DONE'?'DONE':'IDLE']+=dt;X.cur=null;return}
      if(G.stopped){X.st='NOOP';X.t.NOOP+=dt;X.cur=open[0];return}
      var ok=open.filter(function(q){return have(q.s)&&room(q.s)}),same=ok.filter(function(q){return q.r.tool===st.tool[id]})[0],R=same||ok[0];
      // batch discipline: while the loaded tool still has planned work, wait for its material rather than flip tools
      // (switch only after waiting longer than the changeover, min 10 min)
      var curOpen=open.some(function(q){return q.r.tool===st.tool[id]});
      if(!same&&curOpen){var tl0=M.tools[st.tool[id]],co0=Math.max(600,((tl0&&tl0.co!=null?tl0.co:m.co)||0)*60);
        if(X.wait==null)X.wait=t;if(t-X.wait<co0)R=null}
      if(R)X.wait=null;
      if(!R){R=open.filter(function(q){return q.r.tool===st.tool[id]})[0]||open[0];X.cur=R;var why=have(R.s)?'BLOCKED':'STARVED';X.st=why;X.t[why]+=dt;return}
      X.cur=R;
      if(st.tool[id]!==R.r.tool){var tl=M.tools[R.r.tool],co=(tl&&tl.co!=null?tl.co:m.co)*60*G.co;
        if(st.tool[id]==null&&!res.firstTool)res.firstTool=1;
        if(co>0&&st.tool[id]!=null){res.co.push({m:id,t0:t,t1:t+co,from:st.tool[id],to:R.r.tool});X.st='CHG';X.busy=t+co;X.phase={k:'CHG',to:R.r.tool};X.t.CHG+=dt;return}
        st.tool[id]=R.r.tool}
      if(!have(R.s)){X.st='STARVED';X.t.STARVED+=dt;return}
      if(!room(R.s)){X.st='BLOCKED';X.t.BLOCKED+=dt;return}
      take(R.s);R.wip++;var ct=ctOf(M,R.s)*G.ct;X.cyc={t0:t,ct:ct};X.busy=t+ct;X.phase={k:'RUN',row:R};X.st='RUN';X.t.RUN+=dt});
    dem.forEach(function(d){d.acc+=d.qty*dt/T;while(d.acc>=1){d.acc-=1;var k=d.stock+'|'+d.part;if((st.stock[k]||0)>=1){st.stock[k]--;d.got++}else d.short++}});
    if(res.trace&&t%60===0)res.trace.push(snap(t));
  }
  // finish in-progress cycles at shift end (counted next shift)
  Object.keys(ms).forEach(function(id){var X=ms[id];if(X.phase&&X.phase.k==='RUN'){var R=X.phase.row;R.wip--;R.done++;X.good++;st.stock[key(R.s,R.r.part,0)]=(st.stock[key(R.s,R.r.part,0)]||0)+1;X.phase=null}
    if(X.phase&&X.phase.k==='CHG'){st.tool[id]=X.phase.to;X.phase=null}X.busy=0});
  // shift end: trolleys in the oven finish their timers and are unloaded; a half-loaded trolley goes back to the booth stock
  ov.lanes.forEach(function(l){l.forEach(function(x,i){if(x){x.items.forEach(function(it){st.stock[it.k]=(st.stock[it.k]||0)+it.n;it.row.done+=it.n;if(ms.OVEN)ms.OVEN.good+=it.n});ov.free++;l[i]=null}})});
  ov.unload.forEach(function(u){u.items.forEach(function(it){st.stock[it.k]=(st.stock[it.k]||0)+it.n;it.row.done+=it.n;if(ms.OVEN)ms.OVEN.good+=it.n});ov.free++});ov.unload=[];
  if(ov.loading){ov.loading.items.forEach(function(it){st.stock[it.row.s.inKey+'|'+it.row.r.part]+=it.n;it.row.wip-=it.n});ov.loading=null;ov.free++}
  res.dem=dem;res.stockEnd=Object.assign({},st.stock);
  return res;

  function ovenTick(t){ // trolleys: load at booth -> lane pos 0 -> ... -> exit -> unload/return
    var X=ms.OVEN,busy=false;if(!X)return false;
    // unload finished
    ov.unload=ov.unload.filter(function(u){if(t>=u.t){u.items.forEach(function(it){st.stock[it.k]=(st.stock[it.k]||0)+it.n;X.good+=it.n;it.row.done+=it.n});ov.free++;return false}return true});
    ov.lanes.forEach(function(lane){var P=lane.length;
      if(lane[P-1]&&t-lane[P-1].t>=O.dwell){var tr=lane[P-1];lane[P-1]=null;ov.unload.push({t:t+O.unload,items:tr.items,id:tr.id})}
      for(var i=P-2;i>=0;i--)if(lane[i]&&!lane[i+1]&&t-lane[i].t>=O.dwell){lane[i+1]=lane[i];lane[i+1].t=t;lane[i]=null}
      lane.forEach(function(x){if(x)busy=true})});
    // load from the booth output
    if(!ov.loading&&ov.free>0){ov.loading={items:[],n:0,lay:0,id:'T'+(ov.seq=(ov.seq||0)+1),t0:t};ov.free--}
    if(ov.loading){var L=ov.loading;
      X.rows.forEach(function(R){var k=R.s.inKey+'|'+R.r.part,want=R.r.qty-R.done-R.wip;
        var per=(M.parts[R.r.part]&&M.parts[R.r.part].perLayer)||O.perLayer,lay=1/per;
        while(L.lay+lay<=O.layers+1e-9&&want>0&&(st.stock[k]||0)>=1){st.stock[k]--;want--;R.wip++;L.n++;L.lay+=lay;ov.lastAdd=t;
          var it=L.items.find(function(i){return i.row===R});if(!it){it={row:R,n:0,k:R.s.outKey+'|'+R.r.part};L.items.push(it)}it.n++}});
      if(L.n&&(L.lay>=O.layers-1e-9||t-ov.lastAdd>=180)){var lane=ov.lanes.find(function(l){return !l[0]});
        if(lane){L.items.forEach(function(it){it.row.wip-=it.n});lane[0]={t:t,items:L.items,id:L.id,n:L.n};ov.loading=null}}}
    if(res.trolleys&&t%60===0)res.trolleys.push({t:t,lanes:ov.lanes.map(function(l){return l.map(function(x){return x?{id:x.id,n:x.n,age:t-x.t}:null})}),
      loading:ov.loading?{id:ov.loading.id,n:ov.loading.n}:null,unload:ov.unload.map(function(u){return {id:u.id,left:u.t-t}}),free:ov.free});
    return busy||!!(ov.loading&&ov.loading.n);
  }
  function snap(t){var o={t:t,m:{}};Object.keys(ms).forEach(function(id){var X=ms[id],R=X.cur;o.m[id]={st:X.st,tool:st.tool[id]||null,part:R?R.r.part:null,good:X.good,scrap:X.scrap,plan:X.plan,
    run:X.t.RUN,ph:X.cyc&&X.st==='RUN'?Math.min(1,(t-X.cyc.t0)/X.cyc.ct):0,ct:X.cyc?X.cyc.ct:null}});return o}
}

function runWeek(M,opt){
  opt=opt||{};var st=newState(M),out={shifts:[],stockSeries:[],traceShift:null,keys:[]};
  var watch={};Object.keys(st.stock).forEach(function(k){var s=k.split('|')[0];if(s.indexOf('WIP:')!==0)watch[s]=1});out.keys=Object.keys(watch);
  function totals(){var o={};out.keys.forEach(function(k){o[k]=0});Object.keys(st.stock).forEach(function(k){var s=k.split('|')[0];if(o[s]!=null)o[s]+=st.stock[k]});return o}
  out.stockSeries.push({label:'Mon start',v:totals()});
  for(var d=0;d<DAYS.length;d++)for(var s=0;s<SH.length;s++){var day=DAYS[d],shift=SH[s];
    var tr=opt.trace&&opt.trace.day===day&&opt.trace.shift===shift;
    if(tr)out.startStock=Object.assign({},st.stock),out.startTools=Object.assign({},st.tool),out.startOven=JSON.parse(JSON.stringify({free:st.oven.free}));
    var r=runShift(M,st,day,shift,tr);out.shifts.push(r);if(tr)out.traceShift=r;
    if(r.net)out.stockSeries.push({label:day+' '+shift,v:totals()});
    if(opt.until&&opt.until.day===day&&opt.until.shift===shift)return out}
  out.stockEnd=st.stock;return out;
}
var XSim={prepare:prepare,runWeek:runWeek,DAYS:DAYS,SHIFTS:SH,stepFor:stepFor,ctOf:ctOf};
if(typeof module!=='undefined')module.exports=XSim;else root.XSim=XSim;
})(this);
