"""One-off builder for the v2 control workbook (Dec 2026).
Reads the data from the v1 workbook (src/workbook/v1_source.xlsx) and writes X900_Simulator_Config.xlsx
with the scenario / rules layer. From here on the workbook itself is the master: edit it, not this script."""
import json,os,datetime
import openpyxl
from openpyxl.styles import Font,PatternFill,Alignment
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.comments import Comment
from openpyxl.formatting.rule import FormulaRule
from openpyxl.utils import get_column_letter as CL

HERE=os.path.dirname(os.path.abspath(__file__));ROOT=os.path.dirname(os.path.dirname(HERE))
src=openpyxl.load_workbook(os.path.join(HERE,'v1_source.xlsx'),data_only=True)
def rows(n):
    ws=src[n];h=[c.value for c in ws[1]]
    return h,[list(r[:len(h)]) for r in ws.iter_rows(min_row=2,values_only=True) if any(v not in(None,'') for v in r)]
DIM=json.load(open(os.path.join(ROOT,'src','data','dim.json')))
BOX={m['id']:m['box'] for m in DIM['machines']}
def ctr(i):b=BOX[i];return (b[0]+b[2]/2,b[1]+b[3]/2)

NAVY='0B2545';HF=Font(bold=True,color='FFFFFF');HFILL=PatternFill('solid',fgColor=NAVY)
YEL=PatternFill('solid',fgColor='FFF4C2');KEY=PatternFill('solid',fgColor='DCEBF7');GREY=PatternFill('solid',fgColor='EEEEEE')
wb=openpyxl.Workbook();wb.remove(wb.active)
def sheet(name,headers,data,widths=None,inputs='all',notes=None,key_cols=1,tab=None,extra=40):
    ws=wb.create_sheet(name);ws.append(headers)
    for c in ws[1]:c.font=HF;c.fill=HFILL;c.alignment=Alignment(wrap_text=True,vertical='center')
    ws.row_dimensions[1].height=34
    for r in data:ws.append(list(r))
    for i,h in enumerate(headers,1):
        L=CL(i);ws.column_dimensions[L].width=(widths or {}).get(h,max(10,min(44,len(str(h))+4)))
        fill=KEY if i<=key_cols else (YEL if inputs=='all' or h in inputs else None)
        if fill:
            for row in range(2,ws.max_row+extra):ws.cell(row=row,column=i).fill=fill
        if notes and h in notes:ws.cell(row=1,column=i).comment=Comment(notes[h],'X900 simulator')
    ws.freeze_panes='B2' if key_cols else 'A2';ws.auto_filter.ref=ws.dimensions
    if tab:ws.sheet_properties.tabColor=tab
    return ws

# ------------------------------------------------------------------ data carried over from v1
hM,M=rows('Machines');hT,TL=rows('Tools');hP,P=rows('Parts');hR,RT=rows('Routing');hB,BOM=rows('BOM');hS,ST=rows('Stocks')
hC,CO=rows('Containers');hPl,PL=rows('Plan');hPe,PE=rows('People');hSk,SK=rows('Skills');hL,LV=rows('SkillLevels');hPk,PK=rows('Packaging')
hQ,Q=rows('Questions');hSS,SS=rows('StockStart');hSh,SH=rows('Shifts');hSe,SE=rows('Settings')
SH=[r for r in SH if r[0]]

# Machines: + Enabled, Placement, Plan x/y/w/d, Height, Scenario
NEAR={'INJ':('p100',-7,-3),'FIND':('punch1',0,-5),'FINM':('wj',0,-5),'KIT':('dpU',7,0),'PACK':('harx',6,-4)}
MACH=[]
for r in M:
    d=dict(zip(hM,r));mid=d['MachineID']
    place='Model' if d['3D ids'] else ('Pool' if d['Mode']=='Pool' else 'Notional')
    x=y=w=dd=h=None
    if mid in NEAR:
        c=ctr(NEAR[mid][0]);x=round(c[0]+NEAR[mid][1],2);y=round(c[1]+NEAR[mid][2],2);w,dd=4.0,2.4
    MACH.append([mid,d['Name'],'Y',d['Mode'],d['Area'],d['Shifts a day'],d['Days'] or ('Mon-Fri' if d['Shifts a day'] else ''),d['Operators per shift'],d['Crew group'],
                 d['Parallel stations'],d['Changeover default (min)'],d['Pool'],d['3D ids'],place,x,y,w,dd,h,d['Operator side'],d['Operator at (3D ids)'],'',d['Notes']])
MACH+=[['WJP','Waterjet pool (WJ + WJ2)','Y','Pool','Production',2,'Mon-Fri',0,'',1,5,'','','Pool',None,None,None,None,None,'','','Second waterjet cell','Virtual machine: plan lines go to whichever cell is free'],
       ['WJ2','Waterjet cell 2 (new)','Y','Replenish','Production',2,'Mon-Fri',1,'WJ2',1,5,'WJP','','Box',1022.6,673.95,4.5,3.5,2.6,'W','','Second waterjet cell','New equipment: drawn from Plan x/y, Width, Depth, Height']]
MH=['MachineID','Name','Enabled','Mode','Area','Shifts a day','Days','Operators per shift','Crew group','Parallel stations','Changeover default (min)','Pool',
    '3D ids','Placement','Plan x (m)','Plan y (m)','Width x (m)','Depth y (m)','Height (m)','Operator side','Operator at (3D ids)','Scenario','Notes']

# Routing: + Enabled, Scenario; example route variant: UT armrests on the Keber (membrane, temporary scenario)
RH=['PartID','Step','MachineID','ToolID','CT override (s)','Input stock','Output stock','Also consumes','Enabled','Scenario','Notes']
RO=[]
for r in RT:
    d=dict(zip(hR,r));RO.append([d['PartID'],d['Step'],d['MachineID'],d['ToolID'],d['CT override (s)'],d['Input stock'],d['Output stock'],d['Also consumes'],'Y','',d['Notes']])
VAR='UT armrests on Keber (temp)'
for part,sub,keb in (('UT-BA','SUB-UTBA','KEB-UTBA'),('UT-CA','SUB-UTCA','KEB-UTCA')):
    RO+= [[part,1,'CUT','CUT-UT',16.3,'','ST_CUT','','Y',VAR,'Route variant: replaces the base route of this part in this scenario only'],
          [part,2,'MELER','E.07',None,'ST_CUT','','','Y',VAR,''],
          [part,3,'KEBER',keb,None,'','ST_PWTRIM',sub+'@ST_INJ','Y',VAR,'Membrane option (JEA tab, about 400 s)']]

# ------------------------------------------------------------------ steering sheets
SCEN=[ # name, description, plan source, demand %, labour, unskilled %, auto-fill, temp level, sim week, base scrap
 ('Base','M&I week as modelled: DP 59/day, trim campaigns, injection 3 shifts','Rules',100,'As rostered',None,'N',2,None,None),
 ('Peak +15%','All plan rules and customer demand x1.15','Rules',115,'As rostered',None,'Y',2,None,None),
 ('50% unskilled temps','Half the permanent operators replaced by level-1 temps','Rules',100,'Unskilled share',50,'N',1,None,None),
 ('New team ramp-up','A whole new team, one trainer kept per crew','Rules',100,'New team',None,'N',1,None,None),
 ('Keber + prep 3 shifts','Keber and pre-position open a night shift; missing crew filled with temps','Rules',100,'As rostered',None,'Y',2,None,None),
 ('DP assembly 2 shifts','Kitting, DP Upper / Lower and packing on 2 shifts; temps fill the S2 crews','Rules',100,'As rostered',None,'Y',2,None,None),
 ('10T B down','10T press B out all week: the pool runs on press A only','Rules',100,'As rostered',None,'N',2,None,None),
 (VAR,'Route variant: UT B and C armrests covered on the Keber instead of the 10T','Rules',100,'As rostered',None,'N',2,None,None),
 ('Second waterjet cell','Adds a new waterjet cell (WJ2) south of the existing one; both share the waterjet work as a pool','Rules',100,'As rostered',None,'Y',2,None,None),
 ('Explicit plan sheet','Uses the Plan sheet exactly as typed instead of PlanRules','Plan sheet',100,'As rostered',None,'N',2,None,None),
]
SCH=['Scenario','Description','Plan source','Demand %','Labour','Unskilled share %','Auto-fill missing crew','Temp skill level','Sim week start date','Base scrap %']
OVR=[ # scenario, sheet, match column, match value, column, new value, note
 ('Keber + prep 3 shifts','Machines','MachineID','KEBER','Shifts a day',3,''),
 ('Keber + prep 3 shifts','Machines','MachineID','PREP','Shifts a day',3,''),
 ('Keber + prep 3 shifts','Machines','MachineID','OVEN','Shifts a day',3,'Glued LT parts need the oven at night too'),
 ('Keber + prep 3 shifts','Machines','MachineID','GLUE','Shifts a day',3,''),
 ('DP assembly 2 shifts','Machines','MachineID','KIT','Shifts a day',2,''),
 ('DP assembly 2 shifts','Machines','MachineID','DPU','Shifts a day',2,''),
 ('DP assembly 2 shifts','Machines','MachineID','DPL','Shifts a day',2,''),
 ('DP assembly 2 shifts','Machines','MachineID','PACK','Shifts a day',2,''),
 ('10T B down','Machines','MachineID','P10B','Enabled','N','Breakdown: no shifts available all week'),
 ('Second waterjet cell','Machines','MachineID','WJ','Pool','WJP','WJ joins the new waterjet pool'),
 ('Second waterjet cell','Routing','MachineID','WJ','MachineID','WJP','Every waterjet step goes to the pool (either cell)'),
 ('Second waterjet cell','Tools','MachineID','WJ','MachineID','WJP','Fixtures can go on either cell'),
]
OVH=['Scenario','Sheet','Match column','Match value','Change column','New value','Note']
RULES=[ # PartID, Family, MachineID, Weekly qty, Pattern, Slots, Priority, Scenario, Notes
 ('','DP','',295,'Daily','',2,'','DP components: 59 a day, split over each machine’s shifts'),
 ('DP-UPPER','','',295,'Daily','',2,'','JIT to FA2'),('DP-LOWER','','',295,'Daily','',2,'',''),
 ('NIS-SET','','',295,'Daily','',2,'','NIS daily call-off'),
 ('','INJ','',295,'Daily','',1,'','Injected substrates: daily over the injection shifts'),
 ('LT-B','','',294,'Campaign','Mon; Fri',3,'','Fri/Mon campaign (M&I)'),
 ('LT-TP','','',294,'Campaign','Mon; Fri',3,'',''),
 ('UT-A','','',294,'Campaign','Mon; Fri',3,'',''),
 ('UT-B','','',294,'Campaign','Mon; Fri',3,'',''),
 ('UT-BA','','',294,'Campaign','Mon; Fri',3,'',''),
 ('UT-C','','',294,'Campaign','Tue; Wed',3,'','Tue/Wed campaign'),
 ('UT-D','','',294,'Campaign','Tue; Wed',3,'',''),
 ('UT-CA','','',294,'Campaign','Tue; Wed',3,'',''),
 ('LT-C','','',294,'Campaign','Tue',3,'',''),
 ('LT-A','','',294,'Campaign','Wed; Thu',3,'','Wed/Thu campaign'),
 ('','','CUT',None,'Daily','',1,'','Lectra cuts every part daily (one shift), whatever its campaign'),
]
RUH=['PartID','Family','MachineID','Weekly qty','Pattern','Slots','Priority','Scenario','Notes']
DEM=[('FA2','ST_EOL_U','DP-UPPER',59,'Mon-Fri','S1; S2','','Truck loops (Q18 open)'),('FA2','ST_EOL_L','DP-LOWER',59,'Mon-Fri','S1; S2','',''),
     ('NIS','ST_POOL','NIS-SET',59,'Mon-Fri','S1','','Daily call-off')]
DEH=['Customer','StockID','PartID','Qty per day','Days','Shifts','Scenario','Notes']
CAL=[('INJ','Fri','S3','N','','Example exception row (already implied: Friday has no S3)')]
CAH=['MachineID','Day','Shift','Available','Scenario','Note']
CONTROL=[('Active scenario','Base','Drop-down from the Scenarios sheet. Both the 2D and 3D views open on this scenario.'),
         ('Default day','Thu','Shift shown first when a view opens'),('Default shift','S1',''),
         ('Week label','Example week','Shown in the views')]

# ------------------------------------------------------------------ README / START
START=[
 ('1  Pick a scenario','Control > Active scenario. Each row of Scenarios is one way of running the week: plan source, demand %, labour mix, auto-fill with temps, sim week.'),
 ('2  Say what to make','PlanRules: weekly quantity per part and a pattern. Daily = spread over the days the machine works, split over its shifts. Campaign = only the slots listed: whole days (Mon; Fri = every shift the machine works those days) or exact shifts (Mon S1; Fri S2). Off = the step is not planned. When several rules fit a step, the most specific wins: Part + Machine, then Family + Machine, then Machine, then Part, then Family, then a blank catch-all (so a machine rule such as "CUT = Daily" beats a part’s campaign at that machine). Quantity comes from the most specific rule that has one; Scenario-tagged rules win ties.'),
 ('3  Say who takes it','Demand: customer, stock, part, quantity per day, days (Mon-Fri or Mon, Wed), shifts (S1; S2). Demand % in Scenarios scales both demand and plan.'),
 ('4  Change the flow','Routing: one row per step. Tag rows with a Scenario name to give a part a different route in that scenario only (it replaces the base route). Enabled = N skips a step. Also consumes adds a second input (e.g. an injected substrate).'),
 ('5  Change anything for one scenario','Overrides: Scenario, Sheet, Match column, Match value (* = every row), Change column, New value. Example: Machines / MachineID / KEBER / Shifts a day / 3. A Scenario column on any row of any sheet limits that row to the scenarios listed (separate with ;).'),
 ('6  Machines and calendar','Machines: Enabled, shifts a day, days, operators, crew group, pool, parallel stations. MachineCalendar: exceptions by machine, day and shift (Available Y/N). A machine with Placement = Box and a plan position and size is drawn in 2D and 3D; Notional = dashed in 2D only.'),
 ('7  People','People + Skills (0-4) + SkillLevels. Scenarios can swap a share of permanents for unskilled temps, start a new team, or auto-fill crews that are short with temps at a set level.'),
 ('8  Run it','Upload this file to the x900-vr repo (replace X900_Simulator_Config.xlsx) and both views and the Quest use it. To try a change first, use Load workbook in either view: it stays in that browser until you go back to the site file.'),
 ('9  Read the results','Launcher / Results: Plan, Tool changes, People, Stocks, Compare (every scenario side by side for the week), Checks (data problems found while reading this file). Download results gives an Excel file per scenario.'),
 ('Colours','Blue = key column (IDs that link sheets). Yellow = inputs. Navy headers are the field names the simulator reads: do not rename them. Add rows anywhere; blank rows are ignored.'),
 ('Units','Seconds unless the header says min. Quantities in car sets (one car = LH + RH set unless the part says otherwise). Plan positions in layout metres (x east, y north), same as the drawing /1000.'),
]

# ------------------------------------------------------------------ write
ws=wb.create_sheet('START');ws.sheet_properties.tabColor='FFB43A'
ws['A1']='X900 SIMULATOR CONTROL WORKBOOK';ws['A1'].font=Font(bold=True,size=16,color=NAVY)
ws['A2']='Every number the 2D and 3D/VR views show comes from this file. Steps 1-9 below; one sheet per topic; scenarios change the week without copying sheets.';ws['A2'].alignment=Alignment(wrap_text=True)
ws.merge_cells('A2:B2');ws.row_dimensions[2].height=32
for i,(a,b) in enumerate(START,4):
    ws.cell(row=i,column=1,value=a).font=Font(bold=True);c=ws.cell(row=i,column=2,value=b);c.alignment=Alignment(wrap_text=True,vertical='top');ws.row_dimensions[i].height=max(30,15*(len(b)//95+1))
ws.column_dimensions['A'].width=30;ws.column_dimensions['B'].width=120
sheet('Control',['Key','Value','Note'],CONTROL,{'Key':22,'Value':34,'Note':80},inputs=['Value'],tab='FFB43A')
sheet('Scenarios',SCH,SCEN,{'Scenario':28,'Description':62,'Labour':16},inputs='all',tab='FFB43A',
      notes={'Plan source':'Rules = generate the shift plan from PlanRules. Plan sheet = use the Plan sheet as typed.','Demand %':'Scales PlanRules quantities and Demand.',
             'Labour':'As rostered | Unskilled share | New team','Unskilled share %':'With Labour = Unskilled share: % of permanent operators swapped for level-1 temps',
             'Auto-fill missing crew':'Y = when a crew is short, add agency temps at Temp skill level (counts heads needed)','Sim week start date':'Blank = Settings value. Ages temps and new starters.'})
sheet('Overrides',OVH,OVR,{'Scenario':26,'Change column':22,'Note':46},key_cols=0,tab='FFB43A')
sheet('PlanRules',RUH,RULES,{'Slots':34,'Notes':54},key_cols=0,tab='2FD17A',
      notes={'Pattern':'Daily | Campaign | Off','Slots':'Campaign slots, separated by ;. A day (Mon) = every shift the machine works that day. A day + shift (Mon S1) = that shift; if the machine does not work it, the first shift it works that day.',
             'Priority':'Lower runs first within a machine and shift','Weekly qty':'Car sets per week (before Demand %). Blank = take it from a less specific rule'})
sheet('Demand',DEH,DEM,{'Notes':40},key_cols=0,tab='2FD17A')
sheet('MachineCalendar',CAH,CAL,{'Note':60},tab='2FD17A')
sheet('Machines',MH,MACH,{'Name':36,'3D ids':24,'Notes':50,'Operator at (3D ids)':20},tab='8FE3FF',
      notes={'Enabled':'N = machine unavailable all week (breakdown, not installed)','Placement':'Model = uses 3D ids. Box = drawn from Plan x/y, Width, Depth, Height in 2D and 3D. Notional = dashed box in 2D only. Pool = virtual machine shared by its members.',
             'Plan x (m)':'Layout metres east (drawing x / 1000), centre of the box','Plan y (m)':'Layout metres north, centre of the box','Days':'Mon-Fri, or a list like Mon; Tue; Thu'})
sheet('Routing',RH,RO,{'Notes':52,'Also consumes':22},tab='8FE3FF',
      notes={'Scenario':'Rows with a scenario name replace this part’s whole base route in that scenario','Enabled':'N = skip this step','Also consumes':'Extra input: PartID@StockID (x qty), separated by ;'})
sheet('Tools',hT,TL,{'Tool name':44,'Notes':54},tab='8FE3FF')
sheet('Parts',hP+['Scenario'],[r+[''] for r in P],{'Part name':40},tab='8FE3FF')
sheet('BOM',hB,BOM,tab='8FE3FF')
sheet('Stocks',hS,ST,{'Name':34,'Location':40,'Note':34},tab='C49BFF')
sheet('StockStart',hSS,SS,tab='C49BFF')
sheet('Containers',hC,CO,{'Type':30,'Notes':44},tab='C49BFF')
sheet('Shifts',hSh,SH,inputs=['Start','End','Net minutes'],key_cols=2,tab='C49BFF')
sheet('Settings',hSe,[r for r in SE if r[0] and r[0]!='Start stocks at'],{'Key':28,'Value':40,'Note':60},inputs=['Value'],tab='C49BFF')
sheet('People',hPe+['Scenario'],[r+[''] for r in PE],{'Notes':30},tab='FF6B9A')
sheet('Skills',hSk,SK,{'PersonID':12},tab='FF6B9A')
sheet('SkillLevels',hL,LV,tab='FF6B9A')
sheet('Plan',hPl+['Scenario'],[r+[''] for r in PL],key_cols=0,tab='55687A')
sheet('Packaging',hPk,PK,tab='55687A')
sheet('Questions',hQ,Q,{'Question':90,'Your answer':60},inputs=['Your answer'],tab='55687A')

# ------------------------------------------------------------------ lists + drop-downs
L=wb.create_sheet('Lists');L.sheet_state='visible'
DAYS=['Mon','Tue','Wed','Thu','Fri']
lists={'Scenario':[s[0] for s in SCEN],'MachineID':[r[0] for r in MACH],'ToolID':[r[0] for r in TL],'PartID':[r[0] for r in P],'StockID':[r[0] for r in ST],
 'Family':['DP','LT','UT','TRIM','INJ'],'Day':DAYS,'Shift':['S1','S2','S3'],'YN':['Y','N'],'Pattern':['Daily','Campaign','Off'],'PlanSource':['Rules','Plan sheet'],
 'Labour':['As rostered','Unskilled share','New team'],'Placement':['Model','Box','Notional','Pool'],'Mode':['Plan','Replenish','Pull','Oven','Pool','None'],
 'Sheet':['Machines','Tools','Parts','Routing','BOM','Stocks','StockStart','Containers','Shifts','Settings','People','Skills','SkillLevels','PlanRules','Demand','MachineCalendar','Plan'],
 'Level':[0,1,2,3,4],'UseCT':['Target','Measured'],'Type':['Permanent','Agency temp','New starter']}
rng={}
for i,(k,v) in enumerate(lists.items(),1):
    L.cell(row=1,column=i,value=k).font=Font(bold=True)
    for j,x in enumerate(v,2):L.cell(row=j,column=i,value=x)
    c=CL(i);rng[k]=f"Lists!${c}$2:${c}${max(len(v)+1,2)}"
# keys point at their own sheets so new rows join the drop-downs automatically
rng.update({'Scenario':'Scenarios!$A$2:$A$200','MachineID':'Machines!$A$2:$A$300','ToolID':'Tools!$A$2:$A$2000','PartID':'Parts!$A$2:$A$500','StockID':'Stocks!$A$2:$A$200'})
def dv(sn,col,key,n=1500):
    ws=wb[sn];d=DataValidation(type='list',formula1=rng[key],allow_blank=True,showErrorMessage=False);ws.add_data_validation(d);d.add(f'{col}2:{col}{n}')
def colof(sn,h):ws=wb[sn];return CL([c.value for c in ws[1]].index(h)+1)
for sn,h,k in [('Control','Value',None),('Scenarios','Plan source','PlanSource'),('Scenarios','Labour','Labour'),('Scenarios','Auto-fill missing crew','YN'),('Scenarios','Temp skill level','Level'),
               ('Overrides','Scenario','Scenario'),('Overrides','Sheet','Sheet'),('PlanRules','PartID','PartID'),('PlanRules','Family','Family'),('PlanRules','MachineID','MachineID'),
               ('PlanRules','Pattern','Pattern'),('PlanRules','Scenario','Scenario'),('Demand','StockID','StockID'),('Demand','PartID','PartID'),('Demand','Scenario','Scenario'),
               ('MachineCalendar','MachineID','MachineID'),('MachineCalendar','Day','Day'),('MachineCalendar','Shift','Shift'),('MachineCalendar','Available','YN'),('MachineCalendar','Scenario','Scenario'),
               ('Machines','Enabled','YN'),('Machines','Mode','Mode'),('Machines','Placement','Placement'),('Machines','Scenario','Scenario'),
               ('Routing','PartID','PartID'),('Routing','MachineID','MachineID'),('Routing','ToolID','ToolID'),('Routing','Input stock','StockID'),('Routing','Output stock','StockID'),
               ('Routing','Enabled','YN'),('Routing','Scenario','Scenario'),('Tools','MachineID','MachineID'),('Tools','Use CT','UseCT'),('BOM','Parent part','PartID'),('BOM','Child part','PartID'),
               ('Plan','Day','Day'),('Plan','Shift','Shift'),('Plan','MachineID','MachineID'),('Plan','PartID','PartID'),('Plan','ToolID','ToolID'),('Plan','Scenario','Scenario'),
               ('People','Shift','Shift'),('People','Type','Type'),('People','Home MachineID','MachineID'),('Parts','Family','Family')]:
    if k:dv(sn,colof(sn,h),k)
d=DataValidation(type='list',formula1=rng['Scenario'],allow_blank=False);wb['Control'].add_data_validation(d);d.add('B2')
d=DataValidation(type='list',formula1=rng['Day'],allow_blank=False);wb['Control'].add_data_validation(d);d.add('B3')
d=DataValidation(type='list',formula1=rng['Shift'],allow_blank=False);wb['Control'].add_data_validation(d);d.add('B4')
sk=wb['Skills'];d=DataValidation(type='list',formula1=rng['Level'],allow_blank=True);sk.add_data_validation(d);d.add(f'B2:{CL(sk.max_column)}500')
# flag routing rows whose machine or tool is unknown (light red)
red=PatternFill('solid',fgColor='F8C9C9')
wb['Routing'].conditional_formatting.add('C2:C1500',FormulaRule(formula=['AND(C2<>"",COUNTIF(Machines!$A:$A,C2)=0)'],fill=red))
wb['Routing'].conditional_formatting.add('D2:D1500',FormulaRule(formula=['AND(D2<>"",COUNTIF(Tools!$A:$A,D2)=0)'],fill=red))
wb['Plan'].conditional_formatting.add('D2:D3000',FormulaRule(formula=['AND(D2<>"",COUNTIF(Machines!$A:$A,D2)=0)'],fill=red))
out=os.path.join(ROOT,'X900_Simulator_Config.xlsx');wb.save(out);print('saved',out,wb.sheetnames)
