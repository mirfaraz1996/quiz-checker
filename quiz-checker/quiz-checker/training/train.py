"""Train the small A-E handwritten letter classifier used by the app.

Data: EMNIST Letters (Cohen et al., 2017), upper and lower case merged per letter.
Usage: python train.py <folder with emnist-letters-*.gz> <output model.json>
"""
import base64, gzip, json, os, sys
import numpy as np
import cv2
import tensorflow as tf

rng = np.random.default_rng(7)
CLASSES = ["A", "B", "C", "D", "E", "?"]  # "?" = anything that is not a clean A-E


def load(folder, split):
    with gzip.open(os.path.join(folder, f"emnist-letters-{split}-images-idx3-ubyte.gz")) as f:
        x = np.frombuffer(f.read(), np.uint8, offset=16).reshape(-1, 28, 28)
    with gzip.open(os.path.join(folder, f"emnist-letters-{split}-labels-idx1-ubyte.gz")) as f:
        y = np.frombuffer(f.read(), np.uint8, offset=8)
    return x.transpose(0, 2, 1), y.astype(int)  # EMNIST is stored transposed; labels 1..26


def normalize(img):
    """Must stay identical to normalizeGlyph() in src/core/glyph.ts."""
    m = img.max()
    if m <= 0:
        return np.zeros((28, 28), np.float32)
    ys, xs = np.nonzero(img > 0.25 * m)
    crop = img[ys.min(): ys.max() + 1, xs.min(): xs.max() + 1] / m
    h, w = crop.shape
    side = max(h, w)
    sq = np.zeros((side, side), np.float32)
    sq[(side - h) // 2: (side - h) // 2 + h, (side - w) // 2: (side - w) // 2 + w] = crop
    # area-weighted resize to 24x24 (same maths as the TypeScript version)
    out = np.zeros((28, 28), np.float32)
    out[2:26, 2:26] = area_resize(sq, 24)
    mx = out.max()
    return out / mx if mx > 0 else out


def area_matrix(n, m):
    a = np.zeros((m, n), np.float32)
    s = n / m
    for i in range(m):
        lo, hi = i * s, (i + 1) * s
        for j in range(int(np.floor(lo)), min(n, int(np.ceil(hi)))):
            a[i, j] = max(0.0, min(hi, j + 1) - max(lo, j)) / s
    return a


_cache = {}


def area_resize(sq, m):
    n = sq.shape[0]
    if n not in _cache:
        _cache[n] = area_matrix(n, m)
    a = _cache[n]
    return a @ sq @ a.T


def augment(img):
    big = cv2.resize(img.astype(np.float32) / 255.0, (64, 64), interpolation=cv2.INTER_CUBIC)
    big = np.pad(big, 10)
    c = (42, 42)
    M = cv2.getRotationMatrix2D(c, rng.uniform(-14, 14), rng.uniform(0.9, 1.1))
    M[0, 1] += rng.uniform(-0.18, 0.18)  # shear
    big = cv2.warpAffine(big, M, (84, 84))
    big[:, :] = cv2.resize(cv2.resize(big, (int(84 * rng.uniform(0.75, 1.25)), 84)), (84, 84))
    mode = rng.integers(0, 4)
    if mode == 0:  # thick marker
        big = cv2.dilate(big, np.ones((3, 3)), iterations=int(rng.integers(1, 3)))
    elif mode in (1, 2):  # ball pen: thinner, hard edged strokes like a binarised scan
        b = (big > rng.uniform(0.3, 0.6)).astype(np.float32)
        er = cv2.erode(b, np.ones((3, 3)), iterations=int(rng.integers(1, 4)))
        big = er if er.sum() > 0.25 * b.sum() else b
    if rng.random() < 0.5:
        big = (big > rng.uniform(0.25, 0.55)).astype(np.float32)
    return normalize(big)


def scribble():
    img = np.zeros((84, 84), np.float32)
    kind = rng.integers(0, 3)
    if kind == 0:  # heavy cross-out
        for _ in range(int(rng.integers(6, 14))):
            p = rng.integers(12, 72, 4)
            cv2.line(img, (int(p[0]), int(p[1])), (int(p[2]), int(p[3])), 1.0, int(rng.integers(2, 6)))
    elif kind == 1:  # dash / dot / tick
        p = rng.integers(12, 72, 6)
        cv2.line(img, (int(p[0]), int(p[1])), (int(p[2]), int(p[3])), 1.0, int(rng.integers(2, 7)))
        if rng.random() < 0.5:
            cv2.line(img, (int(p[2]), int(p[3])), (int(p[4]), int(p[5])), 1.0, int(rng.integers(2, 7)))
    else:  # filled blob
        cv2.ellipse(img, (42, 42), (int(rng.integers(10, 30)), int(rng.integers(10, 30))),
                    float(rng.uniform(0, 180)), 0, 360, 1.0, -1)
    return normalize(img)


def build(x, y, copies, n_other):
    pos = np.flatnonzero(y <= 5)
    neg = rng.choice(np.flatnonzero(y > 5), n_other, replace=False)
    X, Y = [], []
    for _ in range(copies):
        for i in pos:
            X.append(augment(x[i])); Y.append(y[i] - 1)
    for i in neg:
        X.append(augment(x[i])); Y.append(5)
    for _ in range(n_other // 6):
        X.append(scribble()); Y.append(5)
    return np.stack(X)[..., None].astype(np.float32), np.array(Y)


def main(folder, out):
    xtr, ytr = load(folder, "train")
    xte, yte = load(folder, "test")
    X, Y = build(xtr, ytr, 3, 22000)
    pos = np.flatnonzero(yte <= 5)
    Xt = np.stack([normalize(xte[i].astype(np.float32) / 255) for i in pos])[..., None]
    Yt = yte[pos] - 1
    Xa = np.stack([augment(xte[i]) for i in pos])[..., None]
    print("train", X.shape, np.bincount(Y), flush=True)
    tf.keras.utils.set_random_seed(7)
    L = tf.keras.layers
    model = tf.keras.Sequential([
        L.Input((28, 28, 1)),
        L.Conv2D(16, 3, padding="same", activation="relu"), L.MaxPooling2D(),
        L.Conv2D(32, 3, padding="same", activation="relu"), L.MaxPooling2D(),
        L.Conv2D(64, 3, padding="same", activation="relu"), L.MaxPooling2D(),
        L.Flatten(), L.Dense(96, activation="relu"), L.Dropout(0.3), L.Dense(len(CLASSES)),
    ])
    epochs = 14
    steps = epochs * (len(X) // 128 + 1)
    model.compile(tf.keras.optimizers.Adam(tf.keras.optimizers.schedules.CosineDecay(2e-3, steps)),
                  tf.keras.losses.SparseCategoricalCrossentropy(from_logits=True), metrics=["accuracy"])
    model.fit(X, Y, batch_size=128, epochs=epochs, validation_data=(Xa, Yt), verbose=2, shuffle=True)
    for name, data in (("clean", Xt), ("augmented", Xa)):
        pred = model.predict(data, verbose=0).argmax(1)
        print(name, "test accuracy", (pred == Yt).mean())
        print(tf.math.confusion_matrix(Yt, pred, num_classes=6).numpy())
    layers = []
    for l in model.layers:
        w = l.get_weights()
        if not w:
            continue
        k, b = w
        layers.append({"type": "conv" if k.ndim == 4 else "dense", "shape": list(k.shape),
                       "w": base64.b64encode(k.astype("<f4").tobytes()).decode(),
                       "b": base64.b64encode(b.astype("<f4").tobytes()).decode()})
    with open(out, "w") as f:
        json.dump({"classes": CLASSES, "layers": layers}, f)
    # reference outputs so the TypeScript inference can be checked against Keras
    probs = tf.nn.softmax(model.predict(Xt[::200], verbose=0)).numpy()
    with open(os.path.join(os.path.dirname(out) or ".", "..", "..", "tests", "fixtures", "reference.json"), "w") as f:
        json.dump([{"x": [round(float(v), 5) for v in Xt[::200][i].ravel()], "p": probs[i].tolist()}
                   for i in range(0, len(probs), 2)], f)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
