exec(open('/private/tmp/claude-501/-Users-parkersmith-Downloads-Website/1812ce6b-e8fa-4c4a-bb68-d8615d0ce6f0/scratchpad/dal/cal.py').read())
# image 1: white line to old ring, notch (segs 3..9) skipped
C1=init([(OLD[0],(769,997)),(OLD[11],(1434,1285)),(OLD[15],(992,1763)),(OLD[17],(432,1269)),(OLD[16],(440,1695)),(OLD[13],(1312,1590))])
C1,res=linefit(w1,OLD,C1,skip=range(3,10));m1=10000*GR/np.hypot(*C1[1]);print('img1 white vs old: m/px %.2f line-centre mean|d| %.2f px = %.0f m p95 %.0f m max %.0f m'%(m1,np.abs(res).mean(),np.abs(res).mean()*m1,np.percentile(np.abs(res),95)*m1,np.abs(res).max()*m1))
C2=init([(CUR[4],(139,46)),(CUR[7],(1026,41)),(CUR[8],(1072,465)),(CUR[2],(268,677)),(CUR[1],(154,810)),(CUR[0],(37,846))])
C2,res=linefit(r2,CUR,C2,size=(1430,882));m2=10000*GR/np.hypot(*C2[1]);print('img2 red vs current: m/px %.2f line-centre mean|d| %.2f px = %.0f m p95 %.0f m max %.0f m'%(m2,np.abs(res).mean(),np.abs(res).mean()*m2,np.percentile(np.abs(res),95)*m2,np.abs(res).max()*m2))
def hp(a,bad):
    h=ndimage.gaussian_filter(a.mean(2),1.2)-ndimage.gaussian_filter(a.mean(2),12);h=np.clip(h,-10,20);h[ndimage.binary_dilation(bad,iterations=6)]=0;return h
N1=run('img1',C1,hp(a1,(w1>.2)|(b1>.2)),(1932,1932),m1);N2=run('img2',C2,hp(a2,r2>.2),(1430,882),m2)
np.savez(O+'cal.npz',C1=C1,C2=C2,N1=N1,N2=N2)
V1,L1=vertices(b1,C1,CUR,0,9,(1932,1932));V2,L2=vertices(r2,C2,CUR,0,9,(1430,882))
print('edge straightness px',[round(x[2],2) for x in L1],[round(x[2],2) for x in L2])
P1,P2=to_ll(N1,V1),to_ll(N2,V2)
print('vertex  code            road-cal img1 move(E,N m)   img2 move   img1-vs-img2')
for i in range(8):
    f=lambda a,b:((b[0]-a[0])*111320*math.cos(math.radians(32.85)),(b[1]-a[1])*110900)
    x,y=f(CUR[i+1],P1[i]),f(CUR[i+1],P2[i]);print(i+1,CUR[i+1],'img1 E%+.0f N%+.0f =%.0f'%(*x,math.hypot(*x)),'| img2 E%+.0f N%+.0f =%.0f'%(*y,math.hypot(*y)),'| diff %.0f'%math.hypot(x[0]-y[0],x[1]-y[1]))
for lbl,P in (('img1',P1),('img2',P2),('mean',(P1+P2)/2)):
    r=np.vstack([CUR[:1],P,CUR[9:]]);print('AREA new verts',lbl,'%.2f'%ar(r),'code %.2f'%ar(CUR))
# whole outline by road calibration of image1 (blue line entire)
Vall,_=vertices(b1,C1,np.vstack([CUR,CUR[1:2]]),0,16,(1932,1932)) if 0 else (None,None)
oldpx=to_px(C1,CUR); wl=to_ll(N1,oldpx);print('road-cal of the drawn old corners vs code (m):',[round(G.inv(*a,*b)[2]) for a,b in zip(wl,CUR)])
print('AREA whole by roads img1 %.2f'%ar(np.vstack([wl[:1],P1,wl[9:]])))
DAL=(-96.8508767,32.8459447);q=to_ll(N2,np.array([[383,668.]]))[0];q0=to_ll(C2,np.array([[383,668.]]))[0]
print('DAL icon by roads',q.round(5),'to FAA ARP %.0f m'%G.inv(*q,*DAL)[2],'| by old alignment %.0f m'%G.inv(*q0,*DAL)[2])
np.save(O+'P1.npy',P1);np.save(O+'P2.npy',P2)
