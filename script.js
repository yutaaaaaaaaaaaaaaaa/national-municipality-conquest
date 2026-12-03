const GEOJSON_URL =
  "https://raw.githubusercontent.com/smartnews-smri/japan-topography/main/data/municipality/geojson/s0001/N03-21_210101.json";

const OWNERS_KEY = "municipality-conquest-owners-v1";

let map;
let municipalityLayer;
let selectedFeature = null;
let selectedKey = null;
let cities = [];
let owners = {};

const $ = id => document.getElementById(id);

function readOwners() {
  try {
    owners = JSON.parse(localStorage.getItem(OWNERS_KEY) || "{}");
  } catch {
    owners = {};
  }
}

function getProperties(feature) {
  return feature.properties || {};
}

function getMunicipalityName(feature) {
  const p = getProperties(feature);

  return (
    p.N03_004 ||
    p.N03_003 ||
    p.N03_002 ||
    p.name ||
    p.NAME ||
    "名称不明"
  );
}

function getPrefectureName(feature) {
  const p = getProperties(feature);

  return (
    p.N03_001 ||
    p.prefecture ||
    p.PREFECTURE ||
    ""
  );
}

function getKey(feature) {
  return getPrefectureName(feature) + "_" +
    getMunicipalityName(feature);
}

function getCityData(feature) {
  const name = getMunicipalityName(feature);
  return cities.find(city =>
    city.name === name ||
    city.name_ja === name
  );
}

function getColor(feature) {
  const owner = owners[getKey(feature)];

  if (owner === "A") return "#2563eb";
  if (owner === "B") return "#dc2626";
  if (owner === "C") return "#16a34a";

  return "#cbd5e1";
}

function featureStyle(feature) {
  return {
    color: "#475569",
    weight: 0.7,
    fillColor: getColor(feature),
    fillOpacity: 0.75
  };
}

function showDetails(feature) {
  selectedFeature = feature;
  selectedKey = getKey(feature);

  const name = getMunicipalityName(feature);
  const prefecture = getPrefectureName(feature);
  const city = getCityData(feature);
  const owner = owners[selectedKey] || "中立";

  $("selectedName").textContent = name;

  let html = `<strong>${prefecture} ${name}</strong>`;
  html += `<p>現在の領土：${owner}</p>`;

  if (city) {
    html += "<p>登録データが見つかりました。</p>";
  } else {
    html += "<p>この自治体の統計データは、まだ登録されていません。</p>";
  }

  $("detail").innerHTML = html;
}

function assignOwner(player) {
  if (!selectedFeature) {
    alert("先に地図上の自治体を選択してください。");
    return;
  }

  if (player) {
    owners[selectedKey] = player;
  } else {
    delete owners[selectedKey];
  }

  localStorage.setItem(OWNERS_KEY, JSON.stringify(owners));

  if (municipalityLayer) {
    municipalityLayer.setStyle(featureStyle);
  }

  showDetails(selectedFeature);
}

window.assignOwner = assignOwner;

async function loadCities() {
  try {
    const response = await fetch("./data/cities.json");

    if (!response.ok) {
      throw new Error("cities.jsonを読み込めません");
    }

    const data = await response.json();

    cities = Array.isArray(data)
      ? data
      : (data.cities || []);

    $("cityCount").textContent = cities.length;
  } catch (error) {
    console.warn(error);
    cities = [];
    $("cityCount").textContent = "0";
  }
}

async function loadMap() {
  if (!window.L) {
    $("mapStatus").textContent =
      "地図ライブラリを読み込めませんでした。通信環境を確認してください。";
    return;
  }

  map = L.map("map").setView([36.5, 137.5], 5);

  L.tileLayer(
    "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 18
    }
  ).addTo(map);

  try {
    $("mapStatus").textContent = "自治体の境界データを読み込んでいます...";

    const response = await fetch(GEOJSON_URL);

    if (!response.ok) {
      throw new Error("地図データの取得に失敗しました");
    }

    const geojson = await response.json();

    municipalityLayer = L.geoJSON(geojson, {
      style: featureStyle,

      onEachFeature: (feature, layer) => {
        layer.on("click", () => {
          showDetails(feature);
        });

        layer.on("mouseover", () => {
          layer.setStyle({
            weight: 2,
            color: "#0f172a"
          });
        });

        layer.on("mouseout", () => {
          municipalityLayer.resetStyle(layer);
        });
      }
    }).addTo(map);

    const bounds = municipalityLayer.getBounds();

    if (bounds.isValid()) {
      map.fitBounds(bounds);
    }

    $("mapStatus").textContent =
      "地図を表示しました。自治体をタップして選択してください。";

  } catch (error) {
    console.error(error);

    $("mapStatus").textContent =
      "地図を読み込めませんでした。ページを再読み込みしてください。";
  }
}

async function startGame() {
  readOwners();
  await loadCities();
  await loadMap();
}

startGame();
