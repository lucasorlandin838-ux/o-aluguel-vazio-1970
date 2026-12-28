import * as THREE from './three.js';
import { WORLD_MANIFEST, clamp, smoothstep, FramePool, ResourceRegistry } from './manifest.js';
import { stepElevationZone, resolveCircleCollisions, hasUnobstructedLOS } from './physics.js';

/* ============================================================================
 * SECTION 7: ARTICULATED 2.18m STALKER RIG, APPARITIONS, A* AI & HORROR DIRECTOR
 * ============================================================================ */
class StalkerRig {
  constructor(scene, mats) {
    this.root = new THREE.Group();
    this.root.visible = false;
    scene.add(this.root);

    const skin = mats.stalker.skin, coat = mats.stalker.coat;
    this.eyeMat = mats.stalker.eye;

    // Pelvis & legs
    this.pelvis = new THREE.Group(); this.pelvis.position.y = 1.06; this.root.add(this.pelvis);
    const pelvisMesh = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.16, 0.13, 0.24, 10)), coat);
    this.pelvis.add(pelvisMesh);

    const makeLeg = (sx) => {
      const hip = new THREE.Group(); hip.position.set(sx * 0.11, -0.04, 0); this.pelvis.add(hip);
      const thigh = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.072, 0.056, 0.48, 8)), coat);
      thigh.position.y = -0.24; hip.add(thigh);
      const knee = new THREE.Group(); knee.position.y = -0.48; hip.add(knee);
      const shin = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.054, 0.038, 0.48, 8)), coat);
      shin.position.y = -0.24; knee.add(shin);
      const foot = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(0.10, 0.07, 0.24)), mats.metalDark);
      foot.position.set(0, -0.49, 0.05); knee.add(foot);
      return { hip, knee };
    };
    this.legL = makeLeg(-1); this.legR = makeLeg(1);

    // Procedural High-Contrast 512x512 Analog-Horror Uncanny Human Face (gaunt sunken eyes, staring pinpricks, gaping screaming teeth!)
    const fCan = document.createElement('canvas'); fCan.width = fCan.height = 512;
    const fc = fCan.getContext('2d');
    fc.fillStyle = '#070607'; fc.fillRect(0, 0, 512, 512);
    // Elongated corpse-pale gaunt face oval with eerie stark directional lighting
    const faceGrad = fc.createRadialGradient(256, 205, 24, 256, 256, 235);
    faceGrad.addColorStop(0.0, '#cfc9be');
    faceGrad.addColorStop(0.45, '#9d9589');
    faceGrad.addColorStop(0.76, '#48413a');
    faceGrad.addColorStop(1.0, '#090708');
    fc.fillStyle = faceGrad;
    fc.beginPath(); fc.ellipse(256, 252, 168, 226, 0, 0, Math.PI * 2); fc.fill();
    // Gaunt sunken cheekbone hollows & forehead creases
    fc.fillStyle = 'rgba(12,8,10,0.58)';
    fc.beginPath(); fc.ellipse(152, 278, 36, 72, 0.25, 0, Math.PI * 2); fc.fill();
    fc.beginPath(); fc.ellipse(360, 278, 36, 72, -0.25, 0, Math.PI * 2); fc.fill();
    fc.strokeStyle = 'rgba(20,14,14,0.45)'; fc.lineWidth = 3;
    for (let fy = 95; fy <= 135; fy += 18) {
      fc.beginPath(); fc.moveTo(165, fy); fc.quadraticCurveTo(256, fy - 12, 347, fy); fc.stroke();
    }
    // Deep necrotic dark eye sockets + hyper-wide staring bloodshot sclera + tiny staring pinprick pupils!
    for (const ex of [186, 326]) {
      const sGrad = fc.createRadialGradient(ex, 198, 12, ex, 198, 56);
      sGrad.addColorStop(0, '#040203'); sGrad.addColorStop(0.65, '#12080a'); sGrad.addColorStop(1, 'rgba(18,10,12,0)');
      fc.fillStyle = sGrad;
      fc.beginPath(); fc.ellipse(ex, 198, 56, 46, 0, 0, Math.PI * 2); fc.fill();
      // Wide manic sclera staring straight into the camera
      fc.fillStyle = '#ddd6c8';
      fc.beginPath(); fc.ellipse(ex, 196, 34, 24, ex < 256 ? -0.08 : 0.08, 0, Math.PI * 2); fc.fill();
      // Bloodshot veins inside sclera
      fc.strokeStyle = 'rgba(155,22,18,0.68)'; fc.lineWidth = 1.6;
      for (let v = 0; v < 6; v++) {
        const a = (v / 6) * Math.PI * 2;
        fc.beginPath(); fc.moveTo(ex + Math.cos(a) * 30, 196 + Math.sin(a) * 20);
        fc.lineTo(ex + Math.cos(a) * 14, 196 + Math.sin(a) * 10); fc.stroke();
      }
      // Dark dilated ring + terrified white/black pinprick iris
      fc.fillStyle = '#070506';
      fc.beginPath(); fc.arc(ex, 196, 13, 0, Math.PI * 2); fc.fill();
      fc.fillStyle = '#fff3df';
      fc.beginPath(); fc.arc(ex - 3, 192, 3.2, 0, Math.PI * 2); fc.fill();
      // Heavy upper eyelid shadow
      fc.strokeStyle = '#050304'; fc.lineWidth = 7;
      fc.beginPath(); fc.ellipse(ex, 196, 35, 25, ex < 256 ? -0.08 : 0.08, Math.PI, Math.PI * 2); fc.stroke();
    }
    // Hollow bruised nose bridge & dark nostrils
    fc.fillStyle = 'rgba(16,10,10,0.62)';
    fc.beginPath(); fc.moveTo(256, 206); fc.lineTo(234, 276); fc.lineTo(278, 276); fc.closePath(); fc.fill();
    fc.fillStyle = '#060304';
    fc.beginPath(); fc.ellipse(244, 274, 9, 13, 0.2, 0, Math.PI * 2); fc.fill();
    fc.beginPath(); fc.ellipse(268, 274, 9, 13, -0.2, 0, Math.PI * 2); fc.fill();
    // Unnaturally stretched screaming jaw & crooked yellowed teeth!
    const mGrad = fc.createRadialGradient(256, 370, 18, 256, 368, 92);
    mGrad.addColorStop(0, '#040102'); mGrad.addColorStop(0.82, '#180506'); mGrad.addColorStop(1, '#321210');
    fc.fillStyle = mGrad;
    fc.beginPath(); fc.ellipse(256, 368, 66, 94, 0, 0, Math.PI * 2); fc.fill();
    // Upper & lower jagged yellowed teeth
    for (let t = 0; t < 9; t++) {
      const tx = 204 + t * 13;
      const thU = 18 + ((t * 7) % 9), thL = 16 + ((t * 5) % 8);
      fc.fillStyle = t % 2 === 0 ? '#c8ba8c' : '#a89668';
      fc.fillRect(tx, 286 + Math.abs(t - 4) * 3, 9, thU);
      fc.fillRect(tx + 1, 444 - Math.abs(t - 4) * 3 - thL, 8, thL);
    }
    // Dark grime/VHS bruise blotches & vertical tear stains
    fc.fillStyle = 'rgba(12,6,8,0.42)';
    fc.fillRect(178, 224, 14, 62); fc.fillRect(320, 224, 14, 68);
    for (let n = 0; n < 450; n++) {
      fc.fillStyle = (n % 3 === 0) ? 'rgba(0,0,0,0.22)' : 'rgba(215,205,190,0.08)';
      fc.fillRect(((n * 73) % 512), ((n * 197) % 512), 3, 2);
    }
    this.faceCanvas = fCan;
    const faceTex = ResourceRegistry.trackTex(new THREE.CanvasTexture(fCan));
    faceTex.colorSpace = THREE.SRGBColorSpace;
    this.faceMat = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      map: faceTex, emissiveMap: faceTex, emissive: 0xd8cfc4, emissiveIntensity: 0.22, roughness: 0.85, metalness: 0.04
    }));

    // Spine, skeletal exposed ribs & tattered dark shroud
    this.spine = new THREE.Group(); this.spine.position.y = 0.08; this.pelvis.add(this.spine);
    const torso = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.19, 0.11, 0.62, 10)), coat);
    torso.scale.set(1.18, 1.0, 0.62); torso.position.y = 0.32; torso.castShadow = true;
    this.spine.add(torso);
    for (let r = 0; r < 4; r++) {
      const rib = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.TorusGeometry(0.165 - r * 0.012, 0.014, 6, 12, Math.PI * 1.1)), skin);
      rib.rotation.x = Math.PI / 2; rib.rotation.z = -Math.PI * 0.05;
      rib.position.set(0, 0.48 - r * 0.085, 0.04); this.spine.add(rib);
    }
    const pts = [new THREE.Vector2(0.36, -0.68), new THREE.Vector2(0.28, -0.22), new THREE.Vector2(0.18, 0.22), new THREE.Vector2(0.24, 0.56)];
    const skirtGeo = ResourceRegistry.trackGeo(new THREE.LatheGeometry(pts, 14));
    const sp = skirtGeo.attributes.position;
    for (let i = 0; i < sp.count; i++) {
      if (sp.getY(i) < -0.45) sp.setY(i, sp.getY(i) + Math.sin(i * 3.1) * 0.14);
    }
    skirtGeo.computeVertexNormals();
    const skirt = new THREE.Mesh(skirtGeo, coat);
    skirt.position.y = 0.06; this.spine.add(skirt);

    // Unnaturally long crooked skeletal arms + 4 long razor-clawed fingers per hand
    const makeArm = (sx) => {
      const sh = new THREE.Group(); sh.position.set(sx * 0.25, 0.58, 0.02); this.spine.add(sh);
      const upper = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.042, 0.030, 0.48, 8)), coat);
      upper.position.y = -0.24; sh.add(upper);
      const elb = new THREE.Group(); elb.position.y = -0.48; sh.add(elb);
      const fore = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.030, 0.020, 0.54, 8)), skin);
      fore.position.y = -0.27; elb.add(fore);
      const hand = new THREE.Group(); hand.position.y = -0.54; elb.add(hand);
      for (let c = 0; c < 4; c++) {
        const claw = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.ConeGeometry(0.010, 0.19, 5)), skin);
        claw.rotation.x = Math.PI + 0.18;
        claw.position.set((c - 1.5) * 0.024, -0.08, 0.025);
        hand.add(claw);
      }
      return { sh, elb };
    };
    this.armL = makeArm(-1); this.armR = makeArm(1);

    // Crooked elongated neck, dark matted hair strands & HIGH-CONTRAST UNCANNY HUMAN FACE (total height ~2.26m!)
    this.neck = new THREE.Group(); this.neck.position.set(0, 0.65, 0.05); this.spine.add(this.neck);
    const neckMesh = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.046, 0.062, 0.22, 8)), skin);
    neckMesh.position.y = 0.10; this.neck.add(neckMesh);
    this.head = new THREE.Group(); this.head.position.y = 0.26; this.neck.add(this.head);
    const skullBack = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.SphereGeometry(0.155, 14, 12)), coat);
    skullBack.scale.set(0.90, 1.24, 0.96); this.head.add(skullBack);
    // Curved front face mask bearing the horrifying 512x512 uncanny face texture directly facing the player!
    const faceGeo = ResourceRegistry.trackGeo(new THREE.SphereGeometry(0.162, 18, 16, -Math.PI * 0.42, Math.PI * 0.84, Math.PI * 0.12, Math.PI * 0.78));
    const faceMesh = new THREE.Mesh(faceGeo, this.faceMat);
    faceMesh.rotation.y = Math.PI * 0.5; // Center UV front directly along +Z!
    faceMesh.scale.set(0.95, 1.32, 0.94);
    faceMesh.position.set(0, -0.01, 0.022);
    this.head.add(faceMesh);
    // Stringy black matted hair strands hanging around the gaunt pale face
    for (let h = 0; h < 9; h++) {
      const ang = -1.25 + (h / 8) * 2.50;
      const strand = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.ConeGeometry(0.024, 0.34 + (h % 3) * 0.06, 5)), coat);
      strand.rotation.x = Math.PI;
      strand.position.set(Math.sin(ang) * 0.145, 0.02, Math.cos(ang) * 0.08 - 0.02);
      strand.rotation.z = -Math.sin(ang) * 0.18;
      this.head.add(strand);
    }
    // Pinpoint pale reflective eyes synced with eyeMat for flashlight gleam
    const eyeGeo = ResourceRegistry.trackGeo(new THREE.SphereGeometry(0.011, 8, 8));
    for (const sx of [-0.048, 0.048]) {
      const eye = new THREE.Mesh(eyeGeo, this.eyeMat);
      eye.position.set(sx, 0.032, 0.168); this.head.add(eye);
    }
    this.jaw = new THREE.Group(); this.jaw.position.set(0, -0.08, 0.04); this.head.add(this.jaw);

    this.gaitPhase = 0;
  }

  animate(dt, speed, aiState, nowSec, blackout, burnFrac = 0) {
    if (aiState === 'BANISHING') {
      // Monster recoils, raises both clawed arms to shield its face from the flashlight beam!
      this.eyeMat.emissive.setHex(0x88eeff);
      this.eyeMat.emissiveIntensity = 2.8 + burnFrac * 2.6;
      this.spine.rotation.x = -0.18 - burnFrac * 0.22;
      this.jaw.rotation.x = 0.72;
      this.armL.sh.rotation.x = -2.25 + Math.sin(nowSec * 36) * 0.16;
      this.armR.sh.rotation.x = -2.30 - Math.sin(nowSec * 38) * 0.16;
      this.armL.elb.rotation.x = -1.15; this.armR.elb.rotation.x = -1.15;
      this.head.rotation.z = Math.sin(nowSec * 54) * (0.20 + burnFrac * 0.22);
      this.head.rotation.y = Math.cos(nowSec * 48) * 0.26;
      this.pelvis.position.y = 1.04 - burnFrac * 0.08;
      return;
    }
    this.eyeMat.emissive.setHex(0xff2418);
    this.eyeMat.emissiveIntensity = (blackout || aiState === 'SCARE_CONFRONT' || aiState === 'SCARE_STRIKE' || aiState === 'JUMPSCARE') ? 2.6 : 1.1;
    if (aiState === 'SCARE_STRIKE' || aiState === 'JUMPSCARE') {
      this.spine.rotation.x = 0.18;
      this.jaw.rotation.x = 0.72;
      this.armL.sh.rotation.x = -1.52; this.armR.sh.rotation.x = -1.52;
      this.armL.elb.rotation.x = -0.35; this.armR.elb.rotation.x = -0.35;
      this.head.rotation.z = Math.sin(nowSec * 65) * 0.24;
      this.head.rotation.y = Math.cos(nowSec * 52) * 0.14;
      return;
    }
    if (aiState === 'SCARE_CONFRONT' || aiState === 'PEEK_SCARE') {
      this.legL.hip.rotation.x = 0; this.legR.hip.rotation.x = 0;
      this.legL.knee.rotation.x = 0; this.legR.knee.rotation.x = 0;
      this.pelvis.position.y = 1.06 + Math.sin(nowSec * 4.5) * 0.015;
      this.spine.rotation.x = 0.24 + Math.sin(nowSec * 3.2) * 0.04;
      this.jaw.rotation.x = 0.36 + Math.sin(nowSec * 9.0) * 0.10;
      this.armL.sh.rotation.x = -0.62 + Math.sin(nowSec * 6.0) * 0.12;
      this.armR.sh.rotation.x = -0.68 - Math.sin(nowSec * 6.0) * 0.12;
      this.armL.elb.rotation.x = -0.42; this.armR.elb.rotation.x = -0.42;
      this.head.rotation.z = 0.28 + Math.sin(nowSec * 11.0) * 0.08;
      this.head.rotation.y = Math.sin(nowSec * 5.2) * 0.10;
      return;
    }
    this.gaitPhase += dt * Math.max(0.5, speed * (aiState === 'HUNT' ? 3.2 : 2.3));
    const s = Math.sin(this.gaitPhase);
    const stride = clamp(speed / 3.4, 0, 1.25);
    this.legL.hip.rotation.x = s * 0.55 * stride;
    this.legR.hip.rotation.x = -s * 0.55 * stride;
    this.legL.knee.rotation.x = Math.max(0, -s) * 0.52 * stride;
    this.legR.knee.rotation.x = Math.max(0, s) * 0.52 * stride;
    this.pelvis.position.y = 1.06 + Math.abs(s) * 0.045 * stride;

    if (aiState === 'HUNT') {
      this.spine.rotation.x = 0.34;
      this.jaw.rotation.x = 0.44 + 0.08 * Math.sin(nowSec * 12);
      this.armL.sh.rotation.x = -0.88 + 0.24 * Math.sin(nowSec * 9.5);
      this.armR.sh.rotation.x = -0.88 - 0.24 * Math.sin(nowSec * 9.5);
      this.armL.elb.rotation.x = -0.55; this.armR.elb.rotation.x = -0.55;
      this.head.rotation.z = Math.sin(nowSec * 14) * 0.12;
      this.head.rotation.y = 0;
    } else if (aiState === 'SEARCH_CLOSET') {
      this.spine.rotation.x = 0.26;
      this.jaw.rotation.x = 0.18;
      this.armR.sh.rotation.x = -1.15; this.armR.elb.rotation.x = -0.3;
      this.armL.sh.rotation.x = -0.25; this.armL.elb.rotation.x = -0.2;
      this.head.rotation.z = 0.34; this.head.rotation.y = Math.sin(nowSec * 2.4) * 0.28;
    } else if (aiState === 'INVESTIGATE') {
      this.spine.rotation.x = 0.28;
      this.jaw.rotation.x = 0.10;
      this.armL.sh.rotation.x = -s * 0.28 * stride; this.armR.sh.rotation.x = s * 0.28 * stride;
      this.head.rotation.y = Math.sin(nowSec * 1.9) * 0.85;
      this.head.rotation.z = 0.14 * Math.sin(nowSec * 1.1);
    } else {
      this.spine.rotation.x = 0.14;
      this.jaw.rotation.x = 0.04;
      this.armL.sh.rotation.x = -s * 0.36 * stride; this.armR.sh.rotation.x = s * 0.36 * stride;
      this.armL.elb.rotation.x = -0.18; this.armR.elb.rotation.x = -0.18;
      this.head.rotation.y = 0;
      this.head.rotation.z = 0.20 * Math.sin(nowSec * 0.95);
    }
  }
}

class ShadowApparitionSystem {
  constructor(scene, dustTex) {
    const pts = [new THREE.Vector2(0.34, 0), new THREE.Vector2(0.24, 0.75), new THREE.Vector2(0.20, 1.42), new THREE.Vector2(0.14, 1.72), new THREE.Vector2(0.02, 1.92)];
    const geo = ResourceRegistry.trackGeo(new THREE.LatheGeometry(pts, 16));
    this.mat = ResourceRegistry.trackMat(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uDissolve: { value: 0 }, uRimColor: { value: new THREE.Color(0xc8e4ff) } },
      vertexShader: `varying vec3 vWorldPos; void main(){ vec4 wp = modelMatrix * vec4(position,1.0); vWorldPos = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
      fragmentShader: `uniform float uDissolve; uniform vec3 uRimColor; varying vec3 vWorldPos;
        void main(){
          float n = fract(sin(dot(floor(vWorldPos * 16.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          float thresh = uDissolve * 1.24 - 0.12;
          float m = smoothstep(thresh - 0.12, thresh + 0.12, n);
          if (m < 0.05) discard;
          float rim = smoothstep(0.05, 0.24, m) * (1.0 - smoothstep(0.24, 0.48, m));
          vec3 col = mix(vec3(0.02, 0.025, 0.04), uRimColor, rim * uDissolve * 2.8);
          gl_FragColor = vec4(col, m * 0.86);
        }`
    }));
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.visible = false;
    scene.add(this.mesh);

    // Pre-allocated 12-mote banish burst pool
    this.moteCount = 12;
    this.motePos = new Float32Array(this.moteCount * 3);
    this.moteVel = new Float32Array(this.moteCount * 3);
    this.moteLife = 0;
    const mGeo = ResourceRegistry.trackGeo(new THREE.BufferGeometry());
    mGeo.setAttribute('position', new THREE.BufferAttribute(this.motePos, 3));
    this.moteMat = ResourceRegistry.trackMat(new THREE.PointsMaterial({
      map: dustTex, color: 0xbce0ff, size: 0.22, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false
    }));
    this.motePoints = new THREE.Points(mGeo, this.moteMat);
    this.motePoints.visible = false;
    scene.add(this.motePoints);

    this.active = false;
    this.dissolve = 0;
    this.life = 0;
    this.pos = new THREE.Vector3();
  }

  spawn(x, y, z, playerPos) {
    this.active = true; this.dissolve = 0; this.life = 11.0;
    this.pos.set(x, y, z);
    this.mesh.position.copy(this.pos);
    this.mesh.rotation.y = Math.atan2(playerPos.x - x, playerPos.z - z);
    this.mat.uniforms.uDissolve.value = 0;
    this.mesh.visible = true;
  }

  triggerBanishBurst() {
    this.moteLife = 0.85;
    this.motePoints.visible = true;
    for (let i = 0; i < this.moteCount; i++) {
      this.motePos[i * 3] = this.pos.x + (Math.random() - 0.5) * 0.4;
      this.motePos[i * 3 + 1] = this.pos.y + 0.4 + Math.random() * 1.2;
      this.motePos[i * 3 + 2] = this.pos.z + (Math.random() - 0.5) * 0.4;
      this.moteVel[i * 3] = (Math.random() - 0.5) * 1.4;
      this.moteVel[i * 3 + 1] = 0.8 + Math.random() * 1.2;
      this.moteVel[i * 3 + 2] = (Math.random() - 0.5) * 1.4;
    }
    this.motePoints.geometry.attributes.position.needsUpdate = true;
  }

  update(dt, camera, playerState, losBlockers, onBanish) {
    if (this.moteLife > 0) {
      this.moteLife -= dt;
      for (let i = 0; i < this.moteCount; i++) {
        this.motePos[i * 3] += this.moteVel[i * 3] * dt;
        this.motePos[i * 3 + 1] += this.moteVel[i * 3 + 1] * dt;
        this.motePos[i * 3 + 2] += this.moteVel[i * 3 + 2] * dt;
      }
      this.motePoints.geometry.attributes.position.needsUpdate = true;
      this.moteMat.opacity = clamp(this.moteLife / 0.85, 0, 1);
      if (this.moteLife <= 0) this.motePoints.visible = false;
    }
    if (!this.active) return false;
    this.life -= dt;
    if (this.life <= 0) { this.reset(); return false; }

    const camPos = camera.position;
    const target = FramePool.v3[15].set(this.pos.x, this.pos.y + 1.25, this.pos.z);
    const toApp = FramePool.v3[16].copy(target).sub(camPos);
    const dist = toApp.length();
    const fwd = FramePool.v3[17];
    camera.getWorldDirection(fwd);
    const dotVal = dist > 0.01 ? fwd.dot(toApp.divideScalar(dist)) : 1;
    const visible = dist < 14.0 && dotVal > 0.84 && hasUnobstructedLOS(camPos, target, losBlockers);

    if (playerState.flashlightOn && playerState.battery > 0 && dist <= 14.0 && dotVal >= 0.90 && visible) {
      this.dissolve += dt / 0.65;
      this.mat.uniforms.uDissolve.value = clamp(this.dissolve, 0, 1);
      if (this.dissolve >= 1.0) {
        this.triggerBanishBurst();
        // Deactivate apparition WITHOUT wiping moteLife/motePoints!
        this.active = false; this.dissolve = 0; this.life = 0;
        this.mesh.visible = false;
        onBanish();
      }
    } else if (this.dissolve > 0) {
      this.dissolve = Math.max(0, this.dissolve - dt * 0.45);
      this.mat.uniforms.uDissolve.value = clamp(this.dissolve, 0, 1);
    }
    return visible;
  }

  reset() {
    this.active = false; this.dissolve = 0; this.life = 0;
    this.mat.uniforms.uDissolve.value = 0;
    this.mesh.visible = false;
    this.moteLife = 0; this.moteMat.opacity = 0; this.motePoints.visible = false;
  }
}

class WindowSilhouetteProp {
  constructor(scene) {
    this.group = new THREE.Group();
    const mat = ResourceRegistry.trackMat(new THREE.MeshBasicMaterial({ color: 0x030508, transparent: true, opacity: 0.94 }));
    const body = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.22, 0.28, 1.35, 10)), mat);
    body.position.y = 0.88;
    const head = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.SphereGeometry(0.16, 10, 10)), mat);
    head.position.y = 1.72;
    const arm = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(0.10, 0.62, 0.10)), mat);
    arm.position.set(0.28, 1.48, 0.14); arm.rotation.z = -0.35;
    this.group.add(body, head, arm);
    this.group.visible = false;
    scene.add(this.group);
    this.timer = 0;
    this.windowRef = null;
  }

  triggerAt(winObj) {
    this.windowRef = winObj;
    this.timer = 1.45;
    this.group.position.set(winObj.outside[0], winObj.outside[1], winObj.outside[2]);
    // Keep silhouette upright (same Y plane) facing directly into the window
    this.group.lookAt(winObj.x, winObj.outside[1], winObj.z);
    this.group.visible = true;
  }

  update(dt, onSlam) {
    if (this.timer <= 0) return;
    this.timer -= dt;
    if (this.timer <= 0) {
      this.group.visible = false;
      if (this.windowRef) { onSlam(this.windowRef); this.windowRef = null; }
    }
  }

  reset() { this.timer = 0; this.group.visible = false; this.windowRef = null; }
}

/* --- ZERO-ALLOCATION 82-NODE 4-FLOOR A* PATHFINDER + STALKER ENTITY AI --- */
class StalkerAI {
  constructor(world, rig, audio, scene, dustTex) {
    this.world = world;
    this.rig = rig;
    this.audio = audio;
    this.nodes = WORLD_MANIFEST.waypoints;
    const N = this.nodes.length;
    this.adj = Array.from({ length: N }, () => []);
    for (let i = 0; i < WORLD_MANIFEST.waypointEdges.length; i++) {
      const [a, b] = WORLD_MANIFEST.waypointEdges[i];
      if (a >= 0 && a < N && b >= 0 && b < N) {
        const na = this.nodes[a], nb = this.nodes[b];
        const cost = Math.hypot(nb.x - na.x, (nb.y - na.y) * 1.4, nb.z - na.z);
        this.adj[a].push({ to: b, cost });
        this.adj[b].push({ to: a, cost });
      }
    }
    // Pre-allocated A* scratch buffers (zero hot-loop GC)
    this._gScore = new Float32Array(N);
    this._fScore = new Float32Array(N);
    this._cameFrom = new Int16Array(N);
    this._stateMark = new Uint8Array(N);
    this._openList = new Int16Array(N);
    this._path = new Int16Array(N);
    this._pathLen = 0;
    this._pathIdx = 0;
    this._stepAccum = 0;
    this._crackleAccum = 0;
    this.patrolTimer = 0;
    this.investigateNode = -1;
    this.difficulty = 'NORMAL';

    this.pos = new THREE.Vector3(-1.35, 3.50, -6.10);
    this.yaw = 0;
    this.floorZone = 'FLOOR_2';
    this.state = 'DORMANT'; // DORMANT | PATROL | INVESTIGATE | PEEK_SCARE | SCARE_CONFRONT | BANISHING | SCARE_STRIKE | COOLDOWN
    this.archetype = 'CORRIDOR_LOOM';
    this.active = false;
    this.stateTimer = 0;
    this.confrontLimit = 4.50;
    this.turnGrace = 0;
    this.banishProgress = 0; // 0..1 while flashlight shines on its face
    this.isBurning = false;
    this.cooldownTimer = 18.0;
    this.jumpscareTimer = 0;
    this.jumpscareLightPos = new THREE.Vector3();
    this.scareLightColor = 0xff1e14;
    this.scareLightIntensity = 0;

    // Pre-allocated 24-mote cyan-white Banish Particle Burst pool (zero hot-loop allocs!)
    this.moteCount = 24;
    this.motePos = new Float32Array(this.moteCount * 3);
    this.moteVel = new Float32Array(this.moteCount * 3);
    this.moteLife = 0;
    const mGeo = ResourceRegistry.trackGeo(new THREE.BufferGeometry());
    mGeo.setAttribute('position', new THREE.BufferAttribute(this.motePos, 3));
    this.moteMat = ResourceRegistry.trackMat(new THREE.PointsMaterial({
      map: dustTex, color: 0xa6f0ff, size: 0.28, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false
    }));
    this.motePoints = new THREE.Points(mGeo, this.moteMat);
    this.motePoints.visible = false;
    scene.add(this.motePoints);

    this._aiResult = {
      threat: 0, dist: 99, los: false, closetCrackMix: 0,
      showCounter: false, isBurning: false, banishProgress: 0, timeLeft: 0, archetype: ''
    };
  }

  findNearestNode(x, y, z) {
    let bestSame = -1, bestSameD = 1e9;
    let bestAny = 0, bestAnyD = 1e9;
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (n.closetDoorId) continue;
      const dy = Math.abs(n.y - y);
      const d = Math.hypot(n.x - x, dy * 1.8, n.z - z);
      if (d < bestAnyD) { bestAnyD = d; bestAny = i; }
      if (dy <= 2.2 && d < bestSameD) { bestSameD = d; bestSame = i; }
    }
    return bestSame >= 0 ? bestSame : bestAny;
  }

  computePath(startIdx, goalIdx) {
    const N = this.nodes.length;
    if (startIdx < 0 || goalIdx < 0 || startIdx >= N || goalIdx >= N) { this._pathLen = 0; return false; }
    if (startIdx === goalIdx) { this._path[0] = goalIdx; this._pathLen = 1; this._pathIdx = 0; return true; }
    const g = this._gScore, f = this._fScore, cf = this._cameFrom, mark = this._stateMark, open = this._openList;
    g.fill(1e9); f.fill(1e9); cf.fill(-1); mark.fill(0);
    const gn = this.nodes[goalIdx];
    g[startIdx] = 0;
    f[startIdx] = Math.hypot(gn.x - this.nodes[startIdx].x, (gn.y - this.nodes[startIdx].y) * 1.4, gn.z - this.nodes[startIdx].z);
    let openLen = 0;
    open[openLen++] = startIdx;
    mark[startIdx] = 1;

    while (openLen > 0) {
      let bestPos = 0, cur = open[0], bestF = f[cur];
      for (let i = 1; i < openLen; i++) {
        const idx = open[i];
        if (f[idx] < bestF) { bestF = f[idx]; cur = idx; bestPos = i; }
      }
      open[bestPos] = open[--openLen];
      if (cur === goalIdx) {
        let len = 0, p = cur;
        while (p >= 0 && len < N) { this._path[len++] = p; p = cf[p]; }
        for (let i = 0; i < (len >> 1); i++) {
          const tmp = this._path[i]; this._path[i] = this._path[len - 1 - i]; this._path[len - 1 - i] = tmp;
        }
        this._pathLen = len;
        this._pathIdx = len > 1 ? 1 : 0;
        return true;
      }
      mark[cur] = 2;
      const edges = this.adj[cur];
      for (let i = 0; i < edges.length; i++) {
        const nb = edges[i].to;
        if (mark[nb] === 2) continue;
        const nbNode = this.nodes[nb];
        // Respect bolted heavy iron cellar door
        if (nbNode.doorId === 'D_F1_CELLAR') {
          const cd = this.world.doorsMap.get('D_F1_CELLAR');
          if (cd && cd.bolted) continue;
        }
        const tentG = g[cur] + edges[i].cost;
        if (tentG < g[nb]) {
          cf[nb] = cur;
          g[nb] = tentG;
          f[nb] = tentG + Math.hypot(gn.x - nbNode.x, (gn.y - nbNode.y) * 1.4, gn.z - nbNode.z);
          if (mark[nb] === 0) { open[openLen++] = nb; mark[nb] = 1; }
        }
      }
    }
    this._pathLen = 0;
    return false;
  }

  startPatrol(player, stage, investigatePos = null) {
    const pNode = this.findNearestNode(player.pos.x, player.pos.y, player.pos.z);
    // Pick a spawn node 9..20m away (out of immediate sight) so Stalker genuinely walks in from nearby rooms
    let spawnIdx = -1, bestScore = -1e9;
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (n.closetDoorId || n.doorId) continue;
      const d = Math.hypot(n.x - player.pos.x, (n.y - player.pos.y) * 1.6, n.z - player.pos.z);
      if (d < 8.5 || d > 20.5) continue;
      const sameFl = Math.abs(n.y - player.pos.y) < 1.8 ? 4.5 : 0;
      const sc = sameFl - Math.abs(d - 12.5) + Math.random() * 4.0;
      if (sc > bestScore) { bestScore = sc; spawnIdx = i; }
    }
    if (spawnIdx < 0) return false;
    const goalIdx = investigatePos
      ? this.findNearestNode(investigatePos[0], investigatePos[1], investigatePos[2])
      : pNode;
    if (!this.computePath(spawnIdx, goalIdx)) return false;

    const sn = this.nodes[spawnIdx];
    this.pos.set(sn.x, sn.y, sn.z);
    this.floorZone = sn.y < -1.5 ? 'BASEMENT' : (sn.y >= 6.4 ? 'ATTIC' : (sn.y >= 2.8 ? 'FLOOR_2' : 'FLOOR_1'));
    this.rig.root.position.copy(this.pos);
    this.rig.root.visible = true;
    this.active = true;
    this.state = investigatePos ? 'INVESTIGATE' : 'PATROL';
    this.archetype = 'A_STAR_STALK';
    this.patrolTimer = (this.difficulty === 'NIGHTMARE' ? 19.0 : 14.5) + stage * 1.5;
    this._stepAccum = 0;
    this.scareLightIntensity = 0;
    if (this.rig.faceMat) this.rig.faceMat.emissiveIntensity = 0.28;
    return true;
  }

  reset() {
    this.pos.set(-1.35, 3.50, -6.10);
    this.yaw = 0;
    this.floorZone = 'FLOOR_2';
    this.state = 'DORMANT';
    this.archetype = 'CORRIDOR_LOOM';
    this.active = false;
    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.set(0, 0, 0);
    this.rig.root.visible = false;
    this.rig.gaitPhase = 0;
    if (this.rig.faceMat) this.rig.faceMat.emissiveIntensity = 0.22;
    if (this.rig.eyeMat) { this.rig.eyeMat.emissive.setHex(0xff2418); this.rig.eyeMat.emissiveIntensity = 0.75; }
    this.stateTimer = 0;
    this.turnGrace = 0;
    this.banishProgress = 0;
    this.isBurning = false;
    this.cooldownTimer = 18.0;
    this.jumpscareTimer = 0;
    this.scareLightColor = 0xff1e14;
    this.scareLightIntensity = 0;
    this.moteLife = 0;
    this.moteMat.opacity = 0;
    this.motePoints.visible = false;
    this._pathLen = 0;
    this._pathIdx = 0;
    this._stepAccum = 0;
    this._crackleAccum = 0;
    this.patrolTimer = 0;
    this.investigateNode = -1;
  }

  // Noise events: either draw active patrolling Stalker to investigate OR speed up next appearance!
  alertNoise(x, y, z, radius, stage) {
    if (stage < 1) return;
    if (this.state === 'PATROL' || this.state === 'INVESTIGATE') {
      const d = Math.hypot(x - this.pos.x, (y - this.pos.y) * 1.6, z - this.pos.z);
      if (d <= radius * 1.35) {
        const curIdx = this.findNearestNode(this.pos.x, this.pos.y, this.pos.z);
        const tgtIdx = this.findNearestNode(x, y, z);
        if (this.computePath(curIdx, tgtIdx)) {
          this.state = 'INVESTIGATE';
          this.patrolTimer = Math.max(this.patrolTimer, 12.0);
        }
      }
      return;
    }
    if (this.state === 'COOLDOWN') {
      this.cooldownTimer = Math.max(5.5, this.cooldownTimer - (this.difficulty === 'NIGHTMARE' ? 1.15 : 0.65));
      this.investigateNode = this.findNearestNode(x, y, z);
    }
  }

  triggerBanishBurst() {
    this.moteLife = 0.95;
    this.motePoints.visible = true;
    for (let i = 0; i < this.moteCount; i++) {
      this.motePos[i * 3] = this.pos.x + (Math.random() - 0.5) * 0.55;
      this.motePos[i * 3 + 1] = this.pos.y + 0.5 + Math.random() * 1.45;
      this.motePos[i * 3 + 2] = this.pos.z + (Math.random() - 0.5) * 0.55;
      this.moteVel[i * 3] = (Math.random() - 0.5) * 2.2;
      this.moteVel[i * 3 + 1] = 0.7 + Math.random() * 1.6;
      this.moteVel[i * 3 + 2] = (Math.random() - 0.5) * 2.2;
    }
    this.motePoints.geometry.attributes.position.needsUpdate = true;
  }

  pickScareSpot(player, camera, preferBehind = false) {
    const fwd = FramePool.v3[13];
    camera.getWorldDirection(fwd);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-4) fwd.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
    else fwd.normalize();

    const eyeP = FramePool.v3[11].set(player.pos.x, player.eyeY, player.pos.z);
    let best = null, bestScore = -1e9;
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (n.closetDoorId) continue;
      if (Math.abs(n.y - player.pos.y) > 1.35) continue;
      const dx = n.x - player.pos.x, dz = n.z - player.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 2.6 || d > 7.8) continue;
      const dot = (dx * fwd.x + dz * fwd.z) / d;
      if (preferBehind ? (dot > -0.25) : (dot < 0.32)) continue;

      const headPt = FramePool.v3[10].set(n.x, n.y + 1.80, n.z);
      if (!hasUnobstructedLOS(eyeP, headPt, this.world.losBlockers)) continue;

      const idealD = preferBehind ? 3.2 : 4.8;
      const doorBonus = n.doorId ? 2.0 : 0.0;
      const score = -Math.abs(d - idealD) + (preferBehind ? -dot * 3.0 : dot * 3.0) + doorBonus + Math.random() * 1.6;
      if (score > bestScore) { bestScore = score; best = n; }
    }
    return best;
  }

  triggerScareManifestation(player, camera, stage, hooks, forceConfront = false) {
    if (this.state === 'SCARE_CONFRONT' || this.state === 'BANISHING' || this.state === 'SCARE_STRIKE') return false;
    if (player.hiding.active && !forceConfront) return false;

    let spawnedBehind = !forceConfront && Math.random() < 0.32 && player.hasFlashlight;
    let spot = this.pickScareSpot(player, camera, spawnedBehind);
    if (!spot) {
      spawnedBehind = !spawnedBehind;
      spot = this.pickScareSpot(player, camera, spawnedBehind);
    }
    if (!spot) return false;

    this.pos.set(spot.x, spot.y, spot.z);
    this.floorZone = spot.y < -1.5 ? 'BASEMENT' : (spot.y >= 6.4 ? 'ATTIC' : (spot.y >= 2.8 ? 'FLOOR_2' : 'FLOOR_1'));
    this.yaw = Math.atan2(player.pos.x - spot.x, player.pos.z - spot.z);
    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.y = this.yaw;
    this.rig.root.visible = true;
    this.active = true;
    this.banishProgress = 0;
    this.isBurning = false;
    this.stateTimer = 0;
    this.jumpscareLightPos.set(
      this.pos.x + Math.sin(this.yaw) * 0.45,
      this.pos.y + 1.88,
      this.pos.z + Math.cos(this.yaw) * 0.45
    );

    // Stage 0-1 Grace: before player has picked up the flashlight, ONLY fleeting non-lethal peek scares!
    if (!player.hasFlashlight && !forceConfront) {
      this.state = 'PEEK_SCARE';
      this.archetype = 'PEEK';
      this.audio.playWhisper([this.pos.x, this.pos.y + 1.7, this.pos.z]);
      hooks.onTrauma(0.24, [this.pos.x, this.pos.y + 1.7, this.pos.z]);
      return true;
    }

    this.state = 'SCARE_CONFRONT';
    this.archetype = spawnedBehind ? 'BEHIND_WHISPER' : (spot.doorId ? 'DOORWAY_FRAME' : (player.floorZone === 'STAIRWELL' ? 'STAIR_SILHOUETTE' : 'CORRIDOR_LOOM'));
    // FAST, HEART-STOPPING JUMPSCARE WINDOW: forces instant [F] flashlight snap to its face!
    const diffTrim = this.difficulty === 'NIGHTMARE' ? 0.30 : 0.0;
    this.confrontLimit = (stage >= 3 ? 2.15 : 2.55) - diffTrim;
    this.turnGrace = spawnedBehind ? (this.difficulty === 'NIGHTMARE' ? 1.15 : 1.45) : 0.0;
    if (this.rig.faceMat) this.rig.faceMat.emissiveIntensity = 0.55;

    if (spawnedBehind) {
      this.audio.playWhisper([this.pos.x, this.pos.y + 1.7, this.pos.z]);
      hooks.onToast('ALGO RESPIRA ATRÁS DE VOCÊ! VIRE E LIGUE A LANTERNA [F] AGORA!', 2.2);
    } else {
      this.audio.playHorrorSting(1.0);
      hooks.onTrauma(0.72, [this.pos.x, this.pos.y + 1.7, this.pos.z]);
      hooks.onToast('APONTE A LANTERNA [F] NO ROSTO DELE AGORA!', 1.8);
    }
    return true;
  }

  update(dt, nowSec, stage, blackoutActive, player, camera, hooks, gameMode = 'PLAYING') {
    const out = this._aiResult;
    out.threat = 0; out.dist = 99; out.los = false; out.closetCrackMix = 0;
    out.showCounter = false; out.isBurning = false; out.banishProgress = 0; out.timeLeft = 0; out.archetype = this.archetype;

    // Update banish motes
    if (this.moteLife > 0) {
      this.moteLife -= dt;
      for (let i = 0; i < this.moteCount; i++) {
        this.motePos[i * 3] += this.moteVel[i * 3] * dt;
        this.motePos[i * 3 + 1] += this.moteVel[i * 3 + 1] * dt;
        this.motePos[i * 3 + 2] += this.moteVel[i * 3 + 2] * dt;
      }
      this.motePoints.geometry.attributes.position.needsUpdate = true;
      this.moteMat.opacity = clamp(this.moteLife / 0.95, 0, 1);
      if (this.moteLife <= 0) this.motePoints.visible = false;
    }

    if (this.state === 'DORMANT' || this.state === 'COOLDOWN') {
      this.active = false;
      this.rig.root.visible = false;
      this.scareLightIntensity = 0;
      if (stage >= 1 && gameMode === 'PLAYING') {
        this.cooldownTimer -= dt;
        if (this.cooldownTimer <= 0 && player.hiding.phase === 'NONE') {
          let spawned = false;
          // 55% A* 4-floor physical stalking patrol (or immediate noise investigation), 45% classic ambush scare!
          if (player.hasFlashlight && (this.investigateNode >= 0 || Math.random() < 0.55)) {
            const invPos = this.investigateNode >= 0 ? [this.nodes[this.investigateNode].x, this.nodes[this.investigateNode].y, this.nodes[this.investigateNode].z] : null;
            this.investigateNode = -1;
            spawned = this.startPatrol(player, stage, invPos);
          }
          if (!spawned) spawned = this.triggerScareManifestation(player, camera, stage, hooks, false);
          if (!spawned) this.cooldownTimer = 3.0;
        }
      }
      return out;
    }

    // 0. PATROL / INVESTIGATE: Physical A* stalking across all 4 floors with footsteps, door creaks & stealth LOS!
    if (this.state === 'PATROL' || this.state === 'INVESTIGATE') {
      this.patrolTimer -= dt;
      const distToP = this.pos.distanceTo(player.pos);
      out.dist = distToP;
      out.threat = clamp(1.0 - (distToP - 2.0) / 14.0, 0.12, 0.78);

      // Move smoothly along A* 4-floor waypoint path
      const walkSpeed = (this.state === 'INVESTIGATE' ? 2.35 : 1.78) * (this.difficulty === 'NIGHTMARE' ? 1.18 : 1.0) + stage * 0.12;
      let moveSpeed = 0;
      if (this._pathIdx < this._pathLen) {
        const wp = this.nodes[this._path[this._pathIdx]];
        // Auto-open closed unbolted doors along the Stalker's corridor path
        if (wp.doorId) {
          const dObj = this.world.doorsMap.get(wp.doorId);
          if (dObj && !dObj.isOpen && !dObj.bolted) {
            dObj.isOpen = true;
            dObj.targetAngle = dObj.openAngle;
            this.audio.playDoor(dObj.center, 'creak');
          }
        }
        const dx = wp.x - this.pos.x, dy = wp.y - this.pos.y, dz = wp.z - this.pos.z;
        const distWp = Math.hypot(dx, dy, dz);
        if (distWp < 0.38) {
          this._pathIdx++;
          if (this._pathIdx >= this._pathLen && this.patrolTimer > 3.0) {
            // Re-route toward a nearby node near the player to keep patrolling organically
            const curN = this.findNearestNode(this.pos.x, this.pos.y, this.pos.z);
            const pN = this.findNearestNode(player.pos.x, player.pos.y, player.pos.z);
            if (!this.computePath(curN, pN)) this.patrolTimer = 0;
          }
        } else {
          const step = Math.min(distWp, walkSpeed * dt);
          this.pos.x += (dx / distWp) * step;
          this.pos.y += (dy / distWp) * step;
          this.pos.z += (dz / distWp) * step;
          this.yaw = Math.atan2(dx, dz);
          moveSpeed = walkSpeed;
        }
      }
      this.floorZone = this.pos.y < -1.5 ? 'BASEMENT' : (this.pos.y >= 6.4 ? 'ATTIC' : (this.pos.y >= 2.8 ? 'FLOOR_2' : 'FLOOR_1'));
      this.rig.root.position.copy(this.pos);
      this.rig.root.rotation.y = this.yaw;
      this.rig.animate(dt, moveSpeed, this.state, nowSec, blackoutActive, 0);

      // Heavy spatialized footsteps synced to walking gait
      if (moveSpeed > 0.2) {
        this._stepAccum += dt * moveSpeed;
        if (this._stepAccum >= 1.25) {
          this._stepAccum = 0;
          const surf = this.pos.y < -1.5 ? 'concrete' : 'wood';
          this.audio.playFootstep([this.pos.x, this.pos.y, this.pos.z], 'walk', surf, true, false);
        }
      }

      // Stealth-aware LOS detection: crouching in the dark or hiding in a closet lets the entity walk right past!
      const playerHiddenSafe = player.hiding.active && !player.flashlightOn;
      if (gameMode === 'PLAYING' && !playerHiddenSafe && distToP <= 10.5) {
        const detectRange = (player.flashlightOn || player.isSprinting) ? 10.2 : (player.isCrouched ? 4.4 : 6.8);
        if (distToP <= detectRange) {
          const stalkerEye = FramePool.v3[10].set(this.pos.x, this.pos.y + 1.88, this.pos.z);
          const playerEye = FramePool.v3[11].set(player.pos.x, player.eyeY, player.pos.z);
          if (hasUnobstructedLOS(stalkerEye, playerEye, this.world.losBlockers)) {
            // Spotted! Snap into signature flashlight-counterplay confrontation
            this.yaw = Math.atan2(player.pos.x - this.pos.x, player.pos.z - this.pos.z);
            this.rig.root.rotation.y = this.yaw;
            this.state = 'SCARE_CONFRONT';
            this.archetype = 'STALK_SPOTTED';
            this.stateTimer = 0;
            this.banishProgress = 0;
            this.isBurning = false;
            const diffTrim = this.difficulty === 'NIGHTMARE' ? 0.30 : 0.0;
            this.confrontLimit = (stage >= 3 ? 2.15 : 2.55) - diffTrim;
            // Grant brief turn grace if player wasn't already facing the entity
            const fwd = FramePool.v3[13];
            camera.getWorldDirection(fwd);
            const toS = FramePool.v3[12].copy(stalkerEye).sub(playerEye).normalize();
            const lookingAt = fwd.dot(toS) >= 0.45;
            this.turnGrace = lookingAt ? 0.0 : (this.difficulty === 'NIGHTMARE' ? 0.95 : 1.25);
            this.jumpscareLightPos.set(this.pos.x + Math.sin(this.yaw) * 0.45, this.pos.y + 1.88, this.pos.z + Math.cos(this.yaw) * 0.45);
            if (this.rig.faceMat) this.rig.faceMat.emissiveIntensity = 0.55;
            this.audio.playHorrorSting(1.0);
            hooks.onTrauma(0.68, [this.pos.x, this.pos.y + 1.8, this.pos.z]);
            hooks.onToast(lookingAt ? 'ELE TE VIU! APONTE A LANTERNA [F] NO ROSTO DELE AGORA!' : 'PASSOS ATRÁS DE VOCÊ! VIRE E LIGUE A LANTERNA [F]!', 2.2);
            return out;
          }
        }
      }

      if (this.patrolTimer <= 0 || gameMode !== 'PLAYING') {
        this.triggerBanishBurst();
        this.rig.root.visible = false;
        this.active = false;
        this.state = 'COOLDOWN';
        const baseCd = this.difficulty === 'NIGHTMARE' ? 14.0 : 20.0;
        this.cooldownTimer = stage >= 3 ? baseCd * 0.78 : baseCd;
      }
      return out;
    }

    // Face player continuously while manifested
    this.yaw = Math.atan2(player.pos.x - this.pos.x, player.pos.z - this.pos.z);
    this.rig.root.rotation.y = this.yaw;
    const distToPlayer = this.pos.distanceTo(player.pos);
    out.dist = distToPlayer;

    // 1. PEEK_SCARE (fleeting non-lethal glimpse before flashlight pickup)
    if (this.state === 'PEEK_SCARE') {
      this.stateTimer += dt;
      this.scareLightColor = 0xff2818;
      this.scareLightIntensity = 1.6;
      this.rig.animate(dt, 0, 'PEEK_SCARE', nowSec, blackoutActive, 0);
      if (this.stateTimer >= 1.25 || distToPlayer < 1.8) {
        this.triggerBanishBurst();
        this.state = 'COOLDOWN';
        this.cooldownTimer = 18.0;
        this.rig.root.visible = false;
        this.active = false;
      }
      out.threat = 0.45;
      return out;
    }

    // 2. SCARE_CONFRONT / BANISHING (Active Counterplay: Point Flashlight at its Face!)
    if (this.state === 'SCARE_CONFRONT' || this.state === 'BANISHING') {
      // If player dives into a closet with flashlight off, entity loses interest safely!
      if ((player.hiding.active || player.hiding.phase === 'ENTERING') && !player.flashlightOn) {
        this.state = 'COOLDOWN';
        this.cooldownTimer = 22.0;
        this.rig.root.visible = false;
        this.active = false;
        this.scareLightIntensity = 0;
        hooks.onToast('A entidade se dissipou no escuro...', 2.2);
        return out;
      }
      // If player hid in a closet with the flashlight ON, rip the closet door open so counterplay remains fair (no closed-door LOS trap!)
      if (player.hiding.active && player.flashlightOn && player.hiding.doorObj && !player.hiding.doorObj.isOpen) {
        const cd = player.hiding.doorObj;
        cd.isOpen = true;
        cd.targetAngle = cd.openAngle;
        this.audio.playDoor(cd.center, 'slam');
        hooks.onToast('SUA LANTERNA TE ENTREGOU! APAGUE [F] OU MIRE NO ROSTO DELE!', 2.2);
      }

      const camPos = camera.position;
      // Align target point with the articulated head mesh (+0.16 forward along yaw, +1.98m vertical)
      const facePos = FramePool.v3[10].set(
        this.pos.x + Math.sin(this.yaw) * 0.16,
        this.pos.y + 1.98,
        this.pos.z + Math.cos(this.yaw) * 0.16
      );
      const toFace = FramePool.v3[12].copy(facePos).sub(camPos);
      const dFace = toFace.length();
      const fwd = FramePool.v3[13];
      camera.getWorldDirection(fwd);
      const dotFace = dFace > 0.01 ? fwd.dot(toFace.divideScalar(dFace)) : 1.0;

      // Hold confrontation timer briefly on BEHIND_WHISPER until player turns to see it
      if (this.turnGrace > 0) {
        this.turnGrace -= dt;
        if (dotFace >= 0.40) {
          this.turnGrace = 0;
          this.audio.playHorrorSting(0.85);
          hooks.onTrauma(0.55, [this.pos.x, this.pos.y + 1.8, this.pos.z]);
        }
      }

      const hasLOS = dFace <= 12.5 && hasUnobstructedLOS(camPos, facePos, this.world.losBlockers);
      const beamOnFace = player.hasFlashlight && player.flashlightOn && player.battery > 0 && dotFace >= 0.86 && hasLOS;
      this.isBurning = beamOnFace;

      if (beamOnFace) {
        this.state = 'BANISHING';
        this.banishProgress = Math.min(1.0, this.banishProgress + dt * 1.92); // Crisp 0.52s clutch banish!
        this.scareLightColor = 0x9ceeff;
        this.scareLightIntensity = 3.2 + this.banishProgress * 4.2;
        if (this.rig.faceMat) this.rig.faceMat.emissiveIntensity = 0.85 + this.banishProgress * 1.4;
        this._crackleAccum -= dt;
        if (this._crackleAccum <= 0) {
          this._crackleAccum = 0.11;
          this.audio.playBanishCrackle(this.banishProgress);
        }
        hooks.onTrauma(0.24 * dt * 8, null);
        if (this.banishProgress >= 1.0) {
          this.triggerBanishBurst();
          this.audio.playHorrorSting(0.55);
          this.audio.playFlashlightClick(true);
          this.state = 'COOLDOWN';
          const cdBase = this.difficulty === 'NIGHTMARE' ? 19.0 : 28.0;
          this.cooldownTimer = stage >= 3 ? cdBase * 0.72 : cdBase;
          this.rig.root.visible = false;
          this.active = false;
          this.scareLightIntensity = 0;
          hooks.onBanishSuccess();
          return out;
        }
      } else {
        this.state = 'SCARE_CONFRONT';
        this.banishProgress = Math.max(0, this.banishProgress - dt * 0.35);
        if (this.turnGrace <= 0) {
          this.stateTimer += dt;
          // Entity lunges toward player using 2D XZ distance + collision guard (never clips through walls/furniture!)
          const hDist = Math.hypot(player.pos.x - this.pos.x, player.pos.z - this.pos.z);
          if (hDist > 1.35) {
            const stepL = Math.min(hDist - 1.30, dt * 1.25);
            this.pos.x += Math.sin(this.yaw) * stepL;
            this.pos.z += Math.cos(this.yaw) * stepL;
            resolveCircleCollisions(this.pos, this.pos.y, this.pos.y + 1.95, this.floorZone, 0.34, this.world.colliders, this.world.doorsList);
            const sez = stepElevationZone(this.pos.x, this.pos.z, this.pos.y, this.floorZone);
            this.floorZone = sez.zone;
            this.pos.y = sez.y;
            this.rig.root.position.set(this.pos.x, this.pos.y, this.pos.z);
            this.jumpscareLightPos.set(this.pos.x + Math.sin(this.yaw) * 0.45, this.pos.y + 1.88, this.pos.z + Math.cos(this.yaw) * 0.45);
          }
        }
        this.scareLightColor = 0xff2218;
        this.scareLightIntensity = 2.4 + 0.9 * Math.sin(nowSec * 28);
        if (this.rig.faceMat) this.rig.faceMat.emissiveIntensity = 0.55 + 0.35 * Math.sin(nowSec * 32);
      }

      this.rig.animate(dt, 0, this.state, nowSec, blackoutActive, this.banishProgress);

      // Failed counter window -> dramatic scare strike (-30 Sanity; fatal if Sanity hits 0!)
      if (this.stateTimer >= this.confrontLimit) {
        this.state = 'SCARE_STRIKE';
        this.jumpscareTimer = 0;
        this.scareLightColor = 0xff1610;
        this.scareLightIntensity = 6.2;
        this.audio.playHorrorSting(1.0);
        hooks.onScareStrike();
      }

      out.threat = 0.85;
      out.los = hasLOS;
      out.showCounter = true;
      out.isBurning = beamOnFace;
      out.banishProgress = this.banishProgress;
      out.timeLeft = Math.max(0, this.confrontLimit - this.stateTimer);
      return out;
    }

    // 3. SCARE_STRIKE (short terrifying shock lunge, fatal when Sanity collapses to 0%)
    if (this.state === 'SCARE_STRIKE') {
      this.jumpscareTimer += dt;
      this.rig.animate(dt, 0, 'SCARE_STRIKE', nowSec, blackoutActive, 0);
      this.scareLightColor = 0xff1810;
      this.scareLightIntensity = 5.8 * Math.max(0, 1 - this.jumpscareTimer / 0.95);
      if (this.jumpscareTimer >= 0.88) {
        const isFatal = player.sanity <= 0;
        if (!isFatal) {
          this.triggerBanishBurst();
          this.rig.root.visible = false;
          this.active = false;
          this.scareLightIntensity = 0;
        }
        this.state = 'COOLDOWN';
        this.cooldownTimer = 26.0;
        hooks.onScareStrikeFinished();
      }
      out.threat = 1.0;
      out.los = true;
      return out;
    }

    return out;
  }
}

/* --- 4-STAGE HORROR DIRECTOR + STAIR TV ANOMALY + 10 CONTEXTUAL/RANDOM EVENTS --- */
const STAGE_HEAT_BOUNDS = [[0, 26], [16, 56], [34, 80], [52, 95]];
const APPARITION_SPOTS = [
  [0.00, 0.00, 1.40], [-5.80, 0.00, 0.50], [5.80, 0.00, -5.00],
  [11.30, 0.00, -4.50], [14.50, 0.00, 4.60], [-5.50, -3.20, -0.50],
  [-0.80, -3.20, -3.80], [0.00, 3.50, -6.10], [-4.80, 3.50, 4.80], [5.20, 3.50, 4.60],
  [0.00, 7.00, -2.50], [-3.40, 7.00, 0.60], [3.10, 7.00, -1.20]
];

class HorrorDirector {
  constructor(world, audio, apparitions, winSilhouette, stalker) {
    this.world = world;
    this.audio = audio;
    this.apparitions = apparitions;
    this.winSilhouette = winSilhouette;
    this.stalker = stalker;
    this.runEpoch = 0;
    this.reset();
  }

  reset() {
    this.runEpoch++;
    this.stage = 0;
    this.heat = 4.0;
    this.totalTime = 0;
    this.eventCooldown = 8.0;
    this.blackoutCooldown = 78.0; // Fairer initial blackout grace!
    this.blackoutElapsed = 0;
    this.lightningCooldown = 14.0;
    this.lightningFlash = 0;
    this.crtOn = false;
    this.crtAnomalyIdx = -1;
    this.creakCooldown = 0;
    // Contextual & multi-phase event state machines (zero allocations!)
    this.prevFloorZone = 'FLOOR_1';
    this.stairTvSeq = { active: false, phase: 0, timer: 0, cooldown: 0 };
    this.corridorFlicker = { active: false, timer: 0, idx: 0 };
    this.phantomSteps = { active: false, count: 0, timer: 0, x: 0, z: 0 };
    this.clockReverseTimer = 0;
    this.faucetBurst = { active: false, timer: 0, dripTimer: 0, pos: [8.55, 4.42, -3.60] };
    this.basementEnterCd = 0;
    this.f2RadioCd = 0;
    this.atticEnterCd = 0;
    for (let i = 0; i < this.world.fixtureMeshes.length; i++) this.world.fixtureMeshes[i].dipMul = 1.0;
  }

  triggerStairCrtSequence(hooks) {
    this.stairTvSeq.active = true;
    this.stairTvSeq.phase = 0;
    this.stairTvSeq.timer = 2.20;
    this.stairTvSeq.cooldown = 42.0;
    this.crtOn = true;
    this.crtAnomalyIdx = 1; // "LOOK AT THE STAIRS"
    hooks.onCrtBoot('A TV da sala ligou sozinha lá embaixo enquanto você passava pela escada...');
  }

  update(dt, nowSec, state, hooks) {
    this.totalTime += dt;
    if (this.lightningFlash > 0) this.lightningFlash = Math.max(0, this.lightningFlash - dt * 1.45);
    if (this.eventCooldown > 0) this.eventCooldown -= dt;
    if (this.creakCooldown > 0) this.creakCooldown -= dt;
    if (this.stairTvSeq.cooldown > 0) this.stairTvSeq.cooldown -= dt;
    if (this.basementEnterCd > 0) this.basementEnterCd -= dt;
    if (this.f2RadioCd > 0) this.f2RadioCd -= dt;
    if (this.atticEnterCd > 0) this.atticEnterCd -= dt;

    // 1. CONTEXTUAL EVENT: Climbing or Descending the Stairs triggers CRT TV ON -> OFF -> ON -> OFF!
    const zoneChanged = state.floorZone !== this.prevFloorZone;
    if (zoneChanged && state.mode === 'PLAYING') {
      if (state.floorZone === 'STAIRWELL' && state.powerOnline && !this.stairTvSeq.active && this.stairTvSeq.cooldown <= 0) {
        this.triggerStairCrtSequence(hooks);
      }
      if (state.floorZone === 'BASEMENT' && this.basementEnterCd <= 0) {
        this.basementEnterCd = 38.0;
        if (this.world.basementPendulum) {
          this.world.basementPendulum.omegaX += 2.6;
          this.world.basementPendulum.omegaZ -= 1.8;
        }
        this.audio.playPipeClank([-3.2, -0.45, 0.2]);
        hooks.onTrauma(0.30, [-3.2, -1.1, 0.2]);
        hooks.onToast('Os canos do porão estalam e a lâmpada começa a balançar...', 2.8);
      }
      if (state.floorZone === 'ATTIC' && this.atticEnterCd <= 0) {
        this.atticEnterCd = 45.0;
        this.audio.playFloorCreak([0.0, 8.6, -2.0]);
        this.audio.playGlassTap([0.0, 8.65, -6.2]);
        hooks.onTrauma(0.26, [0.0, 8.6, -2.0]);
        hooks.onToast('O madeiramento do sótão estala e algo bate no vidro redondo...', 3.2);
      }
      if (state.floorZone === 'FLOOR_2' && state.powerOnline && this.f2RadioCd <= 0 && this.stage >= 1 && Math.random() < 0.55) {
        this.f2RadioCd = 55.0;
        hooks.onAutoTuneRadio();
      }
      this.prevFloorZone = state.floorZone;
    }

    // Advance Stair CRT TV On/Off multi-phase sequence cleanly (paused during NOTE/WIRE_REPAIR)
    if (this.stairTvSeq.active && state.mode === 'PLAYING') {
      if (!state.powerOnline) {
        this.stairTvSeq.active = false;
      } else {
        this.stairTvSeq.timer -= dt;
        if (this.stairTvSeq.timer <= 0) {
          this.stairTvSeq.phase++;
          if (this.stairTvSeq.phase === 1) {
            this.crtOn = false;
            hooks.onCrtOff();
            this.stairTvSeq.timer = 1.15;
          } else if (this.stairTvSeq.phase === 2) {
            this.crtOn = true;
            this.crtAnomalyIdx = 2; // "KILL THE LIGHT" / flash
            hooks.onCrtBoot('A TV piscou ligada de novo com estática!');
            this.stairTvSeq.timer = 1.35;
          } else {
            this.crtOn = false;
            hooks.onCrtOff();
            this.stairTvSeq.active = false;
          }
        }
      }
    }

    // Advance Sequential Corridor Light Flicker Wave
    if (this.corridorFlicker.active && state.mode === 'PLAYING') {
      this.corridorFlicker.timer -= dt;
      if (this.corridorFlicker.timer <= 0) {
        const list = this.world.fixtureMeshes;
        for (let i = 0; i < list.length; i++) list[i].dipMul = 1.0;
        if (this.corridorFlicker.idx < list.length) {
          list[this.corridorFlicker.idx].dipMul = 0.08;
          this.corridorFlicker.idx += 2;
          this.corridorFlicker.timer = 0.16;
        } else {
          this.corridorFlicker.active = false;
        }
      }
    }

    // Advance Phantom Upstairs Footsteps directly above Floor 1 player
    if (this.phantomSteps.active && state.mode === 'PLAYING') {
      this.phantomSteps.timer -= dt;
      if (this.phantomSteps.timer <= 0) {
        this.phantomSteps.timer = 0.42;
        this.phantomSteps.count--;
        this.phantomSteps.z = Math.max(-4.5, this.phantomSteps.z - 0.72);
        this.audio.playFootstep([this.phantomSteps.x, 3.50, this.phantomSteps.z], 'walk', 'wood', true, true);
        if (this.phantomSteps.count <= 0) this.phantomSteps.active = false;
      }
    }

    // Advance Reverse Clock Spin
    if (this.clockReverseTimer > 0 && state.mode === 'PLAYING') {
      this.clockReverseTimer = Math.max(0, this.clockReverseTimer - dt);
    }

    // Advance Faucet Anomaly Burst
    if (this.faucetBurst.active && state.mode === 'PLAYING') {
      this.faucetBurst.timer -= dt;
      this.faucetBurst.dripTimer -= dt;
      if (this.faucetBurst.dripTimer <= 0) {
        this.faucetBurst.dripTimer = 0.28;
        this.audio.playWaterDrip(this.faucetBurst.pos, this.faucetBurst.pos[1] < 0);
      }
      if (this.faucetBurst.timer <= 0) this.faucetBurst.active = false;
    }

    // Storm lightning + delayed thunder
    this.lightningCooldown -= dt;
    if (this.lightningCooldown <= 0) {
      this.lightningCooldown = 16 + Math.random() * (this.stage >= 2 ? 12 : 20);
      this.lightningFlash = 1.0;
      const win = this.world.windowsList[(Math.random() * this.world.windowsList.length) | 0];
      const ep = this.runEpoch;
      const tid = window.setTimeout(() => {
        ResourceRegistry.timers.delete(tid);
        if (ep !== this.runEpoch) return;
        const m = hooks.getMode();
        if (m === 'PLAYING' || m === 'WIRE_REPAIR') {
          this.audio.playThunder(win.outside);
          hooks.onTrauma(0.28, win.outside);
        }
      }, 360 + ((Math.random() * 400) | 0));
      ResourceRegistry.addTimer(tid);
    }

    // Monotonic Stage 0 -> 1 -> 2 -> 3 Progression (driven by real objectives: 2 Generators + Hammer + Key)
    const prog = state.keysCount;
    if (this.stage === 0 && ((state.hasFlashlight && this.totalTime >= 16) || prog >= 1 || this.totalTime >= 36)) {
      this.stage = 1;
      hooks.onToast('Uma corrente gelada desce pela escada...');
    } else if (this.stage === 1 && ((prog >= 1 && this.totalTime >= 50) || prog >= 2 || this.totalTime >= 110)) {
      this.stage = 2;
      hooks.onToast('Algo pesado se arrastou pelos corredores...');
    } else if (this.stage === 2 && (prog >= 3 || (prog >= 2 && this.totalTime >= 165))) {
      this.stage = 3;
      hooks.onToast('TENSÃO MÁXIMA — A CASA ESTÁ FICANDO AGRESSIVA! FUJA LOGO!');
    }

    const bounds = STAGE_HEAT_BOUNDS[this.stage];
    const wave = bounds[0] + (bounds[1] - bounds[0]) * (0.5 + 0.45 * Math.sin(this.totalTime * 0.13));
    this.heat = clamp(this.heat + 0.40 * Math.sign(wave - this.heat) * dt, bounds[0], bounds[1]);

    if (state.playerPos.y > 3.2 && state.isMoving && !state.isCrouched && this.creakCooldown <= 0 && Math.random() < dt * 0.50) {
      this.creakCooldown = 6.5;
      this.audio.playFloorCreak([state.playerPos.x, state.playerPos.y, state.playerPos.z]);
    }

    // Power surge cadence: NEVER bypass the 2-generator objective; only trip a generator if player already restored power and lingers!
    if (!state.powerOnline) {
      this.blackoutElapsed = 0;
    } else {
      this.blackoutElapsed = 0;
      if (this.blackoutCooldown > 0) this.blackoutCooldown -= dt;
      const canBlackout = this.stage >= 2 && this.blackoutCooldown <= 0 && state.mode === 'PLAYING' && !state.isHiding && !this.stalker.active;
      if (canBlackout && this.heat >= 62) {
        hooks.onTripBreaker();
        this.blackoutCooldown = 95;
        this.eventCooldown = Math.max(this.eventCooldown, 12.0);
      }
    }

    // Falling paintings physics
    for (let i = 0; i < this.world.paintingsList.length; i++) {
      const p = this.world.paintingsList[i];
      if (p.state === 'FALLING') {
        p.velY -= 9.8 * dt;
        p.group.position.y += p.velY * dt;
        p.rotX += dt * 1.9;
        p.group.rotation.x = Math.min(Math.PI * 0.48, p.rotX);
        if (p.group.position.y <= p.floorY + 0.04) {
          p.group.position.y = p.floorY + 0.04;
          p.state = 'FALLEN';
          this.audio.playPaintingDrop([p.group.position.x, p.floorY, p.group.position.z]);
          hooks.onTrauma(0.36, [p.group.position.x, p.floorY, p.group.position.z]);
        }
      }
    }

    // Rich Random Paranormal Event Scheduler (never collides with active Scare Confrontation or overlays!)
    if (this.eventCooldown <= 0 && state.mode === 'PLAYING' && !this.stalker.active && this.stage >= 1) {
      this.fireParanormalBeat(state, hooks);
    }
  }

  fireParanormalBeat(state, hooks) {
    this.eventCooldown = this.stage === 1 ? (13 + Math.random() * 7) : (this.stage === 2 ? (10 + Math.random() * 6) : (8 + Math.random() * 5));
    const r = Math.random();
    const nowSec = performance.now() * 0.001;

    // 1. Open window exterior silhouette scare + slam (same floor only, no overwrite while active)
    const pFl = state.playerPos.y < -1.5 ? -1 : (state.playerPos.y >= 6.4 ? 2 : (state.playerPos.y >= 2.8 ? 1 : 0));
    const openWins = this.world.windowsList.filter((w) => w.isOpen && w.floor === pFl);
    if (openWins.length > 0 && this.winSilhouette.timer <= 0 && r < 0.16) {
      const w = openWins[(Math.random() * openWins.length) | 0];
      this.lightningFlash = 1.0;
      this.winSilhouette.triggerAt(w);
      this.audio.playHorrorSting(0.45);
      hooks.onTrauma(0.42, [w.x, w.y, w.z]);
      return;
    }

    // 2. Phantom Upstairs Footsteps directly over Floor 1 player
    if (state.playerPos.y >= -0.2 && state.playerPos.y < 1.5 && state.playerPos.x < 8.5 && !this.phantomSteps.active && r < 0.28) {
      this.phantomSteps.active = true;
      this.phantomSteps.count = 6;
      this.phantomSteps.timer = 0.05;
      this.phantomSteps.x = clamp(state.playerPos.x, -6.5, 6.5);
      this.phantomSteps.z = clamp(state.playerPos.z + 2.0, -4.0, 5.5);
      hooks.onToast('Passos pesados correm pelo teto do 2º andar...', 2.5);
      return;
    }

    // 3. Sequential Corridor Light Flicker Wave
    if (state.powerOnline && !this.corridorFlicker.active && r < 0.38) {
      this.corridorFlicker.active = true;
      this.corridorFlicker.idx = 0;
      this.corridorFlicker.timer = 0.02;
      this.audio.playWireSnap(false);
      return;
    }

    // 4. Autonomous CRT TV On/Off Toggle
    if (state.powerOnline && !this.stairTvSeq.active && r < 0.48) {
      this.triggerStairCrtSequence(hooks);
      return;
    }

    // 5. Garage Car Knock / Locked Gate Shudder OR Laundry Washer Spin
    if (r < 0.58) {
      if (state.playerPos.x > 7.5 && state.playerPos.z > -2.0) {
        const gg = this.world.garageGateObj;
        gg.heaving = true; gg.timer = 0; gg.vel = 0.55;
        this.audio.playGarageGateRattle(WORLD_MANIFEST.devices.garageGate.pos);
        hooks.onTrauma(0.28, WORLD_MANIFEST.devices.garageGate.pos);
        hooks.onToast('Algo bateu forte no portão metálico da Garagem!', 2.5);
        return;
      } else if (state.powerOnline && !this.world.washerObj.running) {
        this.world.washerObj.running = true;
        hooks.onToast('A máquina de lavar ligou sozinha na Lavanderia!', 2.6);
        return;
      }
    }

    // 6. Reverse Wall Clock Spin OR Faucet Burst Anomaly
    if (r < 0.68) {
      if (Math.random() < 0.5) {
        this.clockReverseTimer = 4.2;
        this.audio.playClockTick(WORLD_MANIFEST.devices.clock.pos);
        hooks.onToast('O relógio da sala disparou girando ao contrário...', 2.4);
      } else {
        this.faucetBurst.active = true;
        this.faucetBurst.timer = 4.5;
        this.faucetBurst.dripTimer = 0.05;
        this.faucetBurst.pos = state.playerPos.y > 2.5 ? WORLD_MANIFEST.devices.drip.pos : WORLD_MANIFEST.devices.basementDrip.pos;
        hooks.onToast('Uma torneira abriu sozinha em outro cômodo...', 2.4);
      }
      return;
    }

    // 7. Upper Hall painting tilt or drop
    const hung = this.world.paintingsList.filter((p) => p.state === 'HUNG' || p.state === 'TILTED');
    if (hung.length > 0 && r < 0.78) {
      const p = hung[(Math.random() * hung.length) | 0];
      if (p.state === 'HUNG' && this.stage === 1) {
        p.state = 'TILTED'; p.group.rotation.z = (Math.random() < 0.5 ? 1 : -1) * 0.24;
        this.audio.playFloorCreak([p.group.position.x, p.group.position.y, p.group.position.z]);
      } else {
        p.state = 'FALLING'; p.velY = 0; p.rotX = 0; p.group.rotation.z = 0;
        p.group.position.x += p.normal[0] * 0.14;
        p.group.position.z += p.normal[2] * 0.14;
      }
      return;
    }

    // 7b. Paranormal Wall Knock, Plaster Scratch behind drywall, or Window Glass Tapping (SFX Agent 3)
    if (r >= 0.78 && r < 0.85) {
      const sub = Math.random();
      if (sub < 0.36) {
        this.audio.playWallKnock([state.playerPos.x + (Math.random() < 0.5 ? -2.2 : 2.2), state.eyeY, state.playerPos.z - 1.5]);
      } else if (sub < 0.70) {
        this.audio.playPlasterScratch([state.playerPos.x + (Math.random() < 0.5 ? -1.8 : 1.8), state.eyeY - 0.2, state.playerPos.z + 1.2]);
      } else {
        const w = this.world.windowsList[(Math.random() * this.world.windowsList.length) | 0];
        this.audio.playGlassTap([w.x, w.y, w.z]);
      }
      return;
    }

    // 8. Shadow Apparition spawn
    if (this.stage >= 1 && !this.apparitions.active && r < 0.88) {
      let chosen = APPARITION_SPOTS[0], bestScore = -1e9;
      for (let i = 0; i < APPARITION_SPOTS.length; i++) {
        const sp = APPARITION_SPOTS[i];
        const d = Math.hypot(sp[0] - state.playerPos.x, sp[2] - state.playerPos.z);
        const sameFl = Math.abs(sp[1] - state.playerPos.y) < 1.5;
        const sc = (sameFl ? 12 : 0) - Math.abs(d - 6.0) + Math.random() * 3;
        if (d > 3.2 && sc > bestScore) { bestScore = sc; chosen = sp; }
      }
      this.apparitions.spawn(chosen[0], chosen[1], chosen[2], state.playerPos);
      this.audio.playWhisper(chosen);
      return;
    }

    // 9. Autonomous Door Creak / Slam behind player
    const doors = this.world.doorsList.filter((d) => d.latchable && !d.bolted && d.latchedUntil <= nowSec);
    if (doors.length > 0 && r < 0.95) {
      const d = doors[(Math.random() * doors.length) | 0];
      if (this.stage >= 2 && d.isOpen) {
        d.isOpen = false; d.targetAngle = 0;
        this.audio.playDoor(d.center, 'slam');
        hooks.onTrauma(0.32, d.center);
      } else {
        d.isOpen = !d.isOpen;
        d.targetAngle = d.isOpen ? d.openAngle * 0.62 : 0;
        this.audio.playDoor(d.center, 'creak');
      }
      return;
    }

    const ang = state.playerYaw + Math.PI + (Math.random() - 0.5) * 0.8;
    this.audio.playWhisper([state.playerPos.x - Math.sin(ang) * 2.4, state.eyeY, state.playerPos.z - Math.cos(ang) * 2.4]);
  }
}


export { StalkerRig, ShadowApparitionSystem, WindowSilhouetteProp, StalkerAI, HorrorDirector, STAGE_HEAT_BOUNDS, APPARITION_SPOTS };
