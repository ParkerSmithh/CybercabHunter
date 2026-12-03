import numpy as np, math, json, re, warnings, sys; warnings.filterwarnings('ignore')
from PIL import Image
from scipy import ndimage
from scipy.optimize import minimize
from pyproj import Geod
O='/private/tmp/claude-501/-Users-parkersmith-Downloads-Website/1812ce6b-e8fa-4c4a-bb68-d8615d0ce6f0/scratchpad/dal/'
import subprocess
WT='/Users/parkersmith/Downloads/Website/.worktrees/claude-dallas-accuracy'
g=lambda s:np.array(json.loads(re.sub(r'\s','',re.search(r'DALLAS_SERVICE_ZONE = (\[[\s\S]*?\]);',s)[1])))
CUR=g(open(WT+'/public/js/austin-map.js').read()); OLD=g(subprocess.run(['git','-C',WT,'show','79b116c^:public/js/austin-map.js'],capture_output=True,text=True).stdout)
R=6378137.; G=Geod(ellps='WGS84')
M=lambda L:(lambda r:np.stack([R*r[:,0],R*np.log(np.tan(np.pi/4+r[:,1]/2))],1))(np.radians(np.atleast_2d(np.array(L,float))))
c0=M(CUR[:-1]).mean(0); GR=math.cos(math.radians(32.85))
inv=lambda m:np.stack([np.degrees(m[:,0]/R),np.degrees(2*np.arctan(np.exp(m[:,1]/R))-np.pi/2)],1)
ar=lambda r:abs(G.polygon_area_perimeter(*zip(*r))[0])/2589988.110336
DS=np.array
def design(m): u=m/10000.; return np.stack([np.ones(len(u)),u[:,0],u[:,1]],1)
def to_px(C,L): return design(M(L)-c0)@C
def to_ll(C,p): B=C[1:].T/10000.; return inv((p-C[0])@np.linalg.inv(B).T+c0)
def centre(img,p,nn,W):
    s=np.arange(-W,W+.1,.25); q=p+np.outer(s,nn); w=ndimage.map_coordinates(img,[q[:,1],q[:,0]],order=1)
    return (s*w).sum()/w.sum() if w.sum()>2 else None
def linefit(line,ring,C,skip=(),it=14,W0=14,size=None):
    for k in range(it):
        W=W0 if k<5 else 6; rows=[];res=[];px=to_px(C,ring);u=design(M(ring)-c0)
        for i in range(len(ring)-1):
            if i in skip: continue
            A,B=px[i],px[i+1];L=np.hypot(*(B-A)); 
            if L<24: continue
            d=(B-A)/L;nn=np.array([-d[1],d[0]])
            for t in np.arange(10,L-10,4):
                p=A+d*t
                if size and not(5<p[0]<size[0]-5 and 5<p[1]<size[1]-5): continue
                c=centre(line,p,nn,W)
                if c is None: continue
                U=u[i]+(u[i+1]-u[i])*(t/L); rows.append(np.concatenate([U*nn[0],U*nn[1]]));res.append(c)
        J=np.array(rows);res=np.array(res);keep=np.abs(res)<max(3*np.median(np.abs(res)),1.2)
        x=np.linalg.lstsq(J[keep],res[keep],rcond=None)[0]; C=C+x.reshape(2,3).T
    return C,res
E1=json.load(open(O+'osm.json'))['elements']
def roads(C,size,step=40):
    W=[];gid=[]
    for e in E1:
        q=M([[a['lon'],a['lat']] for a in e['geometry']])-c0
        for s,t in zip(q[:-1],q[1:]):
            n=max(1,int(np.hypot(*(t-s))/step))
            for i in range(n): W.append(s+(t-s)*i/n);gid.append(e['id'])
    W=np.array(W);gid=np.array(gid);p=design(W)@C;ok=(p[:,0]>20)&(p[:,1]>20)&(p[:,0]<size[0]-20)&(p[:,1]<size[1]-20)
    return W[ok],gid[ok]
def run(name,C,hp,size,mpp):
    W,gid=roads(C,size);D=design(W);f=ndimage.gaussian_filter(hp,1.0)
    P0=D@C
    def fit(sel):
        o=lambda v:-ndimage.map_coordinates(f,(D[sel]@(C+v.reshape(3,2)))[:,::-1].T,order=1).mean()
        best=None
        for dx in(-5,0,5):
            for dy in(-5,0,5):
                st=np.zeros(6);st[0]=dx;st[1]=dy
                r=minimize(o,st,method='Nelder-Mead',options=dict(initial_simplex=np.vstack([st]+[st+np.eye(6)[i]*1.5 for i in range(6)]),maxiter=3000,xatol=.005,fatol=1e-5))
                if best is None or r.fun<best.fun:best=r
        return best.x.reshape(3,2)
    def resid(v,sel):
        p=D[sel]@(C+v);gx=np.arange(-9,9.1,.5)
        sc=np.array([[ndimage.map_coordinates(f,[p[:,1]+dy,p[:,0]+dx],order=1).mean() for dx in gx] for dy in gx]);i,j=np.unravel_index(sc.argmax(),sc.shape);return gx[j],gx[i]
    half=gid%2==0;v=fit(~half)
    H,Wd=size[1],size[0]
    for lbl,s in (('all',half),('north',half&(P0[:,1]<H*.45)),('south',half&(P0[:,1]>H*.55)),('west',half&(P0[:,0]<Wd*.4)),('east',half&(P0[:,0]>Wd*.6)),('NW',half&(P0[:,1]<H*.5)&(P0[:,0]<Wd*.5)),('NE',half&(P0[:,1]<H*.5)&(P0[:,0]>Wd*.5))):
        if s.sum()<100: continue
        b=resid(np.zeros((3,2)),s);a=resid(v,s);print(f'{name:5s} held-out {lbl:6s} n={s.sum():5d} before ({b[0]:+.1f},{b[1]:+.1f})px = {math.hypot(*b)*mpp:4.0f} m E{b[0]*mpp:+.0f} N{-b[1]*mpp:+.0f}   after {math.hypot(*a)*mpp:4.0f} m')
    va=fit(np.ones(len(W),bool)); print(f'{name} halves agree within',np.round(np.abs((v-va)@np.ones(2)).max(),2),'px'); return C+va
def vertices(line,C,ring,n0,n1,size):
    px=to_px(C,ring);L=[]
    for i in range(n0,n1):
        A,B=px[i],px[i+1];l=np.hypot(*(B-A));d=(B-A)/l;nn=np.array([-d[1],d[0]]);pts=[]
        for rep in range(3):
            pts=[]
            for t in np.arange(8,l-8,2):
                p=A+d*t
                if not(3<p[0]<size[0]-3 and 3<p[1]<size[1]-3):continue
                c=centre(line,p,nn,10 if rep==0 else 6)
                if c is not None: pts.append(p+nn*c)
            pts=np.array(pts);m=np.median(pts,0);q=pts-pts.mean(0);d2=np.linalg.svd(q)[2][0];d2*=np.sign(d2@d);nn=np.array([-d2[1],d2[0]]);off=(pts-pts.mean(0))@nn;pts=pts[np.abs(off)<3*np.std(off)+.3];ctr=pts.mean(0);d=d2;A=ctr+d*((A-ctr)@d)
        L.append((ctr,d,np.std((pts-ctr)@nn)))
    V=[]
    for (p,d,_),(q,e,_) in zip(L[:-1],L[1:]): V.append(p+d*np.linalg.solve(np.stack([d,-e],1),q-p)[0])
    return np.array(V),L
a1=np.asarray(Image.open(O+'img1.jpg').convert('RGB')).astype(float);a2=np.asarray(Image.open(O+'img2.jpg').convert('RGB')).astype(float)
def comp(x,th):
    lab,n=ndimage.label(x>th,np.ones((3,3)));z=ndimage.sum(x>th,lab,range(1,n+1));k=1+int(np.argmax(z));return x*ndimage.binary_dilation(lab==k,iterations=3)
w1=np.clip((a1.min(2)-170)/70,0,1);w1[:320,:480]=0;w1=comp(w1,.6)
b1=np.clip((a1[...,2]-a1[...,0]-110)/90,0,1)*(a1[...,2]>190);b1[:320,:480]=0;b1=comp(b1,.4)
r2=np.clip((a2[...,0]-a2[...,1]-70)/90,0,1);r2=comp(r2,.4)
def init(pairs):
    U=design(M([p[0] for p in pairs])-c0);return np.linalg.lstsq(U,np.array([p[1] for p in pairs],float),rcond=None)[0]
