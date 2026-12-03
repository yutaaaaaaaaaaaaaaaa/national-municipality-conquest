const GEOJSON_URL="https://raw.githubusercontent.com/smartnews-smri/japan-topography/main/data/municipality/geojson/s0001/N03-21_210101.json";
const OWNERS_KEY="municipality-conquest-owners-v1";
const $=id=>document.getElementById(id);
let cities=[],map,layer,selectedCity=null,owners={};
const colors={neutral:"#d8dee7",A:"#3478d4",B:"#e05252",C:"#269b68"};
const norm=s=>String(s||"").replace(/[市区町村郡\s]/g,"").replace(/[ヶケ]/g,"ケ");
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function loadOwners(){try{owners=JSON.parse(localStorage.getItem(OWNERS_KEY)||"{}")}catch{owners={}}}
function cityCode(c){return c.code||c.id||`${c.prefecture}_${c.name}`}
function getOwner(c){return owners[cityCode(c)]||"neutral"}
function getFeatureCity(f){
 const p=f.properties||{};
 const prefecture=p.N03_001||p.prefecture||p.pref_name||"";
 const name=p.N03_004||p.name||p.city_name||p.N03_003||"";
 return cities.find(c=>norm(c.name)===norm(name)&&(!prefecture||norm(c.prefecture)===norm(prefecture)))||
        cities.find(c=>norm(c.name)===norm(name));
}
function style(f){const c=getFeatureCity(f);return {color:"#687789",weight:.65,fillColor:c?colors[getOwner(c)]:colors.neutral,fillOpacity:.82}}
function choose(f,featureLayer){
 selectedCity=getFeatureCity(f);
 $("selectedName").textContent=selectedCity?selectedCity.name:"区域未対応";
 $("detailTitle").textContent=selectedCity?selectedCity.name:"この区域の自治体データが未登録";
 $("detailBody").innerHTML=selectedCity?`都道府県：${esc(selectedCity.prefecture)}<br>所有者：<b>${({neutral:"中立",A:"プレイヤーA",B:"プレイヤーB",C:"プレイヤーC"})[getOwner(selectedCity)]}</b><br>登録済み統計：${Object.values(selectedCity.values||{}).filter(Number.isFinite).length} / 19 項目`:"地図の区域は表示されています。自治体データが cities.json に登録されると詳細情報と連動します。";
 ["claimA","claimB","claimC","neutralize"].forEach(id=>$(id).disabled=!selectedCity);
}
function assign(player){if(!selectedCity)return;const key=cityCode(selectedCity);if(player==="neutral")delete owners[key];else owners[key]=player;localStorage.setItem(OWNERS_KEY,JSON.stringify(owners));layer.setStyle(style);/* refresh selected municipality details */selectedCity=cities.find(c=>cityCode(c)===key);$("selectedName").textContent=selectedCity.name;$("detailTitle").textContent=selectedCity.name;$("detailBody").innerHTML=`都道府県：${esc(selectedCity.prefecture)}<br>所有者：<b>${({neutral:"中立",A:"プレイヤーA",B:"プレイヤーB",C:"プレイヤーC"})[getOwner(selectedCity)]}</b><br>登録済み統計：${Object.values(selectedCity.values||{}).filter(Number.isFinite).length} / 19 項目`;}
async function init(){
 loadOwners();
 try{const d=await fetch("./data/cities.json").then(r=>{if(!r.ok)throw Error("cities.jsonの取得に失敗");return r.json()});cities=d.cities||[];$("cityCount").textContent=cities.length.toLocaleString("ja-JP");}
 catch(e){$("message").textContent=e.message;return}
 try{
  const g=await fetch(GEOJSON_URL).then(r=>{if(!r.ok)throw Error("地図境界データを取得できませんでした");return r.json()});
  map=L.map("map",{zoomControl:true}).setView([36.2,138.2],5);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
  layer=L.geoJSON(g,{style,onEachFeature:(f,l)=>l.on("click",()=>choose(f,l))}).addTo(map);
  if(layer.getBounds().isValid())map.fitBounds(layer.getBounds());
  $("mapCount").textContent=layer.getLayers().length.toLocaleString("ja-JP");
  $("message").textContent=`地図区域 ${g.features?.length||0} 件を読み込みました。自治体データは ${cities.length} 件です。`;
 }catch(e){$("map").innerHTML="<p>"+esc(e.message)+"。時間をおいて再読み込みしてください。</p>";$("message").textContent=e.message}
}
$("resetView").onclick=()=>map&&map.setView([36.2,138.2],5);
$("claimA").onclick=()=>assign("A");$("claimB").onclick=()=>assign("B");$("claimC").onclick=()=>assign("C");$("neutralize").onclick=()=>assign("neutral");
init();