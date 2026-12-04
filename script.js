
const GEOJSON_URL =
  "https://raw.githubusercontent.com/smartnews-smri/japan-topography/main/data/municipality/geojson/s0001/N03-21_210101.json";

const SAVE_KEY = "municipality-conquest-game-v3";
const PLAYERS = ["A", "B", "C"];
const INITIAL_TERRITORIES = 5;

let map;
let municipalityLayer;
let selectedFeature = null;
let selectedLayer = null;
let selectedKey = null;

let owners = {};
let currentTurn = 0;
let setupCounts = { A: 0, B: 0, C: 0 };
let setupComplete = false;

let featureByKey = {};
let cities = [];

const $ = id => document.getElementById(id);

function getKey(feature) {
  const p = feature.properties || {};
  const prefecture = p.N03_001 || "";
  const name =
    p.N03_004 || p.N03_003 || p.N03_002 || "名称不明";

  return prefecture + "_" + name;
}

function getName(feature) {
  const p = feature.properties || {};

  return p.N03_004 || p.N03_003 || p.N03_002 || "名称不明";
}

function getPrefecture(feature) {
  const p = feature.properties || {};
  return p.N03_001 || "";
}

function getOwner(feature) {
  return owners[getKey(feature)] || "";
}

function getColor(owner) {
  if (owner === "A") return "#2563eb";
  if (owner === "B") return "#dc2626";
  if (owner === "C") return "#16a34a";
  return "#cbd5e1";
}

function featureStyle(feature) {
  const selected = selectedKey === getKey(feature);

  return {
    color: selected ? "#facc15" : "#475569",
    weight: selected ? 3 : 0.7,
    fillColor: getColor(getOwner(feature)),
    fillOpacity: 0.8
  };
}

function saveGame() {
  localStorage.setItem(SAVE_KEY, JSON.stringify({
    owners,
    currentTurn,
    setupCounts,
    setupComplete
  }));
}

function loadGame() {
  try {
    const saved = JSON.parse(
      localStorage.getItem(SAVE_KEY) || "{}"
    );

    owners = saved.owners || {};
    currentTurn = Number.isInteger(saved.currentTurn)
      ? saved.currentTurn % 3
      : 0;

    setupCounts = {
      A: saved.setupCounts?.A || 0,
      B: saved.setupCounts?.B || 0,
      C: saved.setupCounts?.C || 0
    };

    setupComplete = saved.setupComplete === true;

  } catch (error) {
    owners = {};
    currentTurn = 0;
    setupCounts = { A: 0, B: 0, C: 0 };
    setupComplete = false;
  }
}

function countTerritories(player) {
  return Object.values(owners).filter(
    owner => owner === player
  ).length;
}

function isAdjacentToPlayer(feature, player) {
  if (!window.turf || !turf.booleanIntersects) {
    return false;
  }

  for (const [key, ownedFeature] of Object.entries(featureByKey)) {
    if (owners[key] !== player) continue;
    if (key === getKey(feature)) continue;

    try {
      if (turf.booleanIntersects(feature, ownedFeature)) {
        return true;
      }
    } catch (error) {
      console.warn("隣接判定エラー", error);
    }
  }

  return false;
}

function canCapture(feature) {
  const key = getKey(feature);

  if (owners[key]) return false;

  // 初期領土の配置中は、どこでも選択可能
  if (!setupComplete) return true;

  // 通常ターンは自分の領土に隣接する場所だけ
  return isAdjacentToPlayer(feature, PLAYERS[currentTurn]);
}

function updateDetails() {
  const button = $("captureButton");

  if (!selectedFeature) {
    $("detail").textContent =
      "地図上の自治体を選択してください。";
    button.disabled = true;
    return;
  }

  const name = getName(selectedFeature);
  const prefecture = getPrefecture(selectedFeature);
  const owner = getOwner(selectedFeature);
  const player = PLAYERS[currentTurn];

  let message = prefecture + " " + name;
  message += " ／ 所有者：" + (owner || "中立");

  if (!setupComplete) {
    message += " ／ 初期領土配置中";
  } else if (!owner && isAdjacentToPlayer(selectedFeature, player)) {
    message += " ／ 隣接条件クリア";
  } else if (!owner) {
    message += " ／ 自分の領土に隣接していません";
  }

  $("detail").textContent = message;
  button.disabled = !canCapture(selectedFeature);

  button.textContent = setupComplete
    ? "この自治体を獲得する"
    : "初期領土として確保する";
}

function updateScreen() {
  const player = PLAYERS[currentTurn];

  const colors = {
    A: "#2563eb",
    B: "#dc2626",
    C: "#16a34a"
  };

  if (!setupComplete) {
    $("turnDisplay").textContent =
      "初期領土配置：プレイヤー" + player;

    $("turnDisplay").style.background = colors[player];

    $("actionMessage").textContent =
      "各プレイヤーはあと" +
      (INITIAL_TERRITORIES - setupCounts[player]) +
      "自治体を確保できます。";
  } else {
    $("turnDisplay").textContent =
      "プレイヤー" + player + "のターン";

    $("turnDisplay").style.background = colors[player];

    $("actionMessage").textContent =
      "自分の領土に隣接する中立自治体を選択してください。";
  }

  $("countA").textContent = countTerritories("A");
  $("countB").textContent = countTerritories("B");
  $("countC").textContent = countTerritories("C");

  if (municipalityLayer) {
    municipalityLayer.setStyle(featureStyle);
  }

  updateDetails();
}

function selectMunicipality(feature, layer) {
  selectedFeature = feature;
  selectedLayer = layer;
  selectedKey = getKey(feature);

  updateScreen();
}

function captureSelected() {
  if (!selectedFeature) return;

  const key = selectedKey;
  const player = PLAYERS[currentTurn];

  if (owners[key]) {
    alert("この自治体はすでに所有されています。");
    return;
  }

  if (!canCapture(selectedFeature)) {
    alert("自分の領土に隣接する自治体だけ獲得できます。");
    return;
  }

  owners[key] = player;

  if (!setupComplete) {
    setupCounts[player]++;

    if (
      PLAYERS.every(
        p => setupCounts[p] >= INITIAL_TERRITORIES
      )
    ) {
      setupComplete = true;
      $("actionMessage").textContent =
        "初期領土の配置完了！通常の陣取りを開始します。";
    }
  }

  currentTurn = (currentTurn + 1) % 3;

  saveGame();
  updateScreen();
}

async function loadCities() {
  try {
    const response = await fetch("./data/cities.json");

    if (!response.ok) throw new Error("都市データ取得エラー");

    const data = await response.json();

    cities = Array.isArray(data)
      ? data
      : (data.cities || []);

  } catch (error) {
    console.warn("統計データは未登録です", error);
    cities = [];
  }
}

async function loadMap() {
  if (!window.L) {
    $("mapStatus").textContent =
      "Leafletを読み込めませんでした。";
    return;
  }

  if (!window.turf) {
    $("mapStatus").textContent =
      "隣接判定ライブラリを読み込めませんでした。";
    return;
  }

  map = L.map("map", {
    preferCanvas: true
  }).setView([36.5, 137.5], 5);

  L.tileLayer(
    "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 18
    }
  ).addTo(map);

  try {
    $("mapStatus").textContent =
      "自治体境界を読み込んでいます...";

    const response = await fetch(GEOJSON_URL);

    if (!response.ok) {
      throw new Error("地図データ取得エラー：" + response.status);
    }

    const geojson = await response.json();

    municipalityLayer = L.geoJSON(geojson, {
      renderer: L.canvas(),
      style: featureStyle,

      onEachFeature: (feature, layer) => {
        const key = getKey(feature);

        featureByKey[key] = feature;

        layer.on("click", () => {
          if (selectedLayer) {
            municipalityLayer.resetStyle(selectedLayer);
          }

          selectMunicipality(feature, layer);
        });
      }
    }).addTo(map);

    const bounds = municipalityLayer.getBounds();

    if (bounds.isValid()) {
      map.fitBounds(bounds);
    }

    $("mapStatus").textContent =
      "地図の準備ができました。自治体を選択してください。";

    updateScreen();

  } catch (error) {
    console.error(error);

    $("mapStatus").textContent =
      "地図の読み込みに失敗しました：" + error.message;
  }
}

$("captureButton").addEventListener(
  "click",
  captureSelected
);

$("resetButton").addEventListener("click", () => {
  if (!confirm("領土・ターン・初期配置をすべてリセットしますか？")) {
    return;
  }

  owners = {};
  currentTurn = 0;
  setupCounts = { A: 0, B: 0, C: 0 };
  setupComplete = false;

  selectedFeature = null;
  selectedLayer = null;
  selectedKey = null;

  saveGame();
  updateScreen();
});

async function startGame() {
  loadGame();
  await loadCities();
  await loadMap();
  updateScreen();
}

startGame();
