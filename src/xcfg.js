/* X900 scenario layer. Turns the control workbook into what the simulator runs.
   XCfg.fromXlsx(arrayBuffer)            -> raw {Sheet:[rows]}         (needs SheetJS as window.XLSX)
   XCfg.scenarios(raw)                   -> [{name, description, ...}]
   XCfg.active(raw)                      -> name from Control > Active scenario
   XCfg.resolve(raw, name)               -> {cfg, opts, checks, stats}  cfg goes to XSim.prepare(cfg, opts)
   XCfg.boxes(cfg)                       -> extra machine boxes (Placement = Box) for the 2D and 3D views
   XCfg.summary(model, week)             -> KPIs for one simulated week
   XCfg.resultsWorkbook(...)             -> SheetJS workbook of results                                       */
(function(root){
'use strict';
var DAYS=['Mon','Tue','Wed','Thu','Fri'],SH=['S1','S2','S3'];
function XL(){return (typeof globalThis!=='undefined'&&globalThis.XLSX)||root.XLSX}
function str(v){return v==null?'':String(v).trim()}
function num(v,d){var n=parseFloat(v);return isFinite(n)?n:d}
function yes(v,d){var s=str(v).toUpperCase();if(!s)return d;return !(s==='N'||s==='NO'||s==='0'||s==='FALSE'||s==='OFF')}
function list(v){return str(v).split(/[;,]/).map(str).filter(Boolean)}
function split(q,n){var out=[],b=Math.floor(q/n),r=q-b*n;for(var i=0;i<n;i++)out.push(b+(i<r?1:0));return out}

function fromXlsx(buf){
  var wb=XL().read(new Uint8Array(buf),{type:'array',cellDates:true}),raw={};
  wb.SheetNames.forEach(function(n){if(n==='START'||n==='README'||n==='Lists')return;
    raw[n]=XL().utils.sheet_to_json(wb.Sheets[n],{defval:null,raw:true}).map(function(r){var o={};Object.keys(r).forEach(function(k){var v=r[k];if(v==null||v==='')return;
      if(v instanceof Date)v=v.toISOString().slice(0,10);o[String(k).trim()]=v});return o}).filter(function(o){return Object.keys(o).length})});
  return raw;
}
function control(raw){var c={};(raw.Control||[]).forEach(function(r){c[str(r.Key)]=r.Value});return c}
function scenarios(raw){
  var s=(raw.Scenarios||[]).filter(function(r){return str(r.Scenario)}).map(function(r){return {name:str(r.Scenario),description:str(r.Description),planSource:str(r['Plan source'])||'Rules',
    demand:num(r['Demand %'],100),labour:str(r.Labour)||'As rostered',share:num(r['Unskilled share %'],0),autofill:yes(r['Auto-fill missing crew'],false),tempLevel:num(r['Temp skill level'],2),
    week:str(r['Sim week start date']),scrap:r['Base scrap %']==null?null:num(r['Base scrap %'],null)}});
  if(!s.length)s=[{name:'Base',description:'Default',planSource:(raw.PlanRules&&raw.PlanRules.length)?'Rules':'Plan sheet',demand:100,labour:'As rostered',share:0,autofill:false,tempLevel:2,week:'',scrap:null}];
  return s;
}
function active(raw){var c=control(raw),a=str(c['Active scenario']),s=scenarios(raw);return s.some(function(x){return x.name===a})?a:s[0].name}

/* ---------------------------------------------------------------- resolve one scenario */
function resolve(raw,name){
  var checks=[],S=scenarios(raw),sc=S.filter(function(x){return x.name===name})[0]||S[0];name=sc.name;
  function warn(m){checks.push({lvl:'warn',msg:m})}function info(m){checks.push({lvl:'info',msg:m})}
  function inScn(r){var t=list(r.Scenario);return !t.length||t.indexOf(name)>=0}
  // 1. copy rows that apply to this scenario
  var cfg={};Object.keys(raw).forEach(function(n){cfg[n]=(raw[n]||[]).filter(inScn).map(function(r){return Object.assign({},r)})});
  // 2. overrides
  (raw.Overrides||[]).forEach(function(o){if(str(o.Scenario)!==name)return;var sh=str(o.Sheet),mc=str(o['Match column']),mv=str(o['Match value']),cc=str(o['Change column']);
    if(!cfg[sh]){warn('Override: no sheet "'+sh+'"');return}if(!cc){warn('Override on '+sh+' has no Change column');return}
    var n=0;cfg[sh].forEach(function(r){if(mv==='*'||str(r[mc])===mv){r[cc]=o['New value'];n++}});
    if(!n)warn('Override '+sh+' '+mc+' = '+mv+' matched no row');else info('Override: '+sh+' '+(mv==='*'?'all rows':mv)+' > '+cc+' = '+str(o['New value'])+' ('+n+' row'+(n>1?'s':'')+')')});
  // 3. scenario values into Settings
  var set=cfg.Settings=cfg.Settings||[];function setS(k,v){var r=set.filter(function(x){return str(x.Key)===k})[0];if(r)r.Value=v;else set.push({Key:k,Value:v})}
  if(sc.week)setS('Sim week start date',sc.week);if(sc.scrap!=null)setS('Base scrap',sc.scrap);
  // 4. routing: drop disabled steps; scenario-tagged rows replace the part's base route
  var tagged={};(raw.Routing||[]).forEach(function(r){if(list(r.Scenario).indexOf(name)>=0)tagged[str(r.PartID)]=1});
  cfg.Routing=(cfg.Routing||[]).filter(function(r){if(!yes(r.Enabled,true))return false;if(tagged[str(r.PartID)]&&!list(r.Scenario).length)return false;return true});
  Object.keys(tagged).forEach(function(p){info('Route variant used for '+p)});
  // 5. machines: Box placement gets a 3D id the views can build
  var mach={},pools={};(cfg.Machines||[]).forEach(function(r){var id=str(r.MachineID);if(!id)return;mach[id]=r;
    if(str(r.Placement)==='Box'&&!str(r['3D ids']))r['3D ids']='cfg_'+id;if(str(r.Pool))(pools[str(r.Pool)]=pools[str(r.Pool)]||[]).push(id)});
  // 6. availability by machine and shift
  var shifts={};(cfg.Shifts||[]).forEach(function(r){shifts[str(r.Day)+' '+str(r.Shift)]=num(r['Net minutes'],0)});
  function days(v){var s=str(v);if(!s)return DAYS.slice();var m=s.match(/^(\w{3})\s*-\s*(\w{3})$/);if(m){var a=DAYS.indexOf(m[1]),b=DAYS.indexOf(m[2]);if(a>=0&&b>=a)return DAYS.slice(a,b+1)}
    return list(s.replace(/\s+/g,';')).filter(function(d){return DAYS.indexOf(d)>=0})}
  var av={};Object.keys(mach).forEach(function(id){var r=mach[id],on=yes(r.Enabled,true),n=num(r['Shifts a day'],0),ds=days(r.Days),a={};
    DAYS.forEach(function(d){SH.forEach(function(s,i){a[d+' '+s]=on&&i<n&&ds.indexOf(d)>=0&&(shifts[d+' '+s]||0)>0})});av[id]=a;
    if(!on)info(id+' is disabled in this scenario')});
  (cfg.MachineCalendar||[]).forEach(function(r){var id=str(r.MachineID);if(!av[id]){warn('MachineCalendar: unknown machine '+id);return}
    var k=str(r.Day)+' '+str(r.Shift);if(!(k in av[id])){warn('MachineCalendar: bad day/shift '+k);return}av[id][k]=yes(r.Available,true)&&(shifts[k]||0)>0});
  Object.keys(pools).forEach(function(p){if(!av[p])av[p]={};Object.keys(av[pools[p][0]]).forEach(function(k){av[p][k]=pools[p].some(function(x){return av[x][k]})})});
  cfg.__avail=av;
  // machines that are down (Enabled = N, or a calendar row says not available) - the views show them in red instead of flattening them
  var down={};Object.keys(mach).forEach(function(id){if(!yes(mach[id].Enabled,true))DAYS.forEach(function(d){SH.forEach(function(s){(down[d+' '+s]=down[d+' '+s]||{})[id]=1})})});
  (cfg.MachineCalendar||[]).forEach(function(r){if(!yes(r.Available,true)&&mach[str(r.MachineID)]){var k=str(r.Day)+' '+str(r.Shift);(down[k]=down[k]||{})[str(r.MachineID)]=1}});
  cfg.__down=down;
  function slotIdx(k){var a=k.split(' ');return DAYS.indexOf(a[0])*3+SH.indexOf(a[1])}
  function slotsOf(m){return DAYS.reduce(function(o,d){SH.forEach(function(s){if(av[m]&&av[m][d+' '+s])o.push(d+' '+s)});return o},[])}
  // 7. references
  var tools={};(cfg.Tools||[]).forEach(function(t){tools[str(t.ToolID)]=t});var parts={};(cfg.Parts||[]).forEach(function(p){parts[str(p.PartID)]=p});
  var route={};cfg.Routing.forEach(function(r){var p=str(r.PartID);(route[p]=route[p]||[]).push(r);
    if(!mach[str(r.MachineID)])warn('Routing '+p+' step '+str(r.Step)+': unknown machine '+str(r.MachineID));
    if(str(r.ToolID)&&!tools[str(r.ToolID)])warn('Routing '+p+' step '+str(r.Step)+': unknown tool '+str(r.ToolID));
    if(!parts[p])warn('Routing: part '+p+' is not in Parts')});
  Object.keys(route).forEach(function(p){route[p].sort(function(a,b){return num(a.Step,0)-num(b.Step,0)})});
  // 8. plan
  var mult=(sc.demand||100)/100,plan=[];
  if(sc.planSource==='Plan sheet'){plan=(cfg.Plan||[]).filter(function(r){return num(r['Qty (car sets)'],0)>0});info('Plan from the Plan sheet ('+plan.length+' lines)')}
  else{
    var rules=(cfg.PlanRules||[]);
    function score(r,p,fam,m){var rp=str(r.PartID),rf=str(r.Family),rm=str(r.MachineID);
      if(rp&&rp!==p)return -1;if(rf&&rf!==fam)return -1;if(rm&&rm!==m&&!(pools[rm]&&pools[rm].indexOf(m)>=0))return -1;
      return (rm?8:0)+(rp?4:0)+(rf&&!rp?2:0)+(list(r.Scenario).length?.5:0)}  // machine rules beat part rules beat family rules
    function best(p,fam,m,has){var b=null,bs=-1;rules.forEach(function(r){if(!has(r))return;var s=score(r,p,fam,m);if(s>bs){bs=s;b=r}});return b}
    var famRank={INJ:0,DP:1,LT:2,UT:3,TRIM:4},lines={};
    Object.keys(route).forEach(function(p){var fam=str(parts[p]&&parts[p].Family),rs=route[p];
      var qr=best(p,fam,null,function(r){return r['Weekly qty']!=null&&str(r['Weekly qty'])!==''});
      rs.forEach(function(st){var m=str(st.MachineID),pr=best(p,fam,m,function(r){return str(r.Pattern)}),qr2=best(p,fam,m,function(r){return r['Weekly qty']!=null&&str(r['Weekly qty'])!==''})||qr;
        if(!qr2){if(st===rs[0])warn('PlanRules: no weekly quantity for '+p+' - not planned');return}
        var Q=Math.round(num(qr2['Weekly qty'],0)*mult),pat=str(pr&&pr.Pattern)||'Daily',prio=num(pr&&pr.Priority,5);
        if(pat==='Off'||Q<=0)return;
        var mine=slotsOf(m),slots=[];
        if(!mine.length){warn(p+' on '+m+': the machine has no available shifts this week - not planned');return}
        if(pat==='Campaign'){var want=list(pr.Slots);if(!want.length)warn('PlanRules '+p+': Campaign without slots');
          want.forEach(function(w){w=w.replace(/\s+/g,' ');
            if(DAYS.indexOf(w)>=0){mine.forEach(function(x){if(x.indexOf(w+' ')===0&&slots.indexOf(x)<0)slots.push(x)});return}  // a whole day: every shift the machine works
            if(mine.indexOf(w)>=0){if(slots.indexOf(w)<0)slots.push(w);return}
            var d=w.split(' ')[0],alt=mine.filter(function(x){return x.indexOf(d+' ')===0})[0];if(alt&&slots.indexOf(alt)<0)slots.push(alt)});
          slots.sort(function(a,b){return slotIdx(a)-slotIdx(b)});
          if(!slots.length){warn(p+' on '+m+': none of the campaign slots are worked by this machine - not planned');return}
          split(Q,slots.length).forEach(function(q,i){if(q>0)add(slots[i],m,p,st,q,prio,fam)})}
        else{var ds=DAYS.filter(function(d){return mine.some(function(x){return x.indexOf(d+' ')===0})});
          split(Q,ds.length).forEach(function(qd,i){var sl=mine.filter(function(x){return x.indexOf(ds[i]+' ')===0});split(qd,sl.length).forEach(function(q,j){if(q>0)add(sl[j],m,p,st,q,prio,fam)})})}
      })});
    function add(slot,m,p,st,q,prio,fam){var k=slot+'|'+m;(lines[k]=lines[k]||[]).push({slot:slot,m:m,p:p,tool:str(st.ToolID),q:q,prio:prio,fr:famRank[fam]==null?9:famRank[fam]})}
    Object.keys(lines).forEach(function(k){lines[k].sort(function(a,b){return a.prio-b.prio||a.fr-b.fr||(a.tool<b.tool?-1:a.tool>b.tool?1:0)||(a.p<b.p?-1:1)})
      .forEach(function(l,i){var ds=l.slot.split(' ');plan.push({Day:ds[0],Shift:ds[1],Seq:i+1,MachineID:l.m,PartID:l.p,ToolID:l.tool,'Qty (car sets)':l.q})})});
    info('Plan generated from PlanRules: '+plan.length+' lines'+(mult!==1?' at '+Math.round(mult*100)+'% demand':''));
  }
  cfg.Plan=plan;
  // 9. demand
  var dem=cfg.Demand||[];
  if(dem.length&&dem.some(function(r){return r['Qty per day']!=null})){var out=[];
    dem.forEach(function(r){var q=Math.round(num(r['Qty per day'],0)*mult),sh=list(r.Shifts).map(function(x){return x.toUpperCase()});if(!sh.length)sh=['S1'];
      if(!str(r.StockID)||!str(r.PartID)){warn('Demand row without StockID or PartID');return}
      days(r.Days).forEach(function(d){var ok=sh.filter(function(s){return (shifts[d+' '+s]||0)>0});split(q,ok.length||1).forEach(function(v,i){if(ok[i]&&v>0)out.push({Day:d,Shift:ok[i],StockID:str(r.StockID),PartID:str(r.PartID),'Qty (car sets)':v,Customer:str(r.Customer)})})})});
    cfg.Demand=out}
  // 10. tool / machine consistency
  cfg.Plan.forEach(function(r){var t=tools[str(r.ToolID)];if(t&&str(t.MachineID)&&str(t.MachineID)!==str(r.MachineID)&&!(pools[str(t.MachineID)]&&pools[str(t.MachineID)].indexOf(str(r.MachineID))>=0)&&!(pools[str(r.MachineID)]&&pools[str(r.MachineID)].indexOf(str(t.MachineID))>=0))
    {var k='Tool '+str(r.ToolID)+' belongs to '+str(t.MachineID)+' but is planned on '+str(r.MachineID);if(!checks.some(function(c){return c.msg===k}))warn(k)}});
  var lab=sc.labour==='Unskilled share'?'share':sc.labour==='New team'?'new':'roster';
  return {cfg:cfg,scenario:sc,opts:{labour:lab,frac:(sc.share||0)/100,autofill:sc.autofill,tempLevel:sc.tempLevel},checks:checks,
    stats:{planLines:cfg.Plan.length,demandLines:(cfg.Demand||[]).length,machines:Object.keys(mach).length}};
}

/* ---------------------------------------------------------------- extra machine boxes */
function boxes(cfg){var out=[];(cfg.Machines||[]).forEach(function(r){var pl=str(r.Placement),x=num(r['Plan x (m)'],null),y=num(r['Plan y (m)'],null);if(x==null||y==null)return;
  var w=num(r['Width x (m)'],3),d=num(r['Depth y (m)'],2),h=num(r['Height (m)'],1.8),id=str(r.MachineID);
  if(pl==='Box'){var b=[x-w/2,y-d/2,w,d];out.push({id:str(r['3D ids']).split(/[;,]/)[0]||('cfg_'+id),mid:id,name:str(r.Name)||id,area:'P',box:b,h:h,source:'config workbook',confidence:'config',
    parts:[{name:'body',box:b,z0:0,z1:h,kind:'box'}],cfg:true})}
  else if(pl==='Notional')out.push({notional:true,mid:id,name:str(r.Name)||id,box:[x-w/2,y-d/2,w,d]})});return out}

/* ---------------------------------------------------------------- results */
function summary(M,W){
  var mach={},plan=0,good=0,scrap=0,co=0,coMin=0,dem={},heads={},stocks={},seen={};
  W.shifts.forEach(function(s){if(!s.mach)return;var pp={};
    Object.keys(s.mach).forEach(function(id){var X=s.mach[id],a=mach[id]=mach[id]||{plan:0,good:0,scrap:0,t:{},avail:0};
      if(!X.pool||!pp[X.pool]){plan+=X.plan}if(X.pool)pp[X.pool]=1;a.plan+=X.plan;a.good+=X.good;a.scrap+=X.scrap;good+=X.good;scrap+=X.scrap;
      Object.keys(X.t).forEach(function(k){a.t[k]=(a.t[k]||0)+X.t[k]});a.avail+=s.net*60});
    s.co.forEach(function(c){co++;coMin+=(c.t1-c.t0)/60});
    (s.dem||[]).forEach(function(d){var k=d.part,o=dem[k]=dem[k]||{part:d.part,stock:d.stock,cust:d.cust,qty:0,got:0,short:0};o.qty+=d.qty;o.got+=d.got;o.short+=d.short});
    if(s.crew){var h=heads[s.shift]=heads[s.shift]||{need:0,have:0,auto:0,max:0,n:0};var nd=0,hv=0,au=0;Object.keys(s.crew.groups).forEach(function(g){var G=s.crew.groups[g];nd+=G.need;hv+=G.people.length-(G.auto||0);au+=G.auto||0});
      h.need=Math.max(h.need,nd);h.have=Math.max(h.have,hv);h.auto=Math.max(h.auto,au)}});
  W.stockSeries.forEach(function(p){Object.keys(p.v).forEach(function(k){var o=stocks[k]=stocks[k]||{start:p.v[k],min:p.v[k],max:p.v[k],end:p.v[k]};o.min=Math.min(o.min,p.v[k]);o.max=Math.max(o.max,p.v[k]);o.end=p.v[k]})});
  var util=Object.keys(mach).map(function(id){var a=mach[id],T=a.avail||1;return {id:id,run:a.t.RUN/T,chg:(a.t.CHG||0)/T,starved:(a.t.STARVED||0)/T,blocked:(a.t.BLOCKED||0)/T,noop:(a.t.NOOP||0)/T,down:(a.t.DOWN||0)/T,plan:a.plan,good:a.good,scrap:a.scrap}});
  util.sort(function(a,b){return b.run-a.run});
  var short=0,dq=0;Object.keys(dem).forEach(function(k){short+=dem[k].short;dq+=dem[k].qty});
  return {plan:plan,good:good,scrap:scrap,att:plan?good/plan:0,co:co,coMin:coMin,demand:dem,demQty:dq,short:short,heads:heads,stocks:stocks,util:util,bottleneck:util[0]};
}
function resultsWorkbook(name,M,W,SUM,checks){var X=XL(),wb=X.utils.book_new();
  function add(n,rows){X.utils.book_append_sheet(wb,X.utils.json_to_sheet(rows),n)}
  add('Summary',[{Scenario:name,'Planned car-set steps':SUM.plan,Good:SUM.good,Scrap:SUM.scrap,'Plan attainment %':Math.round(SUM.att*1000)/10,'Tool changes':SUM.co,'Tool change min':Math.round(SUM.coMin),
    'Customer demand':SUM.demQty,'Customer short':SUM.short,'Bottleneck':SUM.bottleneck?SUM.bottleneck.id:'','Bottleneck run %':SUM.bottleneck?Math.round(SUM.bottleneck.run*100):''}]);
  add('Machines',SUM.util.map(function(u){return {Machine:u.id,Plan:u.plan,Good:u.good,Scrap:u.scrap,'Run %':Math.round(u.run*100),'Tool change %':Math.round(u.chg*100),'Starved %':Math.round(u.starved*100),'Blocked %':Math.round(u.blocked*100),'No operator %':Math.round(u.noop*100),'Down %':Math.round(u.down*100)}}));
  var sh=[];W.shifts.forEach(function(s){if(!s.mach)return;Object.keys(s.mach).forEach(function(id){var x=s.mach[id];sh.push({Day:s.day,Shift:s.shift,Machine:id,Plan:x.plan,Good:x.good,Scrap:x.scrap,'Run min':Math.round(x.t.RUN/60),'Change min':Math.round((x.t.CHG||0)/60),'Starved min':Math.round((x.t.STARVED||0)/60),'Blocked min':Math.round((x.t.BLOCKED||0)/60),'No operator min':Math.round((x.t.NOOP||0)/60),'Down min':Math.round((x.t.DOWN||0)/60)})})});add('By shift',sh);
  var co=[];W.shifts.forEach(function(s){(s.co||[]).forEach(function(c){co.push({Day:s.day,Shift:s.shift,Machine:c.m,'Start min':Math.round(c.t0/60),Minutes:Math.round((c.t1-c.t0)/60),From:c.from,To:c.to})})});add('Tool changes',co);
  add('Customers',Object.keys(SUM.demand).map(function(k){var d=SUM.demand[k];return {Customer:d.cust,Part:d.part,Stock:d.stock,Demand:d.qty,Delivered:d.got,Short:d.short}}));
  add('Stocks',Object.keys(SUM.stocks).map(function(k){var s=SUM.stocks[k];return {Stock:k,Name:(M.stocks[k]||{}).name||k,Start:Math.round(s.start),Min:Math.round(s.min),Max:Math.round(s.max),End:Math.round(s.end)}}));
  var lb=[];W.shifts.forEach(function(s){if(!s.crew)return;Object.keys(s.crew.groups).forEach(function(g){var G=s.crew.groups[g];lb.push({Day:s.day,Shift:s.shift,Crew:g,Needed:G.need,Rostered:G.people.length-(G.auto||0),'Auto-filled temps':G.auto||0,Short:G.short,'CT factor':Math.round(G.ct*100)/100,People:G.people.map(function(p){return p.id+' L'+p.lv}).join(', ')})})});add('Labour',lb);
  add('Checks',(checks||[]).map(function(c){return {Level:c.lvl,Message:c.msg}}));
  return wb}


/* ---------------------------------------------------------------- shared helpers for the views */
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function runScenario(raw,name,XSim,over){var R=resolve(raw,name),o=Object.assign({},R.opts,over||{}),M=XSim.prepare(R.cfg,o),W=XSim.runWeek(M);return {R:R,M:M,W:W,S:summary(M,W)}}
function compareAll(raw,XSim,done,step){var names=scenarios(raw).map(function(s){return s.name}),out=[],i=0;
  (function next(){if(i>=names.length){done(out);return}var n=names[i++];try{var r=runScenario(raw,n,XSim);out.push({name:n,S:r.S,warn:r.R.checks.filter(function(c){return c.lvl==='warn'}).length})}catch(e){out.push({name:n,err:String(e)})}
    if(step)step(i,names.length);setTimeout(next,0)})()}
function pct(x){return Math.round(x*1000)/10+'%'}
function compareHtml(rows,activeName){
  var h='<div class="tw"><table class="cmp"><tr><th>Scenario</th><th>Plan met</th><th>Customer short</th><th>Tool changes</th><th>Bottleneck</th><th>Heads S1 / S2 / S3</th></tr>';
  var base=rows[0]&&rows[0].S;
  rows.forEach(function(r){if(r.err){h+='<tr><td>'+esc(r.name)+'</td><td colspan="5" class="lowc">'+esc(r.err)+'</td></tr>';return}var S=r.S,d=base?S.att-base.att:0;
    var hd=['S1','S2','S3'].map(function(k){var x=S.heads[k];return x?(x.need+(x.auto?'<span class="lowc">+'+x.auto+'t</span>':'')):'–'}).join(' / ');
    h+='<tr data-scn="'+esc(r.name)+'" class="'+(r.name===activeName?'on':'')+'"><td><b>'+esc(r.name)+'</b>'+(r.warn?' <span class="lowc">'+r.warn+'⚠</span>':'')+'</td><td>'+pct(S.att)+(r!==rows[0]&&Math.abs(d)>.0005?' <span class="'+(d>0?'okc':'lowc')+'">'+(d>0?'+':'')+Math.round(d*1000)/10+'</span>':'')+'</td>'+
      '<td class="'+(S.short?'lowc':'okc')+'">'+S.short+' / '+S.demQty+'</td><td>'+S.co+' <span class="dim">('+Math.round(S.coMin/60)+' h)</span></td><td>'+(S.bottleneck?esc(S.bottleneck.id)+' '+Math.round(S.bottleneck.run*100)+'%':'')+'</td><td>'+hd+'</td></tr>'});
  return h+'</table></div><p class="dim">Whole week (Mon S1 to Fri S2) for each scenario. Plan met = good car-set steps / planned; the change is against the first scenario. Heads = most needed in one shift; +nt = temps auto-filled. Tap a row to switch to it.</p>'}
function checksHtml(checks){if(!checks||!checks.length)return '<p class="okc">No problems found in the workbook for this scenario.</p>';
  var w=checks.filter(function(c){return c.lvl==='warn'}),i=checks.filter(function(c){return c.lvl!=='warn'});
  return (w.length?'<h4 class="lowc">'+w.length+' to look at</h4><ul class="ql">'+w.map(function(c){return '<li>'+esc(c.msg)+'</li>'}).join('')+'</ul>':'<p class="okc">No problems found.</p>')+
    (i.length?'<h4>What this scenario changes</h4><ul class="ql">'+i.map(function(c){return '<li>'+esc(c.msg)+'</li>'}).join('')+'</ul>':'')}
function download(name,M,W,S,checks){var X=XL();var wb=resultsWorkbook(name,M,W,S,checks);X.writeFile(wb,'X900_results_'+name.replace(/[^\w+-]+/g,'_')+'.xlsx')}
/* where the workbook comes from: a file loaded in this browser, the site copy, or the copy built into the page */
var LS='x900-cfg-local';
function localGet(){try{var j=localStorage.getItem(LS);return j?JSON.parse(j):null}catch(e){return null}}
function localSet(name,raw){try{localStorage.setItem(LS,JSON.stringify({name:name,time:Date.now(),raw:raw}));return true}catch(e){return false}}
function localClear(){try{localStorage.removeItem(LS)}catch(e){}}
function needXLSX(cb,err){if(XL()){cb();return}var s=document.createElement('script');s.src='https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';s.onload=cb;s.onerror=err||function(){};document.head.appendChild(s)}
function siteWorkbook(cb,err){needXLSX(function(){fetch('X900_Simulator_Config.xlsx?t='+Date.now(),{cache:'no-store'}).then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);
    var lm=r.headers.get('last-modified');return r.arrayBuffer().then(function(b){cb(fromXlsx(b),lm)})}).catch(function(e){if(err)err(e)})},err)}
function fileWorkbook(file,cb,err){needXLSX(function(){var fr=new FileReader();fr.onload=function(){try{cb(fromXlsx(fr.result))}catch(e){if(err)err(e)}};fr.readAsArrayBuffer(file)},err)}

var XCfg={runScenario:runScenario,compareAll:compareAll,compareHtml:compareHtml,checksHtml:checksHtml,download:download,localGet:localGet,localSet:localSet,localClear:localClear,needXLSX:needXLSX,siteWorkbook:siteWorkbook,fileWorkbook:fileWorkbook,fromXlsx:fromXlsx,scenarios:scenarios,active:active,control:control,resolve:resolve,boxes:boxes,summary:summary,resultsWorkbook:resultsWorkbook};
if(typeof module!=='undefined')module.exports=XCfg;else root.XCfg=XCfg;
})(typeof window!=='undefined'?window:this);
