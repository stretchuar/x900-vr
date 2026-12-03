"""Builds index.html (3D/VR) and plan.html (2D) from src/. Run from the repo root: python3 src/build.py"""
import json,os,subprocess
R=os.path.dirname(os.path.abspath(__file__));D=os.path.join(R,'data')
# refresh the built-in fallback copy of the workbook (same reader as the browser)
try:subprocess.run(['node',os.path.join(R,'tools','embed.js')],check=True,env=dict(os.environ,XLSX_PATH=os.environ.get('XLSX_PATH','/tmp/xl/node_modules/xlsx')))
except Exception as e:print('embed skipped:',e)
def rd(p):return open(os.path.join(R,p),encoding='utf-8').read()
dim=json.dumps(json.load(open(os.path.join(D,'dim.json'))),separators=(',',':')).replace('</','<\\/')
P=rd('data/planP.b64').strip();L=rd('data/planL.b64').strip()
cfg=json.dumps(json.load(open(os.path.join(D,'config_embedded.json'))),separators=(',',':'),ensure_ascii=False).replace('</','<\\/')
boards=json.dumps(json.load(open(os.path.join(D,'boards.json'))),separators=(',',':'),ensure_ascii=False)
names=('LineSegmentsGeometry','LineMaterial','LineSegments2')
cdn='<script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>\n'+''.join(f'<script src="https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/lines/{n}.js"></script>\n' for n in names)
def fill(t,libs=''):
    for k,v in (('__LIBS__',libs),('__DIM__',dim),('__PLANP__',P),('__PLANL__',L),('__CONFIG__',cfg),('__SIM__',rd('sim.js')),('__XCFG__',rd('xcfg.js') if os.path.exists(os.path.join(R,'xcfg.js')) else ''),('__BOARDS__',boards)):
        t=t.replace(k,v)
    return t
out=os.path.dirname(R)
open(os.path.join(out,'index.html'),'w',encoding='utf-8').write(fill(rd('template3d.html'),cdn))
open(os.path.join(out,'plan.html'),'w',encoding='utf-8').write(fill(rd('template2d.html')))
print('built',os.path.getsize(os.path.join(out,'index.html')),os.path.getsize(os.path.join(out,'plan.html')))
