const CRITERIA_URL = "./data/criteria.json";
const CITIES_URL = "./data/cities.json";

let criteria = [];
let cities = [];

const $ = (id) => document.getElementById(id);

async function loadJson(path) {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) throw new Error(`${path} の読み込みに失敗しました (${response.status})`);
  return response.json();
}

function validateCity(city) {
  const errors = [];
  if (!city.id) errors.push("idなし");
  if (!city.name) errors.push("nameなし");
  if (!city.prefecture) errors.push("prefectureなし");
  if (!city.values || typeof city.values !== "object") errors.push("valuesなし");
  return errors;
}

function scoreCity(city) {
  // 初期版では生データを直接足さない。基準値・全国順位による標準化を実装後に計算する。
  const scores = city.scores || {};
  const available = criteria.filter(c => Number.isFinite(scores[c.id]));
  if (!available.length) return null;
  return available.reduce((sum, c) => sum + scores[c.id], 0) / available.length;
}

function render() {
  $("cityCount").textContent = cities.length.toLocaleString("ja-JP");
  $("dataStatus").textContent = cities.length ? "読み込み成功" : "自治体データ未登録";
  $("gameStatus").textContent = "準備中";

  const valid = cities.filter(c => validateCity(c).length === 0);
  $("message").textContent = cities.length
    ? `${valid.length}/${cities.length}件の自治体レコードを読み込みました。数値の出典・年度を確認してから対戦機能を有効化します。`
    : "cities.json は正常に読み込めましたが、自治体レコードはまだ登録されていません。";

  $("cityRows").innerHTML = cities.length ? cities.slice(0, 100).map(city => {
    const score = scoreCity(city);
    const populated = criteria.filter(c => Number.isFinite(city.values?.[c.id])).length;
    const rate = criteria.length ? Math.round(populated / criteria.length * 100) : 0;
    return `<tr>
      <td>${escapeHtml(city.id || "—")}</td>
      <td>${escapeHtml(city.name || "名称未設定")}</td>
      <td>${escapeHtml(city.prefecture || "—")}</td>
      <td>${score === null ? "未計算" : score.toFixed(1)}</td>
      <td>${rate}%</td>
    </tr>`;
  }).join("") : `<tr><td colspan="5">自治体データはまだありません。</td></tr>`;

  $("criteriaStatus").innerHTML = criteria.map(c => {
    const count = cities.filter(city => Number.isFinite(city.values?.[c.id])).length;
    const ready = cities.length > 0 && count === cities.length;
    return `<div class="criterion"><span>${escapeHtml(c.name)}</span><small class="${ready ? "ok" : "missing"}">${count}/${cities.length}件</small></div>`;
  }).join("");
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  })[ch]);
}

async function init() {
  $("message").textContent = "JSONファイルを読み込んでいます…";
  try {
    const [criteriaData, citiesData] = await Promise.all([
      loadJson(CRITERIA_URL), loadJson(CITIES_URL)
    ]);
    criteria = criteriaData.criteria;
    cities = citiesData.cities;
    render();
  } catch (error) {
    $("dataStatus").textContent = "読み込みエラー";
    $("message").textContent = error.message;
    $("cityRows").innerHTML = `<tr><td colspan="5">ファイルの配置とJSON形式を確認してください。</td></tr>`;
  }
}

$("reloadBtn").addEventListener("click", init);
init();
