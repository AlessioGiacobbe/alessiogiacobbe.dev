// The camera's cartridge: the real one's shell (public/camera.glb, scripts/export_camera.py), dressed here once Handheld
// has loaded it (when its view first opens): charcoal in front, blue behind, the light ring round the lens, its sticker
import { canvasTexture } from './Handheld';

const LOOKS = {
    front: { roughness: 0.62, clearcoat: 0.12, clearcoatRoughness: 0.6, grain: 0.12 },
    back: { roughness: 0.55, clearcoat: 0.2, clearcoatRoughness: 0.5, grain: 0.12 },
    cap: { roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.45 },
    band: { roughness: 0.32, clearcoat: 0.3, clearcoatRoughness: 0.3 },   // the two smooth bands down the front
    lens: { roughness: 0.55 },
    glass: { roughness: 0.03, clearcoat: 1, clearcoatRoughness: 0.02 },
};

// the sticker: the blue one's, 32 x 8 mm, its words typed in the site's font (not the logo)
const sticker = (THREE, fonts) => canvasTexture(THREE, 1024, 256, (g, w, h) => {
    g.fillStyle = '#1743b8';
    g.roundRect(3, 3, w - 6, h - 6, 26);
    g.fill();
    g.textBaseline = 'alphabetic';
    g.lineJoin = 'round';
    // each line as wide as on the real one, and leaning
    const line = (text, weight, x, y, size, width, lean) => {
        g.save();
        g.font = `${weight} ${size}px ${fonts.body}`;
        g.transform(width / g.measureText(text).width, 0, -lean, 1, x, y);
        if (weight === 900) { g.strokeStyle = '#0a1433'; g.lineWidth = 16; g.strokeText(text, 4, 4); g.fillStyle = g.strokeStyle = '#fff'; g.lineWidth = 3; g.strokeText(text, 0, 0); }
        g.fillStyle = '#fff';
        g.fillText(text, 0, 0);
        g.restore();
    };
    line('GAME BOY', 700, w * 0.225, h * 0.37, h * 0.29, w * 0.37, 0.12);
    line('camera', 900, w * 0.225, h * 0.82, h * 0.58, w * 0.58, 0.18);
});

// `occlude` puts the baked occlusion on a material as on the consoles
export function dressCamera(THREE, model, { fonts, grain, occlude, anisotropy }) {
    const made = {};
    model.traverse(o => {
        if (!o.isMesh) return;
        const { name, color, aoMap } = o.material;
        if (name === 'label') {
            const map = sticker(THREE, fonts);
            Object.assign(map, { flipY: false, anisotropy });
            o.material = new THREE.MeshPhysicalMaterial({ map, transparent: true, roughness: 0.4, clearcoat: 0.3, clearcoatRoughness: 0.3, polygonOffset: true, polygonOffsetFactor: -2 });
            return;
        }
        if (!made[name]) {
            const { grain: bumpScale, ...look } = LOOKS[name];
            made[name] = new THREE.MeshPhysicalMaterial({ ...look, color, aoMap, ...(bumpScale && { bumpMap: grain, bumpScale }) });
            if (aoMap) made[name].onBeforeCompile = occlude;
        }
        o.material = made[name];
    });
    return model;
}
