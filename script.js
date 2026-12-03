
const GEOJSON_URL =
  "https://raw.githubusercontent.com/smartnews-smri/japan-topography/main/data/municipality/geojson/s0001/N03-21_210101.json";

const SAVE_KEY = "municipality-conquest-game-v2";

const players = ["A", "B", "C"];

let map;
let municipalityLayer;
let selectedFeature = null;
let selectedLayer = null;
let selectedKey = null;
let owners = {};
let currentTurn = 0;
let cities = [];

const $ = id => document.getElementById(id);

function getKey(feature) {
  const p = feature.properties || {};
  const prefecture = p.N03_001 || "";
  const name = p.N03_004 || p.N03_003 || p.N03_002 || "名称不明";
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

function saveGame() {
  localStorage.setItem(SAVE_KEY, JSON.stringify({
    owners,
    currentTurn
  }));
}

function loadGame() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY) || "{}");
    owners = saved.owners || {};
    currentTurn = Number.isInteger(saved.currentTurn)
      ? saved.currentTurn % 3
      : 0;
  } catch (error) {
    owners = {};
    currentTurn = 0;
  }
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
  const isSelected = selectedKey === getKey(feature);

  return {
    color: isSelected ? "#facc15" : "#475569",
    weight: isSelected ? 3 : 0.7,
    fillColor: getColor(getOwner(feature)),
    fillOpacity: 0.8
  };
}

function updateScreen() {
  const player = players[currentTurn];

  $("turnDisplay").textContent = "プレイヤー" + player;

  const turnColors = {
    A: "#2563eb",
    B: "#dc2626",
    C: "#16a34a"
  };

  $("turnDisplay").style.background = turnColors[player];

  $("countA").textContent =
    Object.values(owners).filter(x => x === "A").length;

  $("countB").textContent =
    Object.values(owners).filter(x => x === "B").length;

  $("countC").textContent =
    Object.values(owners).filter(x => x === "C").length;

  if (municipalityLayer) {
    municipalityLayer.setStyle(featureStyle);
  }

  updateDetails();
}

function updateDetails() {
  if (!selectedFeature) {
    $("detail").textContent = "地図上の自治体を選択してください。";
    $("captureButton").disabled = true;
    return;
  }

  const name = getName(selectedFeature);
  const prefecture = getPrefecture(selectedFeature);
  const owner = getOwner(selectedFeature);
  const city = cities.find(c =>
    (c.name || c.name_ja) === name
  );

  $("detail").textContent =
    prefecture + " " + name +
    " ／ 所有者：" + (owner || "中立") +
    (city ? " ／ 統計データ登録あり" : " ／ 統計データ未登録");

  $("captureButton").disabled = Boolean(owner);
}

function selectMunicipality(feature, layer) {
  selectedFeature = feature;
  selectedLayer = layer;
  selectedKey = getKey(feature);

  $("actionMessage").textContent = "";
  updateScreen();
}

function captureSelected() {
  if (!selectedFeature) {
    $("actionMessage").textContent = "自治体を選択してください。";
    return;
  }

  const key = selectedKey;

  if (owners[key]) {
    $("actionMessage").textContent =
      "この自治体はすでに所有されています。";
    return;
  }

  const player = players[currentTurn];

  owners[key] = player;

  saveGame();

  $("actionMessage").textContent =
    "プレイヤー" + player + "が" +
    getName(selectedFeature) + "を獲得しました！";

  // 獲得後は次のプレイヤーへ
  currentTurn = (currentTurn + 1) % 3;

  saveGame();
  updateScreen();
}

async function loadCities() {
  try {
    const response = await fetch("./data/cities.json");

    if (!response.ok) {
      throw new Error("都市データを取得できません");
    }

    const data = await response.json();

    cities = Array.isArray(data)
      ? data
      : (data.cities || []);

  } catch (error) {
    console.warn("都市データは未登録です", error);
    cities = [];
  }
}

async function loadMap() {
  if (!window.L) {
    $("mapStatus").textContent =
      "地図ライブラリを読み込めませんでした。";
    return;
  }

  // Canvasで境界線を描画して負荷を軽減
  map = L.map("map", {
    preferCanvas: true,
    zoomControl: true
  }).setView([36.5, 137.5], 5);

  L.tileLayer(
    "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 18
    }
  ).addTo(map);

  $("mapStatus").textContent =
    "背景地図を表示しました。自治体境界を読み込んでいます...";

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);

    let response;

    try {
      response = await fetch(GEOJSON_URL, {
        signal: controller.signal
      });
    } finally {
      clearTimeout(timeout);
    }

    if (!response.ok) {
      throw new Error("地図データ取得エラー：" + response.status);
    }

    const geojson = await response.json();

    $("mapStatus").textContent =
      "自治体の境界を描画しています...";

    const renderer = L.canvas({ padding: 0.5 });

    municipalityLayer = L.geoJSON(geojson, {
      renderer: renderer,
      style: featureStyle,

      onEachFeature: (feature, layer) => {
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
      "全国の自治体境界を表示しました！";

    updateScreen();

  } catch (error) {
    console.error(error);

    $("mapStatus").textContent =
      error.name === "AbortError"
        ? "地図データの読み込みが60秒でタイムアウトしました。"
        : "自治体境界の読み込みに失敗しました。ページを再読み込みしてください。";
  }
}

$("captureButton").addEventListener("click", captureSelected);

$("resetButton").addEventListener("click", () => {
  const confirmed = confirm(
    "全プレイヤーの領土とターンをリセットしますか？"
  );

  if (!confirmed) return;

  owners = {};
  currentTurn = 0;
  selectedFeature = null;
  selectedLayer = null;
  selectedKey = null;

  saveGame();

  $("actionMessage").textContent = "ゲームをリセットしました。";

  updateScreen();
});

async function startGame() {
  loadGame();
  await loadCities();
  await loadMap();
  updateScreen();
}

startGame();
