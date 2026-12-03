exec(open('/private/tmp/claude-501/-Users-parkersmith-Downloads-Website/1812ce6b-e8fa-4c4a-bb68-d8615d0ce6f0/scratchpad/dal/cal.py').read())
z=np.load(O+'cal.npz');C1,C2,N1,N2=[z[k] for k in('C1','C2','N1','N2')];P1=np.load(O+'P1.npy');P2=np.load(O+'P2.npy')
f=lambda a,b:((b[0]-a[0])*111320*math.cos(math.radians(32.85)),(b[1]-a[1])*110900)
# southern drawn lines, blue and white, by roads
V,_=vertices(w1,C1,OLD,10,18,(1932,1932));SP=to_ll(N1,V)   # OLD 11..17 = east elbow .. west corner
for p,c in zip(SP,OLD[11:18]): e=f(c,p);print('south',c,'E%+.0f N%+.0f = %.0f m'%(*e,math.hypot(*e)))
full=np.vstack([SP[-1:],P1,SP]);print('AREA whole outline by roads (new edges + drawn south) %.2f'%ar(full));np.save(O+'full.npy',full)
# interchanges: local registration
def hp(a,bad):
    h=ndimage.gaussian_filter(a.mean(2),1.2)-ndimage.gaussian_filter(a.mean(2),12);h=np.clip(h,-10,20);h[ndimage.binary_dilation(bad,iterations=4)]=0;return ndimage.gaussian_filter(h,1.0)
H1=hp(a1,(w1>.2)|(b1>.2));H2=hp(a2,r2>.2)
X={'I-635 / I-35E':(-96.9005,32.9135),'I-635 / DNT':(-96.8215,32.9235),'I-635 / US 75':(-96.7645,32.9235),'US 75 / Loop 12':(-96.7700,32.8647),'I-35E / Loop 12 (NW)':(-96.9010,32.8745),'SH 183 / Loop 12':(-96.9200,32.8385),'I-30 / I-35E':(-96.8080,32.7680),'I-30 / I-45':(-96.7850,32.7760)}
for k,c in X.items():
    out=k.ljust(22)
    for nm,C,N,h,sz,mp in (('img1',C1,N1,H1,(1932,1932),18.14),('img2',C2,N2,H2,(1430,882),19.29)):
        W,_=roads(C,sz,20);m=M([c])-c0;s=np.hypot(*(W-m).T)<1800/GR
        if s.sum()<60: out+=' | %s -'%nm;continue
        r=[]
        for CC in(C,N):
            p=design(W[s])@CC;gx=np.arange(-9,9.1,.5);sc=np.array([[ndimage.map_coordinates(h,[p[:,1]+dy,p[:,0]+dx],order=1).mean() for dx in gx] for dy in gx]);i,j=np.unravel_index(sc.argmax(),sc.shape);r.append(math.hypot(gx[i],gx[j])*mp)
        out+=' | %s before %3.0f m after %3.0f m'%(nm,*r)
    print(out)
# distances: current polygon new edges vs proposed
from shapely.geometry import LineString,Point
P=(P1+P2)/2;prop=np.vstack([CUR[:1],P,CUR[9:]]).round(6);tr=lambda L:np.stack([(L[:,0]+96.8)*111320*math.cos(math.radians(32.85)),(L[:,1]-32.85)*110900],1)
cl=LineString(tr(CUR));pl=LineString(tr(prop[:10]));d=[cl.distance(pl.interpolate(t)) for t in np.linspace(0,pl.length,800)];print('current vs proposed along new edges: mean %.0f p95 %.0f max %.0f m'%(np.mean(d),np.percentile(d,95),max(d)))
for i,n in ((P1,'img1'),(P2,'img2')):
    l=LineString(tr(np.vstack([CUR[:1],i,CUR[9:10]])));d=[pl.distance(l.interpolate(t)) for t in np.linspace(0,l.length,800)];print('proposed vs',n,'mean %.0f max %.0f'%(np.mean(d),max(d)))
from shapely.geometry import Polygon
json.dump(full.round(6).tolist(),open(O+'full.json','w'));print('valid',Polygon(full).is_valid,Polygon(prop).is_valid,'AREA %.2f'%ar(prop),'current %.2f'%ar(CUR),'old zone outside: %.4f'%(Polygon(OLD).difference(Polygon(prop)).area))
json.dump(prop.tolist(),open(O+'proposed.json','w'))
import cv2
D=WT+'/docs/verification/dallas-zone-expansion/accuracy-2026-12/';import os;os.makedirs(D,exist_ok=True)
for n,a,C,N,sz in(('image1',a1,C1,N1,1932),('image2',a2,C2,N2,1430)):
    for tag,CC,ring,col in(('before',N,CUR,(255,70,70)),('after',N,prop,(90,255,120))):
        im=np.clip(a*1.5,0,255).astype(np.uint8).copy();s=2;im=cv2.resize(im,None,fx=s,fy=s)
        for e in E1:
            q=to_px(CC,[[g['lon'],g['lat']] for g in e['geometry']])*s;cv2.polylines(im,[q.astype(np.int32)],False,(0,220,255),1,cv2.LINE_AA)
        cv2.polylines(im,[(to_px(CC,ring)*s).astype(np.int32)],True,col,2,cv2.LINE_AA)
        cv2.imwrite(D+f'{tag}-{n}.jpg',im[...,::-1],[cv2.IMWRITE_JPEG_QUALITY,82])
    im=np.clip(a*1.5,0,255).astype(np.uint8).copy();im=cv2.resize(im,None,fx=4,fy=4)
    cx,cy=(to_px(N,[CUR[7]])[0] if n=='image2' else to_px(N,[CUR[4]])[0])*4
    for ring,col in((CUR,(255,70,70)),(prop,(90,255,120))): cv2.polylines(im,[(to_px(N,ring)*4).astype(np.int32)],True,col,2,cv2.LINE_AA)
    cv2.imwrite(D+f'detail-{n}.jpg',im[int(max(0,cy-180)):int(cy+420),int(max(0,cx-450)):int(cx+450),::-1],[cv2.IMWRITE_JPEG_QUALITY,88])
