exec(open('/private/tmp/claude-501/-Users-parkersmith-Downloads-Website/1812ce6b-e8fa-4c4a-bb68-d8615d0ce6f0/scratchpad/dal/cal.py').read())
from shapely.geometry import LineString,Polygon,Point
z=np.load(O+'cal.npz');N1,N2=z['N1'],z['N2'];NOV=np.array(g(subprocess.run(['git','-C',WT,'show','origin/main:public/js/austin-map.js'],capture_output=True,text=True).stdout))
c0=M(NOV[:-1]).mean(0)
tr=lambda L:np.stack([(np.array(L)[:,0]+96.8)*111320*math.cos(math.radians(32.85)),(np.array(L)[:,1]-32.85)*110900],1)
# residual of drawn line centre vs final ring, per image
for nm,line,N,sz,ring,mp in (('img1 new edges',b1,N1,(1932,1932),CUR[:10],18.14),('img1 south (white)',w1,N1,(1932,1932),CUR[9:],18.14),('img2 new edges',r2,N2,(1430,882),CUR[:10],19.29)):
    px=to_px(N,ring);res=[]
    for A,B in zip(px[:-1],px[1:]):
        l=np.hypot(*(B-A));d=(B-A)/l;nn=np.array([-d[1],d[0]])
        for t in np.arange(8,l-8,2):
            p=A+d*t
            if 3<p[0]<sz[0]-3 and 3<p[1]<sz[1]-3:
                c=centre(line,p,nn,7)
                if c is not None: res.append(abs(c)*mp)
    print(nm,'mean %.0f p95 %.0f max %.0f m n=%d'%(np.mean(res),np.percentile(res,95),max(res),len(res)))
a,b=Polygon(tr(NOV)),Polygon(tr(CUR));print('area',round(ar(CUR),2),'was',round(ar(NOV),2),'added %.2f removed %.2f mi2'%(b.difference(a).area/2589988,a.difference(b).area/2589988))
d=[LineString(tr(NOV)).distance(LineString(tr(CUR)).interpolate(t,True)) for t in np.linspace(0,1,1500)];print('old vs corrected boundary mean %.0f max %.0f m'%(np.mean(d),max(d)))
cams=[c for c in json.load(open(WT+'/public/data/traffic-cameras.json')) if c['city']=='dallas']
L=sorted((round(LineString(tr(CUR)).distance(Point(*tr([[c['lng'],c['lat']]])[0]))),c['name'],b.contains(Point(*tr([[c['lng'],c['lat']]])[0]))) for c in cams);print(L[:4])
