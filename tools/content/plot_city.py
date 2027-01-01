import json,sys,os,struct,math
import numpy as np
from PIL import Image, ImageDraw
ROOT=os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..'))
city=json.load(open(ROOT+'/Assets/Data/Cities/Resources/Cities/wonju.json'))
models=json.load(open(ROOT+'/tools/art/models.json'))
def foot(model):
    cat=models[model]['category']
    data=open(os.path.join(ROOT,'Assets','Art',cat,'Resources','Models',model+'.bomesh'),'rb').read()
    n=struct.unpack('<I',data[4:8])[0]; head=json.loads(data[8:8+n]); base=8+n; hx=hz=.5
    for part in head['parts']:
        lod=next((l for l in part['lods'] if l),None)
        if not lod: continue
        pos=np.frombuffer(data,np.float32,lod['verts']*3,base+lod['offset']).reshape(-1,3)
        hx=max(hx,float(np.abs(pos[:,0]+part['pivot'][0]).max())); hz=max(hz,float(np.abs(pos[:,2]+part['pivot'][2]).max()))
    return hx,hz
F={}
S=2.4
x0,y0,x1,y1=city['bounds']
W,H=int((x1-x0)*S),int((y1-y0)*S)
im=Image.new('RGB',(W,H),(110,150,90)); d=ImageDraw.Draw(im)
def P(x,y): return ((x-x0)*S, (y1-y)*S)
for r in city['roads']:
    a,b,w=r['a'],r['b'],r['width']
    d.line([P(*a),P(*b)],fill=(70,70,75),width=int(w*S))
for i in city['instances']:
    m=i['model']
    if m not in F: F[m]=foot(m)
    hx,hz=F[m]
    if abs(i['rot'])%180==90: hx,hz=hz,hx
    cat=models[m]['category']
    col={'Buildings':(200,190,170),'PowerSystems':(240,200,60),'Environment':(40,110,50)}.get(cat,(200,80,80))
    a=P(i['x']-hx,i['z']+hz); b=P(i['x']+hx,i['z']-hz)
    d.rectangle([a,b],fill=col,outline=(30,30,30))
for dd in city['districts']:
    r=dd['rect']; d.rectangle([P(r[0],r[3]),P(r[2],r[1])],outline=(0,200,255))
for sid in city['stages']:
    lv=json.load(open(ROOT+'/Assets/Data/Levels/Resources/Levels/'+sid+'.json'))
    for n in lv['nodes']:
        x,y=P(n['x'],n['z']); c={'source':(255,0,0),'pole':(255,255,255),'transformer':(255,140,0),'load':(0,255,120),'slot':(255,255,0)}.get(n['kind'],(255,0,255))
        d.ellipse([x-4,y-4,x+4,y+4],fill=c)
im.save(os.path.join(ROOT,'Docs','generated','city_map.png')); print(W,H, {k:(round(v[0],1),round(v[1],1)) for k,v in F.items() if models[k]['category']=='Buildings'})
