
const GEOJSON_URL =
  "https://raw.githubusercontent.com/smartnews-smri/japan-topography/main/data/municipality/geojson/s0001/N03-21_210101.json";

const SAVE_KEY = "municipality-conquest-game-v4";
const PLAYERS = ["A", "B", "C"];
const INITIAL_TERRITORIES = 5;
const REQUIRED_STATS = 1; // 欠測は補完せず、1項目以上の実測値があれば候補に含める
const SEARCH_ATTEMPTS = 60;

let map;
let mapReady = false;
let municipalityLayer;
let selectedFeature = null;
let selectedLayer = null;
let selectedKey = null;

let owners = {};
let currentTurn = 0;
let setupComplete = false;
let gameFinished = false;

let featureByKey = {};
let cities = [];
let criteria = [];
let cityScores = {};
let candidates = [];
let boundaryByKey = {};
let bboxByKey = {};
let adjacencyCache = {};

// ---------- 基本情報 ----------

const $ = id => document.getElementById(id);

function getKey(feature) {
  const p = feature.properties || {};

  // 国土交通省の行政区域コードを使用
  const code = String(p.N03_007 || "").trim();

  if (code) return code;

  // コードがない場合の予備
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
  return (feature.properties || {}).N03_001 || "";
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

// ---------- 保存・読み込み ----------

function saveGame() {
  localStorage.setItem(SAVE_KEY, JSON.stringify({
    owners,
    currentTurn,
    setupComplete,
    gameFinished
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
    setupComplete = saved.setupComplete === true;
    gameFinished = saved.gameFinished === true;
  } catch (error) {
    owners = {};
    currentTurn = 0;
    setupComplete = false;
    gameFinished = false;
  }
}

function countTerritories(player) {
  return Object.values(owners).filter(
    owner => owner === player
  ).length;
}

// ---------- 都市力計算 ----------

async function loadCities() {
  const [cityResponse, criteriaResponse] = await Promise.all([
    fetch("./data/cities.json"),
    fetch("./data/criteria.json")
  ]);

  if (!cityResponse.ok || !criteriaResponse.ok) {
    throw new Error("都市データまたは評価項目を読み込めません。");
  }

  const cityData = await cityResponse.json();
  const criteriaData = await criteriaResponse.json();

  cities = Array.isArray(cityData)
    ? cityData
    : (cityData.cities || []);

  criteria = criteriaData.criteria || [];

  if (criteria.length !== 19) {
    throw new Error("criteria.json の評価項目が19項目ではありません。");
  }

  if (cities.length === 0) {
    throw new Error("cities.json に自治体データがありません。");
  }

  const codes = cities.map(city => String(city.code || "").trim());
  const uniqueCodes = new Set(codes);
  if (uniqueCodes.size !== codes.length) {
    throw new Error("cities.json に重複した自治体コードがあります。");
  }
  if (codes.some(code => !/^\d{5}$/.test(code))) {
    throw new Error("5桁の自治体コードではないデータがあります。");
  }

  calculateCityScores();
}

function calculateCityScores() {
  cityScores = {};

const records = cities.map(city => ({
  key: String(city.code || "").trim(),
  values: city.values || {}
})).filter(record => record.key !== "");


  const normalized = {};

  for (const criterion of criteria) {
    const id = criterion.id;

    const valid = records
      .filter(record => {
        const raw = record.values[id];
        return raw !== null && raw !== undefined && raw !== "" && Number.isFinite(Number(raw));
      })
      .map(record => ({
        key: record.key,
        value: Number(record.values[id])
      }));

    if (valid.length === 0) continue;

    valid.sort((a, b) => a.value - b.value);

    const denominator = Math.max(1, valid.length - 1);

    // 同じ値は同順位（平均順位）として扱い、並び順による不公平を防ぐ
    let start = 0;
    while (start < valid.length) {
      let end = start;
      while (end + 1 < valid.length && valid[end + 1].value === valid[start].value) end++;
      const averageRank = (start + end) / 2;
      const percentile = valid.length === 1 ? 50 : (averageRank / denominator) * 100;
      let score = criterion.direction === "higher" ? percentile : 100 - percentile;
      for (let index = start; index <= end; index++) {
        const key = valid[index].key;
        if (!normalized[key]) normalized[key] = [];
        normalized[key].push(score);
      }
      start = end + 1;
    }
  }

  for (const record of records) {
    const scores = normalized[record.key] || [];

    if (scores.length < REQUIRED_STATS) continue;

    cityScores[record.key] =
      scores.reduce((sum, value) => sum + value, 0) / scores.length;
  }
}

// ---------- 隣接判定 ----------

function prepareBoundaries() {
  boundaryByKey = {};
  bboxByKey = {};
  adjacencyCache = {};

  for (const [key, feature] of Object.entries(featureByKey)) {
    try {
      boundaryByKey[key] = turf.polygonToLine(feature);
      bboxByKey[key] = turf.bbox(feature);
    } catch (error) {
      console.warn("境界データ作成エラー:", key, error);
    }
  }
}

function boxesMayTouch(a, b) {
  if (!a || !b) return false;

  const epsilon = 0.00001;

  return !(
    a[2] < b[0] - epsilon ||
    b[2] < a[0] - epsilon ||
    a[3] < b[1] - epsilon ||
    b[3] < a[1] - epsilon
  );
}

function areAdjacent(keyA, keyB) {
  if (keyA === keyB) return false;

  const cacheKey = [keyA, keyB].sort().join("|||");

  if (adjacencyCache[cacheKey] !== undefined) {
    return adjacencyCache[cacheKey];
  }

  const boundaryA = boundaryByKey[keyA];
  const boundaryB = boundaryByKey[keyB];

  if (
    !boundaryA ||
    !boundaryB ||
    !boxesMayTouch(bboxByKey[keyA], bboxByKey[keyB])
  ) {
    adjacencyCache[cacheKey] = false;
    return false;
  }

  try {
    const overlap = turf.lineOverlap(
      boundaryA,
      boundaryB,
      { tolerance: 0.01 }
    );

    const length = turf.length(overlap, {
      units: "kilometers"
    });

    // 点で触れているだけの場合は隣接とみなさない
    const result = length > 0.02;
    adjacencyCache[cacheKey] = result;
    return result;
  } catch (error) {
    console.warn("隣接判定エラー:", error);
    adjacencyCache[cacheKey] = false;
    return false;
  }
}

function isAdjacentToPlayer(feature, player) {
  const key = getKey(feature);

  for (const [ownedKey, owner] of Object.entries(owners)) {
    if (owner !== player || ownedKey === key) continue;

    if (areAdjacent(key, ownedKey)) return true;
  }

  return false;
}

// ---------- 初期配置の自動抽選 ----------

function randomItem(array) {
  return array[Math.floor(Math.random() * array.length)];
}

function growTeam(seed, used, targetTotal) {
  const team = [seed];
  const teamKeys = new Set([seed.key]);
  let total = seed.score;

  while (team.length < INITIAL_TERRITORIES) {
    const frontier = [];

    for (const candidate of candidates) {
      if (used.has(candidate.key) || teamKeys.has(candidate.key)) {
        continue;
      }

      const adjacent = team.some(member =>
        areAdjacent(candidate.key, member.key)
      );

      if (adjacent) frontier.push(candidate);
    }

    if (frontier.length === 0) return null;

    const remaining = INITIAL_TERRITORIES - team.length;
    const desiredScore = (targetTotal - total) / remaining;

    frontier.sort((a, b) =>
      Math.abs(a.score - desiredScore) -
      Math.abs(b.score - desiredScore)
    );

    // 上位候補からランダムに選び、配置に変化を持たせる
    const choicePool = frontier.slice(
      0,
      Math.min(7, frontier.length)
    );

    const chosen = randomItem(choicePool);

    team.push(chosen);
    teamKeys.add(chosen.key);
    total += chosen.score;
  }

  return { team, total };
}

function createBalancedSetup() {
  candidates = Object.entries(cityScores)
    .filter(([key, score]) =>
      featureByKey[key] &&
      Number.isFinite(score) &&
      boundaryByKey[key]
    )
    .map(([key, score]) => ({
      key,
      feature: featureByKey[key],
      score
    }));

  if (candidates.length < 15) {
    throw new Error(
      "初期配置に必要な自治体データが不足しています。"
    );
  }

  const averageScore =
    candidates.reduce((sum, item) => sum + item.score, 0) /
    candidates.length;

  const targetTotal = averageScore * INITIAL_TERRITORIES;

  let bestSetup = null;
  let bestDifference = Infinity;

  for (let attempt = 0; attempt < SEARCH_ATTEMPTS; attempt++) {
    const used = new Set();
    const teams = [];
    let failed = false;

    for (const player of PLAYERS) {
      const available = candidates.filter(
        candidate => !used.has(candidate.key)
      );

      if (available.length === 0) {
        failed = true;
        break;
      }

      const seed = randomItem(available);
      const result = growTeam(seed, used, targetTotal);

      if (!result) {
        failed = true;
        break;
      }

      result.team.forEach(item => used.add(item.key));
      teams.push(result);
    }

    if (failed || teams.length !== 3) continue;

    const totals = teams.map(team => team.total);
    const difference = Math.max(...totals) - Math.min(...totals);

    if (difference < bestDifference) {
      bestDifference = difference;
      bestSetup = teams;
    }
  }

  if (!bestSetup) {
    throw new Error(
      "隣接する5自治体の組み合わせを作れませんでした。"
    );
  }

  owners = {};

  bestSetup.forEach((team, index) => {
    const player = PLAYERS[index];

    team.team.forEach(item => {
      owners[item.key] = player;
    });
  });

  currentTurn = 0;
  setupComplete = true;
  gameFinished = false;
  saveGame();

  return bestSetup.map(team => team.total);
}

function autoSetup() {
  if (!mapReady) {
    $("mapStatus").textContent =
      "地図境界を読み込めていないため、初期配置を開始できません。";
    return;
  }
  if (setupComplete || Object.keys(owners).length > 0) return;

  try {
    const totals = createBalancedSetup();

    $("mapStatus").textContent =
      "初期配置完了！A・B・Cに各5自治体を自動配置しました。";

    $("actionMessage").textContent =
      "初期配置完了。通常の陣取りを開始します。";

    console.log("各陣営の都市力合計:", totals);
    updateScreen();
  } catch (error) {
    console.error(error);

    $("mapStatus").textContent =
      "自動配置できません：" + error.message;

    $("actionMessage").textContent =
      "自治体の統計データを確認してください。";
  }
}

// ---------- ゲーム画面 ----------

function canCapture(feature) {
  const key = getKey(feature);

  if (!setupComplete || gameFinished || owners[key]) return false;

  return isAdjacentToPlayer(
    feature,
    PLAYERS[currentTurn]
  );
}

function updateDetails() {
  const button = $("captureButton");
  if (gameFinished) {
    $("detail").textContent = "ゲーム終了：全プレイヤーに獲得可能な自治体がありません。";
    button.disabled = true;
    return;
  }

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
    message += " ／ 初期配置の準備中";
  } else if (!owner && isAdjacentToPlayer(selectedFeature, player)) {
    message += " ／ 境界を共有しています";
  } else if (!owner) {
    message += " ／ 自分の領土と隣接していません";
  }

  $("detail").textContent = message;
  button.disabled = !canCapture(selectedFeature);
  button.textContent = "この自治体を獲得する";
}

function updateScreen() {
  const player = PLAYERS[currentTurn];

  const colors = {
    A: "#2563eb",
    B: "#dc2626",
    C: "#16a34a"
  };

  $("turnDisplay").textContent = gameFinished
    ? "ゲーム終了"
    : setupComplete
      ? "プレイヤー" + player + "のターン"
      : "初期配置の準備中";

  $("turnDisplay").style.background =
    gameFinished ? "#475569" : setupComplete ? colors[player] : "#64748b";

  $("actionMessage").textContent = gameFinished
    ? getFinalResult()
    : setupComplete
      ? "自分の領土と境界を共有する中立自治体を獲得できます。"
      : "統計データを読み込み、自動配置を準備しています。";

  $("countA").textContent = countTerritories("A");
  $("countB").textContent = countTerritories("B");
  $("countC").textContent = countTerritories("C");

  if (municipalityLayer) {
    municipalityLayer.setStyle(featureStyle);
  }

  updateDetails();
}

function hasLegalCapture(player) {
  for (const [key, feature] of Object.entries(featureByKey)) {
    if (!owners[key] && isAdjacentToPlayer(feature, player)) return true;
  }
  return false;
}

function getFinalResult() {
  const counts = PLAYERS.map(player => ({ player, count: countTerritories(player) }));
  const max = Math.max(...counts.map(item => item.count));
  const leaders = counts.filter(item => item.count === max).map(item => "プレイヤー" + item.player);
  return "最終領土数：" + counts.map(item => item.player + " " + item.count + "自治体").join(" ／ ") + "。" + (leaders.length === 1 ? "勝者：" + leaders[0] : "同率首位：" + leaders.join("・"));
}

function advanceToNextPlayablePlayer(startOffset = 1) {
  for (let step = startOffset; step < startOffset + PLAYERS.length; step++) {
    const next = (currentTurn + step) % PLAYERS.length;
    if (hasLegalCapture(PLAYERS[next])) {
      currentTurn = next;
      gameFinished = false;
      return true;
    }
  }
  gameFinished = true;
  return false;
}

function selectMunicipality(feature, layer) {
  selectedFeature = feature;
  selectedLayer = layer;
  selectedKey = getKey(feature);
  updateScreen();
}

// ---------- 領土獲得 ----------

function captureSelected() {
  if (!selectedFeature) return;

  const key = selectedKey;
  const player = PLAYERS[currentTurn];

  if (owners[key]) {
    alert("この自治体はすでに所有されています。");
    return;
  }

  if (!canCapture(selectedFeature)) {
    alert("自分の領土と境界を共有する自治体だけ獲得できます。");
    return;
  }

  owners[key] = player;
  advanceToNextPlayablePlayer(1);

  saveGame();
  updateScreen();
}

// ---------- 地図読み込み ----------

async function loadMap() {
  mapReady = false;
  if (!window.L || !window.turf) {
    throw new Error("Leafletまたは隣接判定ライブラリを読み込めませんでした。");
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

    featureByKey = {};

    municipalityLayer = L.geoJSON(geojson, {
      renderer: L.canvas(),
      // 統計データと自治体コードが一致する区域だけをゲーム対象にする
      filter: feature => Number.isFinite(cityScores[getKey(feature)]),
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

    prepareBoundaries();
    if (Object.keys(featureByKey).length === 0 ||
        Object.keys(boundaryByKey).length === 0) {
      throw new Error("自治体境界データを認識できませんでした。");
    }
    mapReady = true;
    const matched = Object.keys(featureByKey).length;
    const unmatched = Math.max(0, cities.length - matched);
    $("mapStatus").textContent =
      "地図・統計コード照合完了：" + matched + "自治体をゲーム対象に設定（統計データのみ " + unmatched + "件は境界データと未対応）";

    updateScreen();

  } catch (error) {
    console.error(error);
    mapReady = false;
    $("mapStatus").textContent =
      "地図の読み込みに失敗しました：" + error.message;
  }
}

// ---------- ボタン ----------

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
  setupComplete = false;
  gameFinished = false;

  selectedFeature = null;
  selectedLayer = null;
  selectedKey = null;

  localStorage.removeItem(SAVE_KEY);

  if (municipalityLayer) {
    municipalityLayer.setStyle(featureStyle);
  }

  autoSetup();
  updateScreen();
});

// ---------- ゲーム開始 ----------

async function startGame() {
  loadGame();

  // 先に統計データを読み込み、コードが一致する区域だけ地図に載せる
  try {
    await loadCities();
  } catch (error) {
    console.error(error);
    $("mapStatus").textContent = "統計データを読み込めません：" + error.message;
    $("actionMessage").textContent = "統計データを確認してください。";
    updateScreen();
    return;
  }

  // 統計データと照合できる境界だけを読み込む
  try {
    await loadMap();
  } catch (error) {
    console.error(error);
    mapReady = false;
    $("mapStatus").textContent =
      "地図の読み込みに失敗しました：" + error.message;
  }

  if (!mapReady) {
    $("actionMessage").textContent =
      "統計データは読み込みましたが、地図境界が未読込のためゲーム開始を停止しています。";
    updateScreen();
    return;
  }

  try {

    if (!setupComplete && Object.keys(owners).length === 0) {
      autoSetup();
    } else if (setupComplete) {
      advanceToNextPlayablePlayer(0);
      saveGame();
      updateScreen();
    } else {
      updateScreen();
    }
  } catch (error) {
    console.error(error);

    $("mapStatus").textContent =
      "地図は表示できますが、初期配置は準備できません：" +
      error.message;

    $("actionMessage").textContent =
      "cities.json に自治体の統計データを登録してください。";

    updateScreen();
  }
}

startGame();
