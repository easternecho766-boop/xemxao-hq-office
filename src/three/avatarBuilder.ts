import * as THREE from 'three';
import type { AgentId, AgentProfile, AgentWorkingState } from '../shared/types.ts';

export interface AvatarRig {
  agentId: AgentId;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  statusRingMat: THREE.MeshStandardMaterial;
  hitProxy: THREE.Mesh;
  homePos: THREE.Vector3;
  homeYaw: number;
  currentPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  isWalking: boolean;
}

const SKIN_TONES: Record<AgentId, number> = {
  manager: 0xc99672,
  pm: 0xd4a17e,
  designer: 0xdcb08e,
  frontend: 0xb9825c,
  developer: 0xe3b899,
  qa: 0xf0c9b0,
  security: 0x9c6a4a,
  devops: 0xb67d57,
  researcher: 0xe8c3a9,
  writer: 0x8d5b3e,
};

const JACKET_COLORS: Record<AgentId, number> = {
  manager: 0x1e293b,
  pm: 0x3f2618,
  designer: 0x3d1934,
  frontend: 0x153642,
  developer: 0x1e3a5f,
  qa: 0x183c34,
  security: 0x3b1d2a,
  devops: 0x2c2246,
  researcher: 0x183842,
  writer: 0x28361c,
};

const HAIR_COLORS: Record<AgentId, number> = {
  manager: 0x18181b,
  pm: 0x171412,
  designer: 0x241720,
  frontend: 0x14151a,
  developer: 0x1f242d,
  qa: 0x6b3a24,
  security: 0x111827,
  devops: 0x17141f,
  researcher: 0x1c1917,
  writer: 0x14110f,
};

export function createAgentAvatar(
  profile: AgentProfile,
  contactShadowTex: THREE.CanvasTexture
): AvatarRig {
  const root = new THREE.Group();
  root.name = `agent_${profile.id}`;

  const [wx, wy, wz] = profile.workstationPos;
  const homePos = new THREE.Vector3(wx, wy, wz);
  // Sit slightly in front of desk on the chair axis
  const seatOffset = new THREE.Vector3(0, 0, profile.id === 'manager' ? 0.58 : 0.72);
  seatOffset.applyAxisAngle(new THREE.Vector3(0, 1, 0), profile.chairFacingYaw);
  homePos.add(seatOffset);

  root.position.copy(homePos);
  root.rotation.y = profile.chairFacingYaw + Math.PI;

  // Ground contact shadow disc
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(1.15, 1.15),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.65,
    })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.02;
  root.add(shadowPlane);

  // Architectural floor status halo ring
  const statusRingMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(profile.accentHex),
    emissive: new THREE.Color(profile.accentHex),
    emissiveIntensity: 0.35,
    roughness: 0.35,
    metalness: 0.6,
  });
  const statusRing = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.54, 36), statusRingMat);
  statusRing.rotation.x = -Math.PI / 2;
  statusRing.position.y = 0.03;
  root.add(statusRing);

  // Materials with clear roughness/metalness contrast
  const jacketMat = new THREE.MeshStandardMaterial({
    color: JACKET_COLORS[profile.id],
    roughness: 0.78,
    metalness: 0.08,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(profile.accentHex),
    roughness: 0.32,
    metalness: 0.45,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.85,
    metalness: 0.05,
  });
  const shoeMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.45,
    metalness: 0.25,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: SKIN_TONES[profile.id],
    roughness: 0.68,
    metalness: 0.02,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: HAIR_COLORS[profile.id],
    roughness: 0.82,
    metalness: 0.06,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.22,
    metalness: 0.9,
  });

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Legs (hip pivots at y = 0.68)
  const buildLeg = (xOffset: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(xOffset, 0.68, 0);

    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.075, 0.62, 12), pantsMat);
    upper.position.y = -0.31;
    upper.castShadow = true;
    pivot.add(upper);

    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.24), shoeMat);
    shoe.position.set(0, -0.635, 0.05);
    shoe.castShadow = true;
    pivot.add(shoe);

    return pivot;
  };

  const leftLegPivot = buildLeg(-0.12);
  const rightLegPivot = buildLeg(0.12);
  bodyGroup.add(leftLegPivot, rightLegPivot);

  // Tailored torso + shoulder yoke + role accent lanyard/lapel
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.19, 0.56, 16), jacketMat);
  torso.position.y = 0.98;
  torso.castShadow = true;
  torso.receiveShadow = true;
  bodyGroup.add(torso);

  const shoulders = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.13, 0.26), jacketMat);
  shoulders.position.y = 1.22;
  shoulders.castShadow = true;
  bodyGroup.add(shoulders);

  // Shirt collar + role accent stripe
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.09, 14), accentMat);
  collar.position.y = 1.29;
  bodyGroup.add(collar);

  const badge = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.06, 0.03), accentMat);
  badge.position.set(0.11, 1.11, 0.19);
  bodyGroup.add(badge);

  // Arms (shoulder pivots at y = 1.2)
  const buildArm = (xOffset: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(xOffset, 1.2, 0);

    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.058, 0.44, 12), jacketMat);
    sleeve.position.y = -0.22;
    sleeve.castShadow = true;
    pivot.add(sleeve);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), skinMat);
    hand.position.y = -0.46;
    pivot.add(hand);

    return pivot;
  };

  const leftArmPivot = buildArm(-0.29);
  const rightArmPivot = buildArm(0.29);
  bodyGroup.add(leftArmPivot, rightArmPivot);

  // Articulated Head + distinct silhouette accessories per role
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.46, 0);
  bodyGroup.add(headGroup);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.175, 18, 16), skinMat);
  head.castShadow = true;
  headGroup.add(head);

  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.184, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat
  );
  hairCap.position.y = 0.025;
  headGroup.add(hairCap);

  // Role-distinctive headwear/glasses detail
  if (profile.id === 'manager' || profile.id === 'researcher' || profile.id === 'pm') {
    // Sleek glasses frame
    const glassesFrame = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.045, 0.03), metalMat);
    glassesFrame.position.set(0, 0.01, 0.165);
    headGroup.add(glassesFrame);
    if (profile.id === 'pm') {
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 10), hairMat);
      bun.position.set(0, 0.05, -0.17);
      headGroup.add(bun);
    }
  } else if (profile.id === 'developer' || profile.id === 'devops' || profile.id === 'frontend') {
    // Studio headphones band + earcups
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.018, 8, 20, Math.PI), metalMat);
    band.position.y = 0.02;
    headGroup.add(band);
    const cupL = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 12), accentMat);
    cupL.rotation.z = Math.PI / 2;
    cupL.position.set(-0.185, 0, 0);
    const cupR = cupL.clone();
    cupR.position.x = 0.185;
    headGroup.add(cupL, cupR);
  } else if (profile.id === 'security') {
    // Tactical visor / dark frames
    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.25, 0.05, 0.04),
      new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.1, metalness: 0.85 })
    );
    visor.position.set(0, 0.015, 0.16);
    headGroup.add(visor);
  } else if (profile.id === 'designer') {
    // Creative round accent frames + side hair bun
    const lensL = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.008, 8, 16), accentMat);
    lensL.position.set(-0.06, 0.01, 0.168);
    const lensR = lensL.clone();
    lensR.position.x = 0.06;
    const sideBun = new THREE.Mesh(new THREE.SphereGeometry(0.078, 12, 10), hairMat);
    sideBun.position.set(0.07, 0.09, -0.15);
    headGroup.add(lensL, lensR, sideBun);
  } else if (profile.id === 'qa' || profile.id === 'writer') {
    // Ponytail / bun accent (+ sleek frames for Tech Writer)
    const bun = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 10), hairMat);
    bun.position.set(0, 0.06, -0.17);
    headGroup.add(bun);
    if (profile.id === 'writer') {
      const glassesFrame = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.04, 0.028), metalMat);
      glassesFrame.position.set(0, 0.01, 0.165);
      headGroup.add(glassesFrame);
    }
  }

  // Dedicated invisible raycast proxy cylinder on Layer 1 for crisp click/hover selection
  const hitProxy = new THREE.Mesh(
    new THREE.CylinderGeometry(0.55, 0.55, 1.9, 12),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitProxy.position.y = 0.95;
  hitProxy.layers.set(1);
  hitProxy.userData.agentId = profile.id;
  root.add(hitProxy);

  return {
    agentId: profile.id,
    root,
    bodyGroup,
    headGroup,
    leftArmPivot,
    rightArmPivot,
    leftLegPivot,
    rightLegPivot,
    statusRingMat,
    hitProxy,
    homePos,
    homeYaw: profile.chairFacingYaw + Math.PI,
    currentPos: homePos.clone(),
    targetPos: homePos.clone(),
    isWalking: false,
  };
}

const STATE_RING_COLORS: Record<AgentWorkingState, number> = {
  idle: 0x475569,
  thinking: 0x38bdf8,
  planning: 0xf59e0b,
  coding: 0x38bdf8,
  researching: 0x2dd4bf,
  testing: 0x10b981,
  reviewing: 0xa78bfa,
  waiting_approval: 0xf59e0b,
  completed: 0x10b981,
  failed: 0xf43f5e,
};

const _dir = new THREE.Vector3();

export function animateAgentRig(
  rig: AvatarRig,
  status: AgentWorkingState,
  elapsed: number,
  delta: number,
  isSelected: boolean
) {
  const phase = elapsed + rig.agentId.length * 1.1;

  // Status ring emissive & color reflects live working state cleanly (no strobe)
  const ringHex = STATE_RING_COLORS[status] ?? 0x475569;
  rig.statusRingMat.color.setHex(ringHex);
  rig.statusRingMat.emissive.setHex(ringHex);
  rig.statusRingMat.emissiveIntensity = isSelected
    ? 1.15
    : status === 'idle'
      ? 0.22
      : status === 'waiting_approval'
        ? 0.95
        : 0.65;

  // Walk smoothly toward targetPos if displaced
  _dir.subVectors(rig.targetPos, rig.currentPos);
  _dir.y = 0;
  const dist = _dir.length();

  if (dist > 0.08) {
    rig.isWalking = true;
    const stepDist = Math.min(dist, delta * 3.6);
    _dir.normalize();
    rig.currentPos.addScaledVector(_dir, stepDist);
    rig.root.position.copy(rig.currentPos);

    const desiredYaw = Math.atan2(_dir.x, _dir.z);
    let diff = desiredYaw - rig.root.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    rig.root.rotation.y += diff * Math.min(1, delta * 8);

    // Natural stride animation
    const walkCycle = elapsed * 8.5;
    rig.leftLegPivot.rotation.x = Math.sin(walkCycle) * 0.48;
    rig.rightLegPivot.rotation.x = -Math.sin(walkCycle) * 0.48;
    rig.leftArmPivot.rotation.x = -Math.sin(walkCycle) * 0.4;
    rig.rightArmPivot.rotation.x = Math.sin(walkCycle) * 0.4;
    rig.bodyGroup.position.y = Math.abs(Math.sin(walkCycle)) * 0.04;
    rig.headGroup.rotation.y = Math.sin(walkCycle * 0.5) * 0.06;
    return;
  }

  rig.isWalking = false;

  // Smoothly face workstation or hub
  let yawDiff = rig.homeYaw - rig.root.rotation.y;
  while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
  while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
  rig.root.rotation.y += yawDiff * Math.min(1, delta * 5);

  // Relax legs back to standing/seated neutral
  rig.leftLegPivot.rotation.x = THREE.MathUtils.damp(rig.leftLegPivot.rotation.x, 0, 8, delta);
  rig.rightLegPivot.rotation.x = THREE.MathUtils.damp(rig.rightLegPivot.rotation.x, 0, 8, delta);
  rig.bodyGroup.position.y = THREE.MathUtils.damp(rig.bodyGroup.position.y, 0, 8, delta);

  // Role-specific working animations
  if (status === 'coding') {
    rig.leftArmPivot.rotation.x = -0.85 + Math.sin(phase * 11) * 0.14;
    rig.rightArmPivot.rotation.x = -0.85 + Math.cos(phase * 11) * 0.14;
    rig.headGroup.rotation.x = 0.12 + Math.sin(phase * 2.2) * 0.05;
    rig.headGroup.rotation.y = Math.sin(phase * 1.4) * 0.16;
  } else if (status === 'testing') {
    rig.leftArmPivot.rotation.x = -0.7 + Math.sin(phase * 6) * 0.12;
    rig.rightArmPivot.rotation.x = -0.65 + Math.sin(phase * 5 + 1) * 0.15;
    rig.headGroup.rotation.y = Math.sin(phase * 2.3) * 0.34;
    rig.headGroup.rotation.x = 0.04;
  } else if (status === 'researching') {
    rig.leftArmPivot.rotation.x = -0.5;
    rig.rightArmPivot.rotation.x = -1.1 + Math.sin(phase * 1.8) * 0.08;
    rig.headGroup.rotation.x = -0.14 + Math.sin(phase * 1.3) * 0.08;
    rig.headGroup.rotation.y = Math.sin(phase * 1.1) * 0.28;
  } else if (status === 'planning' || status === 'reviewing' || status === 'thinking') {
    rig.leftArmPivot.rotation.x = -0.35;
    rig.rightArmPivot.rotation.x = -1.25 + Math.sin(phase * 2) * 0.08;
    rig.headGroup.rotation.y = Math.sin(phase * 1.2) * 0.24;
    rig.headGroup.rotation.x = Math.sin(phase * 0.9) * 0.06;
  } else if (status === 'waiting_approval') {
    rig.leftArmPivot.rotation.x = -0.2;
    rig.rightArmPivot.rotation.x = -1.65 + Math.sin(phase * 3) * 0.08;
    rig.headGroup.rotation.y = Math.sin(phase * 1.5) * 0.2;
    rig.headGroup.rotation.x = 0;
  } else {
    // Calm idle breathing
    rig.leftArmPivot.rotation.x = THREE.MathUtils.damp(rig.leftArmPivot.rotation.x, Math.sin(phase * 1.1) * 0.04, 6, delta);
    rig.rightArmPivot.rotation.x = THREE.MathUtils.damp(rig.rightArmPivot.rotation.x, -Math.sin(phase * 1.1) * 0.04, 6, delta);
    rig.headGroup.rotation.x = THREE.MathUtils.damp(rig.headGroup.rotation.x, Math.sin(phase * 0.7) * 0.03, 5, delta);
    rig.headGroup.rotation.y = THREE.MathUtils.damp(rig.headGroup.rotation.y, Math.sin(phase * 0.5) * 0.1, 5, delta);
  }
}
