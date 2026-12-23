// Many rays the same way at a console (not its stickers): a Raycaster's answers without trying each of its 15 thousand
// triangles for every one (a millisecond a ray, and a sticker is placed, or laid down, with hundreds of them). Its
// triangles that face the rays, in their frame (from `o`: `ax` and `az` across, `n` towards where they come from), sorted
// into a grid across it (`reach` each way; all of it without). The function it gives, (a, b, from): what a ray down from
// `from` high first meets there: how high (`h`), of which mesh (`object`), facing where (`normal`).
// Checked against a Raycaster by `node scripts/check_terrain.mjs`
export const terrain = (THREE, root, o, ax, az, n, reach = Infinity) => {
    const N = 48, v = new THREE.Vector3(), m = new THREE.Matrix4(), frame = new THREE.Matrix4().makeBasis(ax, n, az).setPosition(o).invert();
    const tris = [], owners = [];
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    root.traverse(mesh => {
        if (!mesh.isMesh || mesh.userData.sticker) return;
        const at = mesh.geometry.getAttribute('position'), index = mesh.geometry.index, pts = new Float32Array(at.count * 3);
        m.multiplyMatrices(frame, mesh.matrixWorld);
        for (let i = 0; i < at.count; i++) v.fromBufferAttribute(at, i).applyMatrix4(m).toArray(pts, i * 3);
        // (only its front is hit, as a ray would have it; a mirrored mesh winds the other way round)
        // ponytail: a BackSide material is taken for a front one (the consoles have none): look at `side` here if one does
        const both = mesh.material.side === THREE.DoubleSide, mirrored = m.determinant() < 0;
        for (let i = 0, count = index ? index.count : at.count; i < count; i += 3) {
            const p = (index ? index.getX(i) : i) * 3, second = (index ? index.getX(i + 1) : i + 1) * 3, third = (index ? index.getX(i + 2) : i + 2) * 3;
            const q = mirrored ? third : second, r = mirrored ? second : third;
            const pa = pts[p], pb = pts[p + 2], qa = pts[q], qb = pts[q + 2], ra = pts[r], rb = pts[r + 2];
            const up = (qb - pb) * (ra - pa) - (qa - pa) * (rb - pb);   // twice its area seen along the rays: over 0, facing them
            if (both ? up === 0 : up <= 0) continue;
            const la = Math.min(pa, qa, ra), ha = Math.max(pa, qa, ra), lb = Math.min(pb, qb, rb), hb = Math.max(pb, qb, rb);
            if (la > reach || ha < -reach || lb > reach || hb < -reach) continue;
            tris.push(pa, pts[p + 1], pb, qa, pts[q + 1], qb, ra, pts[r + 1], rb);
            owners.push(mesh);
            a0 = Math.min(a0, la); a1 = Math.max(a1, ha); b0 = Math.min(b0, lb); b1 = Math.max(b1, hb);
        }
    });
    if (reach < Infinity) { a0 = b0 = -reach; a1 = b1 = reach; }
    const ka = N / (a1 - a0 || 1), kb = N / (b1 - b0 || 1), cell = x => Math.max(0, Math.min(N - 1, Math.floor(x))), cells = Array.from({ length: N * N }, () => []);
    for (let i = 0; i < tris.length; i += 9) {
        const xa = cell((Math.min(tris[i], tris[i + 3], tris[i + 6]) - a0) * ka), xb = cell((Math.max(tris[i], tris[i + 3], tris[i + 6]) - a0) * ka);
        const ya = cell((Math.min(tris[i + 2], tris[i + 5], tris[i + 8]) - b0) * kb), yb = cell((Math.max(tris[i + 2], tris[i + 5], tris[i + 8]) - b0) * kb);
        for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) cells[y * N + x].push(i);
    }
    // its normal there, in the world (as long as its area: normalize it)
    const normal = i => {
        const ua = tris[i + 3] - tris[i], uh = tris[i + 4] - tris[i + 1], ub = tris[i + 5] - tris[i + 2], va = tris[i + 6] - tris[i], vh = tris[i + 7] - tris[i + 1], vb = tris[i + 8] - tris[i + 2];
        return new THREE.Vector3().addScaledVector(ax, uh * vb - ub * vh).addScaledVector(n, ub * va - ua * vb).addScaledVector(az, ua * vh - uh * va);
    };
    return (a, b, from = Infinity) => {
        const x = (a - a0) * ka, y = (b - b0) * kb;
        if (!(x >= 0 && x <= N && y >= 0 && y <= N)) return null;
        let best = -1, h = -Infinity;
        for (const i of cells[cell(y) * N + cell(x)]) {
            const ra = tris[i + 6], rb = tris[i + 8], qb = tris[i + 5] - rb, qa = ra - tris[i + 3], d = qb * (tris[i] - ra) + qa * (tris[i + 2] - rb);
            const u = (qb * (a - ra) + qa * (b - rb)) / d, w = ((rb - tris[i + 2]) * (a - ra) + (tris[i] - ra) * (b - rb)) / d;
            if (u < 0 || w < 0 || u + w > 1) continue;
            const here = u * tris[i + 1] + w * tris[i + 4] + (1 - u - w) * tris[i + 7];
            if (here <= from && here > h) { h = here; best = i; }
        }
        return best < 0 ? null : { h, object: owners[best / 9], get normal() { return normal(best); } };
    };
};
