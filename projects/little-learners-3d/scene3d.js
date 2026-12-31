import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';

function mat(color, roughness = 0.55, metalness = 0.05) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function addCuteEyes(head, y, z, spacing = 0.22, size = 0.085) {
  const whiteMat = mat(0xffffff, 0.2);
  const pupilMat = mat(0x1e1b24, 0.15);
  const cheekMat = mat(0xff8fab, 0.7);
  const group = new THREE.Group();

  [-1, 1].forEach(side => {
    const eyeW = new THREE.Mesh(new THREE.SphereGeometry(size, 16, 16), whiteMat);
    eyeW.position.set(side * spacing, y, z);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(size * 0.58, 12, 12), pupilMat);
    pupil.position.set(side * spacing, y, z + size * 0.62);
    const shine = new THREE.Mesh(new THREE.SphereGeometry(size * 0.22, 8, 8), whiteMat);
    shine.position.set(side * spacing + size * 0.2, y + size * 0.2, z + size * 1.02);
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(size * 0.72, 12, 12), cheekMat);
    cheek.scale.set(1.2, 0.65, 0.4);
    cheek.position.set(side * (spacing + 0.14), y - 0.12, z - 0.02);
    group.add(eyeW, pupil, shine, cheek);
  });

  head.add(group);
  return group;
}

function addSmile(head, y, z, radius = 0.12) {
  const smile = new THREE.Mesh(
    new THREE.TorusGeometry(radius, 0.022, 8, 16, Math.PI),
    mat(0x3a243b, 0.4)
  );
  smile.rotation.z = Math.PI;
  smile.position.set(0, y, z);
  head.add(smile);
}

function buildBird() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.62, 24, 24), mat(0x38bdf8));
  body.scale.set(1.0, 0.92, 1.12);
  body.position.y = 0.72;
  body.castShadow = true;

  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.48, 20, 20), mat(0xe0f2fe));
  belly.position.set(0, 0.64, 0.24);

  const head = new THREE.Group();
  head.position.set(0, 1.32, 0.18);
  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.46, 24, 24), mat(0x38bdf8));
  headMesh.castShadow = true;
  head.add(headMesh);
  addCuteEyes(head, 0.08, 0.36, 0.18, 0.08);

  // Yellow beak
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.32, 16), mat(0xfbbf24, 0.35));
  beak.rotation.x = Math.PI / 2;
  beak.position.set(0, -0.02, 0.52);
  head.add(beak);

  // Cute crest feathers on top
  [-0.08, 0, 0.08].forEach((ox, i) => {
    const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.24, 10), mat(0x0284c7));
    tuft.position.set(ox, 0.48 + (i === 1 ? 0.05 : 0), -0.02);
    tuft.rotation.z = -ox * 2.5;
    head.add(tuft);
  });

  // Flapping wings
  const leftWing = new THREE.Group();
  leftWing.position.set(-0.56, 0.85, 0);
  const lwMesh = new THREE.Mesh(new THREE.SphereGeometry(0.36, 16, 16), mat(0x0ea5e9));
  lwMesh.scale.set(0.35, 0.72, 1.05);
  lwMesh.position.set(-0.14, -0.1, 0);
  leftWing.add(lwMesh);

  const rightWing = new THREE.Group();
  rightWing.position.set(0.56, 0.85, 0);
  const rwMesh = lwMesh.clone();
  rwMesh.position.set(0.14, -0.1, 0);
  rightWing.add(rwMesh);

  // Little orange feet
  const footMat = mat(0xf97316);
  [-0.2, 0.2].forEach(x => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.28, 10), footMat);
    leg.position.set(x, 0.16, 0.04);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 0.24), footMat);
    foot.position.set(x, 0.03, 0.1);
    g.add(leg, foot);
  });

  // Tail
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.45, 12), mat(0x0284c7));
  tail.rotation.x = -Math.PI / 2.6;
  tail.position.set(0, 0.74, -0.72);

  g.add(body, belly, head, leftWing, rightWing, tail);
  g.userData = { leftWing, rightWing, head, type: 'bird' };
  return g;
}

function buildPig() {
  const g = new THREE.Group();
  const pink = mat(0xf9a8d4);
  const darkPink = mat(0xf472b6);

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.72, 24, 24), pink);
  body.scale.set(1.05, 0.9, 1.15);
  body.position.y = 0.74;
  body.castShadow = true;

  const head = new THREE.Group();
  head.position.set(0, 1.32, 0.34);
  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.54, 24, 24), pink);
  headMesh.castShadow = true;
  head.add(headMesh);
  addCuteEyes(head, 0.14, 0.44, 0.21, 0.08);

  // Piggy snout
  const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.18, 20), darkPink);
  snout.rotation.x = Math.PI / 2;
  snout.position.set(0, -0.05, 0.52);
  head.add(snout);
  [-0.07, 0.07].forEach(nx => {
    const hole = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 10), mat(0x831843));
    hole.position.set(nx, -0.05, 0.61);
    head.add(hole);
  });
  addSmile(head, -0.2, 0.45, 0.1);

  // Floppy ears
  [-1, 1].forEach(side => {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.34, 12), darkPink);
    ear.position.set(side * 0.42, 0.36, 0.05);
    ear.rotation.z = -side * 0.55;
    ear.rotation.x = 0.3;
    head.add(ear);
  });

  // 4 stubby legs
  [[-0.36, 0.36], [0.36, 0.36], [-0.36, -0.32], [0.36, -0.32]].forEach(([x, z]) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.36, 14), pink);
    leg.position.set(x, 0.2, z);
    const hoof = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.08, 14), mat(0xbe185d));
    hoof.position.set(x, 0.04, z);
    g.add(leg, hoof);
  });

  // Curly tail
  const tail = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.035, 10, 18), darkPink);
  tail.position.set(0, 0.85, -0.84);
  g.add(body, head, tail);
  g.userData = { head, tail, type: 'pig' };
  return g;
}

function buildCat() {
  const g = new THREE.Group();
  const fur = mat(0xfb923c);
  const cream = mat(0xffedd5);

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.58, 24, 24), fur);
  body.scale.set(0.95, 1.05, 0.95);
  body.position.y = 0.72;
  body.castShadow = true;

  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.42, 20, 20), cream);
  belly.position.set(0, 0.66, 0.24);

  const head = new THREE.Group();
  head.position.set(0, 1.42, 0.1);
  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.52, 24, 24), fur);
  headMesh.castShadow = true;
  head.add(headMesh);
  addCuteEyes(head, 0.1, 0.44, 0.2, 0.085);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.09, 10), mat(0xf472b6));
  nose.rotation.x = Math.PI;
  nose.position.set(0, -0.02, 0.51);
  head.add(nose);
  addSmile(head, -0.1, 0.47, 0.1);

  // Pointy ears with pink inner
  [-1, 1].forEach(side => {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.42, 12), fur);
    ear.position.set(side * 0.34, 0.46, 0);
    ear.rotation.z = -side * 0.25;
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.24, 10), mat(0xf9a8d4));
    inner.position.set(side * 0.34, 0.44, 0.08);
    inner.rotation.z = -side * 0.25;
    head.add(ear, inner);
  });

  // Whiskers
  const whiskMat = mat(0x431407);
  [-1, 1].forEach(side => {
    [-0.04, 0.04].forEach(dy => {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.34, 6), whiskMat);
      w.rotation.z = Math.PI / 2 + side * dy * 2.5;
      w.position.set(side * 0.42, -0.04 + dy, 0.42);
      head.add(w);
    });
  });

  // Paws
  [[-0.28, 0.28], [0.28, 0.28], [-0.28, -0.22], [0.28, -0.22]].forEach(([x, z]) => {
    const paw = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 14), cream);
    paw.scale.set(1, 0.7, 1.2);
    paw.position.set(x, 0.12, z);
    g.add(paw);
  });

  const tail = new THREE.Group();
  tail.position.set(0, 0.55, -0.52);
  const tMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.75, 12), fur);
  tMesh.position.set(0, 0.32, -0.18);
  tMesh.rotation.x = -0.55;
  tail.add(tMesh);

  g.add(body, belly, head, tail);
  g.userData = { head, tail, type: 'cat' };
  return g;
}

function buildBear() {
  const g = new THREE.Group();
  const brown = mat(0x92400e);
  const tan = mat(0xfde68a);

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.74, 24, 24), brown);
  body.scale.set(1.0, 1.08, 0.96);
  body.position.y = 0.82;
  body.castShadow = true;

  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.52, 20, 20), tan);
  belly.position.set(0, 0.76, 0.32);

  const head = new THREE.Group();
  head.position.set(0, 1.66, 0.08);
  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.58, 24, 24), brown);
  headMesh.castShadow = true;
  head.add(headMesh);
  addCuteEyes(head, 0.14, 0.48, 0.22, 0.085);

  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.24, 18, 18), tan);
  muzzle.scale.set(1.15, 0.85, 0.85);
  muzzle.position.set(0, -0.08, 0.48);
  head.add(muzzle);

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 12), mat(0x271306));
  nose.scale.set(1.3, 0.85, 0.8);
  nose.position.set(0, 0.0, 0.66);
  head.add(nose);
  addSmile(head, -0.14, 0.62, 0.1);

  // Round bear ears
  [-1, 1].forEach(side => {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.21, 16, 16), brown);
    ear.position.set(side * 0.46, 0.46, 0);
    const inner = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 12), tan);
    inner.position.set(side * 0.46, 0.46, 0.11);
    head.add(ear, inner);
  });

  // Waving arms
  const leftArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.42, 8, 14), brown);
  leftArm.position.set(-0.74, 1.0, 0.12);
  leftArm.rotation.z = 0.45;
  const rightArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.42, 8, 14), brown);
  rightArm.position.set(0.74, 1.0, 0.12);
  rightArm.rotation.z = -0.45;

  // Feet
  [-0.34, 0.34].forEach(x => {
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 16), brown);
    foot.scale.set(1, 0.65, 1.35);
    foot.position.set(x, 0.16, 0.14);
    g.add(foot);
  });

  g.add(body, belly, head, leftArm, rightArm);
  g.userData = { head, leftArm, rightArm, type: 'bear' };
  return g;
}

function buildTiger() {
  const g = new THREE.Group();
  const orange = mat(0xf97316);
  const stripeMat = mat(0x1f1612);
  const white = mat(0xfff7ed);

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.64, 24, 24), orange);
  body.scale.set(1.0, 1.05, 1.02);
  body.position.y = 0.78;
  body.castShadow = true;

  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.46, 20, 20), white);
  belly.position.set(0, 0.72, 0.28);

  // Tiger stripes on sides
  [-1, 1].forEach(side => {
    [-0.14, 0.04, 0.22].forEach(dy => {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.45), stripeMat);
      s.position.set(side * 0.6, 0.78 + dy, 0);
      g.add(s);
    });
  });

  const head = new THREE.Group();
  head.position.set(0, 1.54, 0.1);
  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.55, 24, 24), orange);
  headMesh.castShadow = true;
  head.add(headMesh);
  addCuteEyes(head, 0.12, 0.46, 0.21, 0.085);

  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 16), white);
  muzzle.scale.set(1.2, 0.8, 0.8);
  muzzle.position.set(0, -0.08, 0.46);
  head.add(muzzle);

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 12), mat(0xf43f5e));
  nose.position.set(0, 0.0, 0.62);
  head.add(nose);
  addSmile(head, -0.14, 0.58, 0.11);

  // Forehead stripes
  [-0.12, 0, 0.12].forEach(ox => {
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.18, 0.08), stripeMat);
    st.position.set(ox, 0.36, 0.42);
    head.add(st);
  });

  // Round ears
  [-1, 1].forEach(side => {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 14), orange);
    ear.position.set(side * 0.42, 0.44, 0);
    const inner = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 12), white);
    inner.position.set(side * 0.42, 0.44, 0.1);
    head.add(ear, inner);
  });

  [-0.3, 0.3].forEach(x => {
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 14), white);
    foot.scale.set(1, 0.65, 1.25);
    foot.position.set(x, 0.14, 0.15);
    g.add(foot);
  });

  const tail = new THREE.Group();
  tail.position.set(0, 0.6, -0.58);
  const tMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.82, 12), orange);
  tMesh.position.set(0, 0.34, -0.2);
  tMesh.rotation.x = -0.6;
  tail.add(tMesh);

  g.add(body, belly, head, tail);
  g.userData = { head, tail, type: 'tiger' };
  return g;
}

function buildLion() {
  const g = new THREE.Group();
  const gold = mat(0xfbbf24);
  const maneMat = mat(0xb45309);
  const cream = mat(0xfef3c7);

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.64, 24, 24), gold);
  body.scale.set(1.0, 1.04, 1.0);
  body.position.y = 0.78;
  body.castShadow = true;

  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.45, 18, 18), cream);
  belly.position.set(0, 0.72, 0.28);

  const head = new THREE.Group();
  head.position.set(0, 1.56, 0.1);

  // Fluffy sunburst mane ring
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    const puff = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 14), maneMat);
    puff.position.set(Math.cos(ang) * 0.54, Math.sin(ang) * 0.54, -0.08);
    head.add(puff);
  }

  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.52, 24, 24), gold);
  headMesh.castShadow = true;
  head.add(headMesh);
  addCuteEyes(head, 0.12, 0.44, 0.2, 0.085);

  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.21, 16, 16), cream);
  muzzle.scale.set(1.2, 0.85, 0.8);
  muzzle.position.set(0, -0.08, 0.44);
  head.add(muzzle);

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 12), mat(0x78350f));
  nose.scale.set(1.25, 0.85, 0.8);
  nose.position.set(0, 0.0, 0.6);
  head.add(nose);
  addSmile(head, -0.14, 0.56, 0.11);

  [-1, 1].forEach(side => {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 12), gold);
    ear.position.set(side * 0.4, 0.42, 0.06);
    head.add(ear);
  });

  [-0.3, 0.3].forEach(x => {
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 14), gold);
    foot.scale.set(1, 0.65, 1.25);
    foot.position.set(x, 0.14, 0.15);
    g.add(foot);
  });

  const tail = new THREE.Group();
  tail.position.set(0, 0.6, -0.58);
  const tStem = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.72, 10), gold);
  tStem.position.set(0, 0.3, -0.2);
  tStem.rotation.x = -0.6;
  const tTuft = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 12), maneMat);
  tTuft.position.set(0, 0.58, -0.44);
  tail.add(tStem, tTuft);

  g.add(body, belly, head, tail);
  g.userData = { head, tail, type: 'lion' };
  return g;
}

function buildMouse() {
  const g = new THREE.Group();
  const gray = mat(0xc4b5fd);
  const pink = mat(0xf9a8d4);

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.5, 22, 22), gray);
  body.scale.set(0.95, 0.92, 1.12);
  body.position.y = 0.56;
  body.castShadow = true;

  const head = new THREE.Group();
  head.position.set(0, 1.12, 0.24);
  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.42, 22, 22), gray);
  headMesh.scale.set(0.95, 0.9, 1.18);
  headMesh.castShadow = true;
  head.add(headMesh);
  addCuteEyes(head, 0.08, 0.36, 0.16, 0.075);

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 12), pink);
  nose.position.set(0, -0.02, 0.52);
  head.add(nose);
  addSmile(head, -0.1, 0.42, 0.08);

  // Giant adorable round mouse ears!
  [-1, 1].forEach(side => {
    const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.08, 22), gray);
    ear.rotation.x = Math.PI / 2;
    ear.position.set(side * 0.42, 0.36, -0.04);
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.09, 20), pink);
    inner.rotation.x = Math.PI / 2;
    inner.position.set(side * 0.42, 0.36, -0.02);
    head.add(ear, inner);
  });

  [-0.22, 0.22].forEach(x => {
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 12), pink);
    foot.scale.set(1, 0.6, 1.4);
    foot.position.set(x, 0.09, 0.14);
    g.add(foot);
  });

  const tail = new THREE.Group();
  tail.position.set(0, 0.42, -0.54);
  const tMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.85, 10), pink);
  tMesh.position.set(0, 0.18, -0.32);
  tMesh.rotation.x = -1.1;
  tail.add(tMesh);

  g.add(body, head, tail);
  g.userData = { head, tail, type: 'mouse' };
  return g;
}

function buildTeacher() {
  const g = new THREE.Group();
  const skin = mat(0xfed7aa);
  const dress = mat(0x14b8a6);
  const hairMat = mat(0x3b2314);

  // Dress / torso
  const torso = new THREE.Mesh(new THREE.ConeGeometry(0.56, 1.35, 22), dress);
  torso.position.y = 0.88;
  torso.castShadow = true;

  // Collar
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.06, 10, 18), mat(0xffffff));
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.48;

  // Head + bun hair + friendly glasses
  const head = new THREE.Group();
  head.position.set(0, 1.88, 0);
  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.4, 22, 22), skin);
  headMesh.castShadow = true;
  head.add(headMesh);

  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.42, 20, 20, 0, Math.PI * 2, 0, Math.PI * 0.56), hairMat);
  hairCap.position.y = 0.04;
  const bun = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 16), hairMat);
  bun.position.set(0, 0.42, -0.18);
  head.add(hairCap, bun);

  addCuteEyes(head, 0.04, 0.34, 0.15, 0.065);
  addSmile(head, -0.1, 0.36, 0.09);

  // Glasses
  const glassMat = mat(0xf59e0b, 0.25, 0.4);
  [-0.15, 0.15].forEach(gx => {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.018, 8, 18), glassMat);
    rim.position.set(gx, 0.04, 0.4);
    head.add(rim);
  });

  // Pointer arm (points toward chalkboard!)
  const pointerArm = new THREE.Group();
  pointerArm.position.set(0.38, 1.38, 0.06);
  const armMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.42, 8, 12), dress);
  armMesh.rotation.z = -0.95;
  armMesh.position.set(0.22, 0.08, 0);
  const hand = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 12), skin);
  hand.position.set(0.44, 0.18, 0);
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 1.1, 10), mat(0xd97706));
  stick.rotation.z = -1.15;
  stick.position.set(0.84, 0.36, 0);
  pointerArm.add(armMesh, hand, stick);

  const leftArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.38, 8, 12), dress);
  leftArm.position.set(-0.44, 1.22, 0.04);
  leftArm.rotation.z = 0.35;

  // Shoes
  [-0.18, 0.18].forEach(x => {
    const shoe = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 12), mat(0x1e293b));
    shoe.scale.set(1, 0.65, 1.4);
    shoe.position.set(x, 0.1, 0.08);
    g.add(shoe);
  });

  g.add(torso, collar, head, pointerArm, leftArm);
  g.userData = { head, pointerArm, type: 'teacher' };
  return g;
}

function buildStudent(shirtColor = 0xef4444, capColor = 0x3b82f6) {
  const g = new THREE.Group();
  const skin = mat(0xfed7aa);
  const shirt = mat(shirtColor);

  // Wooden classroom stool
  const stoolTop = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.08, 18), mat(0xd97706));
  stoolTop.position.y = 0.42;
  const stoolLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 0.42, 12), mat(0x92400e));
  stoolLeg.position.y = 0.21;
  g.add(stoolTop, stoolLeg);

  const kid = new THREE.Group();
  kid.position.y = 0.46;

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.32, 10, 14), shirt);
  torso.position.y = 0.32;
  torso.castShadow = true;

  const head = new THREE.Group();
  head.position.set(0, 0.82, 0);
  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.3, 20, 20), skin);
  headMesh.castShadow = true;
  head.add(headMesh);
  addCuteEyes(head, 0.03, 0.25, 0.11, 0.055);
  addSmile(head, -0.08, 0.27, 0.075);

  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.31, 18, 18, 0, Math.PI * 2, 0, Math.PI * 0.5), mat(capColor));
  cap.position.y = 0.04;
  head.add(cap);

  const leftArm = new THREE.Group();
  leftArm.position.set(-0.28, 0.46, 0);
  const la = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.24, 6, 10), shirt);
  la.position.y = -0.1;
  leftArm.add(la);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.28, 0.46, 0);
  const ra = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.24, 6, 10), shirt);
  ra.position.y = -0.1;
  rightArm.add(ra);

  kid.add(torso, head, leftArm, rightArm);
  g.add(kid);
  g.userData = { kid, leftArm, rightArm, head };
  return g;
}

export function createLittleLearnersScene(container) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87cefa);
  scene.fog = new THREE.Fog(0xbae6fd, 16, 42);

  const camera = new THREE.PerspectiveCamera(42, container.clientWidth / Math.max(1, container.clientHeight), 0.1, 100);
  camera.position.set(0, 3.05, 8.6);
  camera.lookAt(0, 1.55, 0);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  // Warm sunny lighting
  scene.add(new THREE.HemisphereLight(0xfffbeb, 0x4ade80, 1.05));
  const sunLight = new THREE.DirectionalLight(0xfff7ed, 1.35);
  sunLight.position.set(6, 11, 8);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 1;
  sunLight.shadow.camera.far = 30;
  sunLight.shadow.camera.left = -8;
  sunLight.shadow.camera.right = 8;
  sunLight.shadow.camera.top = 8;
  sunLight.shadow.camera.bottom = -4;
  scene.add(sunLight);

  // Bright green meadow floor + wooden classroom rug
  const grass = new THREE.Mesh(new THREE.CylinderGeometry(28, 28, 0.6, 48), mat(0x4ade80, 0.9));
  grass.position.y = -0.3;
  grass.receiveShadow = true;
  scene.add(grass);

  const stageRug = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.7, 0.08, 40), mat(0xfef08a, 0.85));
  stageRug.position.set(0, 0.04, 0.2);
  stageRug.receiveShadow = true;
  scene.add(stageRug);

  const rugBorder = new THREE.Mesh(new THREE.TorusGeometry(3.58, 0.07, 10, 48), mat(0xf97316, 0.7));
  rugBorder.rotation.x = Math.PI / 2;
  rugBorder.position.set(0, 0.08, 0.2);
  scene.add(rugBorder);

  // Background rolling hills, trees & daisies
  [[-9, -10, 5], [10, -11, 6], [0, -14, 7]].forEach(([x, z, r]) => {
    const hill = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 18), mat(0x22c55e, 0.9));
    hill.scale.set(1.6, 0.55, 1.0);
    hill.position.set(x, -0.9, z);
    scene.add(hill);
  });

  // Smiling sun in top-right sky
  const sunMesh = new THREE.Mesh(
    new THREE.SphereGeometry(1.05, 24, 24),
    new THREE.MeshBasicMaterial({ color: 0xfde047 })
  );
  sunMesh.position.set(6.8, 6.2, -12);
  scene.add(sunMesh);

  // Fluffy drifting clouds
  const clouds = [];
  [[-6.5, 5.4, -10], [1.8, 6.1, -12], [8.0, 4.9, -11]].forEach(([x, y, z]) => {
    const c = new THREE.Group();
    const cm = mat(0xffffff, 0.95);
    [[0, 0, 0, 0.72], [-0.65, -0.1, 0, 0.52], [0.68, -0.1, 0, 0.55]].forEach(([ox, oy, oz, r]) => {
      const p = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 16), cm);
      p.position.set(ox, oy, oz);
      c.add(p);
    });
    c.position.set(x, y, z);
    scene.add(c);
    clouds.push(c);
  });

  // Colorful little trees
  [[-5.8, -3.5], [5.8, -3.5], [-7.4, -6.0], [7.2, -6.2]].forEach(([x, z]) => {
    const t = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 1.4, 10), mat(0x92400e));
    trunk.position.y = 0.7;
    const foliage = new THREE.Mesh(new THREE.SphereGeometry(0.95, 16, 16), mat(0x16a34a));
    foliage.position.y = 1.9;
    t.add(trunk, foliage);
    t.position.set(x, 0, z);
    scene.add(t);
  });

  // Giant 3D Classroom Chalkboard behind stage
  const boardGroup = new THREE.Group();
  boardGroup.position.set(0, 2.35, -2.25);

  const frame = new THREE.Mesh(new THREE.BoxGeometry(4.5, 2.75, 0.16), mat(0xb45309, 0.65));
  frame.castShadow = true;
  boardGroup.add(frame);

  // Dynamic canvas texture for the chalkboard letter/number
  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = 768;
  boardCanvas.height = 460;
  const bCtx = boardCanvas.getContext('2d');
  const boardTex = new THREE.CanvasTexture(boardCanvas);
  boardTex.colorSpace = THREE.SRGBColorSpace;

  const boardFace = new THREE.Mesh(
    new THREE.PlaneGeometry(4.18, 2.42),
    new THREE.MeshBasicMaterial({ map: boardTex })
  );
  boardFace.position.z = 0.09;
  boardGroup.add(boardFace);

  // Chalkboard wooden legs
  [-1.85, 1.85].forEach(lx => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.4, 0.18), mat(0x92400e));
    leg.position.set(lx, -1.2, -0.05);
    boardGroup.add(leg);
  });
  scene.add(boardGroup);

  function updateBoard({ char = 'A', word = 'Apple', emoji = '🍎', accent = '#fde047', prompt = '' } = {}) {
    bCtx.fillStyle = '#14532d';
    bCtx.fillRect(0, 0, boardCanvas.width, boardCanvas.height);

    // Subtle chalk dust border
    bCtx.strokeStyle = 'rgba(255,255,255,0.22)';
    bCtx.lineWidth = 6;
    bCtx.strokeRect(18, 18, boardCanvas.width - 36, boardCanvas.height - 36);

    if (prompt) {
      bCtx.fillStyle = '#fef08a';
      bCtx.font = 'bold 42px "Noto Sans Devanagari", system-ui, sans-serif';
      bCtx.textAlign = 'center';
      bCtx.textBaseline = 'middle';
      bCtx.fillText(prompt, boardCanvas.width / 2, 110);

      bCtx.fillStyle = '#ffffff';
      bCtx.font = 'bold 165px "Noto Sans Devanagari", system-ui, sans-serif';
      bCtx.fillText(char, boardCanvas.width / 2, 285);
    } else {
      // Giant chalk character on left, emoji + word on right
      bCtx.fillStyle = accent;
      bCtx.font = 'bold 210px "Noto Sans Devanagari", system-ui, sans-serif';
      bCtx.textAlign = 'center';
      bCtx.textBaseline = 'middle';
      bCtx.fillText(char, 230, 235);

      bCtx.font = '128px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
      bCtx.fillText(emoji, 545, 185);

      bCtx.fillStyle = '#ffffff';
      bCtx.font = 'bold 56px "Noto Sans Devanagari", system-ui, sans-serif';
      bCtx.fillText(word, 545, 340);
    }

    boardTex.needsUpdate = true;
  }

  updateBoard({ char: 'A', word: 'Apple', emoji: '🍎' });

  // Teacher standing beside the chalkboard
  const teacher = buildTeacher();
  teacher.position.set(-2.65, 0.05, -0.7);
  teacher.rotation.y = 0.42;
  scene.add(teacher);

  // Two Student Kids cheering in front corners
  const studentLeft = buildStudent(0xef4444, 0x3b82f6);
  studentLeft.position.set(-2.5, 0.05, 1.9);
  studentLeft.rotation.y = 0.72;
  scene.add(studentLeft);

  const studentRight = buildStudent(0xec4899, 0x8b5cf6);
  studentRight.position.set(2.5, 0.05, 1.9);
  studentRight.rotation.y = -0.72;
  scene.add(studentRight);

  // All 7 adorable Animal Buddies (swapped smoothly on center stage)
  const animalBuilders = {
    bird: buildBird,
    pig: buildPig,
    cat: buildCat,
    bear: buildBear,
    tiger: buildTiger,
    lion: buildLion,
    mouse: buildMouse,
  };
  const animalMeshes = {};
  Object.entries(animalBuilders).forEach(([id, fn]) => {
    const m = fn();
    m.position.set(0.35, 0.08, 0.35);
    m.visible = false;
    scene.add(m);
    animalMeshes[id] = m;
  });

  let activeAnimalId = 'bird';
  animalMeshes[activeAnimalId].visible = true;

  // 3D Star & Confetti Celebration Particles
  const confettiGroup = new THREE.Group();
  scene.add(confettiGroup);
  const particles = [];
  const confettiColors = [0xfef08a, 0xff6b6b, 0x38bdf8, 0x4ade80, 0xf472b6, 0xc084fc];
  const starGeo = new THREE.OctahedronGeometry(0.14, 0);

  function burstConfetti() {
    for (let i = 0; i < 48; i++) {
      const mesh = new THREE.Mesh(
        starGeo,
        new THREE.MeshBasicMaterial({ color: confettiColors[i % confettiColors.length] })
      );
      mesh.position.set(0.2 + (Math.random() - 0.5) * 1.4, 1.8 + Math.random() * 0.6, 0.4 + (Math.random() - 0.5) * 0.8);
      confettiGroup.add(mesh);
      particles.push({
        mesh,
        vx: (Math.random() - 0.5) * 0.14,
        vy: 0.09 + Math.random() * 0.13,
        vz: (Math.random() - 0.5) * 0.1,
        vr: (Math.random() - 0.5) * 0.25,
        life: 1.0,
      });
    }
  }

  // Animation states
  let celebrateTimer = 0;
  let wiggleTimer = 0;
  let pointerX = 0;
  let pointerY = 0;

  window.addEventListener('pointermove', e => {
    pointerX = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
    pointerY = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
  });

  function setAnimal(id) {
    if (!animalMeshes[id]) return;
    Object.values(animalMeshes).forEach(m => { m.visible = false; });
    activeAnimalId = id;
    const m = animalMeshes[id];
    m.visible = true;
    m.scale.set(0.2, 0.2, 0.2);
    celebrateTimer = Math.max(celebrateTimer, 0.75);
  }

  function triggerCelebrate() {
    celebrateTimer = 1.65;
    burstConfetti();
  }

  function triggerWiggle() {
    wiggleTimer = 0.65;
  }

  const clock = new THREE.Clock();
  let rafId = 0;

  function animate() {
    rafId = requestAnimationFrame(animate);
    const dt = Math.min(0.05, clock.getDelta());
    const t = clock.elapsedTime;

    // Gentle camera parallax
    camera.position.x += (pointerX * 0.55 - camera.position.x) * 0.04;
    camera.position.y += (3.05 - pointerY * 0.22 - camera.position.y) * 0.04;
    camera.lookAt(0, 1.55, -0.2);

    // Drift clouds & spin sun
    clouds.forEach((c, i) => {
      c.position.x += dt * (0.18 + i * 0.06);
      if (c.position.x > 13) c.position.x = -13;
    });
    sunMesh.scale.setScalar(1 + Math.sin(t * 2) * 0.04);

    // Animate active animal buddy
    const animal = animalMeshes[activeAnimalId];
    if (animal) {
      animal.scale.lerp(new THREE.Vector3(1.12, 1.12, 1.12), 0.14);

      if (celebrateTimer > 0) {
        celebrateTimer = Math.max(0, celebrateTimer - dt);
        const hop = Math.abs(Math.sin(t * 10)) * 0.75;
        animal.position.y = 0.08 + hop;
        animal.rotation.y = Math.sin(t * 8) * 0.55;
      } else if (wiggleTimer > 0) {
        wiggleTimer = Math.max(0, wiggleTimer - dt);
        animal.rotation.z = Math.sin(t * 24) * 0.14;
        animal.position.y = 0.08;
      } else {
        animal.rotation.z *= 0.85;
        animal.rotation.y = Math.sin(t * 1.4) * 0.18;
        animal.position.y = 0.08 + Math.abs(Math.sin(t * 2.6)) * 0.1;
      }

      // Species-specific sub-animations
      const ud = animal.userData;
      if (ud.leftWing && ud.rightWing) {
        const flap = Math.sin(t * (celebrateTimer > 0 ? 22 : 7)) * 0.65;
        ud.leftWing.rotation.z = flap;
        ud.rightWing.rotation.z = -flap;
      }
      if (ud.tail) {
        ud.tail.rotation.z = Math.sin(t * (celebrateTimer > 0 ? 14 : 4)) * 0.35;
      }
      if (ud.leftArm && ud.rightArm) {
        const wave = Math.sin(t * (celebrateTimer > 0 ? 14 : 3.5)) * 0.3;
        ud.leftArm.rotation.z = 0.45 + wave;
        ud.rightArm.rotation.z = -0.45 - wave;
      }
    }

    // Animate Teacher pointing & nodding
    if (teacher.userData.pointerArm) {
      teacher.userData.pointerArm.rotation.z = Math.sin(t * (celebrateTimer > 0 ? 12 : 2.5)) * 0.18;
    }
    if (teacher.userData.head) {
      teacher.userData.head.rotation.z = Math.sin(t * 1.8) * 0.06;
    }

    // Animate cheering Students
    [studentLeft, studentRight].forEach((st, idx) => {
      const ud = st.userData;
      const cheer = celebrateTimer > 0;
      ud.kid.position.y = 0.46 + (cheer ? Math.abs(Math.sin(t * 11 + idx)) * 0.24 : Math.sin(t * 2.4 + idx) * 0.03);
      ud.leftArm.rotation.z = cheer ? 2.5 + Math.sin(t * 14 + idx) * 0.3 : 0.15;
      ud.rightArm.rotation.z = cheer ? -2.5 - Math.sin(t * 14 + idx) * 0.3 : -0.15;
    });

    // Update 3D confetti particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.mesh.position.x += p.vx;
      p.mesh.position.y += p.vy;
      p.mesh.position.z += p.vz;
      p.vy -= 0.0045;
      p.mesh.rotation.x += p.vr;
      p.mesh.rotation.y += p.vr;
      p.life -= dt * 0.72;
      p.mesh.scale.setScalar(Math.max(0.01, p.life));
      if (p.life <= 0) {
        confettiGroup.remove(p.mesh);
        particles.splice(i, 1);
      }
    }

    renderer.render(scene, camera);
  }
  animate();

  function onResize() {
    if (!container.clientWidth || !container.clientHeight) return;
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(container.clientWidth, container.clientHeight);
  }
  window.addEventListener('resize', onResize);

  return {
    updateBoard,
    setAnimal,
    triggerCelebrate,
    triggerWiggle,
    destroy() {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      renderer.dispose();
    },
  };
}
