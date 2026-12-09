/**
 * 3D Tabletop Engine (Three.js + Cannon.js)
 * Renders the living 3D Snakes & Ladders diorama, 8 sculpted tokens,
 * animated 3D snakes & wooden ladders, and Monopoly-Plus style physics dice.
 */
(function (global) {
  const { BOARD_SIZE, TILE_SIZE, BOARD_SURFACE_Y, TOKEN_TYPES, tileToGrid, tileToWorld } = global.BoardData;

  const DIE_SIZE = 1.05;
  const DIE_HALF = DIE_SIZE / 2;
  // Matches Three.js BoxGeometry material index order: +X, -X, +Y, -Y, +Z, -Z
  const DIE_FACE_NORMALS = [
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, -1, 0),
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(0, 0, -1)
  ];
  const DIE_FACE_VALUES = [3, 4, 1, 6, 2, 5]; // Opposite faces sum to 7

  class Scene3D {
    constructor(containerEl) {
      this.container = containerEl;
      this.clock = new THREE.Clock();

      this.autoCamEnabled = true;
      this.speedMultiplier = 1;
      this.camMode = 'overview'; // overview | dice | follow | victory
      this.camTargetPos = new THREE.Vector3(0, 17, 21);
      this.camTargetLook = new THREE.Vector3(0, 0, 0.5);
      this.followTarget = null;
      this.camBlendActive = false;

      this.boardGroup = new THREE.Group();
      this.propsGroup = new THREE.Group();
      this.tokensGroup = new THREE.Group();
      this.diceGroup = new THREE.Group();
      this.fxGroup = new THREE.Group();

      this.snakeMeshes = [];
      this.tokenEntries = []; // { playerIndex, mesh, halo, currentTile }
      this.diceEntries = []; // { mesh, body, value }
      this.confetti = [];

      this.isChargingDice = false;
      this.chargePower = 0;
      this.diceRolling = false;
      this.remoteDiceSync = false;
      this.remoteDicePrevVy = [];
      this.diceSettleTimer = 0;
      this.diceRollElapsed = 0;
      this.onDiceSettled = null;
      this.onDicePoseFrame = null;
      this._lastPoseEmit = 0;

      this._initThree();
      this._initLights();
      this._initTableAndFrame();
      this._initPhysics();
      this._buildTiles(null);

      this.scene.add(this.boardGroup);
      this.scene.add(this.propsGroup);
      this.scene.add(this.tokensGroup);
      this.scene.add(this.diceGroup);
      this.scene.add(this.fxGroup);

      this._bindResize();
      this._animate();
    }

    _initThree() {
      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color('#0c111e');
      this.scene.fog = new THREE.FogExp2('#0c111e', 0.014);

      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 150);
      this.camera.position.set(0, 18.5, 21.5);

      this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
      this.renderer.setSize(w, h);
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.outputEncoding = THREE.sRGBEncoding;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.1;
      this.container.appendChild(this.renderer.domElement);

      this.controls = new THREE.OrbitControls(this.camera, this.renderer.domElement);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.08;
      this.controls.maxPolarAngle = Math.PI * 0.46;
      this.controls.minPolarAngle = 0.22;
      this.controls.minDistance = 10;
      this.controls.maxDistance = 42;
      this.controls.target.set(0, 0, 0.5);

      // Pause auto-camera glide if user grabs the camera manually
      this.controls.addEventListener('start', () => {
        this.camBlendActive = false;
      });
    }

    _initLights() {
      const hemi = new THREE.HemisphereLight('#dce7ff', '#2a1d12', 0.65);
      this.scene.add(hemi);

      const keyLight = new THREE.DirectionalLight('#fff4df', 1.25);
      keyLight.position.set(12, 26, 14);
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(2048, 2048);
      keyLight.shadow.camera.near = 4;
      keyLight.shadow.camera.far = 65;
      const d = 15;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.bias = -0.0005;
      this.scene.add(keyLight);

      const rimLight = new THREE.PointLight('#60a5fa', 0.6, 45);
      rimLight.position.set(-16, 11, -14);
      this.scene.add(rimLight);

      const warmAccent = new THREE.PointLight('#fbbf24', 0.55, 38);
      warmAccent.position.set(14, 9, 14);
      this.scene.add(warmAccent);
    }

    _initTableAndFrame() {
      // Expansive dark walnut studio table
      const tableCanvas = document.createElement('canvas');
      tableCanvas.width = 512;
      tableCanvas.height = 512;
      const tctx = tableCanvas.getContext('2d');
      const grad = tctx.createRadialGradient(256, 256, 30, 256, 256, 256);
      grad.addColorStop(0, '#271a12');
      grad.addColorStop(1, '#100c09');
      tctx.fillStyle = grad;
      tctx.fillRect(0, 0, 512, 512);
      const tableTex = new THREE.CanvasTexture(tableCanvas);
      tableTex.encoding = THREE.sRGBEncoding;

      const tableGeo = new THREE.CylinderGeometry(42, 42, 0.8, 48);
      const tableMat = new THREE.MeshStandardMaterial({
        map: tableTex,
        roughness: 0.78,
        metalness: 0.08
      });
      const tableMesh = new THREE.Mesh(tableGeo, tableMat);
      tableMesh.position.y = -0.5;
      tableMesh.receiveShadow = true;
      this.scene.add(tableMesh);

      // Mahogany outer board base slab
      const baseGeo = new THREE.BoxGeometry(BOARD_SIZE + 2.6, 0.5, BOARD_SIZE + 2.6);
      const woodMat = new THREE.MeshStandardMaterial({
        color: '#3f2214',
        roughness: 0.45,
        metalness: 0.12
      });
      const baseMesh = new THREE.Mesh(baseGeo, woodMat);
      baseMesh.position.y = 0.05;
      baseMesh.receiveShadow = true;
      baseMesh.castShadow = true;
      this.boardGroup.add(baseMesh);

      // Royal velvet-lined Starting Paddock next to Tile 1 for up to 8 tokens
      const dockMesh = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.5, 5.2), woodMat);
      dockMesh.position.set(-12.05, 0.05, 7.6);
      dockMesh.receiveShadow = true;
      dockMesh.castShadow = true;
      this.boardGroup.add(dockMesh);

      const dockFelt = new THREE.Mesh(
        new THREE.BoxGeometry(2.05, 0.08, 4.75),
        new THREE.MeshStandardMaterial({ color: '#14532d', roughness: 0.85, metalness: 0.05 })
      );
      dockFelt.position.set(-12.05, BOARD_SURFACE_Y - 0.04, 7.6);
      dockFelt.receiveShadow = true;
      this.boardGroup.add(dockFelt);

      // Raised wooden bumper rails around the 20x20 playfield (keeps physics dice inside!)
      const railMat = new THREE.MeshStandardMaterial({
        color: '#522c19',
        roughness: 0.38,
        metalness: 0.14
      });
      const railHeight = 1.45;
      const railThick = 0.9;
      const span = BOARD_SIZE + railThick * 2;
      const railConfigs = [
        { w: span, d: railThick, x: 0, z: -(BOARD_SIZE / 2 + railThick / 2) },
        { w: span, d: railThick, x: 0, z: BOARD_SIZE / 2 + railThick / 2 },
        { w: railThick, d: BOARD_SIZE, x: -(BOARD_SIZE / 2 + railThick / 2), z: 0 },
        { w: railThick, d: BOARD_SIZE, x: BOARD_SIZE / 2 + railThick / 2, z: 0 }
      ];
      railConfigs.forEach((rc) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(rc.w, railHeight, rc.d), railMat);
        mesh.position.set(rc.x, railHeight / 2 + 0.1, rc.z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.boardGroup.add(mesh);
      });

      // Gold/brass corner brackets
      const brassMat = new THREE.MeshStandardMaterial({
        color: '#f5c85c',
        roughness: 0.25,
        metalness: 0.85
      });
      const cornerOffset = BOARD_SIZE / 2 + railThick * 0.52;
      [
        [-cornerOffset, -cornerOffset],
        [cornerOffset, -cornerOffset],
        [-cornerOffset, cornerOffset],
        [cornerOffset, cornerOffset]
      ].forEach(([cx, cz]) => {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(1.18, railHeight + 0.12, 1.18), brassMat);
        cap.position.set(cx, railHeight / 2 + 0.14, cz);
        cap.castShadow = true;
        this.boardGroup.add(cap);
      });

      // Active tile & target tile glowing highlight rings
      const ringGeo = new THREE.RingGeometry(0.65, 0.86, 32);
      const ringMat = new THREE.MeshBasicMaterial({
        color: '#fde047',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85
      });
      this.activeTileRing = new THREE.Mesh(ringGeo, ringMat);
      this.activeTileRing.rotation.x = -Math.PI / 2;
      this.activeTileRing.position.y = BOARD_SURFACE_Y + 0.025;
      this.activeTileRing.visible = false;
      this.boardGroup.add(this.activeTileRing);

      // Subtle glowing launch pad near front edge for dice charging visual
      const padGeo = new THREE.RingGeometry(1.15, 1.35, 36);
      const padMat = new THREE.MeshBasicMaterial({
        color: '#f5c85c',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.0
      });
      this.launchRing = new THREE.Mesh(padGeo, padMat);
      this.launchRing.rotation.x = -Math.PI / 2;
      this.launchRing.position.set(0, BOARD_SURFACE_Y + 0.03, 6.2);
      this.boardGroup.add(this.launchRing);
    }

    _initPhysics() {
      this.world = new CANNON.World();
      this.world.gravity.set(0, -38, 0);
      this.world.broadphase = new CANNON.NaiveBroadphase();
      this.world.solver.iterations = 16;

      this.dicePhysMat = new CANNON.Material('diceMat');
      this.boardPhysMat = new CANNON.Material('boardMat');
      const contactMat = new CANNON.ContactMaterial(this.dicePhysMat, this.boardPhysMat, {
        friction: 0.45,
        restitution: 0.48
      });
      const diceDiceMat = new CANNON.ContactMaterial(this.dicePhysMat, this.dicePhysMat, {
        friction: 0.32,
        restitution: 0.56
      });
      this.world.addContactMaterial(contactMat);
      this.world.addContactMaterial(diceDiceMat);

      // Flat board floor plane at BOARD_SURFACE_Y
      const groundBody = new CANNON.Body({
        mass: 0,
        material: this.boardPhysMat,
        shape: new CANNON.Plane()
      });
      groundBody.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
      groundBody.position.set(0, BOARD_SURFACE_Y, 0);
      this.world.addBody(groundBody);

      // 4 invisible bumper walls aligned with inner board edges (-10..+10)
      const half = BOARD_SIZE / 2 - 0.12;
      const wallDefs = [
        { pos: [0, 3, -half], axis: [0, 1, 0], angle: 0 },
        { pos: [0, 3, half], axis: [0, 1, 0], angle: Math.PI },
        { pos: [-half, 3, 0], axis: [0, 1, 0], angle: Math.PI / 2 },
        { pos: [half, 3, 0], axis: [0, 1, 0], angle: -Math.PI / 2 }
      ];
      wallDefs.forEach((w) => {
        const wall = new CANNON.Body({
          mass: 0,
          material: this.boardPhysMat,
          shape: new CANNON.Plane()
        });
        wall.position.set(w.pos[0], w.pos[1], w.pos[2]);
        wall.quaternion.setFromAxisAngle(new CANNON.Vec3(w.axis[0], w.axis[1], w.axis[2]), w.angle);
        this.world.addBody(wall);
      });

      // Invisible ceiling lid well above drop height so wild bounces stay inside
      const ceiling = new CANNON.Body({
        mass: 0,
        material: this.boardPhysMat,
        shape: new CANNON.Plane()
      });
      ceiling.position.set(0, 12.0, 0);
      ceiling.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), Math.PI / 2);
      this.world.addBody(ceiling);
    }

    /** Create crisp canvas texture for a single tile */
    _createTileTexture(tileNum, specialRole) {
      const size = 256;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');

      const { row, col } = tileToGrid(tileNum);
      const isAlt = (row + col) % 2 === 0;

      // Rich royal palette
      let bg = isAlt ? '#f4ebd7' : '#24344d';
      let numColor = isAlt ? '#1e293b' : '#f8fafc';
      let borderColor = isAlt ? 'rgba(180, 140, 70, 0.35)' : 'rgba(255, 255, 255, 0.14)';

      if (tileNum === 1) {
        bg = '#14532d';
        numColor = '#fde047';
        borderColor = '#4ade80';
      } else if (tileNum === 100) {
        bg = '#854d0e';
        numColor = '#fef08a';
        borderColor = '#facc15';
      } else if (specialRole === 'ladder-start') {
        bg = isAlt ? '#d1fae5' : '#134e4a';
      } else if (specialRole === 'snake-head') {
        bg = isAlt ? '#ffe4e6' : '#4c1d2e';
      }

      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, size, size);

      // Subtle inner bevel frame
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 8;
      ctx.strokeRect(8, 8, size - 16, size - 16);

      // Tile number in top-left corner
      ctx.fillStyle = numColor;
      ctx.font = '900 54px "Segoe UI", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(String(tileNum), 24, 20);

      // Special badge in bottom-right
      if (tileNum === 1) {
        ctx.font = '800 32px "Segoe UI", sans-serif';
        ctx.textAlign = 'right';
        ctx.fillStyle = '#86efac';
        ctx.fillText('START', size - 22, size - 54);
      } else if (tileNum === 100) {
        ctx.font = '800 34px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fde047';
        ctx.fillText('👑 WIN', size / 2, size - 62);
      } else if (specialRole === 'ladder-start') {
        ctx.font = '800 28px "Segoe UI", sans-serif';
        ctx.textAlign = 'right';
        ctx.fillStyle = isAlt ? '#047857' : '#6ee7b7';
        ctx.fillText('▲ UP', size - 22, size - 48);
      } else if (specialRole === 'snake-head') {
        ctx.font = '800 28px "Segoe UI", sans-serif';
        ctx.textAlign = 'right';
        ctx.fillStyle = isAlt ? '#be123c' : '#fda4af';
        ctx.fillText('▼ SLIDE', size - 22, size - 48);
      }

      const tex = new THREE.CanvasTexture(canvas);
      tex.encoding = THREE.sRGBEncoding;
      tex.anisotropy = 4;
      return tex;
    }

    _buildTiles(preset) {
      // Remove previous tiles if rebuilding
      if (this.tilesGroup) {
        this.boardGroup.remove(this.tilesGroup);
      }
      this.tilesGroup = new THREE.Group();

      const roleMap = {};
      if (preset) {
        preset.ladders.forEach((l) => { roleMap[l.from] = 'ladder-start'; });
        preset.snakes.forEach((s) => { roleMap[s.from] = 'snake-head'; });
      }

      const tileGeo = new THREE.BoxGeometry(TILE_SIZE * 0.965, 0.14, TILE_SIZE * 0.965);
      const sideMat = new THREE.MeshStandardMaterial({ color: '#1b2234', roughness: 0.6 });

      for (let i = 1; i <= 100; i++) {
        const pos = tileToWorld(i);
        const topTex = this._createTileTexture(i, roleMap[i]);
        const topMat = new THREE.MeshStandardMaterial({
          map: topTex,
          roughness: 0.48,
          metalness: i === 100 ? 0.25 : 0.06
        });

        const materials = [sideMat, sideMat, topMat, sideMat, sideMat, sideMat];
        const tileMesh = new THREE.Mesh(tileGeo, materials);
        tileMesh.position.set(pos.x, BOARD_SURFACE_Y - 0.07, pos.z);
        tileMesh.receiveShadow = true;
        this.tilesGroup.add(tileMesh);
      }
      this.boardGroup.add(this.tilesGroup);
    }

    /** Load a Snakes & Ladders preset into the 3D scene */
    loadBoardPreset(preset) {
      this._buildTiles(preset);
      while (this.propsGroup.children.length > 0) {
        this.propsGroup.remove(this.propsGroup.children[0]);
      }
      this.snakeMeshes = [];

      preset.ladders.forEach((lad) => this._buildLadder(lad.from, lad.to));
      preset.snakes.forEach((snk, idx) => this._buildSnake(snk, idx));
    }

    /** Build a sculpted 3D wooden ladder spanning exact tile centers */
    _buildLadder(fromTile, toTile) {
      const p1 = tileToWorld(fromTile);
      const p2 = tileToWorld(toTile);
      const start = new THREE.Vector3(p1.x, BOARD_SURFACE_Y + 0.09, p1.z);
      const end = new THREE.Vector3(p2.x, BOARD_SURFACE_Y + 0.09, p2.z);

      const dir = new THREE.Vector3().subVectors(end, start);
      const len = dir.length();
      const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);

      const up = new THREE.Vector3(0, 1, 0);
      const side = new THREE.Vector3().crossVectors(dir.clone().normalize(), up).normalize();

      const ladderGroup = new THREE.Group();
      const railOffset = 0.27;

      const woodMat = new THREE.MeshStandardMaterial({
        color: '#b47438',
        roughness: 0.45,
        metalness: 0.08
      });
      const rungMat = new THREE.MeshStandardMaterial({
        color: '#d99b52',
        roughness: 0.4,
        metalness: 0.1
      });

      const railGeo = new THREE.CylinderGeometry(0.065, 0.065, len, 10);
      const quat = new THREE.Quaternion().setFromUnitVectors(up, dir.clone().normalize());

      [-1, 1].forEach((sgn) => {
        const rail = new THREE.Mesh(railGeo, woodMat);
        rail.position.copy(mid).addScaledVector(side, sgn * railOffset);
        rail.quaternion.copy(quat);
        rail.castShadow = true;
        ladderGroup.add(rail);
      });

      const rungCount = Math.max(4, Math.floor(len / 0.72));
      const rungGeo = new THREE.CylinderGeometry(0.048, 0.048, railOffset * 2, 10);
      const rungQuat = new THREE.Quaternion().setFromUnitVectors(up, side);

      for (let i = 1; i <= rungCount; i++) {
        const t = i / (rungCount + 1);
        const pos = new THREE.Vector3().lerpVectors(start, end, t);
        const rung = new THREE.Mesh(rungGeo, rungMat);
        rung.position.copy(pos);
        rung.quaternion.copy(rungQuat);
        rung.castShadow = true;
        ladderGroup.add(rung);
      }

      this.propsGroup.add(ladderGroup);
    }

    /** Build a sinuous 3D animated snake from head (from) to tail (to) */
    _buildSnake(snakeDef, idx) {
      const pHead = tileToWorld(snakeDef.from);
      const pTail = tileToWorld(snakeDef.to);
      const start = new THREE.Vector3(pHead.x, BOARD_SURFACE_Y + 0.18, pHead.z);
      const end = new THREE.Vector3(pTail.x, BOARD_SURFACE_Y + 0.07, pTail.z);

      const dir = new THREE.Vector3().subVectors(end, start);
      const len = dir.length();
      const forward = dir.clone().normalize();
      const perp = new THREE.Vector3(-forward.z, 0, forward.x);

      // Generate organic S-curve control points
      const pts = [];
      const segments = 7;
      const waves = Math.max(1.5, len / 3.4);
      const amp = Math.min(1.05, 0.45 + len * 0.055);
      for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const p = new THREE.Vector3().lerpVectors(start, end, t);
        const envelope = Math.sin(t * Math.PI); // 0 at head & tail
        const sway = Math.sin(t * Math.PI * 2 * waves + idx) * amp * envelope;
        p.addScaledVector(perp, sway);
        // Gentle arch above board
        p.y += Math.sin(t * Math.PI) * 0.14;
        pts.push(p);
      }

      const curve = new THREE.CatmullRomCurve3(pts);

      // Striped snake skin canvas texture
      const texCanvas = document.createElement('canvas');
      texCanvas.width = 256;
      texCanvas.height = 128;
      const sctx = texCanvas.getContext('2d');
      sctx.fillStyle = snakeDef.color;
      sctx.fillRect(0, 0, 256, 128);
      sctx.fillStyle = snakeDef.stripe;
      for (let x = 0; x < 256; x += 32) {
        sctx.beginPath();
        sctx.moveTo(x, 0);
        sctx.lineTo(x + 14, 0);
        sctx.lineTo(x + 24, 128);
        sctx.lineTo(x + 10, 128);
        sctx.closePath();
        sctx.fill();
      }
      const skinTex = new THREE.CanvasTexture(texCanvas);
      skinTex.wrapS = THREE.RepeatWrapping;
      skinTex.wrapT = THREE.RepeatWrapping;
      skinTex.repeat.set(Math.max(4, Math.floor(len * 1.1)), 1);
      skinTex.encoding = THREE.sRGBEncoding;

      // Custom tapered tube geometry along curve
      const radialSegs = 10;
      const tubularSegs = 48;
      const tubeGeo = this._createTaperedTubeGeometry(curve, tubularSegs, radialSegs, (t) => {
        // Thick body near head/mid, tapering cleanly to tail tip
        if (t < 0.08) return 0.16 + t * 0.5;
        return Math.max(0.035, 0.21 * (1 - t * 0.82));
      });

      const snakeMat = new THREE.MeshStandardMaterial({
        map: skinTex,
        roughness: 0.35,
        metalness: 0.1
      });
      const bodyMesh = new THREE.Mesh(tubeGeo, snakeMat);
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;

      const snakeGroup = new THREE.Group();
      snakeGroup.add(bodyMesh);

      // Sculpted 3D Snake Head at start
      const headGroup = new THREE.Group();
      headGroup.position.copy(start);
      const lookDir = curve.getTangent(0.02);
      headGroup.lookAt(start.clone().sub(lookDir)); // face outward from body

      const headMat = new THREE.MeshStandardMaterial({
        color: snakeDef.color,
        roughness: 0.3,
        metalness: 0.12
      });
      const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 12), headMat);
      headMesh.scale.set(1.0, 0.72, 1.35);
      headMesh.castShadow = true;
      headGroup.add(headMesh);

      // Glowing amber eyes
      const eyeMat = new THREE.MeshBasicMaterial({ color: '#fde047' });
      const pupilMat = new THREE.MeshBasicMaterial({ color: '#09090b' });
      [-1, 1].forEach((sgn) => {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), eyeMat);
        eye.position.set(sgn * 0.13, 0.09, 0.12);
        headGroup.add(eye);
        const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 6), pupilMat);
        pupil.position.set(sgn * 0.145, 0.1, 0.16);
        headGroup.add(pupil);
      });

      // Red forked tongue
      const tongueMat = new THREE.MeshBasicMaterial({ color: '#ff2a55' });
      const tongue = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.015, 0.22), tongueMat);
      tongue.position.set(0, -0.02, 0.36);
      headGroup.add(tongue);

      snakeGroup.add(headGroup);
      snakeGroup.userData = { curve, headGroup, phase: idx * 1.1 };
      this.propsGroup.add(snakeGroup);
      this.snakeMeshes.push(snakeGroup);
    }

    _createTaperedTubeGeometry(curve, tubularSegments, radialSegments, radiusFn) {
      const frames = curve.computeFrenetFrames(tubularSegments, false);
      const positions = [];
      const normals = [];
      const uvs = [];
      const indices = [];

      const P = new THREE.Vector3();
      const N = new THREE.Vector3();
      const B = new THREE.Vector3();
      const vertex = new THREE.Vector3();
      const normal = new THREE.Vector3();

      for (let i = 0; i <= tubularSegments; i++) {
        const u = i / tubularSegments;
        curve.getPointAt(u, P);
        N.copy(frames.normals[i]);
        B.copy(frames.binormals[i]);
        const r = radiusFn(u);

        for (let j = 0; j <= radialSegments; j++) {
          const v = (j / radialSegments) * Math.PI * 2;
          const sin = Math.sin(v);
          const cos = -Math.cos(v);

          normal.x = cos * N.x + sin * B.x;
          normal.y = cos * N.y + sin * B.y;
          normal.z = cos * N.z + sin * B.z;
          normal.normalize();

          vertex.x = P.x + r * normal.x;
          vertex.y = P.y + r * normal.y;
          vertex.z = P.z + r * normal.z;

          positions.push(vertex.x, vertex.y, vertex.z);
          normals.push(normal.x, normal.y, normal.z);
          uvs.push(u, j / radialSegments);
        }
      }

      for (let j = 1; j <= tubularSegments; j++) {
        for (let i = 1; i <= radialSegments; i++) {
          const a = (radialSegments + 1) * (j - 1) + (i - 1);
          const b = (radialSegments + 1) * j + (i - 1);
          const c = (radialSegments + 1) * j + i;
          const d = (radialSegments + 1) * (j - 1) + i;
          indices.push(a, b, d);
          indices.push(b, c, d);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      return geo;
    }

    /** Create a smooth rounded cube for realistic Monopoly-Plus style dice */
    _createRoundedBoxGeometry(size, radius, smoothness) {
      // Projecting a segmented BoxGeometry onto rounded bounds preserves exact 6 material groups!
      const segs = smoothness;
      const geo = new THREE.BoxGeometry(size, size, size, segs, segs, segs);
      const pos = geo.attributes.position;
      const norm = geo.attributes.normal;
      const half = size / 2;
      const inner = half - radius;
      const v = new THREE.Vector3();
      const n = new THREE.Vector3();

      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        const clampedX = Math.max(-inner, Math.min(inner, v.x));
        const clampedY = Math.max(-inner, Math.min(inner, v.y));
        const clampedZ = Math.max(-inner, Math.min(inner, v.z));
        n.set(v.x - clampedX, v.y - clampedY, v.z - clampedZ);
        if (n.lengthSq() > 0.000001) {
          n.normalize();
          v.set(
            clampedX + n.x * radius,
            clampedY + n.y * radius,
            clampedZ + n.z * radius
          );
          pos.setXYZ(i, v.x, v.y, v.z);
          norm.setXYZ(i, n.x, n.y, n.z);
        }
      }
      pos.needsUpdate = true;
      norm.needsUpdate = true;
      return geo;
    }

    /** Generate ivory acrylic + recessed bump-mapped pip material for die face 1..6 */
    _createDieFaceMaterial(value) {
      const size = 256;
      const colCanvas = document.createElement('canvas');
      colCanvas.width = size;
      colCanvas.height = size;
      const ctx = colCanvas.getContext('2d');

      const bumpCanvas = document.createElement('canvas');
      bumpCanvas.width = size;
      bumpCanvas.height = size;
      const bctx = bumpCanvas.getContext('2d');

      // Warm pearl ivory base
      const grad = ctx.createRadialGradient(128, 128, 20, 128, 128, 175);
      grad.addColorStop(0, '#fffdf7');
      grad.addColorStop(1, '#ede4d0');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);

      bctx.fillStyle = '#ffffff';
      bctx.fillRect(0, 0, size, size);

      const pipCoords = {
        1: [[0.5, 0.5]],
        2: [[0.28, 0.28], [0.72, 0.72]],
        3: [[0.26, 0.26], [0.5, 0.5], [0.74, 0.74]],
        4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
        5: [[0.26, 0.26], [0.74, 0.26], [0.5, 0.5], [0.26, 0.74], [0.74, 0.74]],
        6: [[0.28, 0.24], [0.72, 0.24], [0.28, 0.5], [0.72, 0.5], [0.28, 0.76], [0.72, 0.76]]
      }[value];

      const pipRadius = value === 1 ? 30 : 21;
      const pipColor = value === 1 ? '#dc2626' : value === 6 ? '#b45309' : '#181c28';

      pipCoords.forEach(([px, py]) => {
        const cx = px * size;
        const cy = py * size;

        // Subtle rim highlight
        ctx.beginPath();
        ctx.arc(cx, cy, pipRadius + 2, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0,0,0,0.12)';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(cx, cy, pipRadius, 0, Math.PI * 2);
        ctx.fillStyle = pipColor;
        ctx.fill();

        // Recessed dimple on bump map
        const bgrad = bctx.createRadialGradient(cx, cy, 2, cx, cy, pipRadius);
        bgrad.addColorStop(0, '#111111');
        bgrad.addColorStop(0.8, '#555555');
        bgrad.addColorStop(1, '#ffffff');
        bctx.beginPath();
        bctx.arc(cx, cy, pipRadius + 2, 0, Math.PI * 2);
        bctx.fillStyle = bgrad;
        bctx.fill();
      });

      const colTex = new THREE.CanvasTexture(colCanvas);
      colTex.encoding = THREE.sRGBEncoding;
      const bumpTex = new THREE.CanvasTexture(bumpCanvas);

      return new THREE.MeshStandardMaterial({
        map: colTex,
        bumpMap: bumpTex,
        bumpScale: 0.06,
        roughness: 0.22,
        metalness: 0.08
      });
    }

    /** Spawn 1 or 2 physics dice */
    setupDice(diceCount) {
      // Remove existing dice meshes & physics bodies
      this.diceEntries.forEach((d) => {
        this.diceGroup.remove(d.mesh);
        this.world.removeBody(d.body);
      });
      this.diceEntries = [];

      const dieGeo = this._createRoundedBoxGeometry(DIE_SIZE, 0.16, 6);
      const dieMaterials = DIE_FACE_VALUES.map((val) => this._createDieFaceMaterial(val));

      for (let i = 0; i < diceCount; i++) {
        const mesh = new THREE.Mesh(dieGeo, dieMaterials);
        mesh.castShadow = true;
        mesh.receiveShadow = true;

        const xOffset = diceCount === 2 ? (i === 0 ? -1.1 : 1.1) : 0;
        mesh.position.set(xOffset, BOARD_SURFACE_Y + DIE_HALF, 6.2);
        this.diceGroup.add(mesh);

        const body = new CANNON.Body({
          mass: 1.5,
          material: this.dicePhysMat,
          shape: new CANNON.Box(new CANNON.Vec3(DIE_HALF, DIE_HALF, DIE_HALF)),
          linearDamping: 0.22,
          angularDamping: 0.24
        });
        body.position.set(xOffset, BOARD_SURFACE_Y + DIE_HALF, 6.2);

        body.addEventListener('collide', (ev) => {
          if (!this.diceRolling) return;
          const relVel = ev.contact.getImpactVelocityAlongNormal();
          if (Math.abs(relVel) > 1.4) {
            global.SoundFX.playDiceClack(Math.abs(relVel));
          }
        });

        this.world.addBody(body);
        this.diceEntries.push({ mesh, body, value: 1 });
      }
    }

    /** Build one of the 8 bold, unmistakable Monopoly-style 3D figurines */
    _createTokenMesh(tokenType, colorHex) {
      const group = new THREE.Group();
      const playerColor = new THREE.Color(colorHex);

      // Vivid colored enamel with slight emissive lift so colors pop cleanly in 3D
      const mainMat = new THREE.MeshStandardMaterial({
        color: playerColor,
        emissive: playerColor,
        emissiveIntensity: 0.18,
        roughness: 0.25,
        metalness: 0.25
      });
      const goldMat = new THREE.MeshStandardMaterial({
        color: '#facc15',
        emissive: '#a16207',
        emissiveIntensity: 0.12,
        roughness: 0.22,
        metalness: 0.78
      });
      const whiteMat = new THREE.MeshStandardMaterial({
        color: '#f8fafc',
        roughness: 0.22,
        metalness: 0.15
      });
      const darkMat = new THREE.MeshStandardMaterial({
        color: '#0f172a',
        roughness: 0.35,
        metalness: 0.3
      });

      // Vibrant color-coded pedestal base so player ownership is unmistakable from every angle
      const baseRing = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.43, 0.12, 24), mainMat);
      baseRing.position.y = 0.06;
      baseRing.castShadow = true;
      baseRing.receiveShadow = true;
      group.add(baseRing);

      const goldCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.34, 0.07, 24), goldMat);
      goldCollar.position.y = 0.15;
      goldCollar.castShadow = true;
      group.add(goldCollar);

      const fig = new THREE.Group();
      fig.position.y = 0.18;

      switch (tokenType) {
        case 'tophat': {
          const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.07, 28), darkMat);
          brim.position.y = 0.04;
          brim.castShadow = true;
          const band = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.27, 0.14, 28), mainMat);
          band.position.y = 0.15;
          const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.25, 0.58, 28), darkMat);
          crown.position.y = 0.48;
          crown.castShadow = true;
          const topTrim = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.03, 8, 24), goldMat);
          topTrim.rotation.x = Math.PI / 2;
          topTrim.position.y = 0.77;
          fig.add(brim, band, crown, topTrim);
          break;
        }
        case 'crown': {
          const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.26, 0.32, 16), goldMat);
          ring.position.y = 0.16;
          ring.castShadow = true;
          const cushion = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 12), mainMat);
          cushion.position.y = 0.26;
          fig.add(ring, cushion);
          for (let i = 0; i < 6; i++) {
            const ang = (i / 6) * Math.PI * 2;
            const spire = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.3, 6), goldMat);
            spire.position.set(Math.cos(ang) * 0.29, 0.44, Math.sin(ang) * 0.29);
            spire.castShadow = true;
            const jewel = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 10), mainMat);
            jewel.position.set(Math.cos(ang) * 0.29, 0.61, Math.sin(ang) * 0.29);
            fig.add(spire, jewel);
          }
          break;
        }
        case 'rocket': {
          const flame = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.22, 12), new THREE.MeshBasicMaterial({ color: '#fb923c' }));
          flame.rotation.x = Math.PI;
          flame.position.y = 0.08;
          const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.62, 18), whiteMat);
          hull.position.y = 0.45;
          hull.castShadow = true;
          const nose = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.38, 18), mainMat);
          nose.position.y = 0.95;
          nose.castShadow = true;
          const windowMesh = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 12), new THREE.MeshBasicMaterial({ color: '#38bdf8' }));
          windowMesh.position.set(0, 0.56, 0.16);
          fig.add(flame, hull, nose, windowMesh);
          for (let i = 0; i < 3; i++) {
            const ang = (i / 3) * Math.PI * 2;
            const fin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.34, 0.28), mainMat);
            fin.position.set(Math.cos(ang) * 0.23, 0.26, Math.sin(ang) * 0.23);
            fin.rotation.y = -ang + Math.PI / 2;
            fin.castShadow = true;
            fig.add(fin);
          }
          break;
        }
        case 'car': {
          const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.2, 0.78), mainMat);
          chassis.position.y = 0.18;
          chassis.castShadow = true;
          const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.17, 0.36), whiteMat);
          cabin.position.set(0, 0.35, -0.02);
          cabin.castShadow = true;
          const spoiler = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 0.12), goldMat);
          spoiler.position.set(0, 0.34, -0.35);
          fig.add(chassis, cabin, spoiler);
          [[-0.22, -0.24], [0.22, -0.24], [-0.22, 0.24], [0.22, 0.24]].forEach(([wx, wz]) => {
            const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 14), darkMat);
            wheel.rotation.z = Math.PI / 2;
            wheel.position.set(wx, 0.11, wz);
            fig.add(wheel);
          });
          break;
        }
        case 'knight': {
          const body = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 0.44, 14), mainMat);
          body.position.y = 0.22;
          body.castShadow = true;
          const neck = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.34, 0.26), mainMat);
          neck.position.set(0, 0.5, 0.05);
          neck.rotation.x = -0.32;
          neck.castShadow = true;
          const snout = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.18, 0.34), mainMat);
          snout.position.set(0, 0.65, 0.18);
          snout.rotation.x = 0.28;
          snout.castShadow = true;
          const mane = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.4, 0.14), goldMat);
          mane.position.set(0, 0.56, -0.1);
          [-0.07, 0.07].forEach((ex) => {
            const ear = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.16, 6), goldMat);
            ear.position.set(ex, 0.8, 0.05);
            fig.add(ear);
          });
          fig.add(body, neck, snout, mane);
          break;
        }
        case 'gem': {
          const diamond = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.36, 0),
            new THREE.MeshStandardMaterial({
              color: playerColor,
              emissive: playerColor,
              emissiveIntensity: 0.42,
              roughness: 0.08,
              metalness: 0.4
            })
          );
          diamond.scale.set(0.85, 1.35, 0.85);
          diamond.position.y = 0.54;
          diamond.castShadow = true;
          const collar = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.045, 8, 20), goldMat);
          collar.rotation.x = Math.PI / 2;
          collar.position.y = 0.24;
          fig.add(diamond, collar);
          break;
        }
        case 'robot': {
          const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.28), mainMat);
          torso.position.y = 0.22;
          torso.castShadow = true;
          const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.28, 0.28), whiteMat);
          head.position.y = 0.56;
          head.castShadow = true;
          const visor = new THREE.Mesh(
            new THREE.BoxGeometry(0.28, 0.1, 0.06),
            new THREE.MeshBasicMaterial({ color: '#22d3ee' })
          );
          visor.position.set(0, 0.57, 0.13);
          [-0.27, 0.27].forEach((ax) => {
            const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.28, 0.12), goldMat);
            arm.position.set(ax, 0.24, 0);
            fig.add(arm);
          });
          const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.18, 8), goldMat);
          ant.position.y = 0.78;
          const tip = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), mainMat);
          tip.position.y = 0.88;
          fig.add(torso, head, visor, ant, tip);
          break;
        }
        case 'trophy':
        default: {
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.16, 0.28, 14), goldMat);
          stem.position.y = 0.14;
          const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.14, 0.44, 20), goldMat);
          cup.position.y = 0.48;
          cup.castShadow = true;
          const jewelBand = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.22, 0.1, 20), mainMat);
          jewelBand.position.y = 0.48;
          [-1, 1].forEach((sgn) => {
            const handle = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.038, 8, 16), mainMat);
            handle.position.set(sgn * 0.3, 0.52, 0);
            fig.add(handle);
          });
          fig.add(stem, cup, jewelBand);
          break;
        }
      }

      group.add(fig);

      // Active glow halo beneath figurine
      const halo = new THREE.Mesh(
        new THREE.RingGeometry(0.45, 0.62, 28),
        new THREE.MeshBasicMaterial({
          color: colorHex,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.0
        })
      );
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = 0.025;
      group.add(halo);

      // Scale figurine slightly larger so every silhouette reads crisply from overview camera
      group.scale.set(1.18, 1.18, 1.18);

      return { group, halo };
    }

    /** Create a crisp high-DPI floating nameplate texture */
    _createNameTagTexture(name, colorHex, isActive) {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 128;
      const ctx = canvas.getContext('2d');

      const label = (name || 'Player').slice(0, 14);
      ctx.font = '800 44px "Segoe UI", system-ui, sans-serif';
      const textWidth = ctx.measureText(label).width;
      const pillW = Math.min(484, Math.max(180, textWidth + 92));
      const pillH = 78;
      const x = (canvas.width - pillW) / 2;
      const y = (canvas.height - pillH) / 2;
      const r = pillH / 2;

      // Soft drop shadow
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 5;

      // Pill background
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + pillW, y, x + pillW, y + pillH, r);
      ctx.arcTo(x + pillW, y + pillH, x, y + pillH, r);
      ctx.arcTo(x, y + pillH, x, y, r);
      ctx.arcTo(x, y, x + pillW, y, r);
      ctx.closePath();

      ctx.fillStyle = isActive ? 'rgba(38, 20, 10, 0.94)' : 'rgba(20, 14, 12, 0.84)';
      ctx.fill();
      ctx.restore();

      // Colored / gold border
      ctx.lineWidth = isActive ? 6 : 4;
      ctx.strokeStyle = isActive ? '#fde047' : colorHex;
      ctx.stroke();

      // Colored player dot inside pill
      ctx.beginPath();
      ctx.arc(x + 36, y + pillH / 2, 13, 0, Math.PI * 2);
      ctx.fillStyle = colorHex;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      // Player name text
      ctx.fillStyle = isActive ? '#fef08a' : '#fbf3e0';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x + 62, y + pillH / 2 + 2);

      const tex = new THREE.CanvasTexture(canvas);
      tex.encoding = THREE.sRGBEncoding;
      return tex;
    }

    _createNameTagSprite(name, colorHex, isActive, idx) {
      const tex = this._createNameTagTexture(name, colorHex, isActive);
      const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthWrite: false
      });
      const sprite = new THREE.Sprite(mat);
      const baseY = 1.48 + (idx % 2) * 0.22;
      sprite.position.set(0, baseY, 0);
      sprite.scale.set(isActive ? 2.15 : 1.8, isActive ? 0.54 : 0.45, 1);
      sprite.userData.baseY = baseY;
      sprite.renderOrder = 10;
      return sprite;
    }

    /** Spawn all 1..8 player tokens at staging area near tile 1 */
    setupPlayers(players) {
      while (this.tokensGroup.children.length > 0) {
        this.tokensGroup.remove(this.tokensGroup.children[0]);
      }
      this.tokenEntries = [];

      players.forEach((p, idx) => {
        const { group, halo } = this._createTokenMesh(p.tokenType, p.color);
        const nameSprite = this._createNameTagSprite(p.name, p.color, idx === 0, idx);
        group.add(nameSprite);
        this.tokensGroup.add(group);
        this.tokenEntries.push({
          playerIndex: idx,
          name: p.name,
          color: p.color,
          mesh: group,
          halo,
          nameSprite,
          isActive: idx === 0,
          currentTile: p.tile
        });
      });

      this.layoutSharedTileTokens(players);
    }

    /** Live-update a player's floating 3D nameplate text */
    updatePlayerName(playerIdx, newName) {
      const entry = this.tokenEntries[playerIdx];
      if (!entry || !entry.nameSprite) return;
      entry.name = newName;
      if (entry.nameSprite.material.map) {
        entry.nameSprite.material.map.dispose();
      }
      entry.nameSprite.material.map = this._createNameTagTexture(newName, entry.color, entry.isActive);
      entry.nameSprite.material.needsUpdate = true;
    }

    /** Compute world position with neat circular offset when multiple tokens share a tile */
    _getSlotOffset(slotIdx, totalOnTile) {
      if (totalOnTile <= 1) return { dx: 0, dz: 0 };
      const radius = totalOnTile <= 4 ? 0.48 : 0.62;
      const angle = (slotIdx / totalOnTile) * Math.PI * 2 - Math.PI / 4;
      return {
        dx: Math.cos(angle) * radius,
        dz: Math.sin(angle) * radius
      };
    }

    layoutSharedTileTokens(players) {
      const groups = {};
      players.forEach((p, idx) => {
        const key = p.tile;
        if (!groups[key]) groups[key] = [];
        groups[key].push(idx);
      });

      Object.keys(groups).forEach((tileKey) => {
        const list = groups[tileKey];
        const tileNum = Number(tileKey);
        const base = tileToWorld(tileNum);
        list.forEach((pIdx, slotIdx) => {
          const entry = this.tokenEntries[pIdx];
          if (!entry) return;
          if (tileNum === 0) {
            // Line up neatly along front-left staging edge
            const col = pIdx % 2;
            const row = Math.floor(pIdx / 2);
            entry.mesh.position.set(base.x - col * 0.9, base.y, base.z - row * 0.95);
          } else {
            const off = this._getSlotOffset(slotIdx, list.length);
            entry.mesh.position.set(base.x + off.dx, base.y, base.z + off.dz);
          }
        });
      });
    }

    setActivePlayerHighlight(playerIdx, tileNum) {
      this.tokenEntries.forEach((entry, idx) => {
        const active = idx === playerIdx;
        entry.halo.material.opacity = active ? 0.85 : 0.0;
        if (entry.nameSprite && entry.isActive !== active) {
          entry.isActive = active;
          if (entry.nameSprite.material.map) {
            entry.nameSprite.material.map.dispose();
          }
          entry.nameSprite.material.map = this._createNameTagTexture(entry.name, entry.color, active);
          entry.nameSprite.material.needsUpdate = true;
          entry.nameSprite.scale.set(active ? 2.15 : 1.8, active ? 0.54 : 0.45, 1);
          entry.nameSprite.renderOrder = active ? 20 : 10;
        }
      });
      if (tileNum >= 1 && tileNum <= 100) {
        const p = tileToWorld(tileNum);
        this.activeTileRing.position.set(p.x, BOARD_SURFACE_Y + 0.025, p.z);
        this.activeTileRing.visible = true;
      } else {
        this.activeTileRing.visible = false;
      }
    }

    /** Animate a single hop from tile A to tile B */
    animateTokenHop(playerIdx, fromTile, toTile, allPlayers) {
      const entry = this.tokenEntries[playerIdx];
      if (!entry) return Promise.resolve();

      const startPos = entry.mesh.position.clone();
      const targetBase = tileToWorld(toTile);

      // Determine final slot offset on target tile
      const sameTileCount = allPlayers.filter((p, i) => i !== playerIdx && p.tile === toTile).length + 1;
      const off = this._getSlotOffset(sameTileCount - 1, sameTileCount);
      const endPos = new THREE.Vector3(targetBase.x + off.dx, targetBase.y, targetBase.z + off.dz);

      if (this.autoCamEnabled) {
        this.focusCameraOnPoint(endPos, 'follow');
      }

      const duration = 220 / this.speedMultiplier;
      return new Promise((resolve) => {
        const t0 = performance.now();
        const step = (now) => {
          const u = Math.min(1, (now - t0) / duration);
          const arcY = Math.sin(u * Math.PI) * 0.85;
          entry.mesh.position.lerpVectors(startPos, endPos, u);
          entry.mesh.position.y = BOARD_SURFACE_Y + arcY;
          // Subtle squash/stretch feel
          const s = 1 + Math.sin(u * Math.PI) * 0.1;
          entry.mesh.scale.set(1 / Math.sqrt(s), s, 1 / Math.sqrt(s));

          if (u < 1) {
            requestAnimationFrame(step);
          } else {
            entry.mesh.position.copy(endPos);
            entry.mesh.scale.set(1, 1, 1);
            resolve();
          }
        };
        requestAnimationFrame(step);
      });
    }

    /** Animate climbing up a ladder or sliding down a snake */
    animateSpecialMove(playerIdx, fromTile, toTile, type) {
      const entry = this.tokenEntries[playerIdx];
      if (!entry) return Promise.resolve();

      const startPos = entry.mesh.position.clone();
      const endBase = tileToWorld(toTile);
      const endPos = new THREE.Vector3(endBase.x, BOARD_SURFACE_Y, endBase.z);

      const duration = (type === 'ladder' ? 880 : 950) / this.speedMultiplier;
      return new Promise((resolve) => {
        const t0 = performance.now();
        const step = (now) => {
          const u = Math.min(1, (now - t0) / duration);
          const eased = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;

          entry.mesh.position.lerpVectors(startPos, endPos, eased);
          if (type === 'ladder') {
            // Rung-by-rung climb bobbing
            entry.mesh.position.y = BOARD_SURFACE_Y + 0.2 + Math.abs(Math.sin(u * Math.PI * 5)) * 0.25;
          } else {
            // Wavy snake slide
            entry.mesh.position.y = BOARD_SURFACE_Y + 0.35 * Math.sin(u * Math.PI);
            entry.mesh.rotation.y = Math.sin(u * Math.PI * 6) * 0.45;
          }

          if (this.autoCamEnabled) {
            this.focusCameraOnPoint(entry.mesh.position, 'follow');
          }

          if (u < 1) {
            requestAnimationFrame(step);
          } else {
            entry.mesh.position.copy(endPos);
            entry.mesh.rotation.y = 0;
            resolve();
          }
        };
        requestAnimationFrame(step);
      });
    }

    /** Begin Monopoly-Plus style overhead dice shake before dropping onto the board */
    startDiceCharge() {
      this.isChargingDice = true;
      this.chargePower = 0.5;
      this.diceRolling = false;
      this.launchRing.material.opacity = 0.0;
      if (this.autoCamEnabled) {
        this.setCameraMode('diceCharge');
      }
    }

    updateDiceCharge(power01) {
      this.chargePower = Math.max(0.2, Math.min(1, power01));
    }

    /** Release & drop physics dice from above onto the 3D board (Monopoly Plus style) */
    throwDice(power01, callback) {
      this.isChargingDice = false;
      this.remoteDiceSync = false;
      this.launchRing.material.opacity = 0.0;
      this.onDiceSettled = callback;
      this.diceRolling = true;
      this.diceSettleTimer = 0;
      this.diceRollElapsed = 0;

      const p = Math.max(0.35, Math.min(1, power01));
      const count = this.diceEntries.length;

      this.diceEntries.forEach((d, idx) => {
        const spreadX = count === 2 ? (idx === 0 ? -0.95 : 0.95) : (Math.random() - 0.5) * 0.4;
        const dropZ = 1.6 + (Math.random() - 0.5) * 1.4;
        const dropY = 7.6 + idx * 0.65;

        d.body.wakeUp();
        d.body.position.set(spreadX + (Math.random() - 0.5) * 0.35, dropY, dropZ);
        d.body.quaternion.setFromEuler(
          Math.random() * Math.PI * 2,
          Math.random() * Math.PI * 2,
          Math.random() * Math.PI * 2
        );

        // Drop downward onto the center of the board with natural forward tumble
        const vx = (Math.random() - 0.5) * (4.2 + p * 3.0);
        const vy = -(2.5 + p * 2.5);
        const vz = -(1.5 + Math.random() * 2.8 + p * 2.2);
        d.body.velocity.set(vx, vy, vz);

        const spinScale = 14 + p * 14;
        d.body.angularVelocity.set(
          (Math.random() - 0.5) * spinScale,
          (Math.random() - 0.5) * spinScale,
          (Math.random() - 0.5) * spinScale
        );
      });

      if (this.autoCamEnabled) {
        this.setCameraMode('diceFollow');
      }
    }

    /** Remote client: apply live falling dice poses streamed from Host */
    applyRemoteDicePoses(poses) {
      this.isChargingDice = false;
      this.diceRolling = false;
      this.remoteDiceSync = true;
      if (this.autoCamEnabled && this.camMode !== 'diceFollow') {
        this.setCameraMode('diceFollow');
      }
      const avgPos = new THREE.Vector3();
      poses.forEach((p, idx) => {
        const d = this.diceEntries[idx];
        if (!d) return;
        const prevY = d.mesh.position.y;
        d.mesh.position.set(p[0], p[1], p[2]);
        d.mesh.quaternion.set(p[3], p[4], p[5], p[6]);
        d.body.position.set(p[0], p[1], p[2]);
        d.body.quaternion.set(p[3], p[4], p[5], p[6]);
        avgPos.add(d.mesh.position);

        // Play bounce clack on remote screen when die hits board height
        const dy = p[1] - prevY;
        const prevDy = this.remoteDicePrevVy[idx] || 0;
        if (prevDy < -0.05 && dy >= -0.01 && p[1] < BOARD_SURFACE_Y + DIE_HALF + 0.5) {
          global.SoundFX.playDiceClack(Math.min(12, Math.abs(prevDy) * 35));
        }
        this.remoteDicePrevVy[idx] = dy;
      });
      if (poses.length > 0 && this.autoCamEnabled && this.camMode === 'diceFollow' && this.camBlendActive) {
        avgPos.divideScalar(poses.length);
        this.camTargetLook.set(avgPos.x * 0.65, Math.max(0.4, avgPos.y * 0.35), avgPos.z * 0.65);
        this.camTargetPos.set(avgPos.x * 0.45, 10.5 + avgPos.y * 0.3, avgPos.z * 0.45 + 10.5);
      }
    }

    stopRemoteDiceSync() {
      this.remoteDiceSync = false;
      this.remoteDicePrevVy = [];
    }

    _readDieTopValue(mesh) {
      let bestDot = -Infinity;
      let bestIdx = 2;
      const worldNormal = new THREE.Vector3();
      const up = new THREE.Vector3(0, 1, 0);

      for (let i = 0; i < 6; i++) {
        worldNormal.copy(DIE_FACE_NORMALS[i]).applyQuaternion(mesh.quaternion);
        const dot = worldNormal.dot(up);
        if (dot > bestDot) {
          bestDot = dot;
          bestIdx = i;
        }
      }
      return DIE_FACE_VALUES[bestIdx];
    }

    /** Camera choreography presets */
    setCameraMode(mode) {
      this.camMode = mode;
      this.camBlendActive = true;
      if (mode === 'overview') {
        this.camTargetPos.set(0, 18.5, 21.5);
        this.camTargetLook.set(0, 0, 0.5);
      } else if (mode === 'diceCharge') {
        this.camTargetPos.set(0, 14.5, 16.5);
        this.camTargetLook.set(0, 3.0, 1.0);
      } else if (mode === 'diceFollow') {
        this.camTargetPos.set(0, 11.8, 12.5);
        this.camTargetLook.set(0, 0.5, 0);
      } else if (mode === 'victory') {
        this.camTargetPos.set(9, 13, 15);
        this.camTargetLook.set(0, 0.8, 0);
      }
    }

    focusCameraOnPoint(worldVec, mode = 'follow') {
      this.camMode = mode;
      this.camBlendActive = true;
      this.camTargetLook.set(worldVec.x * 0.75, 0.4, worldVec.z * 0.75);
      this.camTargetPos.set(worldVec.x * 0.65, 12.5, worldVec.z * 0.65 + 13.5);
    }

    setAutoCam(enabled) {
      this.autoCamEnabled = !!enabled;
      if (this.autoCamEnabled) {
        this.setCameraMode('overview');
      }
    }

    setSpeedMultiplier(mult) {
      this.speedMultiplier = mult;
    }

    /** Spawn 3D victory confetti burst */
    triggerVictoryConfetti() {
      this.clearConfetti();
      const colors = ['#f5c85c', '#34d399', '#60a5fa', '#fb7185', '#c084fc', '#ffffff'];
      const geo = new THREE.PlaneGeometry(0.28, 0.16);
      for (let i = 0; i < 140; i++) {
        const mat = new THREE.MeshBasicMaterial({
          color: colors[i % colors.length],
          side: THREE.DoubleSide
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(
          (Math.random() - 0.5) * 14,
          6 + Math.random() * 10,
          (Math.random() - 0.5) * 14
        );
        this.fxGroup.add(mesh);
        this.confetti.push({
          mesh,
          vy: -(1.8 + Math.random() * 2.5),
          vx: (Math.random() - 0.5) * 2.2,
          vz: (Math.random() - 0.5) * 2.2,
          rotSpeed: new THREE.Vector3(Math.random() * 5, Math.random() * 5, Math.random() * 5)
        });
      }
    }

    clearConfetti() {
      this.confetti.forEach((c) => this.fxGroup.remove(c.mesh));
      this.confetti = [];
    }

    _bindResize() {
      window.addEventListener('resize', () => {
        const w = this.container.clientWidth || window.innerWidth;
        const h = this.container.clientHeight || window.innerHeight;
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h);
      });
    }

    _animate() {
      requestAnimationFrame(() => this._animate());
      const dt = Math.min(0.05, this.clock.getDelta());
      const elapsed = this.clock.elapsedTime;

      // Subtle living snake sway + active tile ring pulse
      this.snakeMeshes.forEach((sg) => {
        const { headGroup, phase } = sg.userData;
        if (headGroup) {
          headGroup.position.y = BOARD_SURFACE_Y + 0.19 + Math.sin(elapsed * 2.4 + phase) * 0.03;
        }
      });

      if (this.activeTileRing.visible) {
        const s = 1 + Math.sin(elapsed * 4.5) * 0.08;
        this.activeTileRing.scale.set(s, s, 1);
      }

      // Gently float hovering player nameplates above tokens
      this.tokenEntries.forEach((entry, idx) => {
        if (entry.nameSprite) {
          const baseY = entry.nameSprite.userData.baseY || 1.5;
          const bobAmp = entry.isActive ? 0.07 : 0.03;
          entry.nameSprite.position.y = baseY + Math.sin(elapsed * 2.8 + idx * 0.9) * bobAmp;
        }
      });

      // Charging dice hover & shake high above the center board before dropping
      if (this.isChargingDice) {
        const shakeAmp = 0.12 + this.chargePower * 0.22;
        const spinSpd = 12 + this.chargePower * 16;
        const count = this.diceEntries.length;
        this.diceEntries.forEach((d, idx) => {
          const baseX = count === 2 ? (idx === 0 ? -0.95 : 0.95) : 0;
          const jitterX = Math.sin(elapsed * 42 + idx * 2) * shakeAmp;
          const jitterY = Math.cos(elapsed * 48 + idx) * shakeAmp * 0.7;
          d.body.position.set(baseX + jitterX, 7.6 + jitterY + idx * 0.45, 1.8);
          d.body.velocity.set(0, 0, 0);
          d.body.angularVelocity.set(0, 0, 0);
          d.mesh.position.copy(d.body.position);
          d.mesh.rotation.x += dt * spinSpd;
          d.mesh.rotation.y += dt * spinSpd * 1.25;
          d.body.quaternion.copy(d.mesh.quaternion);
        });
      } else if (this.diceRolling) {
        // Step Cannon physics world (multiple substeps for crisp collisions)
        const timeStep = 1 / 60;
        const subSteps = this.speedMultiplier > 1 ? 5 : 3;
        this.world.step(timeStep, dt * this.speedMultiplier, subSteps);
        this.diceRollElapsed += dt * this.speedMultiplier;

        let allSettled = true;
        const avgPos = new THREE.Vector3();

        this.diceEntries.forEach((d) => {
          d.mesh.position.copy(d.body.position);
          d.mesh.quaternion.copy(d.body.quaternion);
          avgPos.add(d.mesh.position);

          const speed = d.body.velocity.length();
          const angSpeed = d.body.angularVelocity.length();
          if (speed > 0.1 || angSpeed > 0.14 || d.body.position.y > BOARD_SURFACE_Y + DIE_HALF + 0.2) {
            allSettled = false;
          }
        });

        avgPos.divideScalar(Math.max(1, this.diceEntries.length));
        if (this.onDicePoseFrame && (elapsed - this._lastPoseEmit >= 0.032)) {
          this._lastPoseEmit = elapsed;
          const poses = this.diceEntries.map((d) => [
            Number(d.mesh.position.x.toFixed(3)),
            Number(d.mesh.position.y.toFixed(3)),
            Number(d.mesh.position.z.toFixed(3)),
            Number(d.mesh.quaternion.x.toFixed(4)),
            Number(d.mesh.quaternion.y.toFixed(4)),
            Number(d.mesh.quaternion.z.toFixed(4)),
            Number(d.mesh.quaternion.w.toFixed(4))
          ]);
          this.onDicePoseFrame(poses);
        }
        if (this.autoCamEnabled && this.camMode === 'diceFollow' && this.camBlendActive) {
          this.camTargetLook.set(avgPos.x * 0.65, Math.max(0.4, avgPos.y * 0.35), avgPos.z * 0.65);
          this.camTargetPos.set(avgPos.x * 0.45, 10.5 + avgPos.y * 0.3, avgPos.z * 0.45 + 10.5);
        }

        if (allSettled) {
          this.diceSettleTimer += dt;
        } else {
          this.diceSettleTimer = 0;
        }

        // Resolve once cleanly settled (or fallback safety timeout at 4.5s)
        if (this.diceSettleTimer >= 0.26 || this.diceRollElapsed >= 4.5) {
          this.diceRolling = false;
          const values = this.diceEntries.map((d) => {
            d.value = this._readDieTopValue(d.mesh);
            return d.value;
          });
          const cb = this.onDiceSettled;
          this.onDiceSettled = null;
          if (cb) cb(values);
        }
      } else if (!this.remoteDiceSync) {
        // Keep dice resting neatly when idle
        this.diceEntries.forEach((d) => {
          d.mesh.position.copy(d.body.position);
          d.mesh.quaternion.copy(d.body.quaternion);
        });
      }

      // Smooth cinematic camera glide
      if (this.camMode === 'victory') {
        const ang = elapsed * 0.35;
        this.camera.position.lerp(new THREE.Vector3(Math.cos(ang) * 16, 13, Math.sin(ang) * 16), 0.04);
        this.controls.target.lerp(new THREE.Vector3(0, 0.8, 0), 0.06);
      } else if (this.camBlendActive) {
        this.camera.position.lerp(this.camTargetPos, 0.065);
        this.controls.target.lerp(this.camTargetLook, 0.08);
      }

      // Update victory confetti
      if (this.confetti.length > 0) {
        this.confetti.forEach((c) => {
          c.mesh.position.x += c.vx * dt;
          c.mesh.position.y += c.vy * dt;
          c.mesh.position.z += c.vz * dt;
          c.mesh.rotation.x += c.rotSpeed.x * dt;
          c.mesh.rotation.y += c.rotSpeed.y * dt;
          if (c.mesh.position.y < 0.2) {
            c.mesh.position.y = 14 + Math.random() * 4;
          }
        });
      }

      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    }
  }

  global.Scene3D = Scene3D;
})(window);
