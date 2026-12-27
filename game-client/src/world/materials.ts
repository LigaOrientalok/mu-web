import { Color3, DynamicTexture, Scene, StandardMaterial, Texture } from '@babylonjs/core';

export interface WorldMaterials {
  grass: StandardMaterial;
  cobble: StandardMaterial;
  road: StandardMaterial;
  plaster: StandardMaterial;
  timber: StandardMaterial;
  roof: StandardMaterial;
  stone: StandardMaterial;
  darkStone: StandardMaterial;
  wood: StandardMaterial;
  iron: StandardMaterial;
  water: StandardMaterial;
  foliage: StandardMaterial;
  foliageDark: StandardMaterial;
  bark: StandardMaterial;
  glow: StandardMaterial;
  gold: StandardMaterial;
  cloth: StandardMaterial;
}

function makeTexture(scene: Scene, name: string, draw: (ctx: CanvasRenderingContext2D, size: number) => void, size = 512): DynamicTexture {
  const tex = new DynamicTexture(name, { width: size, height: size }, scene, true);
  draw(tex.getContext() as CanvasRenderingContext2D, size);
  tex.update();
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  return tex;
}

function seeded(i: number): number {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export function createWorldMaterials(scene: Scene): WorldMaterials {
  const grassTex = makeTexture(scene, 'grassTex', (ctx, s) => {
    ctx.fillStyle = '#5f7247';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 2400; i++) {
      const x = seeded(i * 3) * s, y = seeded(i * 3 + 1) * s;
      const shade = seeded(i * 3 + 2);
      ctx.fillStyle = shade > 0.7 ? 'rgba(140,165,95,0.35)' : shade > 0.3 ? 'rgba(60,85,45,0.35)' : 'rgba(190,180,110,0.18)';
      ctx.fillRect(x, y, 2 + (i % 4), 3 + (i % 5));
    }
  });
  const grass = new StandardMaterial('grassMat', scene);
  grass.diffuseTexture = grassTex;
  grass.specularColor = new Color3(0.04, 0.05, 0.03);

  const cobbleTex = makeTexture(scene, 'cobbleTex', (ctx, s) => {
    ctx.fillStyle = '#6f6a60';
    ctx.fillRect(0, 0, s, s);
    const tile = 32;
    for (let y = 0; y < s; y += tile) {
      for (let x = 0; x < s; x += tile) {
        const offset = ((y / tile) % 2) * (tile / 2);
        const n = seeded(x * 13 + y * 7);
        const c = 128 + Math.floor(n * 48);
        ctx.fillStyle = `rgb(${c},${c - 4},${c - 14})`;
        ctx.fillRect(x + offset + 2, y + 2, tile - 4, tile - 4);
        ctx.strokeStyle = 'rgba(30,28,24,0.28)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + offset + 1, y + 1, tile - 2, tile - 2);
      }
    }
  });
  const cobble = new StandardMaterial('cobbleMat', scene);
  cobble.diffuseTexture = cobbleTex;
  cobbleTex.uScale = 8;
  cobbleTex.vScale = 8;
  cobble.specularColor = new Color3(0.12, 0.11, 0.1);

  const roadTex = cobbleTex.clone() as DynamicTexture;
  roadTex.uScale = 3;
  roadTex.vScale = 12;
  const road = new StandardMaterial('roadMat', scene);
  road.diffuseTexture = roadTex;
  road.diffuseColor = new Color3(0.92, 0.89, 0.84);
  road.specularColor = new Color3(0.1, 0.09, 0.08);

  const plasterTex = makeTexture(scene, 'plasterTex', (ctx, s) => {
    ctx.fillStyle = '#d4c2a3';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 1400; i++) {
      const x = seeded(i * 5) * s, y = seeded(i * 5 + 1) * s;
      ctx.fillStyle = seeded(i * 5 + 2) > 0.5 ? 'rgba(255,245,225,0.16)' : 'rgba(100,80,60,0.12)';
      ctx.fillRect(x, y, 4, 4);
    }
  }, 256);
  const plaster = new StandardMaterial('plasterMat', scene);
  plaster.diffuseTexture = plasterTex;

  const timber = new StandardMaterial('timberMat', scene);
  timber.diffuseColor = Color3.FromHexString('#5a3d27');
  timber.specularColor = new Color3(0.05, 0.04, 0.03);

  const roofTex = makeTexture(scene, 'roofTex', (ctx, s) => {
    ctx.fillStyle = '#7c4036';
    ctx.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 24) {
      const off = ((y / 24) % 2) * 16;
      for (let x = -16; x < s; x += 32) {
        const n = seeded(x * 3 + y * 11);
        const r = 100 + Math.floor(n * 40);
        ctx.fillStyle = `rgb(${r},${Math.floor(r * 0.52)},${Math.floor(r * 0.44)})`;
        ctx.fillRect(x + off + 2, y + 2, 28, 20);
        ctx.strokeStyle = 'rgba(35,15,10,0.3)';
        ctx.strokeRect(x + off + 2, y + 2, 28, 20);
      }
    }
  }, 256);
  const roof = new StandardMaterial('roofMat', scene);
  roof.diffuseTexture = roofTex;
  roofTex.uScale = 2;
  roofTex.vScale = 2;
  roof.specularColor = new Color3(0.08, 0.05, 0.05);

  const stoneTex = makeTexture(scene, 'stoneTex', (ctx, s) => {
    ctx.fillStyle = '#7d776d';
    ctx.fillRect(0, 0, s, s);
    const row = 48;
    for (let y = 0; y < s; y += row) {
      const off = ((y / row) % 2) * 36;
      for (let x = -72; x < s; x += 72) {
        const n = seeded(x * 17 + y * 23);
        const c = 148 + Math.floor(n * 34);
        ctx.fillStyle = `rgb(${c},${c - 3},${c - 9})`;
        ctx.fillRect(x + off + 2, y + 2, 68, row - 4);
        ctx.strokeStyle = 'rgba(32,30,28,0.35)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + off + 1, y + 1, 70, row - 2);
        ctx.fillStyle = 'rgba(255,250,235,0.08)';
        ctx.fillRect(x + off + 4, y + 4, 62, 3);
      }
    }
  }, 256);
  const stone = new StandardMaterial('stoneMat', scene);
  stone.diffuseTexture = stoneTex;
  stoneTex.uScale = 2;
  stoneTex.vScale = 2;
  stone.specularColor = new Color3(0.12, 0.12, 0.12);

  const darkStone = new StandardMaterial('darkStoneMat', scene);
  darkStone.diffuseTexture = stoneTex.clone() as DynamicTexture;
  darkStone.diffuseColor = new Color3(0.62, 0.6, 0.58);
  darkStone.specularColor = new Color3(0.08, 0.08, 0.08);

  const woodTex = makeTexture(scene, 'woodTex', (ctx, s) => {
    ctx.fillStyle = '#5c3e27';
    ctx.fillRect(0, 0, s, s);
    const plank = 32;
    for (let y = 0; y < s; y += plank) {
      const n = seeded(y * 31);
      ctx.fillStyle = `rgb(${92 + Math.floor(n * 26)},${62 + Math.floor(n * 18)},${38 + Math.floor(n * 12)})`;
      ctx.fillRect(0, y + 1, s, plank - 2);
      ctx.strokeStyle = 'rgba(28,16,8,0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(s, y); ctx.stroke();
      for (let g = 0; g < 8; g++) {
        const gx = seeded(y * 7 + g * 13) * s;
        ctx.strokeStyle = 'rgba(35,20,10,0.22)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(gx, y + 3); ctx.lineTo(gx + 18, y + plank - 3); ctx.stroke();
      }
    }
  }, 256);
  const wood = new StandardMaterial('woodMat', scene);
  wood.diffuseTexture = woodTex;
  wood.specularColor = new Color3(0.06, 0.05, 0.04);
  const iron = new StandardMaterial('ironMat', scene);
  iron.diffuseColor = Color3.FromHexString('#3a3d42');
  iron.specularColor = new Color3(0.45, 0.45, 0.5);
  const water = new StandardMaterial('waterMat', scene);
  water.diffuseColor = Color3.FromHexString('#2f86c4');
  water.emissiveColor = Color3.FromHexString('#0b2c4a');
  water.specularColor = new Color3(0.8, 0.9, 1);
  water.alpha = 0.88;
  const leafTex = makeTexture(scene, 'leafTex', (ctx, s) => {
    ctx.fillStyle = '#3f6b35';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 900; i++) {
      const x = seeded(i * 7) * s, y = seeded(i * 7 + 1) * s;
      ctx.fillStyle = seeded(i * 7 + 2) > 0.5 ? 'rgba(110,155,75,0.35)' : 'rgba(28,58,26,0.35)';
      ctx.beginPath(); ctx.ellipse(x, y, 3 + (i % 4), 2 + (i % 3), i * 0.7, 0, Math.PI * 2); ctx.fill();
    }
  }, 256);
  const foliage = new StandardMaterial('foliageMat', scene);
  foliage.diffuseTexture = leafTex;
  const foliageDark = new StandardMaterial('foliageDarkMat', scene);
  foliageDark.diffuseTexture = leafTex.clone() as DynamicTexture;
  foliageDark.diffuseColor = new Color3(0.68, 0.75, 0.68);
  const barkTex = makeTexture(scene, 'barkTex', (ctx, s) => {
    ctx.fillStyle = '#543924';
    ctx.fillRect(0, 0, s, s);
    for (let x = 0; x < s; x += 12) {
      ctx.strokeStyle = seeded(x) > 0.5 ? 'rgba(30,18,10,0.55)' : 'rgba(125,92,60,0.35)';
      ctx.lineWidth = 2 + (x % 3);
      ctx.beginPath(); ctx.moveTo(x + 4, 0); ctx.lineTo(x + (seeded(x + 1) - 0.5) * 8, s); ctx.stroke();
    }
  }, 256);
  const bark = new StandardMaterial('barkMat', scene);
  bark.diffuseTexture = barkTex;
  const glow = new StandardMaterial('glowMat', scene);
  glow.diffuseColor = Color3.FromHexString('#ffcf78');
  glow.emissiveColor = Color3.FromHexString('#ff9e3d');
  const gold = new StandardMaterial('goldMat', scene);
  gold.diffuseColor = Color3.FromHexString('#d9b451');
  gold.emissiveColor = Color3.FromHexString('#4a3510');
  const cloth = new StandardMaterial('clothMat', scene);
  cloth.diffuseColor = Color3.FromHexString('#8f3d3d');

  return {
    grass, cobble, road, plaster, timber, roof, stone, darkStone,
    wood, iron, water, foliage, foliageDark, bark, glow, gold, cloth,
  };
}
