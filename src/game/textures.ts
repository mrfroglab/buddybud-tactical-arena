import * as THREE from 'three';

export interface ArenaTextureSet {
  floorColor: THREE.CanvasTexture;
  floorBump: THREE.CanvasTexture;
  wallColor: THREE.CanvasTexture;
  concreteColor: THREE.CanvasTexture;
  crateColor: THREE.CanvasTexture;
  crateBump: THREE.CanvasTexture;
  containerBlue: THREE.CanvasTexture;
  containerOrange: THREE.CanvasTexture;
  containerBump: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function addNoise(ctx: CanvasRenderingContext2D, size: number, amount: number, seed = 42) {
  let s = seed;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;
  for (let i = 0; i < data.length; i += 4) {
    const delta = (rand() - 0.5) * amount;
    data[i] = Math.max(0, Math.min(255, data[i] + delta));
    data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + delta));
    data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + delta));
  }
  ctx.putImageData(img, 0, 0);
}

function createFloorTextures(maxAniso: number): { color: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 512;
  const [c, ctx] = makeCanvas(size);
  ctx.fillStyle = '#aeb5be';
  ctx.fillRect(0, 0, size, size);

  // Subtle tile variation
  const tiles = 4;
  const step = size / tiles;
  for (let y = 0; y < tiles; y++) {
    for (let x = 0; x < tiles; x++) {
      const shade = ((x + y) % 2 === 0 ? 174 : 166) + ((x * 7 + y * 13) % 5);
      ctx.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 10})`;
      ctx.fillRect(x * step + 2, y * step + 2, step - 4, step - 4);
    }
  }
  addNoise(ctx, size, 16, 101);

  // Expansion joints
  ctx.strokeStyle = 'rgba(42, 50, 62, 0.55)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= tiles; i++) {
    const p = i * step;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Subtle tactical micro-grid ticks
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1;
  for (let i = 0; i < tiles; i++) {
    const p = i * step + step / 2;
    ctx.beginPath();
    ctx.moveTo(p - 6, i * step + 6);
    ctx.lineTo(p + 6, i * step + 6);
    ctx.stroke();
  }

  const [bc, bctx] = makeCanvas(size);
  bctx.fillStyle = '#888';
  bctx.fillRect(0, 0, size, size);
  addNoise(bctx, size, 30, 101);
  bctx.strokeStyle = '#333';
  bctx.lineWidth = 4;
  for (let i = 0; i <= tiles; i++) {
    const p = i * step;
    bctx.beginPath();
    bctx.moveTo(p, 0);
    bctx.lineTo(p, size);
    bctx.stroke();
    bctx.beginPath();
    bctx.moveTo(0, p);
    bctx.lineTo(size, p);
    bctx.stroke();
  }

  const color = new THREE.CanvasTexture(c);
  color.colorSpace = THREE.SRGBColorSpace;
  color.wrapS = THREE.RepeatWrapping;
  color.wrapT = THREE.RepeatWrapping;
  color.repeat.set(9, 11);
  color.anisotropy = maxAniso;

  const bump = new THREE.CanvasTexture(bc);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(9, 11);
  bump.anisotropy = maxAniso;

  return { color, bump };
}

function createWallTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 512;
  const [c, ctx] = makeCanvas(size);
  ctx.fillStyle = '#cfd5dd';
  ctx.fillRect(0, 0, size, size);

  // Lower dark architectural dado band
  ctx.fillStyle = '#535e6e';
  ctx.fillRect(0, size * 0.66, size, size * 0.34);

  // Thin tactical amber stripe separating upper/lower panels
  ctx.fillStyle = '#d97724';
  ctx.fillRect(0, size * 0.64, size, size * 0.022);

  // Vertical concrete panel seams
  ctx.strokeStyle = 'rgba(30, 41, 59, 0.32)';
  ctx.lineWidth = 3;
  for (let i = 1; i < 4; i++) {
    const x = (size / 4) * i;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size);
    ctx.stroke();
  }

  // Horizontal upper seam
  ctx.beginPath();
  ctx.moveTo(0, size * 0.32);
  ctx.lineTo(size, size * 0.32);
  ctx.stroke();

  // Subtle bolt rivets along dado
  ctx.fillStyle = '#36404f';
  for (let i = 0; i < 8; i++) {
    ctx.beginPath();
    ctx.arc(i * 64 + 32, size * 0.69, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  addNoise(ctx, size, 12, 202);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(6, 1);
  tex.anisotropy = maxAniso;
  return tex;
}

function createConcreteCoverTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  ctx.fillStyle = '#8b949f';
  ctx.fillRect(0, 0, size, size);

  // Top bevel highlight
  ctx.fillStyle = '#a4adb8';
  ctx.fillRect(0, 0, size, 24);

  // Bottom hazard chevron strip
  const bandY = size - 36;
  ctx.fillStyle = '#1e2631';
  ctx.fillRect(0, bandY, size, 36);
  ctx.fillStyle = '#e58e26';
  for (let x = -40; x < size + 40; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, bandY + 36);
    ctx.lineTo(x + 22, bandY + 36);
    ctx.lineTo(x + 42, bandY);
    ctx.lineTo(x + 20, bandY);
    ctx.closePath();
    ctx.fill();
  }

  // Form-tie holes
  ctx.fillStyle = 'rgba(30, 38, 48, 0.5)';
  for (const x of [36, 128, 220]) {
    ctx.beginPath();
    ctx.arc(x, 82, 4, 0, Math.PI * 2);
    ctx.arc(x, 162, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  addNoise(ctx, size, 18, 303);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createCrateTextures(maxAniso: number): { color: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  ctx.fillStyle = '#b98b56';
  ctx.fillRect(0, 0, size, size);

  // Horizontal wooden slats
  const slats = 6;
  const sh = size / slats;
  for (let i = 0; i < slats; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#be915c' : '#ae804d';
    ctx.fillRect(0, i * sh + 2, size, sh - 4);
  }
  addNoise(ctx, size, 16, 404);

  // Diagonal brace & heavy frame
  ctx.strokeStyle = '#7a542d';
  ctx.lineWidth = 22;
  ctx.strokeRect(11, 11, size - 22, size - 22);

  ctx.beginPath();
  ctx.moveTo(22, size - 22);
  ctx.lineTo(size - 22, 22);
  ctx.stroke();

  // Inner edge highlight
  ctx.strokeStyle = '#d3a872';
  ctx.lineWidth = 2;
  ctx.strokeRect(23, 23, size - 46, size - 46);

  // Steel corner brackets
  ctx.fillStyle = '#2d3540';
  const corners = [
    [0, 0],
    [size - 24, 0],
    [0, size - 24],
    [size - 24, size - 24],
  ];
  for (const [x, y] of corners) {
    ctx.fillRect(x, y, 24, 24);
  }

  // Subtle tactical stencil marking
  ctx.fillStyle = 'rgba(30, 38, 48, 0.55)';
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText('OPS-04', 40, 68);

  const [bc, bctx] = makeCanvas(size);
  bctx.fillStyle = '#777';
  bctx.fillRect(0, 0, size, size);
  for (let i = 0; i < slats; i++) {
    bctx.fillStyle = '#222';
    bctx.fillRect(0, i * sh, size, 3);
  }
  bctx.strokeStyle = '#ddd';
  bctx.lineWidth = 22;
  bctx.strokeRect(11, 11, size - 22, size - 22);
  bctx.beginPath();
  bctx.moveTo(22, size - 22);
  bctx.lineTo(size - 22, 22);
  bctx.stroke();

  const color = new THREE.CanvasTexture(c);
  color.colorSpace = THREE.SRGBColorSpace;
  color.anisotropy = maxAniso;

  const bump = new THREE.CanvasTexture(bc);
  bump.anisotropy = maxAniso;
  return { color, bump };
}

function createContainerTexture(
  baseHex: string,
  darkHex: string,
  lightHex: string,
  code: string,
  maxAniso: number,
): THREE.CanvasTexture {
  const size = 512;
  const [c, ctx] = makeCanvas(size);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  // Corrugated vertical ribs
  const ribW = 24;
  for (let x = 0; x < size; x += ribW) {
    ctx.fillStyle = darkHex;
    ctx.fillRect(x, 22, 8, size - 44);
    ctx.fillStyle = lightHex;
    ctx.fillRect(x + 8, 22, 6, size - 44);
  }

  // Heavy top & bottom steel rails
  ctx.fillStyle = darkHex;
  ctx.fillRect(0, 0, size, 26);
  ctx.fillRect(0, size - 26, size, 26);
  ctx.fillRect(0, 0, 20, size);
  ctx.fillRect(size - 20, 0, 20, size);

  // Painted ID panel
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.font = 'bold 44px sans-serif';
  ctx.fillText(code, 42, 92);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.fillRect(42, 108, 128, 6);

  addNoise(ctx, size, 12, 505);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createContainerBump(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  for (let x = 0; x < size; x += 12) {
    ctx.fillStyle = '#383838';
    ctx.fillRect(x, 0, 4, size);
    ctx.fillStyle = '#d4d4d4';
    ctx.fillRect(x + 4, 0, 4, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = maxAniso;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const [c, ctx] = makeCanvas(size);
  const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.25)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}

export function createArenaTextures(
  renderer: THREE.WebGLRenderer,
  maxAnisoOverride?: number,
): ArenaTextureSet {
  const hwAniso = renderer.capabilities.getMaxAnisotropy();
  const maxAniso =
    typeof maxAnisoOverride === 'number' && maxAnisoOverride > 0
      ? Math.min(hwAniso, maxAnisoOverride)
      : hwAniso;
  const floor = createFloorTextures(maxAniso);
  const wallColor = createWallTexture(maxAniso);
  const concreteColor = createConcreteCoverTexture(maxAniso);
  const crate = createCrateTextures(maxAniso);
  const containerBlue = createContainerTexture('#2e4c68', '#1e3347', '#3f6486', 'TA-01', maxAniso);
  const containerOrange = createContainerTexture('#c96a21', '#8f4712', '#df8238', 'BK-07', maxAniso);
  const containerBump = createContainerBump(maxAniso);
  const contactShadow = createContactShadowTexture();

  const all: THREE.Texture[] = [
    floor.color,
    floor.bump,
    wallColor,
    concreteColor,
    crate.color,
    crate.bump,
    containerBlue,
    containerOrange,
    containerBump,
    contactShadow,
  ];

  return {
    floorColor: floor.color,
    floorBump: floor.bump,
    wallColor,
    concreteColor,
    crateColor: crate.color,
    crateBump: crate.bump,
    containerBlue,
    containerOrange,
    containerBump,
    contactShadow,
    dispose: () => {
      all.forEach((t) => t.dispose());
    },
  };
}
