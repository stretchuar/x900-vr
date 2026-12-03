# Builds a local copy of the site in /tmp/srv with the CDN libraries served locally (headless tests only)
import shutil,os,re
R='/home/claude/x900-vr';O='/tmp/srv'
os.makedirs(O+'/lib',exist_ok=True)
shutil.copy('/tmp/three/node_modules/three/build/three.min.js',O+'/lib/three.min.js')
for n in ('LineSegmentsGeometry','LineMaterial','LineSegments2'):shutil.copy(f'/tmp/three/node_modules/three/examples/js/lines/{n}.js',O+f'/lib/{n}.js')
shutil.copy('/tmp/xl/node_modules/xlsx/dist/xlsx.full.min.js',O+'/lib/xlsx.full.min.js')
for f in ('index.html','plan.html'):
    s=open(f'{R}/{f}').read()
    s=s.replace('https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js','lib/three.min.js').replace('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js','lib/xlsx.full.min.js')
    s=re.sub(r'https://cdn\.jsdelivr\.net/npm/three@0\.128\.0/examples/js/lines/','lib/',s)
    open(f'{O}/{f}','w').write(s)
shutil.copy(f'{R}/X900_Simulator_Config.xlsx',O)
print('served copy ready')
