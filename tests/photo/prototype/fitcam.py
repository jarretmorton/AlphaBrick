import json, sys, numpy as np, cv2
from scipy.optimize import minimize
S = 0.5  # work at half size
brown = np.load('/tmp/m_brown.npy'); care = np.load('/tmp/m_care.npy')
H0, W0 = brown.shape
H, W = int(H0 * S), int(W0 * S)
B = cv2.resize(brown, (W, H), interpolation=cv2.INTER_NEAREST).astype(bool)
C = cv2.resize(care, (W, H), interpolation=cv2.INTER_NEAREST).astype(bool)

def load(path, colors=(70,)):
    parts = json.load(open(path))
    T = [np.array(p['tri']).reshape(-1, 3, 3) for p in parts if p['color'] in colors]
    return np.concatenate(T)

def rot(yaw, pitch, roll):
    d = np.pi / 180; cy, sy, cp, sp = np.cos(yaw*d), np.sin(yaw*d), np.cos(pitch*d), np.sin(pitch*d)
    right = np.array([cy, 0, -sy]); fwd = np.array([sy*cp, sp, cy*cp]); down = np.cross(fwd, right)
    cr, sr = np.cos(roll*d), np.sin(roll*d)
    r2 = cr*right - sr*down; d2 = sr*right + cr*down
    return np.array([r2, d2, -fwd])

def project(P, cam, W=W, H=H):
    yaw, pitch, roll, fov, dist, tx, ty, tz = cam
    R = rot(yaw, pitch, roll); c = (P - [tx, ty, tz]) @ R.T
    f = (H / 2) / np.tan(np.radians(fov) / 2); d = np.maximum(dist - c[..., 2], 1e-3)
    return np.stack([c[..., 0] * f / d + W / 2, c[..., 1] * f / d + H / 2], -1)

def sil(T, cam, W=W, H=H):
    q = project(T, cam, W, H)
    m = np.zeros((H, W), np.uint8)
    cv2.fillPoly(m, [np.round(t * 4).astype(np.int32) for t in q], 1, lineType=cv2.LINE_8, shift=2)
    return m.astype(bool)

def score(T, cam):
    m = sil(T, cam)
    inter = (m & B & C).sum(); uni = ((m | B) & C).sum()
    return inter / max(uni, 1)

if __name__ == '__main__':
    T = load(sys.argv[1])
    cam0 = np.array(json.loads(sys.argv[2]))
    best = (score(T, cam0), cam0)
    rng = np.random.default_rng(1)
    # random restarts around the guess, then Nelder-Mead
    spread = np.array([25, 15, 20, 10, 150, 40, 40, 40])
    cands = [cam0] + [cam0 + rng.normal(0, 1, 8) * spread for _ in range(int(sys.argv[3]) if len(sys.argv) > 3 else 200)]
    scored = sorted(((score(T, c), tuple(c)) for c in cands), reverse=True)[:4]
    for s, c in scored:
        r = minimize(lambda x: -score(T, x), np.array(c), method='Nelder-Mead', options={'maxiter': 700, 'xatol': 0.05, 'fatol': 1e-5, 'initial_simplex': np.array(c) + np.vstack([np.zeros(8), np.diag(spread * 0.3)])})
        if -r.fun > best[0]: best = (-r.fun, r.x)
        print(f'{-r.fun:.4f}', np.round(r.x, 2).tolist(), flush=True)
    print('BEST', f'{best[0]:.4f}', json.dumps(np.round(best[1], 2).tolist()))
