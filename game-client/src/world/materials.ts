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

  const stone = new StandardMaterial('stoneMat', scene);
  stone.diffuseColor = Color3.FromHexString('#a39a8d');
  stone.specularColor = new Color3(0.1, 0.1, 0.1);
  const darkStone = new StandardMaterial('darkStoneMat', scene);
  darkStone.diffuseColor = Color3.FromHexString('#6f6a63');
  const wood = new StandardMaterial('woodMat', scene);
  wood.diffuseColor = Color3.FromHexString('#6b4a30');
  const iron = new StandardMaterial('ironMat', scene);
  iron.diffuseColor = Color3.FromHexString('#3a3d42');
  iron.specularColor = new Color3(0.45, 0.45, 0.5);
  const water = new StandardMaterial('waterMat', scene);
  water.diffuseColor = Color3.FromHexString('#2f86c4');
  water.emissiveColor = Color3.FromHexString('#0b2c4a');
  water.specularColor = new Color3(0.8, 0.9, 1);
  water.alpha = 0.88;
  const foliage = new StandardMaterial('foliageMat', scene);
  foliage.diffuseColor = Color3.FromHexString('#3f6b35');
  const foliageDark = new StandardMaterial('foliageDarkMat', scene);
  foliageDark.diffuseColor = Color3.FromHexString('#2b4d29');
  const bark = new StandardMaterial('barkMat', scene);
  bark.diffuseColor = Color3.FromHexString('#5b3e29');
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
