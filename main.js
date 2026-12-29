//
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87ceeb);
scene.fog = new THREE.Fog(0x87ceeb, 100, 430);

const camera = new THREE.PerspectiveCamera(
    70, window.innerWidth / window.innerHeight, 0.1, 1000
);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xffffff, 0x667766, 2));

const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.position.set(10, 20, 10);
sun.castShadow = true;
scene.add(sun);

const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(500, 500),
    new THREE.MeshStandardMaterial({ color: 0x46834c })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const road = new THREE.Mesh(
    new THREE.PlaneGeometry(12, 500),
    new THREE.MeshStandardMaterial({ color: 0x343a40, roughness: 0.95 })
);
road.rotation.x = -Math.PI / 2;
road.position.y = 0.02;
road.receiveShadow = true;
scene.add(road);

const sidewalks = [];
const curbs = [];
for (const side of [-1, 1]) {
    const sidewalk = new THREE.Mesh(
        new THREE.PlaneGeometry(3, 500),
        new THREE.MeshStandardMaterial({ color: 0x777d80, roughness: 0.95 })
    );
    sidewalk.rotation.x = -Math.PI / 2;
    sidewalk.position.set(side * 7.5, 0.025, 0);
    sidewalk.receiveShadow = true;
    scene.add(sidewalk);
    sidewalks.push(sidewalk);

    const curb = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.12, 500),
        new THREE.MeshStandardMaterial({ color: 0xa2a4a2, roughness: 0.9 })
    );
    curb.position.set(side * 6.08, 0.06, 0);
    curb.receiveShadow = true;
    scene.add(curb);
    curbs.push(curb);
}

const laneMarkers = [];
const markerMaterial = new THREE.MeshStandardMaterial({
    color: 0xe7e2c8,
    roughness: 0.8
});
for (const x of [-1.6, 1.6]) {
    for (let i = 0; i < 50; i++) {
        const marker = new THREE.Mesh(
            new THREE.PlaneGeometry(0.12, 5),
            markerMaterial
        );
        marker.rotation.x = -Math.PI / 2;
        marker.position.set(x, 0.035, 0);
        scene.add(marker);
        laneMarkers.push({ mesh: marker, index: i, x });
    }
}

let player;
let policeCarTemplate;
let mixer;
const citySegments = [];
const citySegmentLength = 30;
const citySegmentCount = 20;
let runPhase = 0;
let runWeight = 0;
let handsUpWeight = 0;
let idleFoldWeight = 0;
let breathPhase = 0;
let breathWeight = 0;
let runBones = {};
const lanePositions = [3.2, 0, -3.2];
const obstacles = [];
const coins = [];
const magnetPickups = [];
const bootPickups = [];
const movingCarStartDistance = 1000;
const magnetStartDistance = 150;
const magnetDuration = 8;
const bootStartDistance = 280;
const bootDuration = 10;
let laneIndex = 1;
let playerOriginX = 0;
let playerOriginZ = 0;
let nextSpawnZ = 30;
let nextCoinZ = 16;
let nextMovingCarZ = movingCarStartDistance;
let nextMagnetZ = magnetStartDistance;
let nextBootZ = bootStartDistance;
let speed = 10;
let farthestDistance = 0;
let magnetTimer = 0;
let bootTimer = 0;
let equippedMagnet = null;
let equippedBoots = [];
let gameOver = false;
let jumpVelocity = 0;
let grounded = true;
let ridingCar = null;
let rideOffsetZ = 0;
let slideTimer = 0;
let slideWeight = 0;
let playerBaseScale = 1;
const scoreElement = document.getElementById('score');
const coinCountElement = document.getElementById('coin-count');
const finalScoreElement = document.getElementById('final-score');
const finalCoinsElement = document.getElementById('final-coins');
const gameOverElement = document.getElementById('game-over');
const magnetStatusElement = document.getElementById('magnet-status');
const magnetTimeElement = document.getElementById('magnet-time');
const bootStatusElement = document.getElementById('boot-status');
const bootTimeElement = document.getElementById('boot-time');
const instructionsElement = document.getElementById('instructions');
const backgroundMusic = document.getElementById('background-music');
const coinPickupSound = document.getElementById('coin-pickup-sound');
let audioEnabled = false;

backgroundMusic.volume = 0.3;
coinPickupSound.volume = 0.8;

function startBackgroundMusic() {
    audioEnabled = true;
    if (!backgroundMusic.paused) return;

    const playback = backgroundMusic.play();
    if (playback) {
        playback.catch(error => {
            console.warn('Hintergrundmusik konnte nicht gestartet werden.', error);
        });
    }
}

function playCoinPickupSound() {
    if (!audioEnabled) return;

    coinPickupSound.currentTime = 0;
    const playback = coinPickupSound.play();
    if (playback) {
        playback.catch(error => {
            console.warn('Münz-Sound konnte nicht abgespielt werden.', error);
        });
    }
}

function updateMagnetStatus() {
    magnetStatusElement.hidden = magnetTimer <= 0;
    magnetTimeElement.textContent = magnetTimer.toFixed(1);
    if (equippedMagnet) equippedMagnet.visible = magnetTimer > 0;
}

function updateBootStatus() {
    bootStatusElement.hidden = bootTimer <= 0;
    bootTimeElement.textContent = bootTimer.toFixed(1);
    for (const boot of equippedBoots) boot.visible = bootTimer > 0;
}

const barrierMaterials = {
    warning: new THREE.MeshStandardMaterial({ color: 0xffc928, roughness: 0.7 }),
    warningStripe: new THREE.MeshStandardMaterial({ color: 0x202830, roughness: 0.8 })
};
const trafficLightMaterials = {
    frame: new THREE.MeshStandardMaterial({ color: 0x252a30, metalness: 0.35, roughness: 0.6 }),
    support: new THREE.MeshStandardMaterial({ color: 0x62676b, metalness: 0.55, roughness: 0.45 }),
    red: new THREE.MeshStandardMaterial({ color: 0xff3020, emissive: 0x85140a, roughness: 0.3 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xffce22, emissive: 0x795800, roughness: 0.3 }),
    green: new THREE.MeshStandardMaterial({ color: 0x36dc75, emissive: 0x0b5628, roughness: 0.3 })
};
const trafficLightGeometries = {
    support: new THREE.CylinderGeometry(0.055, 0.08, 1.28, 8),
    beam: new THREE.BoxGeometry(3, 0.14, 0.2),
    housing: new THREE.BoxGeometry(0.48, 0.8, 0.34),
    lens: new THREE.CylinderGeometry(0.075, 0.075, 0.04, 12)
};
const bootMaterials = {
    upper: new THREE.MeshStandardMaterial({
        color: 0xffa51e,
        emissive: 0x522100,
        metalness: 0.35,
        roughness: 0.3
    }),
    shaft: new THREE.MeshStandardMaterial({
        color: 0xffcc30,
        metalness: 0.4,
        roughness: 0.28
    }),
    sole: new THREE.MeshStandardMaterial({ color: 0xc76c12, roughness: 0.55 }),
    arrow: new THREE.MeshBasicMaterial({ color: 0x37dd53, side: THREE.DoubleSide })
};
const bootGeometries = {
    sole: new THREE.BoxGeometry(0.44, 0.12, 0.68),
    toe: new THREE.BoxGeometry(0.4, 0.28, 0.46),
    shaft: new THREE.BoxGeometry(0.34, 0.48, 0.34)
};
const bootArrowShape = new THREE.Shape();
bootArrowShape.moveTo(-0.06, -0.13);
bootArrowShape.lineTo(-0.06, 0.08);
bootArrowShape.lineTo(-0.16, 0.08);
bootArrowShape.lineTo(0, 0.27);
bootArrowShape.lineTo(0.16, 0.08);
bootArrowShape.lineTo(0.06, 0.08);
bootArrowShape.lineTo(0.06, -0.13);
bootArrowShape.closePath();
const bootArrowGeometry = new THREE.ShapeGeometry(bootArrowShape);
const coinGeometry = new THREE.CylinderGeometry(0.42, 0.42, 0.14, 20);
const coinFaceGeometry = new THREE.CylinderGeometry(0.31, 0.31, 0.025, 20);
const coinRimGeometry = new THREE.TorusGeometry(0.29, 0.018, 6, 24);
const coinMaterial = new THREE.MeshStandardMaterial({
    color: 0xd99a00,
    metalness: 0.72,
    roughness: 0.24,
    emissive: 0x503000,
    side: THREE.DoubleSide
});
const coinFaceMaterial = new THREE.MeshStandardMaterial({
    color: 0xf2bd24,
    metalness: 0.68,
    roughness: 0.25,
    emissive: 0x684500,
    side: THREE.DoubleSide
});
const coinRimMaterial = new THREE.MeshStandardMaterial({
    color: 0xffdc55,
    metalness: 0.7,
    roughness: 0.22,
    side: THREE.DoubleSide
});
const coinStarShape = new THREE.Shape();
for (let i = 0; i < 10; i++) {
    const angle = Math.PI / 2 + i * Math.PI / 5;
    const radius = i % 2 === 0 ? 0.225 : 0.105;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) coinStarShape.moveTo(x, y);
    else coinStarShape.lineTo(x, y);
}
coinStarShape.closePath();
const coinStarGeometry = new THREE.ExtrudeGeometry(coinStarShape, {
    depth: 0.02,
    bevelEnabled: true,
    bevelSegments: 1,
    steps: 1,
    bevelSize: 0.008,
    bevelThickness: 0.008
});
const coinStarMaterial = new THREE.MeshStandardMaterial({
    color: 0xffe875,
    metalness: 0.58,
    roughness: 0.24,
    emissive: 0x705000,
    side: THREE.DoubleSide
});
const magnetShape = new THREE.Shape();
magnetShape.moveTo(-0.56, 0.72);
magnetShape.lineTo(-0.56, 0.04);
magnetShape.quadraticCurveTo(-0.56, -0.58, 0, -0.58);
magnetShape.quadraticCurveTo(0.56, -0.58, 0.56, 0.04);
magnetShape.lineTo(0.56, 0.72);
magnetShape.lineTo(0.26, 0.72);
magnetShape.lineTo(0.26, 0.04);
magnetShape.quadraticCurveTo(0.26, -0.25, 0, -0.25);
magnetShape.quadraticCurveTo(-0.26, -0.25, -0.26, 0.04);
magnetShape.lineTo(-0.26, 0.72);
magnetShape.closePath();
const magnetGeometry = new THREE.ExtrudeGeometry(magnetShape, {
    depth: 0.18,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.035,
    bevelThickness: 0.045
});
const magnetBodyMaterial = new THREE.MeshStandardMaterial({
    color: 0xd9271e,
    roughness: 0.32,
    metalness: 0.18,
    side: THREE.DoubleSide
});
const magnetTipGeometry = new THREE.BoxGeometry(0.34, 0.22, 0.24);
const magnetTipMaterial = new THREE.MeshStandardMaterial({
    color: 0xffd52a,
    emissive: 0x5c4000,
    metalness: 0.48,
    roughness: 0.3
});
let coinCount = 0;
const buildingMaterials = [
    new THREE.MeshStandardMaterial({ color: 0x596168, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ color: 0x687078, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ color: 0x4f585f, roughness: 0.9 })
];
const buildingWindowGeometry = new THREE.BoxGeometry(0.07, 1.8, 1.55);
const buildingWindowMaterial = new THREE.MeshStandardMaterial({
    color: 0xb5c4c8,
    roughness: 0.55,
    metalness: 0.1
});
const streetLampMaterials = {
    frame: new THREE.MeshStandardMaterial({ color: 0x252a2d, metalness: 0.35, roughness: 0.65 }),
    glass: new THREE.MeshStandardMaterial({
        color: 0xe7d995,
        emissive: 0x88773b,
        roughness: 0.4
    })
};
const streetLampPoleGeometry = new THREE.CylinderGeometry(0.08, 0.13, 5.8, 6);
const streetLampHeadGeometry = new THREE.BoxGeometry(0.5, 0.72, 0.5);
const streetLampGlassGeometry = new THREE.BoxGeometry(0.3, 0.48, 0.05);

function addCityBuilding(segment, side, height) {
    const body = new THREE.Mesh(
        new THREE.BoxGeometry(9, height, citySegmentLength),
        buildingMaterials[Math.floor(Math.random() * buildingMaterials.length)]
    );
    body.position.set(playerOriginX + side * 13.5, height / 2, 0);
    body.castShadow = true;
    body.receiveShadow = true;
    segment.add(body);

    const columns = [-11.4, -7.6, -3.8, 0, 3.8, 7.6, 11.4];
    const floors = Math.floor(height / 3);
    const windows = new THREE.InstancedMesh(
        buildingWindowGeometry,
        buildingWindowMaterial,
        columns.length * floors
    );
    const transform = new THREE.Object3D();
    let windowIndex = 0;
    for (let floor = 0; floor < floors; floor++) {
        for (const z of columns) {
            transform.position.set(
                playerOriginX + side * 8.95,
                2 + floor * 3,
                z
            );
            transform.updateMatrix();
            windows.setMatrixAt(windowIndex++, transform.matrix);
        }
    }
    windows.instanceMatrix.needsUpdate = true;
    windows.computeBoundingSphere();
    windows.castShadow = false;
    windows.receiveShadow = false;
    segment.add(windows);
}

function addStreetLamp(segment, side, z) {
    const x = playerOriginX + side * 7.7;
    const pole = new THREE.Mesh(streetLampPoleGeometry, streetLampMaterials.frame);
    pole.position.set(x, 2.9, z);
    pole.castShadow = true;
    segment.add(pole);

    const head = new THREE.Mesh(streetLampHeadGeometry, streetLampMaterials.frame);
    head.position.set(x, 5.8, z);
    head.castShadow = true;
    segment.add(head);

    const glass = new THREE.Mesh(streetLampGlassGeometry, streetLampMaterials.glass);
    glass.position.set(x, 5.8, z - 0.26);
    segment.add(glass);
}

function resetCitySegments() {
    citySegments.forEach((segment, index) => {
        segment.position.z = playerOriginZ - 120 + index * citySegmentLength;
    });
}

function initializeCity() {
    if (citySegments.length) {
        resetCitySegments();
        return;
    }

    for (let i = 0; i < citySegmentCount; i++) {
        const segment = new THREE.Group();
        for (const side of [-1, 1]) {
            addCityBuilding(segment, side, 18 + Math.random() * 18);
            addStreetLamp(segment, side, -7.5);
            addStreetLamp(segment, side, 7.5);
        }
        scene.add(segment);
        citySegments.push(segment);
    }
    resetCitySegments();
}

function updateCity(playerZ) {
    const loopLength = citySegmentCount * citySegmentLength;
    for (const segment of citySegments) {
        if (segment.position.z < playerZ - 150) {
            segment.position.z += loopLength;
        }
    }
}

const movingCarRoofHeight = 1.32;

function createPoliceCar(lane, z, type = 'car') {
    const car = policeCarTemplate.clone(true);
    car.position.set(playerOriginX + lanePositions[lane], 0.02, z);
    car.rotation.y = Math.PI;
    car.userData.lane = lane;
    car.userData.type = type;

    car.traverse(obj => {
        if (obj.isMesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
        }
    });

    scene.add(car);
    return car;
}

function createSlideBarrier(lane, z) {
    const barrier = new THREE.Group();
    barrier.position.set(playerOriginX + lanePositions[lane], 0, z);
    barrier.userData.lane = lane;
    barrier.userData.type = 'slide';

    const addPart = (geometry, material, x, y, partZ) => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(x, y, partZ);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        barrier.add(mesh);
    };

    for (const x of [-1.35, 1.35]) {
        addPart(new THREE.BoxGeometry(0.18, 1.04, 0.3), barrierMaterials.warningStripe, x, 0.52, 0);
    }
    addPart(new THREE.BoxGeometry(3, 0.2, 0.4), barrierMaterials.warning, 0, 1.12, 0);
    for (const x of [-0.9, -0.3, 0.3, 0.9]) {
        addPart(new THREE.BoxGeometry(0.28, 0.22, 0.42), barrierMaterials.warningStripe, x, 1.12, 0);
    }

    scene.add(barrier);
    return barrier;
}

function createTrafficLightObstacle(lane, z) {
    const trafficLight = new THREE.Group();
    trafficLight.position.set(playerOriginX + lanePositions[lane], 0, z);
    trafficLight.userData.lane = lane;
    trafficLight.userData.type = 'trafficLight';

    const addPart = (geometry, material, x, y, partZ, rotationX = 0) => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(x, y, partZ);
        mesh.rotation.x = rotationX;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        trafficLight.add(mesh);
        return mesh;
    };

    for (const x of [-1.4, 1.4]) {
        addPart(trafficLightGeometries.support, trafficLightMaterials.support, x, 0.64, 0);
    }
    addPart(trafficLightGeometries.beam, trafficLightMaterials.frame, 0, 1.25, 0);
    addPart(trafficLightGeometries.housing, trafficLightMaterials.frame, 0, 1.68, 0);

    const lights = [
        { y: 1.93, material: trafficLightMaterials.red },
        { y: 1.68, material: trafficLightMaterials.yellow },
        { y: 1.43, material: trafficLightMaterials.green }
    ];
    for (const light of lights) {
        addPart(
            trafficLightGeometries.lens,
            light.material,
            0,
            light.y,
            -0.19,
            Math.PI / 2
        );
    }

    scene.add(trafficLight);
    return trafficLight;
}

function spawnObstacleRow(z) {
    const lanes = [0, 1, 2];
    for (let i = lanes.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [lanes[i], lanes[j]] = [lanes[j], lanes[i]];
    }
    const obstacleCount = Math.random() < 0.35 ? 2 : 1;
    for (let i = 0; i < obstacleCount; i++) {
        const obstacleType = Math.random();
        const obstacle = obstacleType < 0.12
            ? createTrafficLightObstacle(lanes[i], z)
            : obstacleType < 0.35
                ? createSlideBarrier(lanes[i], z)
                : createPoliceCar(lanes[i], z);
        obstacles.push(obstacle);
    }
}

function spawnMovingPoliceCar(z) {
    const safeLanes = [0, 1, 2].filter(lane =>
        !obstacles.some(obstacle =>
            obstacle.userData.lane === lane && Math.abs(obstacle.position.z - z) < 18
        )
    );
    const lanes = safeLanes.length ? safeLanes : [0, 1, 2];
    const lane = lanes[Math.floor(Math.random() * lanes.length)];
    const car = createPoliceCar(lane, z, 'movingCar');
    const speedFactor = Math.random() < 0.5 ? 0.45 : 0.9;
    car.userData.speed = -Math.max(6, speed * speedFactor);
    obstacles.push(car);
}

function createMagnetModel() {
    const magnet = new THREE.Group();
    const body = new THREE.Mesh(magnetGeometry, magnetBodyMaterial);
    body.position.z = -0.09;
    body.castShadow = true;
    magnet.add(body);

    for (const x of [-0.43, 0.43]) {
        const tip = new THREE.Mesh(magnetTipGeometry, magnetTipMaterial);
        tip.position.set(x, 0.62, 0.13);
        tip.rotation.z = x < 0 ? -0.12 : 0.12;
        tip.castShadow = true;
        magnet.add(tip);
    }

    return magnet;
}

function spawnMagnetPickup(lane, z) {
    const magnet = createMagnetModel();
    magnet.position.set(playerOriginX + lanePositions[lane], 1.35, z);
    magnet.rotation.y = Math.PI;
    magnet.userData.lane = lane;
    magnet.userData.phase = Math.random() * Math.PI * 2;
    scene.add(magnet);
    magnetPickups.push(magnet);
}

function spawnMagnet(z) {
    const safeLanes = [0, 1, 2].filter(lane =>
        !obstacles.some(obstacle =>
            obstacle.userData.lane === lane && Math.abs(obstacle.position.z - z) < 14
        )
    );
    const lanes = safeLanes.length ? safeLanes : [0, 1, 2];
    const lane = lanes[Math.floor(Math.random() * lanes.length)];
    spawnMagnetPickup(lane, z);
}

function createBootModel(showArrow = true) {
    const boot = new THREE.Group();

    const sole = new THREE.Mesh(bootGeometries.sole, bootMaterials.sole);
    sole.position.set(0, 0.09, 0.1);
    sole.castShadow = true;
    boot.add(sole);

    const toe = new THREE.Mesh(bootGeometries.toe, bootMaterials.upper);
    toe.position.set(0, 0.26, 0.2);
    toe.castShadow = true;
    boot.add(toe);

    const shaft = new THREE.Mesh(bootGeometries.shaft, bootMaterials.shaft);
    shaft.position.set(0, 0.5, -0.06);
    shaft.castShadow = true;
    boot.add(shaft);

    if (showArrow) {
        const arrow = new THREE.Mesh(bootArrowGeometry, bootMaterials.arrow);
        arrow.position.set(0, 0.5, -0.24);
        boot.add(arrow);
    }
    return boot;
}

function createBootPickup(lane, z) {
    const pickup = new THREE.Group();

    for (const side of [-1, 1]) {
        const boot = createBootModel();
        boot.position.x = side * 0.24;
        boot.rotation.y = side * 0.12;
        pickup.add(boot);
    }

    pickup.position.set(playerOriginX + lanePositions[lane], 0.55, z);
    pickup.userData.lane = lane;
    pickup.userData.phase = Math.random() * Math.PI * 2;
    scene.add(pickup);
    bootPickups.push(pickup);
}

function spawnBoots(z) {
    const safeLanes = [0, 1, 2].filter(lane =>
        !obstacles.some(obstacle =>
            obstacle.userData.lane === lane && Math.abs(obstacle.position.z - z) < 14
        )
    );
    const lanes = safeLanes.length ? safeLanes : [0, 1, 2];
    const lane = lanes[Math.floor(Math.random() * lanes.length)];
    createBootPickup(lane, z);
}

function spawnCoinRow(z) {
    const safeLanes = [0, 1, 2].filter(lane =>
        !obstacles.some(obstacle =>
            obstacle.userData.lane === lane && Math.abs(obstacle.position.z - z) < 11
        )
    );
    const sideLanes = safeLanes.filter(lane => lane !== 1);
    const sideRow = Math.random() < 0.45 && sideLanes.length > 0;
    const lanes = sideRow
        ? sideLanes
        : safeLanes.length ? safeLanes : [0, 1, 2];
    const lane = lanes[Math.floor(Math.random() * lanes.length)];
    const sideOffset = sideRow ? Math.sign(lanePositions[lane]) * 0.8 : 0;

    for (let i = 0; i < 4; i++) {
        const coin = new THREE.Group();
        const base = new THREE.Mesh(coinGeometry, coinMaterial);
        base.rotation.x = Math.PI / 2;
        base.castShadow = true;
        coin.add(base);

        const face = new THREE.Mesh(coinFaceGeometry, coinFaceMaterial);
        face.rotation.x = Math.PI / 2;
        face.position.z = -0.075;
        face.castShadow = true;
        coin.add(face);

        const rim = new THREE.Mesh(coinRimGeometry, coinRimMaterial);
        rim.position.z = -0.09;
        coin.add(rim);

        const star = new THREE.Mesh(coinStarGeometry, coinStarMaterial);
        star.rotation.y = Math.PI;
        star.position.z = -0.088;
        star.castShadow = true;
        coin.add(star);

        coin.position.set(
            playerOriginX + lanePositions[lane] + sideOffset,
            1,
            z + i * 2.2
        );
        coin.rotation.z = -0.12;
        coin.userData.lane = lane;
        coin.userData.phase = Math.random() * Math.PI * 2;
        scene.add(coin);
        coins.push(coin);
    }
}

function removeObstacle(obstacle) {
    scene.remove(obstacle);
    if (obstacle.userData.type === 'slide') {
        obstacle.traverse(obj => {
            if (obj.isMesh) obj.geometry.dispose();
        });
    }
}

function restartGame() {
    for (const obstacle of obstacles) removeObstacle(obstacle);
    obstacles.length = 0;
    for (const coin of coins) scene.remove(coin);
    coins.length = 0;
    for (const magnet of magnetPickups) scene.remove(magnet);
    magnetPickups.length = 0;
    for (const boot of bootPickups) scene.remove(boot);
    bootPickups.length = 0;
    laneIndex = 1;
    speed = 10;
    farthestDistance = 0;
    magnetTimer = 0;
    updateMagnetStatus();
    bootTimer = 0;
    updateBootStatus();
    gameOver = false;
    jumpVelocity = 0;
    grounded = true;
    ridingCar = null;
    rideOffsetZ = 0;
    slideTimer = 0;
    slideWeight = 0;
    player.scale.y = playerBaseScale;
    player.rotation.x = 0;
    player.position.set(playerOriginX, 0, playerOriginZ);
    nextSpawnZ = player.position.z + 30;
    nextCoinZ = player.position.z + 16;
    nextMovingCarZ = player.position.z + movingCarStartDistance;
    nextMagnetZ = player.position.z + magnetStartDistance;
    nextBootZ = player.position.z + bootStartDistance;
    resetCitySegments();
    player.rotation.set(0, 0, 0);
    scoreElement.textContent = '0';
    coinCount = 0;
    coinCountElement.textContent = '0';
    gameOverElement.hidden = true;
}

function moveLane(direction) {
    if (!player || gameOver || ridingCar) return;
    laneIndex = THREE.MathUtils.clamp(laneIndex + direction, 0, 2);
}

function startJump() {
    if (!player || gameOver || !grounded || slideTimer > 0 || slideWeight > 0.05) return;
    if (ridingCar) {
        ridingCar = null;
        rideOffsetZ = 0;
    }
    jumpVelocity = bootTimer > 0 ? 21.3 : 15.2;
    grounded = false;
}

function startSlide() {
    if (!player || gameOver || !grounded || ridingCar) return;
    slideTimer = 0.9;
}

function updateLoadingState() {
    if (player && policeCarTemplate) {
        document.getElementById('loading').remove();
    }
}

const runAxis = new THREE.Vector3(1, 0, 0);
const runOffset = new THREE.Quaternion();
const runTarget = new THREE.Quaternion();
const idleTarget = new THREE.Quaternion();
const handsUpTarget = new THREE.Quaternion();
const poseTarget = new THREE.Quaternion();
const idlePoseRotations = {
    LeftShoulder: [1.222, 0, -1.477],
    RightShoulder: [1.242, 0, 1.485],
    LeftArm: [0, 0, -1.048],
    RightArm: [0, 0, 1.06],
    LeftElbow: [-0.595, 0, -3.123],
    RightElbow: [-0.596, 0, 2.907]
};
const handsUpPoseRotations = {
    LeftShoulder: [0.657, 0, -0.233],
    RightShoulder: [0.613, 0, 0.247],
    LeftArm: [0, 0, 1.55],
    RightArm: [0, 0, -1.626],
    LeftElbow: [0.047, 0, 0.413],
    RightElbow: [0.04, 0, -0.351]
};

const loader = new GLTFLoader();

loader.load(
    './assets/police-car-caprice-1978.glb',
    (gltf) => {
        policeCarTemplate = gltf.scene;
        policeCarTemplate.traverse(obj => {
            if (obj.isMesh) {
                obj.castShadow = true;
                obj.receiveShadow = true;
            }
        });
        updateLoadingState();
    },
    undefined,
    error => {
        document.getElementById('loading').textContent =
            'Fehler beim Laden! Prüfe assets/police-car-caprice-1978.glb.';
        console.error(error);
    }
);

loader.load(
    './assets/cop.glb',
    (gltf) => {
        player = gltf.scene;

        const bounds = new THREE.Box3().setFromObject(player);
        const size = bounds.getSize(new THREE.Vector3());

        player.scale.setScalar(0.85 / (size.y || 1));
        playerBaseScale = player.scale.y;

        const fitted = new THREE.Box3().setFromObject(player);
        const center = fitted.getCenter(new THREE.Vector3());

        player.position.x -= center.x;
        player.position.z -= center.z;
        player.position.y -= fitted.min.y;
        playerOriginX = player.position.x;
        playerOriginZ = player.position.z;
        player.position.x = playerOriginX + lanePositions[laneIndex];
        nextCoinZ = player.position.z + 16;
        nextMovingCarZ = player.position.z + movingCarStartDistance;
        nextMagnetZ = player.position.z + magnetStartDistance;
        nextBootZ = player.position.z + bootStartDistance;
        initializeCity();

        player.traverse(obj => {
            if (obj.isMesh) {
                obj.castShadow = true;
                obj.receiveShadow = true;
            }
        });

        scene.add(player);
        const rightHand = player.getObjectByName('RightHand');
        if (rightHand) {
            equippedMagnet = createMagnetModel();
            equippedMagnet.scale.setScalar(0.22);
            equippedMagnet.position.set(0, 0, 0.04);
            equippedMagnet.visible = false;
            rightHand.add(equippedMagnet);
        } else {
            console.warn('Magnet kann nicht ausgerüstet werden: Knochen RightHand fehlt.');
        }

        for (const footName of ['LeftFoot', 'RightFoot']) {
            const foot = player.getObjectByName(footName);
            if (!foot) {
                console.warn(`Sprungschuh kann nicht ausgerüstet werden: Knochen ${footName} fehlt.`);
                continue;
            }
            const boot = createBootModel(false);
            boot.scale.setScalar(0.22);
            boot.position.set(0, -0.02, 0.06);
            boot.visible = false;
            foot.add(boot);
            equippedBoots.push(boot);
        }

        nextSpawnZ = player.position.z + 30;
        updateLoadingState();

        const runBoneNames = [
            'LeftShoulder', 'RightShoulder',
            'LeftLeg', 'RightLeg', 'LeftKnee', 'RightKnee',
            'LeftArm', 'RightArm', 'LeftElbow', 'RightElbow'
        ];
        const missingRunBones = [];

        for (const name of runBoneNames) {
            const bone = player.getObjectByName(name);

            if (bone) {
                const idleRotation = idlePoseRotations[name] || [0, 0, 0];
                const handsUpRotation = handsUpPoseRotations[name] || idleRotation;
                runBones[name] = {
                    bone,
                    rest: bone.quaternion.clone(),
                    restPosition: bone.position.clone(),
                    restScale: bone.scale.clone(),
                    idlePose: new THREE.Quaternion().setFromEuler(
                        new THREE.Euler(...idleRotation)
                    ),
                    handsUpPose: new THREE.Quaternion().setFromEuler(
                        new THREE.Euler(...handsUpRotation)
                    )
                };
            } else {
                missingRunBones.push(name);
            }
        }

        if (missingRunBones.length) {
            console.warn(`Laufanimation: Knochen fehlen (${missingRunBones.join(', ')}).`);
        }

        if (gltf.animations.length) {
            mixer = new THREE.AnimationMixer(player);
            mixer.clipAction(gltf.animations[0]).play();
        }

    },
    undefined,
    error => {
        document.getElementById('loading').textContent =
            'Fehler beim Laden! Prüfe assets/cop.glb.';
        console.error(error);
    }
);

function updateRunAnimation(dt, isRunning, isHandsUp, isArmsCrossed, isStanding) {
    runWeight = THREE.MathUtils.damp(runWeight, isRunning ? 1 : 0, 10, dt);
    idleFoldWeight = THREE.MathUtils.damp(
        idleFoldWeight,
        isArmsCrossed ? 1 : 0,
        3,
        dt
    );
    handsUpWeight = THREE.MathUtils.damp(
        handsUpWeight,
        isHandsUp && !isRunning ? 1 : 0,
        10,
        dt
    );
    breathWeight = THREE.MathUtils.damp(breathWeight, isStanding ? 1 : 0, 3, dt);

    if (isRunning) {
        runPhase += dt * 10;
    }
    if (isStanding) {
        breathPhase += dt * 1.6;
    }

    const stride = Math.sin(runPhase);
    const breathLift = Math.sin(breathPhase) * 0.018 * breathWeight;
    const poses = {
        LeftLeg: stride * 0.55,
        RightLeg: -stride * 0.55,
        LeftKnee: Math.max(0, -stride) * 0.75,
        RightKnee: Math.max(0, stride) * 0.75,
        LeftArm: -stride * 0.4,
        RightArm: stride * 0.4,
        LeftElbow: 0.22,
        RightElbow: 0.22,
        LeftShoulder: 0,
        RightShoulder: 0
    };

    for (const [name, angle] of Object.entries(poses)) {
        const entry = runBones[name];
        if (!entry) continue;

        if (name === 'LeftShoulder' || name === 'RightShoulder') {
            entry.bone.position.y = entry.restPosition.y + breathLift;
        }

        if (name === 'LeftElbow' || name === 'RightElbow') {
            const foldedWeight = idleFoldWeight * (1 - runWeight) * (1 - handsUpWeight);
            entry.bone.scale.y = entry.restScale.y * (1 + 0.2 * foldedWeight);
        }

        runOffset.setFromAxisAngle(runAxis, angle);
        runTarget.copy(entry.rest).multiply(runOffset);
        idleTarget.copy(entry.rest).multiply(entry.idlePose);
        handsUpTarget.copy(entry.rest).multiply(entry.handsUpPose);
        poseTarget.copy(entry.rest).slerp(idleTarget, idleFoldWeight);
        poseTarget.slerp(handsUpTarget, handsUpWeight);
        entry.bone.quaternion.copy(poseTarget).slerp(runTarget, runWeight);
    }
}

const clock = new THREE.Clock();

window.addEventListener('keydown', e => {
    startBackgroundMusic();

    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) {
        e.preventDefault();
    }

    if (gameOver && ['KeyR', 'Enter', 'Space'].includes(e.code)) {
        restartGame();
        return;
    }
    if (e.repeat) return;
    if (e.code === 'KeyV') {
        instructionsElement.hidden = !instructionsElement.hidden;
        return;
    }
    if (gameOver) return;
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') moveLane(-1);
    if (e.code === 'ArrowRight' || e.code === 'KeyD') moveLane(1);
    if (e.code === 'ArrowUp' || e.code === 'Space') startJump();
    if (e.code === 'ArrowDown' || e.code === 'KeyS') startSlide();
});

let pointerStart = null;
renderer.domElement.addEventListener('pointerdown', e => {
    startBackgroundMusic();
    pointerStart = { x: e.clientX, y: e.clientY, id: e.pointerId };
    renderer.domElement.setPointerCapture(e.pointerId);
});

renderer.domElement.addEventListener('pointerup', e => {
    if (!pointerStart || pointerStart.id !== e.pointerId) return;
    const deltaX = e.clientX - pointerStart.x;
    const deltaY = e.clientY - pointerStart.y;
    if (Math.abs(deltaX) > 30 && Math.abs(deltaX) > Math.abs(deltaY)) {
        moveLane(deltaX < 0 ? -1 : 1);
    } else if (deltaY < -30 && Math.abs(deltaY) > Math.abs(deltaX)) {
        startJump();
    } else if (deltaY > 30 && Math.abs(deltaY) > Math.abs(deltaX)) {
        startSlide();
    }
    pointerStart = null;
});

document.getElementById('restart').addEventListener('click', restartGame);

function animate() {
    requestAnimationFrame(animate);

    const dt = Math.min(clock.getDelta(), 0.04);

    if (mixer) mixer.update(dt);

    if (player && policeCarTemplate) {
        player.position.x = THREE.MathUtils.damp(
            player.position.x,
            playerOriginX + lanePositions[laneIndex],
            12,
            dt
        );

        if (!gameOver) {
            magnetTimer = Math.max(0, magnetTimer - dt);
            updateMagnetStatus();
            bootTimer = Math.max(0, bootTimer - dt);
            updateBootStatus();
            speed = 10 + 20 * (1 - Math.exp(-farthestDistance / 500));
            player.position.z += speed * dt;
            const spawnHorizonZ = playerOriginZ
                + Math.max(farthestDistance, player.position.z - playerOriginZ)
                + 90;
            slideTimer = Math.max(0, slideTimer - dt);
            slideWeight = THREE.MathUtils.damp(slideWeight, slideTimer > 0 ? 1 : 0, 16, dt);
            player.rotation.x = slideWeight * Math.PI / 2;

            while (nextSpawnZ < spawnHorizonZ) {
                spawnObstacleRow(nextSpawnZ);
                nextSpawnZ += 24 + speed * 0.65 + Math.random() * 8;
            }
            while (nextMovingCarZ < spawnHorizonZ) {
                const movingCarZ = Math.max(nextMovingCarZ, player.position.z + 45);
                spawnMovingPoliceCar(movingCarZ);
                nextMovingCarZ = movingCarZ + 240 + Math.random() * 160;
            }
            while (nextMagnetZ < spawnHorizonZ) {
                const magnetZ = Math.max(nextMagnetZ, player.position.z + 45);
                spawnMagnet(magnetZ);
                nextMagnetZ = magnetZ + 260 + Math.random() * 160;
            }
            while (nextBootZ < spawnHorizonZ) {
                const bootZ = Math.max(nextBootZ, player.position.z + 45);
                spawnBoots(bootZ);
                nextBootZ = bootZ + 300 + Math.random() * 180;
            }

            for (const obstacle of obstacles) {
                if (obstacle.userData.type === 'movingCar') {
                    obstacle.position.z += obstacle.userData.speed * dt;
                }
            }
            for (const magnet of magnetPickups) {
                magnet.position.y = 1.35 + Math.sin(clock.elapsedTime * 3 + magnet.userData.phase) * 0.12;
                magnet.rotation.z = Math.sin(clock.elapsedTime * 2 + magnet.userData.phase) * 0.12;
            }
            for (const boot of bootPickups) {
                boot.position.y = 0.55 + Math.sin(clock.elapsedTime * 3 + boot.userData.phase) * 0.1;
                boot.rotation.z = Math.sin(clock.elapsedTime * 2 + boot.userData.phase) * 0.1;
            }

            if (ridingCar && obstacles.includes(ridingCar)) {
                player.position.z = ridingCar.position.z + rideOffsetZ;
                player.position.y = movingCarRoofHeight;
                grounded = true;
            } else if (ridingCar) {
                ridingCar = null;
                grounded = false;
            }

            if (grounded && !ridingCar) {
                player.position.y = slideWeight * 0.11;
            }
            if (!grounded) {
                const previousY = player.position.y;
                player.position.y += jumpVelocity * dt;
                jumpVelocity -= 36.5 * dt;

                if (jumpVelocity < 0) {
                    const landingCar = obstacles.find(obstacle =>
                        obstacle.userData.type === 'movingCar'
                        && obstacle.userData.lane === laneIndex
                        && Math.abs(obstacle.position.z - player.position.z) < 2.8
                        && previousY >= movingCarRoofHeight
                        && player.position.y <= movingCarRoofHeight
                    );
                    if (landingCar) {
                        player.position.y = movingCarRoofHeight;
                        jumpVelocity = 0;
                        grounded = true;
                        ridingCar = landingCar;
                        rideOffsetZ = player.position.z - landingCar.position.z;
                    }
                }

                if (!grounded && player.position.y <= 0) {
                    player.position.y = 0;
                    jumpVelocity = 0;
                    grounded = true;
                }
            }

            farthestDistance = Math.max(
                farthestDistance,
                player.position.z - playerOriginZ
            );
            while (nextCoinZ < spawnHorizonZ) {
                spawnCoinRow(nextCoinZ);
                nextCoinZ += 18 + Math.random() * 6;
            }

            scoreElement.textContent = String(Math.floor(farthestDistance));
            updateRunAnimation(dt, true, false, false, false);

            for (let i = obstacles.length - 1; i >= 0; i--) {
                const obstacle = obstacles[i];
                const distanceToObstacle = obstacle.position.z - player.position.z;
                const hitByCar = obstacle.userData.type === 'car' && player.position.y < 1.4;
                const hitByMovingCar = obstacle.userData.type === 'movingCar'
                    && obstacle !== ridingCar
                    && player.position.y < movingCarRoofHeight;
                const hitBySlideBarrier = obstacle.userData.type === 'slide' && slideWeight < 0.8;
                const hitByTrafficLight =
                    obstacle.userData.type === 'trafficLight' && slideWeight < 0.8;
                const collisionDistance =
                    obstacle.userData.type === 'slide' || obstacle.userData.type === 'trafficLight'
                        ? 2.45
                        : 2.9;
                if (
                    obstacle.userData.lane === laneIndex
                    && Math.abs(distanceToObstacle) < collisionDistance
                    && (hitByCar || hitByMovingCar || hitBySlideBarrier || hitByTrafficLight)
                ) {
                    gameOver = true;
                    finalScoreElement.textContent = scoreElement.textContent;
                    gameOverElement.hidden = false;
                }
                if (distanceToObstacle < -15 && obstacle !== ridingCar) {
                    removeObstacle(obstacle);
                    obstacles.splice(i, 1);
                }
            }

            for (let i = bootPickups.length - 1; i >= 0; i--) {
                const boot = bootPickups[i];
                const distanceToBoot = boot.position.z - player.position.z;
                if (
                    boot.userData.lane === laneIndex
                    && Math.abs(distanceToBoot) < 1.8
                ) {
                    bootTimer = bootDuration;
                    updateBootStatus();
                    scene.remove(boot);
                    bootPickups.splice(i, 1);
                } else if (distanceToBoot < -20) {
                    scene.remove(boot);
                    bootPickups.splice(i, 1);
                }
            }

            for (let i = magnetPickups.length - 1; i >= 0; i--) {
                const magnet = magnetPickups[i];
                const distanceToMagnet = magnet.position.z - player.position.z;
                if (
                    magnet.userData.lane === laneIndex
                    && Math.abs(distanceToMagnet) < 1.8
                ) {
                    magnetTimer = magnetDuration;
                    updateMagnetStatus();
                    scene.remove(magnet);
                    magnetPickups.splice(i, 1);
                } else if (distanceToMagnet < -20) {
                    scene.remove(magnet);
                    magnetPickups.splice(i, 1);
                }
            }

            for (let i = coins.length - 1; i >= 0; i--) {
                const coin = coins[i];
                coin.rotation.y = Math.sin(clock.elapsedTime * 2 + coin.userData.phase) * 0.16;
                coin.rotation.z = -0.12
                    + Math.sin(clock.elapsedTime * 1.5 + coin.userData.phase) * 0.08;
                let distanceToCoin = coin.position.z - player.position.z;
                if (magnetTimer > 0 && distanceToCoin > -1 && distanceToCoin < 40) {
                    coin.position.x = THREE.MathUtils.damp(
                        coin.position.x,
                        player.position.x,
                        7,
                        dt
                    );
                    coin.position.z = THREE.MathUtils.damp(
                        coin.position.z,
                        player.position.z,
                        7,
                        dt
                    );
                    distanceToCoin = coin.position.z - player.position.z;
                }

                const collectedInLane =
                    coin.userData.lane === laneIndex && Math.abs(distanceToCoin) < 1.5;
                const collectedByMagnet = magnetTimer > 0
                    && Math.abs(coin.position.x - player.position.x) < 0.7
                    && Math.abs(distanceToCoin) < 1.5;
                if (collectedInLane || collectedByMagnet) {
                    coinCount++;
                    coinCountElement.textContent = String(coinCount);
                    playCoinPickupSound();
                    scene.remove(coin);
                    coins.splice(i, 1);
                } else if (distanceToCoin < -100) {
                    scene.remove(coin);
                    coins.splice(i, 1);
                }
            }

            if (gameOver) {
                finalCoinsElement.textContent = String(coinCount);
            }
        }

        road.position.set(playerOriginX, 0.02, player.position.z + 150);
        ground.position.z = player.position.z + 150;
        for (let i = 0; i < sidewalks.length; i++) {
            const side = i === 0 ? -1 : 1;
            sidewalks[i].position.set(
                playerOriginX + side * 7.5,
                0.025,
                player.position.z + 150
            );
            curbs[i].position.set(
                playerOriginX + side * 6.08,
                0.06,
                player.position.z + 150
            );
        }
        const markerOffset = player.position.z % 12;
        for (const { mesh, index, x } of laneMarkers) {
            mesh.position.set(
                playerOriginX + x,
                0.035,
                player.position.z + index * 12 - 300 - markerOffset
            );
        }
        updateCity(player.position.z);

        const cameraPosition = new THREE.Vector3(
            player.position.x,
            4.8 + player.position.y * 0.5,
            player.position.z - 13
        );
        camera.position.lerp(cameraPosition, 1 - Math.exp(-5 * dt));
        camera.lookAt(
            player.position.x * 0.35 + playerOriginX * 0.65,
            1 + player.position.y * 0.5,
            player.position.z + 8.5
        );
    }

    renderer.render(scene, camera);
}

animate();

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});
