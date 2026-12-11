import * as THREE from 'three';
import type { AgentProfile } from '../shared/types.ts';
import {
  createArchitecturalConcreteTexture,
  createCityFacadeTexture,
  createFloorGridTexture,
  createMonitorTexture,
  createOfficeWindowFacadeTexture,
  createPlazaPaverTexture,
  createSkyGradientTexture,
  createWallSignageTexture,
  createWoodTexture,
} from './textures.ts';

export interface OfficeEnvironmentRefs {
  holoCore: THREE.Mesh;
  holoRing: THREE.Mesh;
  holoOuterRing: THREE.Mesh;
  disposables: Array<{ dispose: () => void }>;
}

export function buildOfficeEnvironment(
  scene: THREE.Scene,
  agents: AgentProfile[],
  maxAnisotropy: number
): OfficeEnvironmentRefs {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // =========================================================================
  // 0. PROCEDURAL HIGH-ANISOTROPY ARCHITECTURAL TEXTURES & PBR MATERIALS
  // =========================================================================
  const floorTex = track(createFloorGridTexture(maxAnisotropy));
  floorTex.repeat.set(13, 10);
  const limestoneTex = track(createArchitecturalConcreteTexture(maxAnisotropy));
  limestoneTex.repeat.set(5, 3);
  const oakTex = track(createWoodTexture(maxAnisotropy));
  const plazaTex = track(createPlazaPaverTexture(maxAnisotropy));
  plazaTex.repeat.set(14, 11);
  const officeFacadeTex = track(createOfficeWindowFacadeTexture(maxAnisotropy));
  officeFacadeTex.repeat.set(3, 1);
  const officeFacadeSideTex = track(createOfficeWindowFacadeTexture(maxAnisotropy));
  officeFacadeSideTex.repeat.set(1, 1);
  const interiorSignTex = track(createWallSignageTexture(maxAnisotropy, 'interior'));
  const facadeSignTex = track(createWallSignageTexture(maxAnisotropy, 'facade'));
  const cityTex = track(createCityFacadeTexture(maxAnisotropy));
  const skyTex = track(createSkyGradientTexture());

  // Architectural Twilight-to-Golden-Hour Sky Dome
  const skyDome = new THREE.Mesh(
    track(new THREE.SphereGeometry(145, 32, 24)),
    track(
      new THREE.MeshBasicMaterial({
        map: skyTex,
        side: THREE.BackSide,
        fog: false,
        depthWrite: false,
      })
    )
  );
  scene.add(skyDome);

  // Bright, Modern, Professional Architectural Material Library
  const terrazzoFloorMat = track(
    new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.34,
      metalness: 0.08,
    })
  );
  const limestoneMat = track(
    new THREE.MeshStandardMaterial({
      map: limestoneTex,
      roughness: 0.72,
      metalness: 0.04,
    })
  );
  const architecturalWhiteMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xeef1f5,
      roughness: 0.42,
      metalness: 0.14,
    })
  );
  const oakWoodMat = track(
    new THREE.MeshStandardMaterial({
      map: oakTex,
      roughness: 0.54,
      metalness: 0.04,
    })
  );
  const plazaPaverMat = track(
    new THREE.MeshStandardMaterial({
      map: plazaTex,
      roughness: 0.8,
      metalness: 0.06,
    })
  );
  const campusGroundMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x3b4657,
      roughness: 0.9,
      metalness: 0.04,
    })
  );
  const lawnMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x3f624c,
      roughness: 0.92,
      metalness: 0.0,
    })
  );
  const graphiteSteelMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x263142,
      roughness: 0.34,
      metalness: 0.82,
    })
  );
  const satinAluminumMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.24,
      metalness: 0.88,
    })
  );
  const champagneBrassMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xcba15a,
      roughness: 0.28,
      metalness: 0.86,
    })
  );
  const carpetSlateMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.92,
      metalness: 0.02,
    })
  );
  const sofaFabricMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.88,
      metalness: 0.02,
    })
  );
  const chairMeshMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.78,
      metalness: 0.1,
    })
  );
  const curtainGlassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xa6c8e8,
      roughness: 0.06,
      metalness: 0.1,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
    })
  );
  const balustradeGlassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xc4ddf5,
      roughness: 0.06,
      metalness: 0.08,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    })
  );
  const reflectingPoolMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x224c6e,
      roughness: 0.05,
      metalness: 0.45,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
    })
  );
  const warmFixtureMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfff8eb,
      emissive: 0xffe4b8,
      emissiveIntensity: 1.25,
      roughness: 0.2,
    })
  );
  const officeFacadeMat = track(
    new THREE.MeshStandardMaterial({
      map: officeFacadeTex,
      emissive: new THREE.Color(0xfff1d6),
      emissiveMap: officeFacadeTex,
      emissiveIntensity: 0.46,
      roughness: 0.14,
      metalness: 0.42,
    })
  );
  const officeFacadeSideMat = track(
    new THREE.MeshStandardMaterial({
      map: officeFacadeSideTex,
      emissive: new THREE.Color(0xfff1d6),
      emissiveMap: officeFacadeSideTex,
      emissiveIntensity: 0.42,
      roughness: 0.14,
      metalness: 0.42,
    })
  );

  // =========================================================================
  // 1. LANDSCAPED CORPORATE CAMPUS PLAZA, LAWNS & REFLECTING POOLS
  // =========================================================================
  const exteriorGround = new THREE.Mesh(track(new THREE.PlaneGeometry(220, 220)), campusGroundMat);
  exteriorGround.rotation.x = -Math.PI / 2;
  exteriorGround.position.y = -0.34;
  exteriorGround.receiveShadow = true;
  scene.add(exteriorGround);

  // Wide architectural granite campus plaza (52m × 42m)
  const campusPlaza = new THREE.Mesh(track(new THREE.BoxGeometry(52.0, 0.22, 42.0)), plazaPaverMat);
  campusPlaza.position.set(0, -0.22, -0.6);
  campusPlaza.receiveShadow = true;
  scene.add(campusPlaza);

  // Manicured architectural lawn strips & curbs flanking the corporate campus
  for (const side of [-1, 1]) {
    const lawn = new THREE.Mesh(track(new THREE.BoxGeometry(6.4, 0.12, 39.0)), lawnMat);
    lawn.position.set(side * 22.8, -0.1, -0.6);
    lawn.receiveShadow = true;
    const curb = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 0.16, 39.2)), limestoneMat);
    curb.position.set(side * 19.55, -0.09, -0.6);
    scene.add(lawn, curb);

    // Architectural reflecting pool with limestone coping
    const coping = new THREE.Mesh(track(new THREE.BoxGeometry(2.7, 0.16, 26.8)), limestoneMat);
    coping.position.set(side * 17.95, -0.1, -1.0);
    coping.receiveShadow = true;
    const water = new THREE.Mesh(track(new THREE.PlaneGeometry(2.3, 26.2)), reflectingPoolMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(side * 17.95, -0.015, -1.0);
    scene.add(coping, water);
  }

  // Grand Interior Ground Floor Slab (33.0m × 26.6m, top flush at y = 0)
  const mainSlab = new THREE.Mesh(track(new THREE.BoxGeometry(33.0, 0.2, 26.6)), terrazzoFloorMat);
  mainSlab.position.set(0, -0.1, -1.0);
  mainSlab.receiveShadow = true;
  scene.add(mainSlab);

  // Crisp satin-aluminum building plinth trim
  const slabTrimFront = new THREE.Mesh(track(new THREE.BoxGeometry(33.16, 0.09, 0.14)), satinAluminumMat);
  slabTrimFront.position.set(0, -0.025, 12.32);
  const slabTrimBack = slabTrimFront.clone();
  slabTrimBack.position.z = -14.32;
  scene.add(slabTrimFront, slabTrimBack);

  // Wide Corporate Entrance Granite Steps with Subtle Warm Under-Tread Glow
  const step1 = new THREE.Mesh(track(new THREE.BoxGeometry(14.8, 0.11, 1.35)), limestoneMat);
  step1.position.set(0, -0.1, 12.95);
  step1.receiveShadow = true;
  const step2 = new THREE.Mesh(track(new THREE.BoxGeometry(15.6, 0.08, 1.15)), limestoneMat);
  step2.position.set(0, -0.16, 14.05);
  step2.receiveShadow = true;
  const stepGlow = new THREE.Mesh(track(new THREE.BoxGeometry(14.4, 0.024, 0.05)), warmFixtureMat);
  stepGlow.position.set(0, -0.045, 13.62);
  scene.add(step1, step2, stepGlow);

  // Architectural Entry Walkway Bollards
  for (const bx of [-8.2, -6.6, 6.6, 8.2]) {
    const bollard = new THREE.Group();
    bollard.position.set(bx, -0.1, 14.9);
    const post = new THREE.Mesh(track(new THREE.CylinderGeometry(0.065, 0.075, 0.78, 14)), graphiteSteelMat);
    post.position.y = 0.39;
    post.castShadow = true;
    const lamp = new THREE.Mesh(track(new THREE.CylinderGeometry(0.06, 0.06, 0.07, 14)), warmFixtureMat);
    lamp.position.y = 0.72;
    const cap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.072, 0.072, 0.03, 14)), satinAluminumMat);
    cap.position.y = 0.78;
    bollard.add(post, lamp, cap);
    scene.add(bollard);
  }

  // =========================================================================
  // 2. ICONIC MODERN MULTI-STORY CORPORATE BUILDING SHELL (3-STORY MASSING)
  // =========================================================================
  // Perimeter Structural Architectural Columns (Bright Limestone-Clad + Aluminum Reveal)
  const buildArchitecturalColumn = (xPos: number, zPos: number, height: number) => {
    const col = new THREE.Group();
    col.position.set(xPos, 0, zPos);

    const base = new THREE.Mesh(track(new THREE.BoxGeometry(0.76, 0.28, 0.76)), graphiteSteelMat);
    base.position.y = 0.14;
    const core = new THREE.Mesh(track(new THREE.BoxGeometry(0.56, height, 0.62)), architecturalWhiteMat);
    core.position.y = height / 2 + 0.1;
    core.castShadow = true;
    core.receiveShadow = true;
    const flange = new THREE.Mesh(track(new THREE.BoxGeometry(0.1, height - 0.2, 0.68)), satinAluminumMat);
    flange.position.set(Math.sign(xPos) * -0.26, height / 2 + 0.1, 0);
    col.add(base, core, flange);
    scene.add(col);
  };

  for (const zPos of [-13.9, -7.5, -1.1, 5.3, 11.7]) {
    buildArchitecturalColumn(-16.1, zPos, 8.35);
    buildArchitecturalColumn(16.1, zPos, 8.35);
  }

  // Sleek Cantilevered Roof Fascia Eyebrow around the Entire 1st-Floor Pavilion (y = 8.45m)
  for (const side of [-1, 1]) {
    // Cantilevered white-aluminum architectural wing roofs (leaving central skylight open for clear overview)
    const wingRoof = new THREE.Mesh(track(new THREE.BoxGeometry(7.8, 0.34, 27.6)), architecturalWhiteMat);
    wingRoof.position.set(side * 12.6, 8.56, -1.0);
    wingRoof.castShadow = true;
    wingRoof.receiveShadow = true;

    const wingFasciaTrim = new THREE.Mesh(track(new THREE.BoxGeometry(0.12, 0.36, 27.7)), satinAluminumMat);
    wingFasciaTrim.position.set(side * 16.52, 8.56, -1.0);

    const innerAtriumTrim = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 0.34, 26.4)), graphiteSteelMat);
    innerAtriumTrim.position.set(side * 8.75, 8.52, -1.0);

    const atriumCove = new THREE.Mesh(track(new THREE.BoxGeometry(0.06, 0.06, 25.8)), warmFixtureMat);
    atriumCove.position.set(side * 8.6, 8.36, -1.0);

    scene.add(wingRoof, wingFasciaTrim, innerAtriumTrim, atriumCove);
  }

  // Subtle High-Clearance Skylight Architectural Steel Ribs spanning the rear/mid atrium
  for (const zRib of [-7.5, -1.1]) {
    const rib = new THREE.Mesh(track(new THREE.BoxGeometry(17.6, 0.22, 0.26)), satinAluminumMat);
    rib.position.set(0, 8.54, zRib);
    scene.add(rib);
  }

  // Acoustic European-Oak Ceiling Baffles under East & West Wings (InstancedMesh)
  const baffleGeo = track(new THREE.BoxGeometry(6.8, 0.18, 0.1));
  const bafflesPerSide = 26;
  const baffleMesh = new THREE.InstancedMesh(baffleGeo, oakWoodMat, bafflesPerSide * 2);
  const dummy = new THREE.Object3D();
  let bIdx = 0;
  for (const side of [-1, 1]) {
    for (let i = 0; i < bafflesPerSide; i += 1) {
      dummy.position.set(side * 12.4, 8.26, -13.0 + i * 0.96);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      baffleMesh.setMatrixAt(bIdx++, dummy.matrix);
    }
  }
  baffleMesh.computeBoundingSphere();
  scene.add(baffleMesh);

  // =========================================================================
  // 2B. CANTILEVERED CORPORATE FRONT ENTRANCE CANOPY (PORTE-COCHÈRE)
  // =========================================================================
  const canopyGroup = new THREE.Group();
  canopyGroup.position.set(0, 0, 12.95);
  scene.add(canopyGroup);

  // Sleek white-aluminum projecting entrance awning (positioned low-profile at y = 4.55m so overhead view stays clear)
  const canopyRoof = new THREE.Mesh(track(new THREE.BoxGeometry(15.6, 0.28, 3.2)), architecturalWhiteMat);
  canopyRoof.position.set(0, 4.55, 0.5);
  canopyRoof.castShadow = true;
  canopyRoof.receiveShadow = true;
  const canopyRim = new THREE.Mesh(track(new THREE.BoxGeometry(15.72, 0.08, 3.3)), satinAluminumMat);
  canopyRim.position.set(0, 4.68, 0.5);
  const canopyOakSoffit = new THREE.Mesh(track(new THREE.BoxGeometry(15.1, 0.05, 2.85)), oakWoodMat);
  canopyOakSoffit.position.set(0, 4.39, 0.5);
  const canopyLightBar = new THREE.Mesh(track(new THREE.BoxGeometry(14.4, 0.03, 0.1)), warmFixtureMat);
  canopyLightBar.position.set(0, 4.35, 1.75);
  canopyGroup.add(canopyRoof, canopyRim, canopyOakSoffit, canopyLightBar);

  // Slim modern graphite steel entrance portal columns
  for (const cx of [-7.35, 7.35]) {
    const cPost = new THREE.Mesh(track(new THREE.CylinderGeometry(0.11, 0.12, 4.45, 16)), graphiteSteelMat);
    cPost.position.set(cx, 2.22, 1.55);
    cPost.castShadow = true;
    const cBase = new THREE.Mesh(track(new THREE.CylinderGeometry(0.18, 0.2, 0.12, 16)), satinAluminumMat);
    cBase.position.set(cx, 0.06, 1.55);
    canopyGroup.add(cPost, cBase);
  }

  // Front glass entrance wings flanking the wide open atrium threshold
  for (const side of [-1, 1]) {
    const frontGlass = new THREE.Mesh(track(new THREE.BoxGeometry(7.2, 8.2, 0.08)), curtainGlassMat);
    frontGlass.position.set(side * 12.2, 4.15, 11.75);
    frontGlass.renderOrder = 1;
    const frontMullionOuter = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 8.26, 0.16)), satinAluminumMat);
    frontMullionOuter.position.set(side * 8.6, 4.16, 11.75);
    const frontMullionMid = frontMullionOuter.clone();
    frontMullionMid.position.x = side * 12.2;
    const frontTransom = new THREE.Mesh(track(new THREE.BoxGeometry(7.3, 0.14, 0.16)), satinAluminumMat);
    frontTransom.position.set(side * 12.2, 4.55, 11.75);
    scene.add(frontGlass, frontMullionOuter, frontMullionMid, frontTransom);
  }

  // =========================================================================
  // 2C. UPPER CORPORATE TOWER STORIES (FLOORS 2 & 3 + ROOFTOP PENTHOUSE)
  // =========================================================================
  const upperTower = new THREE.Group();
  upperTower.position.set(0, 8.55, -11.65);
  scene.add(upperTower);

  // Floor 2 & Floor 3 Glass Curtain-Wall Corporate Stories (33.4m wide × 6.6m tall × 5.4m deep)
  const towerGlassMats = [
    officeFacadeSideMat,
    officeFacadeSideMat,
    architecturalWhiteMat,
    architecturalWhiteMat,
    officeFacadeMat,
    officeFacadeMat,
  ];
  const upperCore = new THREE.Mesh(track(new THREE.BoxGeometry(32.8, 6.6, 5.2)), towerGlassMats);
  upperCore.position.set(0, 3.3, 0);
  upperCore.castShadow = true;
  upperCore.receiveShadow = true;
  upperTower.add(upperCore);

  // Iconic Horizontal White Architectural Floor-Slab Eyebrows (Foster + Partners aesthetic)
  for (const slabY of [0.12, 3.35, 6.65]) {
    const eyebrow = new THREE.Mesh(track(new THREE.BoxGeometry(34.4, 0.34, 6.4)), architecturalWhiteMat);
    eyebrow.position.set(0, slabY, 0.25);
    eyebrow.castShadow = true;
    eyebrow.receiveShadow = true;

    const eyebrowTrim = new THREE.Mesh(track(new THREE.BoxGeometry(34.48, 0.08, 6.48)), satinAluminumMat);
    eyebrowTrim.position.set(0, slabY + 0.16, 0.25);

    const underGlow = new THREE.Mesh(track(new THREE.BoxGeometry(33.2, 0.04, 0.06)), warmFixtureMat);
    underGlow.position.set(0, slabY - 0.18, 3.35);

    upperTower.add(eyebrow, eyebrowTrim, underGlow);
  }

  // Vertical Limestone Architectural Fins framing the Upper Stories
  for (const fx of [-16.3, -10.8, -5.4, 5.4, 10.8, 16.3]) {
    const fin = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 6.6, 0.62)), architecturalWhiteMat);
    fin.position.set(fx, 3.35, 2.86);
    fin.castShadow = true;
    upperTower.add(fin);
  }

  // Rooftop Mechanical Penthouse & Perimeter Glass Parapet
  const penthouse = new THREE.Mesh(track(new THREE.BoxGeometry(16.0, 1.45, 3.4)), limestoneMat);
  penthouse.position.set(0, 7.55, -0.4);
  penthouse.castShadow = true;
  const penthouseLouvers = new THREE.Mesh(track(new THREE.BoxGeometry(14.8, 0.9, 3.5)), graphiteSteelMat);
  penthouseLouvers.position.set(0, 7.55, -0.4);
  const parapetGlass = new THREE.Mesh(track(new THREE.BoxGeometry(34.0, 0.95, 0.08)), balustradeGlassMat);
  parapetGlass.position.set(0, 7.28, 3.32);
  const parapetRail = new THREE.Mesh(track(new THREE.BoxGeometry(34.1, 0.06, 0.1)), satinAluminumMat);
  parapetRail.position.set(0, 7.78, 3.32);
  upperTower.add(penthouse, penthouseLouvers, parapetGlass, parapetRail);

  // Monumental Exterior Crown Building Sign ("XEMXAO ENGINEER HQ")
  const crownBacking = new THREE.Mesh(track(new THREE.BoxGeometry(9.8, 2.05, 0.22)), graphiteSteelMat);
  crownBacking.position.set(0, 5.05, 3.05);
  const crownTrim = new THREE.Mesh(track(new THREE.BoxGeometry(9.96, 2.18, 0.14)), champagneBrassMat);
  crownTrim.position.set(0, 5.05, 2.98);
  const crownSign = new THREE.Mesh(
    track(new THREE.PlaneGeometry(9.45, 1.82)),
    track(
      new THREE.MeshStandardMaterial({
        map: facadeSignTex,
        emissive: new THREE.Color(0xfff5e0),
        emissiveMap: facadeSignTex,
        emissiveIntensity: 0.44,
        roughness: 0.24,
        metalness: 0.2,
      })
    )
  );
  crownSign.position.set(0, 5.05, 3.17);
  upperTower.add(crownTrim, crownBacking, crownSign);

  // =========================================================================
  // 3. GRAND LOBBY FEATURE WALL, 2ND-FLOOR MEZZANINE, GLASS BOARDROOM & STAIRS
  // =========================================================================
  const backWall = new THREE.Mesh(track(new THREE.BoxGeometry(32.6, 8.5, 0.42)), limestoneMat);
  backWall.position.set(0, 4.25, -14.05);
  backWall.receiveShadow = true;
  scene.add(backWall);

  // Full-height warm European-oak vertical acoustic slats across the rear feature wall (InstancedMesh)
  const slatGeo = track(new THREE.BoxGeometry(0.14, 8.0, 0.2));
  const slatsPerSide = 28;
  const slatMesh = new THREE.InstancedMesh(slatGeo, oakWoodMat, slatsPerSide * 2);
  let sIdx = 0;
  for (let i = 0; i < slatsPerSide * 2; i += 1) {
    const side = i < slatsPerSide ? -1 : 1;
    const localIdx = i % slatsPerSide;
    dummy.position.set(side * (5.1 + localIdx * 0.37), 4.05, -13.76);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    slatMesh.setMatrixAt(sIdx++, dummy.matrix);
  }
  slatMesh.computeBoundingSphere();
  scene.add(slatMesh);

  // 2nd-Floor Interior Mezzanine Deck (y = 4.35m, z = -12.3m, 31.6m wide)
  const mezDeck = new THREE.Mesh(track(new THREE.BoxGeometry(31.6, 0.28, 3.1)), architecturalWhiteMat);
  mezDeck.position.set(0, 4.35, -12.3);
  mezDeck.castShadow = true;
  mezDeck.receiveShadow = true;
  const mezOakSoffit = new THREE.Mesh(track(new THREE.BoxGeometry(31.2, 0.05, 2.9)), oakWoodMat);
  mezOakSoffit.position.set(0, 4.19, -12.3);
  const mezFasciaTrim = new THREE.Mesh(track(new THREE.BoxGeometry(31.66, 0.07, 0.08)), satinAluminumMat);
  mezFasciaTrim.position.set(0, 4.46, -10.74);
  const mezUnderGlow = new THREE.Mesh(track(new THREE.BoxGeometry(30.8, 0.035, 0.06)), warmFixtureMat);
  mezUnderGlow.position.set(0, 4.15, -10.88);
  scene.add(mezDeck, mezOakSoffit, mezFasciaTrim, mezUnderGlow);

  // Frameless Glass Mezzanine Balustrade + Satin-Aluminum Handrail (leaving clean opening for staircase at x = 12.2..14.6)
  const mezGlassMain = new THREE.Mesh(track(new THREE.BoxGeometry(27.8, 1.12, 0.06)), balustradeGlassMat);
  mezGlassMain.position.set(-1.85, 5.05, -10.78);
  mezGlassMain.renderOrder = 2;
  const mezRailMain = new THREE.Mesh(track(new THREE.BoxGeometry(27.9, 0.055, 0.08)), satinAluminumMat);
  mezRailMain.position.set(-1.85, 5.63, -10.78);
  scene.add(mezGlassMain, mezRailMain);

  // Sculptural Architectural Columns Supporting Mezzanine
  for (const sx of [-11.4, -4.4, 4.4, 11.4]) {
    const col = new THREE.Group();
    col.position.set(sx, 0, -11.2);
    const pad = new THREE.Mesh(track(new THREE.CylinderGeometry(0.28, 0.34, 0.12, 18)), satinAluminumMat);
    pad.position.y = 0.06;
    const shaft = new THREE.Mesh(track(new THREE.CylinderGeometry(0.14, 0.16, 4.24, 18)), architecturalWhiteMat);
    shaft.position.y = 2.15;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    col.add(pad, shaft);
    scene.add(col);
  }

  // Interior Lobby Monument Signage ("XEMXAO ENGINEER HQ")
  const signBack = new THREE.Mesh(track(new THREE.BoxGeometry(8.8, 2.05, 0.16)), graphiteSteelMat);
  signBack.position.set(0, 6.25, -13.72);
  const signFrame = new THREE.Mesh(track(new THREE.BoxGeometry(8.98, 2.2, 0.1)), champagneBrassMat);
  signFrame.position.set(0, 6.25, -13.78);
  const signFace = new THREE.Mesh(
    track(new THREE.PlaneGeometry(8.52, 1.86)),
    track(
      new THREE.MeshStandardMaterial({
        map: interiorSignTex,
        emissive: new THREE.Color(0xfff1d6),
        emissiveMap: interiorSignTex,
        emissiveIntensity: 0.38,
        roughness: 0.25,
        metalness: 0.2,
      })
    )
  );
  signFace.position.set(0, 6.25, -13.63);
  scene.add(signFrame, signBack, signFace);

  // 2nd-Floor Left: Glass-Walled Executive Conference Boardroom
  const boardroom = new THREE.Group();
  boardroom.position.set(-10.2, 4.49, -12.35);
  scene.add(boardroom);

  const brTableTop = new THREE.Mesh(track(new THREE.BoxGeometry(4.4, 0.08, 1.35)), oakWoodMat);
  brTableTop.position.set(0, 0.76, 0);
  brTableTop.castShadow = true;
  const brLegL = new THREE.Mesh(track(new THREE.BoxGeometry(0.12, 0.74, 0.9)), graphiteSteelMat);
  brLegL.position.set(-1.55, 0.37, 0);
  const brLegR = brLegL.clone();
  brLegR.position.x = 1.55;
  const brPendant = new THREE.Mesh(track(new THREE.BoxGeometry(3.4, 0.06, 0.14)), warmFixtureMat);
  brPendant.position.set(0, 2.75, 0);
  boardroom.add(brTableTop, brLegL, brLegR, brPendant);

  for (const sideZ of [-0.95, 0.95]) {
    for (const cx of [-1.4, 0, 1.4]) {
      const cSeat = new THREE.Mesh(track(new THREE.BoxGeometry(0.46, 0.08, 0.44)), chairMeshMat);
      cSeat.position.set(cx, 0.46, sideZ);
      const cBack = new THREE.Mesh(track(new THREE.BoxGeometry(0.44, 0.48, 0.07)), chairMeshMat);
      cBack.position.set(cx, 0.72, sideZ + Math.sign(sideZ) * 0.2);
      boardroom.add(cSeat, cBack);
    }
  }
  // Glass partition walls separating boardroom
  for (const gx of [-3.4, 3.4]) {
    const partGlass = new THREE.Mesh(track(new THREE.BoxGeometry(0.06, 3.55, 2.95)), balustradeGlassMat);
    partGlass.position.set(gx, 1.78, 0);
    const partMullion = new THREE.Mesh(track(new THREE.BoxGeometry(0.09, 3.6, 0.09)), graphiteSteelMat);
    partMullion.position.set(gx, 1.8, 1.46);
    boardroom.add(partGlass, partMullion);
  }

  // 2nd-Floor Right: Modern Glass-Enclosed Enterprise Compute / Architecture Gallery
  const computeSuite = new THREE.Group();
  computeSuite.position.set(8.2, 4.49, -12.45);
  scene.add(computeSuite);

  const coolLedMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.75,
      roughness: 0.25,
    })
  );
  for (let i = 0; i < 4; i += 1) {
    const rack = new THREE.Mesh(track(new THREE.BoxGeometry(0.88, 2.35, 0.85)), graphiteSteelMat);
    rack.position.set((i - 1.5) * 1.18, 1.175, 0);
    const led1 = new THREE.Mesh(track(new THREE.BoxGeometry(0.62, 0.04, 0.04)), coolLedMat);
    led1.position.set((i - 1.5) * 1.18, 1.85, 0.44);
    const led2 = led1.clone();
    led2.position.y = 1.25;
    computeSuite.add(rack, led1, led2);
  }

  // Sculptural Floating European-Oak & Glass Architectural Staircase (Ground -> 2nd-Floor Mezzanine)
  const stairGroup = new THREE.Group();
  stairGroup.position.set(13.45, 0, -10.8);
  scene.add(stairGroup);

  const stepCount = 16;
  const totalRise = 4.32;
  const totalRun = 4.65;
  for (let i = 0; i < stepCount; i += 1) {
    const frac = (i + 1) / stepCount;
    const ty = frac * totalRise;
    const tz = (1 - frac) * totalRun;
    const tread = new THREE.Mesh(track(new THREE.BoxGeometry(1.95, 0.075, 0.34)), oakWoodMat);
    tread.position.set(0, ty, tz);
    tread.castShadow = true;
    tread.receiveShadow = true;
    stairGroup.add(tread);
  }

  const stairLen = Math.hypot(totalRise, totalRun);
  const stairPitch = Math.atan2(totalRise, totalRun);
  for (const sx of [-0.72, 0.72]) {
    const stringer = new THREE.Mesh(track(new THREE.BoxGeometry(0.11, 0.24, stairLen)), graphiteSteelMat);
    stringer.position.set(sx, totalRise * 0.47, totalRun * 0.5);
    stringer.rotation.x = stairPitch;
    stringer.castShadow = true;
    stairGroup.add(stringer);
  }
  for (const gx of [-0.98, 0.98]) {
    const railGlass = new THREE.Mesh(track(new THREE.BoxGeometry(0.05, 1.02, stairLen)), balustradeGlassMat);
    railGlass.position.set(gx, totalRise * 0.5 + 0.54, totalRun * 0.5);
    railGlass.rotation.x = stairPitch;
    const railTop = new THREE.Mesh(track(new THREE.BoxGeometry(0.07, 0.05, stairLen + 0.1)), satinAluminumMat);
    railTop.position.set(gx, totalRise * 0.5 + 1.06, totalRun * 0.5);
    railTop.rotation.x = stairPitch;
    stairGroup.add(railGlass, railTop);
  }

  // =========================================================================
  // 4. FLOOR-TO-CEILING CURTAIN WALLS & EXTERIOR ARCHITECTURAL OAK LOUVERS
  // =========================================================================
  const buildCurtainWall = (xPos: number) => {
    const side = Math.sign(xPos);
    const group = new THREE.Group();
    group.position.set(xPos, 0, -1.0);

    const glass = new THREE.Mesh(track(new THREE.BoxGeometry(0.07, 8.2, 25.6)), curtainGlassMat);
    glass.position.y = 4.15;
    glass.renderOrder = 1;
    group.add(glass);

    for (const ty of [0.08, 4.35, 8.28]) {
      const transom = new THREE.Mesh(track(new THREE.BoxGeometry(0.16, 0.14, 25.8)), satinAluminumMat);
      transom.position.y = ty;
      group.add(transom);
    }

    for (let z = -11.0; z <= 11.2; z += 3.15) {
      const mullion = new THREE.Mesh(track(new THREE.BoxGeometry(0.12, 8.2, 0.1)), satinAluminumMat);
      mullion.position.set(0, 4.15, z);
      group.add(mullion);
    }

    // Architectural warm oak sun-shading vertical brise-soleil blades along exterior flanks
    for (let z = -12.0; z <= -2.4; z += 0.85) {
      const blade = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 8.0, 0.07)), oakWoodMat);
      blade.position.set(side * 0.36, 4.12, z);
      blade.rotation.y = side * 0.34;
      blade.castShadow = true;
      group.add(blade);
    }

    scene.add(group);
  };

  buildCurtainWall(-15.9);
  buildCurtainWall(15.9);

  // =========================================================================
  // 5. FRONT EXECUTIVE LOUNGE ISLANDS (MODERN CORPORATE RECEPTION SEATING)
  // =========================================================================
  for (const side of [-1, 1]) {
    const lounge = new THREE.Group();
    lounge.position.set(side * 5.8, 0, 9.15);
    scene.add(lounge);

    // Woven architectural area rug
    const rug = new THREE.Mesh(track(new THREE.BoxGeometry(4.4, 0.02, 2.7)), carpetSlateMat);
    rug.position.y = 0.01;
    rug.receiveShadow = true;
    lounge.add(rug);

    // Modern low-profile executive sofa
    const sofaBase = new THREE.Mesh(track(new THREE.BoxGeometry(2.65, 0.3, 0.88)), sofaFabricMat);
    sofaBase.position.set(0, 0.24, 0.56);
    sofaBase.castShadow = true;
    sofaBase.receiveShadow = true;
    const sofaBack = new THREE.Mesh(track(new THREE.BoxGeometry(2.65, 0.44, 0.18)), sofaFabricMat);
    sofaBack.position.set(0, 0.56, 0.91);
    sofaBack.castShadow = true;
    const sofaArmL = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 0.38, 0.88)), sofaFabricMat);
    sofaArmL.position.set(-1.24, 0.42, 0.56);
    const sofaArmR = sofaArmL.clone();
    sofaArmR.position.x = 1.24;
    const sofaPlinth = new THREE.Mesh(track(new THREE.BoxGeometry(2.5, 0.09, 0.74)), oakWoodMat);
    sofaPlinth.position.set(0, 0.06, 0.56);
    lounge.add(sofaPlinth, sofaBase, sofaBack, sofaArmL, sofaArmR);

    // Sculptural oak & limestone coffee table
    const tableTop = new THREE.Mesh(track(new THREE.BoxGeometry(1.5, 0.065, 0.72)), architecturalWhiteMat);
    tableTop.position.set(0, 0.38, -0.52);
    tableTop.castShadow = true;
    tableTop.receiveShadow = true;
    const tableFrame = new THREE.Mesh(track(new THREE.BoxGeometry(1.36, 0.34, 0.58)), graphiteSteelMat);
    tableFrame.position.set(0, 0.18, -0.52);
    lounge.add(tableFrame, tableTop);
  }

  // =========================================================================
  // 6. INDOOR ARCHITECTURAL PLANTERS & EXTERIOR CAMPUS TREES
  // =========================================================================
  const soilMat = track(new THREE.MeshStandardMaterial({ color: 0x3b2f26, roughness: 0.96, metalness: 0.0 }));
  const barkMat = track(new THREE.MeshStandardMaterial({ color: 0x5c4636, roughness: 0.88, metalness: 0.02 }));
  const foliageGeo = track(new THREE.DodecahedronGeometry(0.42, 1));
  const foliageMat = track(new THREE.MeshStandardMaterial({ color: 0x3e7350, roughness: 0.78, metalness: 0.02 }));

  const foliageTransforms: Array<{ pos: THREE.Vector3; scale: THREE.Vector3; rot: THREE.Euler; tint: number }> = [];
  const leafTints = [0x3b6f4c, 0x478059, 0x315e40, 0x548c64];

  // 4 Interior architectural limestone planters + 8 Exterior landscaped courtyard trees
  const treeSites: Array<{ x: number; z: number; indoor: boolean; scale: number }> = [
    { x: -13.6, z: -10.1, indoor: true, scale: 0.95 },
    { x: 13.6, z: 9.2, indoor: true, scale: 0.95 },
    { x: -13.6, z: 9.2, indoor: true, scale: 0.95 },
    { x: -22.8, z: -12.0, indoor: false, scale: 1.55 },
    { x: -22.8, z: -2.0, indoor: false, scale: 1.45 },
    { x: -22.8, z: 8.5, indoor: false, scale: 1.5 },
    { x: 22.8, z: -12.0, indoor: false, scale: 1.5 },
    { x: 22.8, z: -2.0, indoor: false, scale: 1.55 },
    { x: 22.8, z: 8.5, indoor: false, scale: 1.45 },
    { x: -12.5, z: 16.5, indoor: false, scale: 1.35 },
    { x: 12.5, z: 16.5, indoor: false, scale: 1.35 },
  ];

  treeSites.forEach((site, idx) => {
    const pGroup = new THREE.Group();
    const baseY = site.indoor ? 0 : -0.1;
    pGroup.position.set(site.x, baseY, site.z);

    if (site.indoor) {
      const tub = new THREE.Mesh(track(new THREE.CylinderGeometry(0.8, 0.68, 0.66, 22)), architecturalWhiteMat);
      tub.position.y = 0.33;
      tub.castShadow = true;
      tub.receiveShadow = true;
      const rim = new THREE.Mesh(track(new THREE.TorusGeometry(0.79, 0.036, 10, 32)), champagneBrassMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.66;
      const soil = new THREE.Mesh(track(new THREE.CylinderGeometry(0.73, 0.73, 0.06, 20)), soilMat);
      soil.position.y = 0.63;
      pGroup.add(tub, rim, soil);
    } else {
      const ring = new THREE.Mesh(track(new THREE.CylinderGeometry(1.1, 1.15, 0.24, 18)), limestoneMat);
      ring.position.y = 0.12;
      const soil = new THREE.Mesh(track(new THREE.CylinderGeometry(0.95, 0.95, 0.08, 18)), soilMat);
      soil.position.y = 0.22;
      pGroup.add(ring, soil);
    }

    const stemBase = site.indoor ? 0.64 : 0.22;
    const stemAngles = [0, 2.1, 4.25];
    stemAngles.forEach((a, sIdx) => {
      const h = (1.6 + sIdx * 0.36) * site.scale;
      const stem = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.038 * site.scale, 0.068 * site.scale, h, 8)),
        barkMat
      );
      const lean = 0.13;
      stem.position.set(Math.cos(a) * 0.16 * site.scale, stemBase + h * 0.48, Math.sin(a) * 0.16 * site.scale);
      stem.rotation.set(Math.sin(a) * lean, 0, -Math.cos(a) * lean);
      stem.castShadow = true;
      pGroup.add(stem);

      for (let c = 0; c < 4; c += 1) {
        const ca = a + c * 1.55;
        const r = (c === 0 ? 0.08 : 0.36) * site.scale;
        foliageTransforms.push({
          pos: new THREE.Vector3(
            site.x + Math.cos(a) * 0.24 * site.scale + Math.cos(ca) * r,
            baseY + stemBase + h + (c === 0 ? 0.22 : -0.04 + (c % 2) * 0.18) * site.scale,
            site.z + Math.sin(a) * 0.24 * site.scale + Math.sin(ca) * r
          ),
          scale: new THREE.Vector3(
            (0.88 + ((idx + c) % 3) * 0.15) * site.scale,
            (0.76 + ((sIdx + c) % 2) * 0.16) * site.scale,
            (0.88 + ((idx + sIdx) % 3) * 0.15) * site.scale
          ),
          rot: new THREE.Euler(c * 0.55, ca, sIdx * 0.35),
          tint: leafTints[(idx + sIdx + c) % leafTints.length],
        });
      }
    });

    scene.add(pGroup);
  });

  const foliageInstanced = new THREE.InstancedMesh(foliageGeo, foliageMat, foliageTransforms.length);
  foliageInstanced.castShadow = true;
  const tintColor = new THREE.Color();
  foliageTransforms.forEach((ft, i) => {
    dummy.position.copy(ft.pos);
    dummy.rotation.copy(ft.rot);
    dummy.scale.copy(ft.scale);
    dummy.updateMatrix();
    foliageInstanced.setMatrixAt(i, dummy.matrix);
    tintColor.setHex(ft.tint);
    foliageInstanced.setColorAt(i, tintColor);
  });
  foliageInstanced.computeBoundingSphere();
  scene.add(foliageInstanced);

  // =========================================================================
  // 7. DISTANT MODERN METROPOLITAN BUSINESS DISTRICT SKYLINE
  // =========================================================================
  const skylineTowerMat = track(
    new THREE.MeshStandardMaterial({
      map: cityTex,
      emissive: new THREE.Color(0xc2d6ed),
      emissiveMap: cityTex,
      emissiveIntensity: 0.36,
      roughness: 0.38,
      metalness: 0.5,
    })
  );
  const skylineGeo = track(new THREE.BoxGeometry(1, 1, 1));
  const towerSpecs: Array<[number, number, number, number, number]> = [
    [-52, -46, 8.2, 28, 7.4],
    [-36, -54, 9.0, 38, 8.0],
    [-19, -58, 7.6, 32, 7.2],
    [-2, -62, 10.2, 46, 8.4],
    [16, -56, 8.8, 36, 7.8],
    [33, -52, 8.0, 29, 7.4],
    [50, -45, 9.2, 40, 8.2],
    [-56, -24, 7.8, 25, 7.4],
    [-55, -2, 8.4, 31, 7.6],
    [-56, 18, 7.4, 22, 7.2],
    [56, -24, 8.0, 27, 7.4],
    [55, -1, 8.6, 33, 7.8],
    [56, 19, 7.4, 23, 7.2],
  ];
  const skylineMesh = new THREE.InstancedMesh(skylineGeo, skylineTowerMat, towerSpecs.length);
  towerSpecs.forEach(([tx, tz, tw, th, td], i) => {
    dummy.position.set(tx, th / 2 - 4.0, tz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(tw, th, td);
    dummy.updateMatrix();
    skylineMesh.setMatrixAt(i, dummy.matrix);
  });
  skylineMesh.computeBoundingSphere();
  scene.add(skylineMesh);

  // =========================================================================
  // 8. CENTRAL CTO EXECUTIVE COMMAND HUB & ARCHITECTURAL RING CHANDELIER
  // =========================================================================
  const managerAgent = agents.find((a) => a.id === 'manager');
  const [mx, , mz] = managerAgent?.workstationPos ?? [0, 0, 0.4];

  const ctoGroup = new THREE.Group();
  ctoGroup.position.set(mx, 0, mz);
  scene.add(ctoGroup);

  // Refined Architectural Limestone & Satin-Brass Executive Dais (No Sci-Fi Floor Lasers)
  const daisLower = new THREE.Mesh(track(new THREE.CylinderGeometry(3.25, 3.38, 0.08, 64)), satinAluminumMat);
  daisLower.position.y = 0.04;
  daisLower.receiveShadow = true;
  const daisUpper = new THREE.Mesh(track(new THREE.CylinderGeometry(3.05, 3.12, 0.1, 64)), architecturalWhiteMat);
  daisUpper.position.y = 0.11;
  daisUpper.receiveShadow = true;
  const daisBrassRim = new THREE.Mesh(track(new THREE.TorusGeometry(3.08, 0.024, 10, 64)), champagneBrassMat);
  daisBrassRim.rotation.x = Math.PI / 2;
  daisBrassRim.position.y = 0.165;
  ctoGroup.add(daisLower, daisUpper, daisBrassRim);

  // Suspended Minimalist Circular Architectural Ring Pendant Chandelier
  const pendantGroup = new THREE.Group();
  pendantGroup.position.set(0, 6.45, -0.2);
  const haloFrame = new THREE.Mesh(track(new THREE.TorusGeometry(3.05, 0.068, 14, 64)), architecturalWhiteMat);
  haloFrame.rotation.x = Math.PI / 2;
  const haloDiffuser = new THREE.Mesh(track(new THREE.TorusGeometry(3.02, 0.032, 10, 64)), warmFixtureMat);
  haloDiffuser.rotation.x = Math.PI / 2;
  haloDiffuser.position.y = -0.05;
  pendantGroup.add(haloFrame, haloDiffuser);
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const wire = new THREE.Mesh(track(new THREE.CylinderGeometry(0.01, 0.01, 2.2, 6)), satinAluminumMat);
    wire.position.set(Math.cos(a) * 3.05, 1.1, Math.sin(a) * 3.05);
    pendantGroup.add(wire);
  }
  ctoGroup.add(pendantGroup);

  // Curved European-Oak Executive CTO Desk
  const ctoDeskTop = new THREE.Mesh(
    track(new THREE.CylinderGeometry(1.78, 1.78, 0.08, 48, 1, false, -Math.PI * 0.72, Math.PI * 1.44)),
    oakWoodMat
  );
  ctoDeskTop.position.set(0, 0.9, -0.38);
  ctoDeskTop.castShadow = true;
  ctoDeskTop.receiveShadow = true;
  const ctoDeskApron = new THREE.Mesh(
    track(new THREE.CylinderGeometry(1.68, 1.72, 0.7, 48, 1, true, -Math.PI * 0.66, Math.PI * 1.32)),
    graphiteSteelMat
  );
  ctoDeskApron.position.set(0, 0.52, -0.38);
  ctoDeskApron.castShadow = true;
  ctoGroup.add(ctoDeskTop, ctoDeskApron);

  // Triple Sleek Pro-Display Aluminum CTO Monitors
  const ctoScreenTex = track(createMonitorTexture('cto', '#F59E0B', maxAnisotropy));
  const ctoScreenMat = track(
    new THREE.MeshStandardMaterial({
      map: ctoScreenTex,
      emissive: new THREE.Color(0xf59e0b),
      emissiveMap: ctoScreenTex,
      emissiveIntensity: 0.42,
      roughness: 0.16,
      metalness: 0.12,
    })
  );
  for (const offset of [-0.96, 0, 0.96]) {
    const monGroup = new THREE.Group();
    const angle = offset * 0.4;
    monGroup.position.set(offset, 1.28, -1.14 + Math.abs(offset) * 0.26);
    monGroup.rotation.y = -angle;

    const bezel = new THREE.Mesh(track(new THREE.BoxGeometry(0.86, 0.48, 0.034)), satinAluminumMat);
    bezel.castShadow = true;
    const screen = new THREE.Mesh(track(new THREE.PlaneGeometry(0.8, 0.42)), ctoScreenMat);
    screen.position.z = 0.019;
    const stand = new THREE.Mesh(track(new THREE.CylinderGeometry(0.026, 0.032, 0.32, 10)), satinAluminumMat);
    stand.position.set(0, -0.28, -0.02);
    monGroup.add(bezel, screen, stand);
    ctoGroup.add(monGroup);
  }

  // Refined Sculptural Champagne-Brass & Frosted-Glass Executive Desk Centerpiece (subtle kinetic motion)
  const emitterBase = new THREE.Mesh(track(new THREE.CylinderGeometry(0.28, 0.34, 0.055, 24)), graphiteSteelMat);
  emitterBase.position.set(0, 0.965, -0.38);
  ctoGroup.add(emitterBase);

  const holoCore = new THREE.Mesh(
    track(new THREE.OctahedronGeometry(0.18, 1)),
    track(
      new THREE.MeshPhysicalMaterial({
        color: 0xd9a85b,
        roughness: 0.18,
        metalness: 0.88,
        clearcoat: 1.0,
      })
    )
  );
  holoCore.position.set(0, 1.38, -0.38);
  ctoGroup.add(holoCore);

  const holoRing = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.32, 0.012, 10, 48)),
    champagneBrassMat
  );
  holoRing.rotation.x = Math.PI / 2;
  holoRing.position.set(0, 1.38, -0.38);
  ctoGroup.add(holoRing);

  const holoOuterRing = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.42, 0.008, 10, 48)),
    satinAluminumMat
  );
  holoOuterRing.rotation.x = Math.PI * 0.38;
  holoOuterRing.position.set(0, 1.38, -0.38);
  ctoGroup.add(holoOuterRing);

  // =========================================================================
  // 9. NINE MODERN EXECUTIVE SPECIALIST WORKSTATION SUITES
  // =========================================================================
  const modeByRole: Record<
    string,
    'pm' | 'design' | 'frontend' | 'code' | 'qa' | 'security' | 'devops' | 'research' | 'docs'
  > = {
    pm: 'pm',
    designer: 'design',
    frontend: 'frontend',
    developer: 'code',
    qa: 'qa',
    security: 'security',
    devops: 'devops',
    researcher: 'research',
    writer: 'docs',
  };

  for (const agent of agents) {
    if (agent.id === 'manager') continue;

    const wsGroup = new THREE.Group();
    const [wx, wy, wz] = agent.workstationPos;
    wsGroup.position.set(wx, wy, wz);
    wsGroup.rotation.y = agent.chairFacingYaw;
    scene.add(wsGroup);

    const accentMat = track(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(agent.accentHex),
        emissive: new THREE.Color(agent.accentHex),
        emissiveIntensity: 0.35,
        roughness: 0.3,
        metalness: 0.45,
      })
    );

    // Subtle woven slate-gray acoustic carpet tile zone under each engineering bay
    const zoneCarpet = new THREE.Mesh(track(new THREE.BoxGeometry(4.3, 0.02, 3.25)), carpetSlateMat);
    zoneCarpet.position.set(0, 0.01, 0.25);
    zoneCarpet.receiveShadow = true;
    wsGroup.add(zoneCarpet);

    const zoneTrim = new THREE.Mesh(track(new THREE.BoxGeometry(4.32, 0.016, 0.045)), accentMat);
    zoneTrim.position.set(0, 0.015, 1.88);
    wsGroup.add(zoneTrim);

    // Suspended sleek white-aluminum architectural linear luminaire above each workstation
    const barLight = new THREE.Group();
    barLight.position.set(0, 5.95, -0.1);
    const barHousing = new THREE.Mesh(track(new THREE.BoxGeometry(2.65, 0.075, 0.13)), architecturalWhiteMat);
    const barGlow = new THREE.Mesh(track(new THREE.BoxGeometry(2.55, 0.026, 0.09)), warmFixtureMat);
    barGlow.position.y = -0.046;
    const cordL = new THREE.Mesh(track(new THREE.CylinderGeometry(0.008, 0.008, 2.45, 6)), satinAluminumMat);
    cordL.position.set(-1.12, 1.24, 0);
    const cordR = cordL.clone();
    cordR.position.x = 1.12;
    barLight.add(barHousing, barGlow, cordL, cordR);
    wsGroup.add(barLight);

    // Wide Natural European-Oak Executive Studio Desk (2.6m × 1.04m)
    const deskTop = new THREE.Mesh(track(new THREE.BoxGeometry(2.6, 0.07, 1.04)), oakWoodMat);
    deskTop.position.set(0, 0.78, -0.18);
    deskTop.castShadow = true;
    deskTop.receiveShadow = true;
    wsGroup.add(deskTop);

    const modestyPanel = new THREE.Mesh(track(new THREE.BoxGeometry(2.38, 0.42, 0.04)), architecturalWhiteMat);
    modestyPanel.position.set(0, 0.54, -0.62);
    wsGroup.add(modestyPanel);

    const deskTrim = new THREE.Mesh(track(new THREE.BoxGeometry(2.6, 0.018, 0.022)), accentMat);
    deskTrim.position.set(0, 0.76, 0.345);
    wsGroup.add(deskTrim);

    for (const lx of [-1.18, 1.18]) {
      const legV = new THREE.Mesh(track(new THREE.BoxGeometry(0.068, 0.76, 0.088)), graphiteSteelMat);
      legV.position.set(lx, 0.38, -0.6);
      legV.castShadow = true;
      const legFoot = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.05, 0.92)), graphiteSteelMat);
      legFoot.position.set(lx, 0.035, -0.18);
      const legBrace = new THREE.Mesh(track(new THREE.BoxGeometry(0.055, 0.055, 0.84)), satinAluminumMat);
      legBrace.position.set(lx, 0.72, -0.18);
      wsGroup.add(legV, legFoot, legBrace);
    }

    // Sleek Anodized-Aluminum Pro Displays
    const tex = track(createMonitorTexture(modeByRole[agent.id] || 'code', agent.accentHex, maxAnisotropy));
    const screenMat = track(
      new THREE.MeshStandardMaterial({
        map: tex,
        emissive: new THREE.Color(agent.accentHex),
        emissiveMap: tex,
        emissiveIntensity: 0.42,
        roughness: 0.16,
        metalness: 0.12,
      })
    );

    const addMonitor = (x: number, width: number, height: number, rotY = 0) => {
      const mGroup = new THREE.Group();
      mGroup.position.set(x, 1.17, -0.48);
      mGroup.rotation.y = rotY;
      const bezel = new THREE.Mesh(track(new THREE.BoxGeometry(width, height, 0.032)), satinAluminumMat);
      bezel.castShadow = true;
      const panel = new THREE.Mesh(track(new THREE.PlaneGeometry(width - 0.05, height - 0.05)), screenMat);
      panel.position.z = 0.018;
      const neck = new THREE.Mesh(track(new THREE.CylinderGeometry(0.025, 0.03, 0.29, 10)), satinAluminumMat);
      neck.position.set(0, -height / 2 - 0.095, -0.02);
      const foot = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 0.02, 0.18)), satinAluminumMat);
      foot.position.set(0, -height / 2 - 0.23, 0.01);
      mGroup.add(bezel, panel, neck, foot);
      wsGroup.add(mGroup);
    };

    if (agent.id === 'developer') {
      addMonitor(-0.56, 0.98, 0.52, 0.18);
      addMonitor(0.56, 0.98, 0.52, -0.18);
    } else if (agent.id === 'frontend') {
      addMonitor(-0.5, 0.96, 0.52, 0.15);
      addMonitor(0.48, 0.9, 0.52, -0.16);
      // Mobile / Flutter preview stand on desk
      const phoneStand = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 0.3, 0.025)), satinAluminumMat);
      phoneStand.position.set(1.06, 0.96, -0.2);
      phoneStand.rotation.x = -0.22;
      phoneStand.rotation.y = -0.3;
      const phoneFace = new THREE.Mesh(track(new THREE.PlaneGeometry(0.14, 0.25)), screenMat);
      phoneFace.position.set(1.055, 0.965, -0.184);
      phoneFace.rotation.x = -0.22;
      phoneFace.rotation.y = -0.3;
      wsGroup.add(phoneStand, phoneFace);
    } else if (agent.id === 'designer') {
      addMonitor(-0.1, 1.38, 0.6, 0);
      // Tilted graphic pen-display drawing tablet
      const tabletBody = new THREE.Mesh(track(new THREE.BoxGeometry(0.62, 0.03, 0.4)), graphiteSteelMat);
      tabletBody.position.set(0.52, 0.87, -0.02);
      tabletBody.rotation.x = 0.24;
      const tabletScreen = new THREE.Mesh(track(new THREE.PlaneGeometry(0.54, 0.33)), screenMat);
      tabletScreen.position.set(0.52, 0.888, -0.015);
      tabletScreen.rotation.x = -Math.PI / 2 + 0.24;
      wsGroup.add(tabletBody, tabletScreen);
    } else if (agent.id === 'security') {
      addMonitor(-0.1, 1.06, 0.52, 0.04);
      addMonitor(0.82, 0.4, 0.66, -0.28);
    } else if (agent.id === 'qa') {
      addMonitor(-0.24, 1.02, 0.52, 0.08);
      const dock = new THREE.Mesh(track(new THREE.BoxGeometry(0.36, 0.42, 0.038)), satinAluminumMat);
      dock.position.set(0.74, 1.01, -0.3);
      dock.rotation.x = -0.25;
      const dockScreen = new THREE.Mesh(track(new THREE.PlaneGeometry(0.3, 0.36)), screenMat);
      dockScreen.position.set(0.74, 1.016, -0.278);
      dockScreen.rotation.x = -0.25;
      wsGroup.add(dock, dockScreen);
    } else {
      addMonitor(0, 1.24, 0.56, 0);
    }

    // Desk mat, keyboard & minimalist brass architectural task lamp
    const deskMat = new THREE.Mesh(track(new THREE.BoxGeometry(0.96, 0.008, 0.38)), chairMeshMat);
    deskMat.position.set(-0.05, 0.818, 0.03);
    const keyboard = new THREE.Mesh(track(new THREE.BoxGeometry(0.46, 0.022, 0.16)), satinAluminumMat);
    keyboard.position.set(-0.08, 0.832, 0.03);
    const lampBase = new THREE.Mesh(track(new THREE.CylinderGeometry(0.082, 0.095, 0.024, 14)), champagneBrassMat);
    lampBase.position.set(-1.08, 0.826, -0.28);
    const lampStem = new THREE.Mesh(track(new THREE.CylinderGeometry(0.013, 0.015, 0.46, 8)), graphiteSteelMat);
    lampStem.position.set(-1.08, 1.06, -0.28);
    const lampHead = new THREE.Mesh(track(new THREE.BoxGeometry(0.26, 0.026, 0.062)), champagneBrassMat);
    lampHead.position.set(-0.97, 1.28, -0.28);
    wsGroup.add(deskMat, keyboard, lampBase, lampStem, lampHead);

    // Ergonomic modern executive mesh task chair
    const chair = new THREE.Group();
    chair.position.set(0, 0, 1.02);
    const chairBase = new THREE.Mesh(track(new THREE.CylinderGeometry(0.29, 0.35, 0.05, 10)), satinAluminumMat);
    chairBase.position.y = 0.045;
    const chairStem = new THREE.Mesh(track(new THREE.CylinderGeometry(0.036, 0.042, 0.42, 10)), satinAluminumMat);
    chairStem.position.y = 0.27;
    const chairSeat = new THREE.Mesh(track(new THREE.BoxGeometry(0.54, 0.075, 0.5)), chairMeshMat);
    chairSeat.position.y = 0.5;
    const chairBack = new THREE.Mesh(track(new THREE.BoxGeometry(0.5, 0.6, 0.068)), chairMeshMat);
    chairBack.position.set(0, 0.83, 0.23);
    const chairRim = new THREE.Mesh(track(new THREE.BoxGeometry(0.52, 0.04, 0.078)), satinAluminumMat);
    chairRim.position.set(0, 1.14, 0.23);
    for (const ax of [-0.28, 0.28]) {
      const arm = new THREE.Mesh(track(new THREE.BoxGeometry(0.045, 0.18, 0.35)), graphiteSteelMat);
      arm.position.set(ax, 0.62, 0.04);
      chair.add(arm);
    }
    chair.add(chairBase, chairStem, chairSeat, chairBack, chairRim);
    wsGroup.add(chair);

    // Role-specific architectural furniture
    if (agent.id === 'devops') {
      const rack = new THREE.Group();
      rack.position.set(2.05, 0, -0.4);
      const cabinet = new THREE.Mesh(track(new THREE.BoxGeometry(0.9, 2.48, 0.96)), graphiteSteelMat);
      cabinet.position.y = 1.24;
      cabinet.castShadow = true;
      const rackGlass = new THREE.Mesh(track(new THREE.PlaneGeometry(0.76, 2.26)), balustradeGlassMat);
      rackGlass.position.set(0, 1.24, 0.485);
      rack.add(cabinet, rackGlass);

      for (let u = 0; u < 8; u += 1) {
        const blade = new THREE.Mesh(track(new THREE.BoxGeometry(0.7, 0.042, 0.04)), accentMat);
        blade.position.set(0, 0.36 + u * 0.25, 0.46);
        rack.add(blade);
      }
      wsGroup.add(rack);
    }

    if (agent.id === 'researcher' || agent.id === 'pm') {
      const boardFrame = new THREE.Mesh(track(new THREE.BoxGeometry(3.2, 1.65, 0.07)), satinAluminumMat);
      boardFrame.position.set(0, 1.82, -1.52);
      const boardSurface = new THREE.Mesh(track(new THREE.PlaneGeometry(3.04, 1.5)), screenMat);
      boardSurface.position.set(0, 1.82, -1.48);
      wsGroup.add(boardFrame, boardSurface);
    }

    if (agent.id === 'writer') {
      // Modern editorial reference bookcase beside Technical Writer's desk
      const shelf = new THREE.Group();
      shelf.position.set(-1.72, 0, -0.38);
      const frame = new THREE.Mesh(track(new THREE.BoxGeometry(0.82, 1.62, 0.36)), graphiteSteelMat);
      frame.position.y = 0.81;
      frame.castShadow = true;
      shelf.add(frame);
      for (let tier = 0; tier < 3; tier += 1) {
        const plank = new THREE.Mesh(track(new THREE.BoxGeometry(0.74, 0.035, 0.34)), oakWoodMat);
        plank.position.set(0, 0.36 + tier * 0.44, 0.02);
        const binder = new THREE.Mesh(track(new THREE.BoxGeometry(0.56, 0.24, 0.22)), tier === 1 ? accentMat : architecturalWhiteMat);
        binder.position.set(-0.04, 0.5 + tier * 0.44, 0.02);
        shelf.add(plank, binder);
      }
      wsGroup.add(shelf);
    }
  }

  return { holoCore, holoRing, holoOuterRing, disposables };
}
