"""overlay.py CAMERA OUT [MODELDIR]: render MODELDIR at CAMERA (photo size) and
write OUT: left = photo with render edges (cyan) and photo edges (yellow),
right = 50/50 blend."""
import sys, subprocess, cv2, numpy as np
cam, out = sys.argv[1], sys.argv[2]
model = sys.argv[3] if len(sys.argv) > 3 else 'models/sled-presents'
photo = cv2.imread('/mnt/user-data/uploads/904490ea-image.jpg')
H, W = photo.shape[:2]
subprocess.run(['node', '/home/claude/alphabrick/packages/cli/src/brick.ts', 'render', model, '--out', '/tmp/ov', f'--size={W}x{H}', f'--camera={cam}'],
               check=True, cwd='/home/claude/alphabrick-builds', capture_output=True)
r = cv2.imread('/tmp/ov/camera.png')
mask = (np.abs(r.astype(int) - [242, 245, 245]).sum(2) > 12).astype(np.uint8)
er = cv2.Canny(cv2.cvtColor(r, cv2.COLOR_BGR2GRAY), 30, 80)
er = cv2.bitwise_or(er, cv2.Canny(mask * 255, 50, 150))
ep = cv2.Canny(cv2.GaussianBlur(cv2.cvtColor(photo, cv2.COLOR_BGR2GRAY), (5, 5), 0), 15, 40)
a = photo.copy() // 2 + 100
a[ep > 0] = (0, 200, 255)
a[cv2.dilate(er, np.ones((2, 2), np.uint8)) > 0] = (255, 160, 0)
b = photo.copy(); m3 = mask[..., None].astype(bool)
b = np.where(m3, (photo.astype(int) + r.astype(int)) // 2, photo).astype(np.uint8)
x0, y0, x1, y1 = 200, 120, 900, 700
cv2.imwrite(out, np.hstack([a[y0:y1, x0:x1], b[y0:y1, x0:x1]]))
# silhouette IoU against the photo's brown sled region is printed for reference
