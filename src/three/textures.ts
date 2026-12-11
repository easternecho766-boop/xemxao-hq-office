import { IS_CLAUDE_EDITION } from '../lib/edition.ts';
import * as THREE from 'three';

function configureSharpTexture(texture: THREE.CanvasTexture, maxAnisotropy: number): THREE.CanvasTexture {
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = Math.max(4, maxAnisotropy);
  texture.needsUpdate = true;
  return texture;
}

/**
 * Bright, refined light-gray honed architectural terrazzo tile for the modern corporate interior.
 */
export function createFloorGridTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  // Refined warm light-gray honed terrazzo base
  ctx.fillStyle = '#d4d9e0';
  ctx.fillRect(0, 0, 1024, 1024);

  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Subtle tonal stone variation across quadrants
  const quadTints = ['rgba(255,255,255,0.08)', 'rgba(148,163,184,0.07)', 'rgba(241,238,232,0.08)', 'rgba(100,116,139,0.05)'];
  for (let qx = 0; qx < 2; qx += 1) {
    for (let qy = 0; qy < 2; qy += 1) {
      ctx.fillStyle = quadTints[(qx * 2 + qy) % quadTints.length];
      ctx.fillRect(qx * 512, qy * 512, 512, 512);
    }
  }

  // Fine honed terrazzo aggregate flecks
  for (let i = 0; i < 4500; i += 1) {
    const x = rand() * 1024;
    const y = rand() * 1024;
    const size = 1.2 + rand() * 2.8;
    const pick = rand();
    if (pick > 0.84) {
      ctx.fillStyle = `rgba(255, 255, 255, ${0.24 + rand() * 0.22})`;
    } else if (pick > 0.65) {
      ctx.fillStyle = `rgba(180, 152, 118, ${0.12 + rand() * 0.1})`;
    } else if (pick > 0.35) {
      ctx.fillStyle = `rgba(100, 116, 139, ${0.14 + rand() * 0.1})`;
    } else {
      ctx.fillStyle = `rgba(51, 65, 85, ${0.12 + rand() * 0.1})`;
    }
    ctx.fillRect(x, y, size, size);
  }

  // Crisp architectural large-format slab grout seams
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.26)';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, 1021, 1021);

  ctx.strokeStyle = 'rgba(100, 116, 139, 0.18)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(512, 0);
  ctx.lineTo(512, 1024);
  ctx.moveTo(0, 512);
  ctx.lineTo(1024, 512);
  ctx.stroke();

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(12, 10);
  return configureSharpTexture(texture, maxAnisotropy);
}

/**
 * Clean off-white architectural limestone / smooth cast-concrete wall cladding.
 */
export function createArchitecturalConcreteTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#e5e8ec';
  ctx.fillRect(0, 0, 1024, 1024);

  let seed = 8821;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 2800; i += 1) {
    const x = rand() * 1024;
    const y = rand() * 1024;
    const w = 8 + rand() * 30;
    const h = 2 + rand() * 6;
    const alpha = 0.02 + rand() * 0.03;
    ctx.fillStyle = i % 2 === 0 ? `rgba(255,255,255,${alpha * 2.2})` : `rgba(71,85,105,${alpha * 1.4})`;
    ctx.fillRect(x, y, w, h);
  }

  // Subtle architectural stone panel joints
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.24)';
  ctx.lineWidth = 3;
  for (let y = 256; y < 1024; y += 256) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(1024, y);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(100, 116, 139, 0.16)';
  ctx.lineWidth = 2;
  for (let x = 512; x < 1024; x += 512) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 1024);
    ctx.stroke();
  }

  // Refined architectural recessed reveal shadow dots
  ctx.fillStyle = 'rgba(100, 116, 139, 0.25)';
  for (const x of [128, 384, 640, 896]) {
    for (const y of [128, 384, 640, 896]) {
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 3);
  return configureSharpTexture(texture, maxAnisotropy);
}

/**
 * Warm natural European architectural oak wood for desks, acoustic slats, and floating stair treads.
 */
export function createWoodTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#b48a60';
  ctx.fillRect(0, 0, 1024, 1024);

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let y = 0; y < 1024; y += 3) {
    const wave = Math.sin(y * 0.045) * 8 + Math.cos(y * 0.017) * 6;
    const base = 148 + Math.floor(wave + (rand() - 0.5) * 12);
    ctx.fillStyle = `rgb(${Math.min(220, base + 34)}, ${Math.min(185, base + 4)}, ${Math.max(58, base - 38)})`;
    ctx.fillRect(0, y, 1024, 3);
  }

  // Clean oak plank joints
  ctx.strokeStyle = 'rgba(68, 42, 18, 0.34)';
  ctx.lineWidth = 2.5;
  for (let y = 0; y < 1024; y += 128) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(1024, y);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 2);
  return configureSharpTexture(texture, maxAnisotropy);
}

/**
 * Exterior granite architectural pavers for the corporate campus plaza and walkways.
 */
export function createPlazaPaverTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#7e8999';
  ctx.fillRect(0, 0, 1024, 1024);

  let seed = 5531;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const rows = 8;
  const cols = 4;
  const rowH = 1024 / rows;
  const colW = 1024 / cols;

  for (let r = 0; r < rows; r += 1) {
    const offset = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols; c += 1) {
      const shade = 122 + Math.floor((rand() - 0.5) * 18);
      ctx.fillStyle = `rgb(${shade}, ${shade + 7}, ${shade + 16})`;
      ctx.fillRect(c * colW + offset + 3, r * rowH + 3, colW - 6, rowH - 6);
    }
  }

  // Fine granite grain
  for (let i = 0; i < 3600; i += 1) {
    const x = rand() * 1024;
    const y = rand() * 1024;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.08)';
    ctx.fillRect(x, y, 2, 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(12, 10);
  return configureSharpTexture(texture, maxAnisotropy);
}

/**
 * Modern corporate glass curtain-wall upper office facade texture for the HQ's upper stories.
 */
export function createOfficeWindowFacadeTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Dark anodized curtain-wall backdrop
  ctx.fillStyle = '#182436';
  ctx.fillRect(0, 0, 1024, 512);

  let seed = 3109;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const bays = 8;
  const bayW = 1024 / bays;

  for (let i = 0; i < bays; i += 1) {
    const x = i * bayW;
    const lit = rand() > 0.22;

    // Warm interior corporate ceiling glow gradient inside each window bay
    const grad = ctx.createLinearGradient(0, 28, 0, 480);
    if (lit) {
      grad.addColorStop(0, '#fff2d8');
      grad.addColorStop(0.28, '#e3ceb0');
      grad.addColorStop(0.62, '#627792');
      grad.addColorStop(1, '#293950');
    } else {
      grad.addColorStop(0, '#4d6a8e');
      grad.addColorStop(0.55, '#2b405c');
      grad.addColorStop(1, '#1a273a');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(x + 10, 22, bayW - 20, 466);

    // Subtle interior ceiling linear troffer bars visible through the glass
    if (lit) {
      ctx.fillStyle = 'rgba(255, 252, 240, 0.85)';
      ctx.fillRect(x + 26, 46, bayW - 52, 12);
      ctx.fillStyle = 'rgba(255, 244, 220, 0.45)';
      ctx.fillRect(x + 26, 98, bayW - 52, 8);
      // Subtle silhouette of interior workstations/partitions
      ctx.fillStyle = 'rgba(26, 38, 56, 0.45)';
      ctx.fillRect(x + 20, 355, bayW - 40, 130);
    }

    // Diagonal specular architectural sky reflection sheen
    ctx.fillStyle = 'rgba(206, 228, 255, 0.14)';
    ctx.beginPath();
    ctx.moveTo(x + 10, 22);
    ctx.lineTo(x + bayW * 0.65, 22);
    ctx.lineTo(x + 10, 240);
    ctx.closePath();
    ctx.fill();

    // Brushed aluminum vertical mullion
    ctx.fillStyle = '#c4cedb';
    ctx.fillRect(x, 0, 10, 512);
    ctx.fillRect(x + bayW - 10, 0, 10, 512);
  }

  // Horizontal transom bar
  ctx.fillStyle = '#b4c0cf';
  ctx.fillRect(0, 0, 1024, 22);
  ctx.fillRect(0, 488, 1024, 24);
  ctx.fillStyle = 'rgba(180, 192, 207, 0.65)';
  ctx.fillRect(0, 254, 1024, 8);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return configureSharpTexture(texture, maxAnisotropy);
}

/**
 * Refined modern twilight corporate city skyline facade texture.
 */
export function createCityFacadeTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1b283c';
  ctx.fillRect(0, 0, 512, 1024);

  let seed = 9187;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let row = 0; row < 28; row += 1) {
    const y = 16 + row * 36;
    const floorLitBias = rand();
    for (let col = 0; col < 10; col += 1) {
      const x = 20 + col * 48;
      const r = rand();
      if (r < 0.3 + floorLitBias * 0.25) {
        const warm = rand() > 0.35;
        const alpha = 0.42 + rand() * 0.48;
        ctx.fillStyle = warm
          ? `rgba(255, 229, 186, ${alpha})`
          : `rgba(186, 218, 255, ${alpha * 0.85})`;
      } else {
        ctx.fillStyle = 'rgba(42, 59, 84, 0.82)';
      }
      ctx.fillRect(x, y, 32, 18);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return configureSharpTexture(texture, maxAnisotropy);
}

/**
 * Architectural golden-hour / blue-hour dusk sky gradient dome texture.
 */
export function createSkyGradientTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#13233d');
  grad.addColorStop(0.28, '#213a5e');
  grad.addColorStop(0.46, '#436287');
  grad.addColorStop(0.56, '#8da0b8');
  grad.addColorStop(0.62, '#d5b28e');
  grad.addColorStop(0.68, '#65758a');
  grad.addColorStop(1.0, '#1e293b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 512);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function createMonitorTexture(
  mode: 'cto' | 'pm' | 'design' | 'frontend' | 'code' | 'qa' | 'security' | 'devops' | 'research' | 'docs',
  accentHex: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2);

  ctx.fillStyle = '#0a1220';
  ctx.fillRect(0, 0, 512, 256);

  ctx.fillStyle = '#152236';
  ctx.fillRect(0, 0, 512, 28);
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 26, 512, 2);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 13px monospace';
  const titles: Record<typeof mode, string> = {
    cto: 'XEMXAO CTO ORCHESTRATOR  ·  GRAPH RUNTIME',
    pm: 'PRODUCT ROADMAP  ·  PRD & USER STORIES',
    design: 'UI/UX STUDIO  ·  LAYOUTS & WCAG 2.1 AA',
    frontend: 'FRONTEND STUDIO  ·  REACT / FLUTTER UI',
    code: 'BACKEND ENGINE  ·  API / DB / SERVICES',
    qa: 'QA TEST RUNNER  ·  PLAYWRIGHT & PHPUNIT',
    security: 'SECURITY AUDIT  ·  SEMGREP & TRIVY',
    devops: 'INFRASTRUCTURE  ·  DOCKER / K8S / CI',
    research: IS_CLAUDE_EDITION ? 'RESEARCH LAB  ·  CLAUDE SYNTHESIS' : 'RESEARCH LAB  ·  GEMINI GROUNDED SYNTHESIS',
    docs: 'TECHNICAL DOCS  ·  API GUIDES & RELEASES',
  };
  ctx.fillText(titles[mode], 14, 18);

  if (mode === 'cto') {
    const nodes = [
      [256, 134],
      [110, 88],
      [110, 186],
      [402, 88],
      [402, 186],
      [256, 62],
    ];
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.72)';
    ctx.lineWidth = 2.5;
    for (let i = 1; i < nodes.length; i += 1) {
      ctx.beginPath();
      ctx.moveTo(nodes[0][0], nodes[0][1]);
      ctx.lineTo(nodes[i][0], nodes[i][1]);
      ctx.stroke();
    }
    for (const [nx, ny] of nodes) {
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(nx, ny, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = accentHex;
      ctx.stroke();
    }
  } else if (mode === 'pm') {
    // 3-column story roadmap board
    for (let col = 0; col < 3; col += 1) {
      const x = 22 + col * 160;
      ctx.fillStyle = '#111d30';
      ctx.fillRect(x, 44, 146, 194);
      ctx.fillStyle = accentHex;
      ctx.fillRect(x, 44, 146, 4);
      for (let card = 0; card < 3; card += 1) {
        ctx.fillStyle = '#1d2d47';
        ctx.fillRect(x + 10, 58 + card * 56, 126, 44);
        ctx.fillStyle = card === 0 ? accentHex : '#cbd5e1';
        ctx.fillRect(x + 18, 68 + card * 56, 84, 7);
        ctx.fillStyle = '#64748b';
        ctx.fillRect(x + 18, 82 + card * 56, 102, 6);
      }
    }
  } else if (mode === 'design') {
    // Wireframe artboards + WCAG contrast swatches
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 46, 220, 186);
    ctx.fillStyle = '#16243a';
    ctx.fillRect(34, 58, 200, 32);
    ctx.fillStyle = 'rgba(236, 72, 153, 0.25)';
    ctx.fillRect(34, 100, 94, 120);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(138, 100, 96, 56);
    ctx.fillRect(138, 164, 96, 56);
    // Color palette & AA contrast badges
    const swatches = ['#ec4899', '#38bdf8', '#10b981', '#f59e0b'];
    swatches.forEach((hex, idx) => {
      ctx.fillStyle = hex;
      ctx.fillRect(268 + idx * 54, 48, 42, 42);
    });
    for (let i = 0; i < 4; i += 1) {
      ctx.fillStyle = '#16243a';
      ctx.fillRect(268, 108 + i * 32, 214, 22);
      ctx.fillStyle = '#10b981';
      ctx.fillRect(276, 114 + i * 32, 34, 10);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(320, 115 + i * 32, 140, 8);
    }
  } else if (mode === 'frontend') {
    // Split JSX code + live mobile/web preview pane
    const widths = [140, 195, 115, 205, 170, 95, 190, 150];
    widths.forEach((w, idx) => {
      ctx.fillStyle = idx % 3 === 0 ? accentHex : idx % 2 === 0 ? '#cbd5e1' : '#64748b';
      ctx.fillRect(24 + (idx % 2) * 14, 46 + idx * 23, w, 7);
    });
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 2;
    ctx.strokeRect(276, 46, 208, 186);
    ctx.fillStyle = '#132238';
    ctx.fillRect(288, 58, 184, 28);
    ctx.fillStyle = accentHex;
    ctx.fillRect(288, 98, 86, 54);
    ctx.fillStyle = '#1e3a5f';
    ctx.fillRect(386, 98, 86, 54);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(288, 164, 184, 56);
  } else if (mode === 'code') {
    const widths = [190, 280, 150, 320, 240, 120, 290, 210, 340, 180];
    widths.forEach((w, idx) => {
      ctx.fillStyle = idx % 3 === 0 ? accentHex : idx % 2 === 0 ? '#cbd5e1' : '#64748b';
      ctx.fillRect(28 + (idx % 3) * 14, 46 + idx * 19, w, 7);
    });
  } else if (mode === 'qa') {
    for (let i = 0; i < 6; i += 1) {
      ctx.fillStyle = i === 4 ? '#f59e0b' : '#10b981';
      ctx.fillRect(22, 48 + i * 32, 12, 12);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(46, 50 + i * 32, 240 + (i % 3) * 55, 8);
    }
  } else if (mode === 'security') {
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 3;
    ctx.strokeRect(24, 48, 160, 175);
    ctx.fillStyle = 'rgba(244, 63, 94, 0.2)';
    ctx.fillRect(24, 48, 160, 175);
    for (let i = 0; i < 7; i += 1) {
      ctx.fillStyle = i < 2 ? '#f43f5e' : '#94a3b8';
      ctx.fillRect(204, 54 + i * 24, 260 - i * 18, 9);
    }
  } else if (mode === 'devops') {
    for (let i = 0; i < 10; i += 1) {
      const h = 30 + ((i * 37) % 110);
      ctx.fillStyle = accentHex;
      ctx.fillRect(30 + i * 44, 216 - h, 26, h);
    }
  } else if (mode === 'docs') {
    // Sidebar TOC + clean Markdown API spec document
    ctx.fillStyle = '#111d30';
    ctx.fillRect(20, 44, 118, 192);
    for (let i = 0; i < 6; i += 1) {
      ctx.fillStyle = i === 1 ? accentHex : '#64748b';
      ctx.fillRect(32, 58 + i * 26, 88 - (i % 2) * 18, 7);
    }
    ctx.fillStyle = accentHex;
    ctx.fillRect(156, 48, 180, 11);
    for (let i = 0; i < 7; i += 1) {
      ctx.fillStyle = i === 3 ? '#1e293b' : '#cbd5e1';
      ctx.fillRect(156, 72 + i * 23, i === 3 ? 324 : 290 - (i % 3) * 45, i === 3 ? 28 : 7);
    }
  } else {
    ctx.strokeStyle = 'rgba(45, 212, 191, 0.72)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(26, 48, 130, 74);
    ctx.strokeRect(190, 48, 130, 74);
    ctx.strokeRect(354, 48, 130, 74);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(26, 146, 458, 8);
    ctx.fillRect(26, 168, 380, 8);
    ctx.fillRect(26, 190, 420, 8);
  }

  const texture = new THREE.CanvasTexture(canvas);
  return configureSharpTexture(texture, maxAnisotropy);
}

/**
 * Refined modern corporate architectural monument signage (for interior lobby & exterior facade).
 */
export function createWallSignageTexture(
  maxAnisotropy: number,
  variant: 'interior' | 'facade' = 'interior'
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2);

  if (variant === 'facade') {
    const bg = ctx.createLinearGradient(0, 0, 1024, 256);
    bg.addColorStop(0, '#182232');
    bg.addColorStop(0.5, '#1f2d42');
    bg.addColorStop(1, '#162030');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1024, 256);

    ctx.strokeStyle = 'rgba(216, 174, 104, 0.75)';
    ctx.lineWidth = 3;
    ctx.strokeRect(14, 14, 996, 228);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 68px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('XEMXAO ENGINEER HQ', 512, 134);

    ctx.fillStyle = '#d8ae68';
    ctx.font = '600 22px sans-serif';
    ctx.fillText('ENGINEERING HEADQUARTERS  ·  BUILDING 01', 512, 188);
  } else {
    const bg = ctx.createLinearGradient(0, 0, 1024, 256);
    bg.addColorStop(0, '#172131');
    bg.addColorStop(0.5, '#1f2d42');
    bg.addColorStop(1, '#141d2c');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1024, 256);

    ctx.strokeStyle = 'rgba(216, 174, 104, 0.7)';
    ctx.lineWidth = 3;
    ctx.strokeRect(16, 16, 992, 224);

    ctx.strokeStyle = 'rgba(216, 174, 104, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(26, 26, 972, 204);

    const drawCrest = (cx: number, cy: number) => {
      ctx.strokeStyle = '#d8ae68';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 22);
      ctx.lineTo(cx + 22, cy);
      ctx.lineTo(cx, cy + 22);
      ctx.lineTo(cx - 22, cy);
      ctx.closePath();
      ctx.stroke();

      ctx.fillStyle = 'rgba(216, 174, 104, 0.35)';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 10);
      ctx.lineTo(cx + 10, cy);
      ctx.lineTo(cx, cy + 10);
      ctx.lineTo(cx - 10, cy);
      ctx.closePath();
      ctx.fill();
    };
    drawCrest(92, 128);
    drawCrest(932, 128);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 60px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('XEMXAO ENGINEER HQ', 512, 122);

    const lineGrad = ctx.createLinearGradient(220, 0, 804, 0);
    lineGrad.addColorStop(0, 'rgba(216, 174, 104, 0)');
    lineGrad.addColorStop(0.5, 'rgba(216, 174, 104, 0.92)');
    lineGrad.addColorStop(1, 'rgba(216, 174, 104, 0)');
    ctx.fillStyle = lineGrad;
    ctx.fillRect(220, 140, 584, 2.5);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 21px sans-serif';
    ctx.fillText('SOFTWARE ARCHITECTURE  ·  EXECUTIVE HEADQUARTERS', 512, 186);
  }

  const texture = new THREE.CanvasTexture(canvas);
  return configureSharpTexture(texture, maxAnisotropy);
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.42)');
  grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.16)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
