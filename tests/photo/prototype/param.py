import numpy as np, cv2, itertools, json
from scipy.optimize import minimize
import fitcam
W, H = 1069, 793
photo = cv2.imread('/mnt/user-data/uploads/904490ea-image.jpg')
brown = np.load('/tmp/m_brown.npy').astype(bool)
v = cv2.GaussianBlur(cv2.cvtColor(photo, cv2.COLOR_BGR2HSV)[..., 2].astype(float), (5, 5), 0)
P = np.zeros((H, W), np.uint8)               # photo classes: 1 side(-x) 2 front(-z) 3 top(-y) 4 other
P[brown & (v >= 100) & (v < 108)] = 1
P[brown & (v >= 75) & (v < 92)] = 2
P[brown & (v >= 108)] = 3
P[brown & (v < 75)] = 4
P[brown & (v >= 92) & (v < 100)] = 4
care = np.load('/tmp/m_care.npy').astype(bool)
care[380:520, 480:740] &= ~brown[380:520, 480:740] | (np.arange(380,520)[:,None] > 470)   # drop the steering bar region (brown, not modelled)
S = 0.5
Ps = cv2.resize(P, (int(W*S), int(H*S)), interpolation=cv2.INTER_NEAREST)
Cs = cv2.resize(care.astype(np.uint8), (int(W*S), int(H*S)), interpolation=cv2.INTER_NEAREST).astype(bool)

def box(x0,x1,y0,y1,z0,z1):
    v=np.array([[x,y,z] for x in (x0,x1) for y in (y0,y1) for z in (z0,z1)],float)
    f=[(0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3)]
    T=[]
    for a,b,c,d in f: T+= [[v[a],v[b],v[c]],[v[a],v[c],v[d]]]
    return T
def prism(poly_zy, x0, x1):
    # poly in (z,y) order around; extrude along x
    T=[]; n=len(poly_zy)
    A=[(x0,y,z) for z,y in poly_zy]; B=[(x1,y,z) for z,y in poly_zy]
    for i in range(1,n-1): T+=[[A[0],A[i],A[i+1]],[B[0],B[i+1],B[i]]]
    for i in range(n):
        j=(i+1)%n; T+=[[A[i],A[j],B[j]],[A[i],B[j],B[i]]]
    return [[np.array(p,float) for p in t] for t in T]
def quarter(zs, Lf, Hf, flat=0, seg=10):
    # square corner at back-top (zs,-Hf); front top (zs-Lf,-Hf); rounded front-bottom
    r=min(Lf,Hf)-flat
    cz, cy = zs-Lf+r, -Hf+ (Hf - r) + 0   # arc centre: r behind the front, r above the bottom
    cz, cy = zs-Lf+r+0, -r
    pts=[(zs,-Hf),(zs-Lf,-Hf)]
    if Hf-r>0: pts.append((zs-Lf,-r))
    for k in range(seg+1):
        a=np.pi/2*k/seg; pts.append((cz - r*np.cos(a), cy + r*np.sin(a)))
    if Lf-r>0: pts.append((zs,0))
    pts.append((zs,0))
    out=[pts[0]]
    for p in pts[1:]:
        if np.hypot(p[0]-out[-1][0],p[1]-out[-1][1])>1e-6: out.append(p)
    return out
def build(L=8, Hr=24, Hf=40, Lf=40, flat=0, wi=20, t=16, panel=False, yfl=None, drop=None):
    # rear walls: y in [-Hr, 0]; front pieces: top aligned with the rear wall top
    # (drop = Hf-Hr: they hang below the rear wall) unless drop is given
    zb = 0; zfront = -L*20; zs = zfront + Lf
    yfl = -Hr if yfl is None else yfl
    dy = (Hf - Hr) if drop is None else drop
    T=[]; lab=[]
    for s in (-1,1):
        xo, xi = s*(wi+t), s*wi
        x0,x1=min(xo,xi),max(xo,xi)
        T+=box(x0,x1,-Hr,0,zs,zb)
        T+=[[p+np.array([0,dy,0]) for p in tr] for tr in prism(quarter(zs,Lf,Hf,flat), x0, x1)]
    T+=box(-wi,wi,yfl,yfl+8,zs,zb)
    if panel: T+=box(-wi,wi,-Hf,0,zs,zs+16)
    T=np.array([[np.asarray(p,float) for p in t] for t in T])
    n=np.cross(T[:,1]-T[:,0],T[:,2]-T[:,0]); l=np.linalg.norm(n,axis=1); ok=l>1e-9; T=T[ok]; n=n[ok]/l[ok,None]
    # near outer face: the plane x = -(wi+t)
    lab=np.full(len(T),4)
    lab[np.all(np.abs(T[:,:,0]+(wi+t))<1e-6,axis=1)]=1
    return T, n, lab
def render(T, n, lab, cam):
    w,h=int(W*S),int(H*S)
    q=fitcam.project(T,cam,w,h)
    R=fitcam.rot(*cam[:3]); c=(T-cam[5:8])@R.T; d=cam[4]-c[...,2].mean(1)
    camdir = -R[2]                                  # direction the camera looks
    # two-sided: flip normals to face the camera for labelling side faces correctly
    img=np.zeros((h,w),np.uint8)
    pts=np.round(q*4).astype(np.int32)
    for i in np.argsort(-d): cv2.fillConvexPoly(img,pts[i],int(lab[i]),cv2.LINE_8,2)
    return img
Bs = Ps>0; Os = Ps==1
def score(model, cam):
    img=render(*model,cam)
    sil=img>0; o=img==1
    i1=(sil&Bs&Cs).sum()/max(((sil|Bs)&Cs).sum(),1)
    i2=(o&Os&Cs).sum()/max(((o|Os)&Cs).sum(),1)
    return 0.5*i1+0.5*i2
def fit(model, cam0, iters=400):
    spread=np.array([6,5,6,4,120,15,15,15])
    r=minimize(lambda x:-score(model,x),cam0,method='Nelder-Mead',options={'maxiter':iters,'xatol':0.05,'fatol':1e-5,'initial_simplex':cam0+np.vstack([np.zeros(8),np.diag(spread)])})
    return -r.fun, r.x
