// components/terrain.js against three's Raycaster: the same first hit (mesh, height, normal) for random parallel rays
// at a few meshes (indexed and not, turned, mirrored, two-sided, a "sticker" to pass through), straight down and tilted
// with a reach.   node scripts/check_terrain.mjs
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { terrain } from '../components/terrain.js';

let seed = 7;
const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

const root = new THREE.Group();
const knot = new THREE.Mesh(new THREE.TorusKnotGeometry(1, 0.35, 96, 12), new THREE.MeshBasicMaterial());
const box = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.4, 1).toNonIndexed(), new THREE.MeshBasicMaterial());
box.position.set(0.6, -0.8, 0.2);
box.rotation.set(0.4, 0.3, -0.2);
const mirrored = new THREE.Mesh(new THREE.SphereGeometry(0.6, 24, 16), new THREE.MeshBasicMaterial());
mirrored.position.set(-1.2, 0.3, 0.8);
mirrored.scale.set(-1, 1.3, 1);
const sheet = new THREE.Mesh(new THREE.PlaneGeometry(4, 4, 6, 6), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
sheet.position.y = -1.6;
sheet.rotation.x = Math.PI / 2 + 0.1;   // (its back to the rays: hit all the same, two-sided)
const sticker = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
sticker.position.y = 1.2;
sticker.rotation.x = -Math.PI / 2;
sticker.userData.sticker = true;
root.add(knot, box, mirrored, sheet, sticker);
root.rotation.y = 0.5;
root.updateMatrixWorld(true);

const ray = new THREE.Raycaster(), from = new THREE.Vector3(), turn = new THREE.Matrix3();
const check = (name, o, q, reach, high) => {
    const ax = new THREE.Vector3(1, 0, 0).applyQuaternion(q), n = new THREE.Vector3(0, 1, 0).applyQuaternion(q), az = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    const ground = terrain(THREE, root, o, ax, az, n, reach), back = n.clone().negate(), span = Number.isFinite(reach) ? reach : 3;
    let hits = 0;
    for (let i = 0; i < 4000; i++) {
        const a = (random() * 2 - 1) * span, b = (random() * 2 - 1) * span;
        ray.set(from.copy(o).addScaledVector(ax, a).addScaledVector(az, b).addScaledVector(n, Number.isFinite(high) ? high : 50), back);
        const want = ray.intersectObject(root, true).find(x => !x.object.userData.sticker), got = ground(a, b, high);
        assert.equal(!!got, !!want, `${name}: ${want ? 'missed' : 'made up'} a hit at ${a}, ${b}`);
        if (!want) continue;
        hits++;
        const h = want.point.clone().sub(o).dot(n);
        assert.ok(Math.abs(got.h - h) < 1e-4, `${name}: height ${got.h}, not ${h}`);
        // (two meshes at the same height there: either will do)
        // (the triangle's own normal, in the world: through the normal matrix, as the mirrored mesh isn't scaled evenly)
        const facing = want.face.normal.clone().applyNormalMatrix(turn.getNormalMatrix(want.object.matrixWorld));
        if (got.object === want.object) assert.ok(got.normal.normalize().dot(facing) > 0.999, `${name}: normal ${got.normal.toArray()}, not ${facing.toArray()}`);
    }
    assert.ok(hits > 500, `${name}: only ${hits} hits`);
    console.log(`${name}: ${hits} hits of 4000 rays agree`);
};
check('straight down', new THREE.Vector3(), new THREE.Quaternion(), Infinity, Infinity);
check('tilted, with a reach, from inside', new THREE.Vector3(0.2, 0.1, -0.3), new THREE.Quaternion().setFromEuler(new THREE.Euler(1.1, 0.3, -0.4)), 1.4, 0.3);
