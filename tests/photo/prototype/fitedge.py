import json, sys, numpy as np, cv2
from scipy.optimize import minimize
import fitcam
W, H = 1069, 793
photo = cv2.imread('/mnt/user-data/uploads/904490ea-image.jpg')
brown = np.load('/tmp/m_brown.npy').astype(np.uint8)
region = cv2.dilate(brown, np.ones((9, 9), np.uint8)).astype(bool)
pe = cv2.Canny(cv2.GaussianBlur(cv2.cvtColor(photo, cv2.COLOR_BGR2GRAY), (5, 5), 0), 12, 35)
pe[~region] = 0
DT = cv2.distanceTransform((pe == 0).astype(np.uint8), cv2.DIST_L2, 3)
DT = np.minimum(DT, 15)

def tris_labels(path, colors=(70,)):
    parts = json.load(open(path)); T = []; N = []
    for p in parts:
        if p['color'] not in colors: continue
        t = np.array(p['tri']).reshape(-1, 3, 3); n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
        l = np.linalg.norm(n, axis=1); ok = l > 1e-6; t, n = t[ok], n[ok] / l[ok, None]
        T.append(t); N.append(n)
    T = np.concatenate(T); N = np.concatenate(N)
    ax = np.argmax(np.abs(N), 1); sgn = np.sign(N[np.arange(len(N)), ax])
    lab = (ax * 2 + (sgn > 0)).astype(int) + 1
    lab[np.abs(N).max(1) < 0.95] = 7 + (np.round(np.degrees(np.arctan2(N[np.abs(N).max(1) < 0.95, 1], N[np.abs(N).max(1) < 0.95, 2])) / 20).astype(int) % 18)
    return T, lab

def render_edges(T, lab, cam, scale=1.0):
    w, h = int(W * scale), int(H * scale)
    q = fitcam.project(T, cam, w, h)
    R = fitcam.rot(*cam[:3]); c = (T - cam[5:8]) @ R.T; d = cam[4] - c[..., 2].mean(1)
    order = np.argsort(-d)
    img = np.zeros((h, w), np.uint8)
    pts = np.round(q * 4).astype(np.int32)
    for i in order:
        cv2.fillConvexPoly(img, pts[i], int(lab[i]), lineType=cv2.LINE_8, shift=2)
    e = np.zeros_like(img, bool)
    e[:, 1:] |= img[:, 1:] != img[:, :-1]; e[1:, :] |= img[1:, :] != img[:-1, :]
    return e, img

care = np.load('/tmp/m_care.npy').astype(bool)
pe2 = pe.copy(); pe2[~care] = 0          # photo edges on the sled only (not presents/elf)
PY, PX = np.nonzero(pe2)
B = brown.astype(bool)
def cost(T, lab, cam):
    e, img = render_edges(T, lab, cam)
    ys, xs = np.nonzero(e & care)
    if len(ys) < 100: return 99
    a = DT[ys, xs].mean()                                   # render edges -> photo edges
    dt2 = np.minimum(cv2.distanceTransform((~e).astype(np.uint8), cv2.DIST_L2, 3), 15)
    b = dt2[PY, PX].mean()                                  # photo edges -> render edges
    m = img > 0
    iou = (m & B & care).sum() / max(((m | B) & care).sum(), 1)
    return a + b + 20 * (1 - iou)

if __name__ == '__main__':
    T, lab = tris_labels(sys.argv[1])
    cam0 = np.array(json.loads(sys.argv[2]))
    print('start', cost(T, lab, cam0), flush=True)
    spread = np.array([4, 4, 4, 3, 80, 10, 10, 10])
    best = (cost(T, lab, cam0), cam0)
    for k in range(int(sys.argv[3]) if len(sys.argv) > 3 else 3):
        x0 = best[1] if k == 0 else best[1] + np.random.default_rng(k).normal(0, 0.5, 8) * spread
        r = minimize(lambda x: cost(T, lab, x), x0, method='Nelder-Mead', options={'maxiter': 500, 'xatol': 0.02, 'fatol': 1e-4, 'initial_simplex': x0 + np.vstack([np.zeros(8), np.diag(spread)])})
        print(k, f'{r.fun:.3f}', np.round(r.x, 2).tolist(), flush=True)
        if r.fun < best[0]: best = (r.fun, r.x)
    print('BEST', f'{best[0]:.3f}', json.dumps(np.round(best[1], 2).tolist()))
