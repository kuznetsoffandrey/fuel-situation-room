/* ── Fuel Situation Room — Frontend ────────────────────── */
const TABS = [
  {id:'map',label:'🗺️ Карта',icon:''},
  {id:'refineries',label:'🏭 НПЗ',icon:''},
  {id:'balance',label:'⚖️ Баланс',icon:''},
  {id:'scenarios',label:'🎛️ Сценарии',icon:''},
  {id:'forecast',label:'📈 Прогноз',icon:''},
  {id:'timeline',label:'📅 Хронология',icon:''},
];
let state = {tab:'map', regions:[], refineries:[], refSummary:{}, events:[], regSummary:{}};
let charts = {};

// ── Init ──────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  document.getElementById('headerDate').textContent = new Date().toLocaleString('ru-RU',{dateStyle:'long',timeStyle:'short'});
  renderTabs();
  await loadData();
  renderKPI();
  switchTab('map');
});

async function loadData(){
  const [rg, rf, ev] = await Promise.all([
    fetch('/api/regions').then(r=>r.json()),
    fetch('/api/refineries').then(r=>r.json()),
    fetch('/api/events').then(r=>r.json()),
  ]);
  state.regions = rg.regions; state.regSummary = rg.summary;
  state.refineries = rf.refineries; state.refSummary = rf.summary;
  state.events = ev.events;
}

// ── Tabs ──────────────────────────────────────────────────
function renderTabs(){
  const nav = document.getElementById('tabNav');
  nav.innerHTML = TABS.map(t=>`<button data-tab="${t.id}">${t.label}</button>`).join('');
  nav.addEventListener('click', e=>{
    const btn = e.target.closest('button[data-tab]');
    if(btn) switchTab(btn.dataset.tab);
  });
}

function switchTab(id){
  state.tab = id;
  document.querySelectorAll('.tabs button').forEach(b=>b.classList.toggle('active', b.dataset.tab===id));
  const main = document.getElementById('mainContent');
  // Destroy old charts
  Object.values(charts).forEach(c=>{try{c.destroy()}catch(e){}});
  charts = {};
  const renderers = {map:renderMap, refineries:renderRefineries, balance:renderBalance, scenarios:renderScenarios, forecast:renderForecast, timeline:renderTimeline};
  if(renderers[id]) renderers[id](main);
}

// ── KPI Bar ──────────────────────────────────────────────
function renderKPI(){
  const s = state.refSummary; const r = state.regSummary;
  document.getElementById('kpiBar').innerHTML = `
    <div class="kpi-card"><div class="kpi-label">Действующие мощности</div>
      <div class="kpi-value kpi-down">${s.operational_capacity_mt||'—'}/${s.total_capacity_mt||290}</div>
      <div class="kpi-sub">млн т/год (${s.utilization_pct||0}%)</div></div>
    <div class="kpi-card"><div class="kpi-label">Дефицит бензина</div>
      <div class="kpi-value kpi-danger">−25%</div>
      <div class="kpi-sub">vs 2025 (оценка)</div></div>
    <div class="kpi-card"><div class="kpi-label">Средняя цена АИ-95</div>
      <div class="kpi-value kpi-warn">${r.avg_gasoline_price||78.4} ₽/л</div>
      <div class="kpi-sub">+12% YoY</div></div>
    <div class="kpi-card"><div class="kpi-label">Регионы в кризисе</div>
      <div class="kpi-value kpi-danger">${r.crisis_regions||0}/${r.total_regions||83}</div>
      <div class="kpi-sub">индекс дефицита ≥ 56</div></div>
  `;
}

// ── Helpers ───────────────────────────────────────────────
function diColor(idx){
  if(idx<=15) return '#2ecc71';
  if(idx<=35) return '#f5a623';
  if(idx<=55) return '#ff8c00';
  if(idx<=80) return '#e74c3c';
  return '#8b1a1a';
}
function diClass(idx){
  if(idx<=15) return 'di-normal';
  if(idx<=35) return 'di-tension';
  if(idx<=55) return 'di-deficit';
  if(idx<=80) return 'di-crisis';
  return 'di-collapse';
}
function diLabel(idx){
  if(idx<=15) return 'Норма';
  if(idx<=35) return 'Напряжённость';
  if(idx<=55) return 'Дефицит';
  if(idx<=80) return 'Кризис';
  return 'Коллапс';
}
function statusBadge(s){
  const m = {working:['✅','badge-working','Работает'],partial:['⚠️','badge-partial','Частично'],stopped:['❌','badge-stopped','Остановлен'],repair:['🔧','badge-repair','Ремонт']};
  const d = m[s]||['—','','—'];
  return `<span class="badge ${d[1]}">${d[0]} ${d[2]}</span>`;
}
function esc(s){return s?String(s).replace(/</g,'&lt;').replace(/>/g,'&gt;'):'—';}

// ═══════════════════════════════════════════════════════════
// TAB 1: MAP
// ═══════════════════════════════════════════════════════════
let leafletMap = null;
function renderMap(el){
  el.innerHTML = `<div class="card"><div class="card-title">🗺️ Карта региональной обстановки</div>
    <div id="mapContainer"></div></div>`;
  if(leafletMap){leafletMap.remove();leafletMap=null}
  const map = L.map('mapContainer',{zoomControl:true}).setView([62,80],3);
  leafletMap = map;
  L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',{
    attribution:'&copy; CartoDB',maxZoom:18
  }).addTo(map);
  // Legend
  const legend = L.control({position:'bottomright'});
  legend.onAdd = function(){
    const d = L.DomUtil.create('div','map-legend');
    d.innerHTML = '<b>Индекс дефицита</b><br>'+
      '<i style="background:#2ecc71"></i> 0–15 Норма<br>'+
      '<i style="background:#f5a623"></i> 16–35 Напряжённость<br>'+
      '<i style="background:#ff8c00"></i> 36–55 Дефицит<br>'+
      '<i style="background:#e74c3c"></i> 56–80 Кризис<br>'+
      '<i style="background:#8b1a1a"></i> 81–100 Коллапс';
    return d;
  };
  legend.addTo(map);
  // Region circles
  state.regions.forEach(r=>{
    const radius = Math.max(8, Math.sqrt(r.population/100000)*4);
    const c = L.circleMarker([r.lat,r.lon],{
      radius, fillColor:diColor(r.deficit_index), color:'rgba(255,255,255,0.2)',
      weight:1, fillOpacity:0.8
    }).addTo(map);
    c.bindPopup(`<b>${esc(r.name)}</b><br>
      Индекс: <b class="${diClass(r.deficit_index)}">${r.deficit_index}</b> (${diLabel(r.deficit_index)})<br>
      Ограничения: ${r.restriction_desc||'нет'}<br>
      Цена АИ-95: <b>${r.gasoline_price} ₽/л</b><br>
      Население: ${(r.population/1e6).toFixed(1)} млн<br>
      Автопарк: ${(r.vehicle_fleet/1e6).toFixed(1)} млн`);
  });
}

// ═══════════════════════════════════════════════════════════
// TAB 2: REFINERIES
// ═══════════════════════════════════════════════════════════
function renderRefineries(el){
  const s = state.refSummary;
  el.innerHTML = `
    <div class="grid-4" style="margin-bottom:16px">
      <div class="card insight"><div class="big">${s.total_count}</div><div class="label">Всего НПЗ</div></div>
      <div class="card insight"><div class="big" style="color:var(--green)">${s.working}</div><div class="label">Работают</div></div>
      <div class="card insight"><div class="big" style="color:var(--amber)">${s.partial}</div><div class="label">Частично</div></div>
      <div class="card insight"><div class="big" style="color:var(--red)">${s.stopped}</div><div class="label">Остановлены</div></div>
    </div>
    <div class="card"><div class="card-title">🏭 Статус нефтеперерабатывающих заводов</div>
    <div class="table-wrap"><table>
      <thead><tr><th>НПЗ</th><th>Владелец</th><th>Мощность</th><th>Статус</th><th>% работы</th><th>Последняя атака</th><th>Прогноз</th><th>Регионы</th></tr></thead>
      <tbody>${state.refineries.map(r=>`<tr>
        <td><b>${esc(r.name)}</b></td><td>${esc(r.owner)}</td>
        <td>${r.capacity_mt} млн т</td><td>${statusBadge(r.status)}</td>
        <td><span style="color:${r.pct_operational>70?'var(--green)':r.pct_operational>30?'var(--amber)':'var(--red)'}">${r.pct_operational}%</span></td>
        <td>${esc(r.last_attack)}</td><td>${esc(r.repair_forecast)}</td>
        <td style="font-size:0.72rem;color:var(--text2)">${esc(r.served_regions)}</td>
      </tr>`).join('')}</tbody>
    </table></div></div>
    <div class="card"><div class="card-title">📍 Расположение НПЗ</div><div id="refineryMap"></div></div>
  `;
  // Map
  const map = L.map('refineryMap').setView([58,70],3);
  L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',{maxZoom:18}).addTo(map);
  state.refineries.forEach(r=>{
    const color = r.status==='working'?'#2ecc71':r.status==='partial'?'#f5a623':r.status==='stopped'?'#e74c3c':'#3498db';
    L.circleMarker([r.lat,r.lon],{radius:Math.max(5,r.capacity_mt/2),fillColor:color,color:'#fff',weight:1,fillOpacity:0.85})
      .addTo(map)
      .bindPopup(`<b>${esc(r.name)}</b><br>${esc(r.owner)}<br>${statusBadge(r.status)}<br>${r.capacity_mt} млн т (${r.pct_operational}%)`);
  });
}


// ═══════════════════════════════════════════════════════════
// TAB 3: BALANCE
// ═══════════════════════════════════════════════════════════
function renderBalance(el){
  // Aggregate by federal district
  const districts = {};
  state.regions.forEach(r=>{
    if(!districts[r.federal_district]) districts[r.federal_district]={name:r.federal_district,consumption:0,population:0,regions:0,avgDeficit:0};
    const d=districts[r.federal_district];
    d.consumption += r.normal_consumption_tpd;
    d.population += r.population;
    d.regions++;
    d.avgDeficit += r.deficit_index;
  });
  const dArr = Object.values(districts).map(d=>{d.avgDeficit=Math.round(d.avgDeficit/d.regions);return d}).sort((a,b)=>b.consumption-a.consumption);
  // Estimate production from refineries
  const refByDistrict = {};
  state.refineries.forEach(r=>{
    const fd = r.federal_district;
    if(!refByDistrict[fd]) refByDistrict[fd]=0;
    refByDistrict[fd] += r.capacity_mt * r.pct_operational / 100 / 365 * 1e6 * 0.22; // daily gasoline tons
  });
  const totalConsumption = dArr.reduce((s,d)=>s+d.consumption,0);
  const totalProduction = Object.values(refByDistrict).reduce((s,v)=>s+v,0);
  const gap = totalProduction - totalConsumption;

  el.innerHTML = `
    <div class="grid-3" style="margin-bottom:16px">
      <div class="card insight"><div class="big" style="color:var(--green)">${Math.round(totalProduction).toLocaleString()}</div><div class="label">Производство бензина (т/сут)</div></div>
      <div class="card insight"><div class="big" style="color:var(--amber)">${Math.round(totalConsumption).toLocaleString()}</div><div class="label">Потребление (т/сут)</div></div>
      <div class="card insight"><div class="big" style="color:${gap>=0?'var(--green)':'var(--red)'};">${gap>=0?'+':''}${Math.round(gap).toLocaleString()}</div><div class="label">Баланс (т/сут)</div></div>
    </div>
    <div class="card"><div class="card-title">⚖️ Баланс по федеральным округам</div>
      <div id="balanceBars"></div>
    </div>
    <div class="card"><div class="card-title">📊 Визуализация</div>
      <div class="chart-container"><canvas id="balanceChart"></canvas></div>
    </div>
  `;
  // Bars
  const maxVal = Math.max(...dArr.map(d=>d.consumption), ...Object.values(refByDistrict));
  let barsHtml = '';
  dArr.forEach(d=>{
    const prod = refByDistrict[d.name]||0;
    const pctProd = prod/maxVal*100;
    const pctCons = d.consumption/maxVal*100;
    barsHtml += `
      <div style="margin-bottom:12px">
        <div style="font-size:0.82rem;font-weight:600;margin-bottom:4px">${d.name} <span class="${diClass(d.avgDeficit)}" style="font-size:0.72rem">(ИД: ${d.avgDeficit})</span></div>
        <div class="balance-row"><div class="balance-label" style="color:var(--green)">Произв.</div>
          <div class="balance-bar-wrap"><div class="balance-bar" style="width:${pctProd}%;background:var(--green)"></div>
          <div class="balance-val">${Math.round(prod).toLocaleString()} т</div></div></div>
        <div class="balance-row"><div class="balance-label" style="color:var(--amber)">Потребл.</div>
          <div class="balance-bar-wrap"><div class="balance-bar" style="width:${pctCons}%;background:var(--amber)"></div>
          <div class="balance-val">${Math.round(d.consumption).toLocaleString()} т</div></div></div>
      </div>`;
  });
  document.getElementById('balanceBars').innerHTML = barsHtml;
  // Chart
  const labels = dArr.map(d=>d.name);
  const prodData = dArr.map(d=>Math.round(refByDistrict[d.name]||0));
  const consData = dArr.map(d=>Math.round(d.consumption));
  charts.balance = new Chart(document.getElementById('balanceChart'),{
    type:'bar',
    data:{labels, datasets:[
      {label:'Производство (т/сут)',data:prodData,backgroundColor:'rgba(46,204,113,0.7)'},
      {label:'Потребление (т/сут)',data:consData,backgroundColor:'rgba(245,166,35,0.7)'},
    ]},
    options:{responsive:true,maintainAspectRatio:false,indexAxis:'y',
      plugins:{legend:{labels:{color:'#e0dfe6'}}},
      scales:{x:{ticks:{color:'#8a89a0'},grid:{color:'rgba(255,255,255,0.05)'}},y:{ticks:{color:'#e0dfe6'},grid:{display:false}}}
    }
  });
}

// ═══════════════════════════════════════════════════════════
// TAB 4: SCENARIOS
// ═══════════════════════════════════════════════════════════
const SLIDER_DEFS = [
  {id:'attack_freq',label:'Частота атак (удары/нед)',min:0,max:20,step:1,def:8},
  {id:'air_defense_eff',label:'Эффективность ПВО (%)',min:30,max:95,step:5,def:60},
  {id:'repair_speed',label:'Скорость ремонта (мес)',min:1,max:24,step:1,def:6},
  {id:'import_volume',label:'Импорт бензина (тыс. т/мес)',min:0,max:500,step:25,def:0},
  {id:'panic_level',label:'Уровень паники (1-5)',min:1,max:5,step:1,def:4},
  {id:'season_month',label:'Стартовый месяц',min:1,max:12,step:1,def:6},
];
const MONTH_NAMES = ['','Янв','Фев','Мар','Апр','Май','Июн','Июл','Авг','Сен','Окт','Ноя','Дек'];
const PRESET_NAMES = {baseline:'Базовый',escalation:'Эскалация',deescalation:'Деэскалация',import_cushion:'Импортная подушка',black_swan:'Чёрный лебедь'};

function renderScenarios(el){
  el.innerHTML = `
    <div class="grid-2">
      <div class="card">
        <div class="card-title">🎛️ Параметры сценария</div>
        <div class="preset-row">${Object.entries(PRESET_NAMES).map(([k,v])=>`<button class="preset-btn" data-preset="${k}">${v}</button>`).join('')}</div>
        <div id="sliders">${SLIDER_DEFS.map(s=>`
          <div class="slider-group"><div class="slider-label"><span>${s.label}</span><span id="val_${s.id}">${s.id==='season_month'?MONTH_NAMES[s.def]:s.def}</span></div>
          <input type="range" id="sl_${s.id}" min="${s.min}" max="${s.max}" step="${s.step}" value="${s.def}"></div>
        `).join('')}</div>
        <button class="btn-simulate" id="btnSimulate">🔬 Рассчитать (1000 симуляций)</button>
      </div>
      <div id="scenarioResults"><div class="card"><div class="card-title">Результаты</div><p style="color:var(--text2)">Выберите сценарий или настройте параметры и нажмите «Рассчитать»</p></div></div>
    </div>
  `;
  // Wire sliders
  SLIDER_DEFS.forEach(s=>{
    const sl = document.getElementById('sl_'+s.id);
    sl.addEventListener('input',()=>{
      document.getElementById('val_'+s.id).textContent = s.id==='season_month'?MONTH_NAMES[+sl.value]:sl.value;
    });
  });
  // Presets
  document.querySelectorAll('.preset-btn').forEach(btn=>{
    btn.addEventListener('click', async ()=>{
      document.querySelectorAll('.preset-btn').forEach(b=>b.classList.remove('active'));
      btn.classList.add('active');
      const data = await fetch('/api/scenarios/'+btn.dataset.preset).then(r=>r.json());
      SLIDER_DEFS.forEach(s=>{
        const sl=document.getElementById('sl_'+s.id);
        sl.value=data[s.id];
        document.getElementById('val_'+s.id).textContent=s.id==='season_month'?MONTH_NAMES[+sl.value]:sl.value;
      });
    });
  });
  // Simulate
  document.getElementById('btnSimulate').addEventListener('click', runSimulation);
}

async function runSimulation(){
  const btn = document.getElementById('btnSimulate');
  btn.disabled=true; btn.textContent='⏳ Расчёт...';
  const params = {};
  SLIDER_DEFS.forEach(s=>params[s.id]=+document.getElementById('sl_'+s.id).value);
  try{
    const res = await fetch('/api/simulate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(params)});
    const data = await res.json();
    renderSimResults(data);
  }catch(e){alert('Ошибка: '+e.message)}
  btn.disabled=false; btn.textContent='🔬 Рассчитать (1000 симуляций)';
}

function renderSimResults(data){
  const fc = data.forecast;
  const container = document.getElementById('scenarioResults');
  const lastMonth = fc[fc.length-1];
  container.innerHTML = `
    <div class="grid-2" style="margin-bottom:12px">
      <div class="card insight"><div class="big" style="color:${lastMonth.prob_deficit_30>50?'var(--red)':'var(--amber)'};">${lastMonth.prob_deficit_30}%</div><div class="label">P(дефицит > 30%) через 6 мес.</div></div>
      <div class="card insight"><div class="big" style="color:${lastMonth.prob_rationing>30?'var(--red)':'var(--amber)'};">${lastMonth.prob_rationing}%</div><div class="label">P(талонная система)</div></div>
    </div>
    <div class="card"><div class="card-title">📉 Прогноз дефицита</div><div class="chart-container"><canvas id="deficitChart"></canvas></div></div>
    <div class="card"><div class="card-title">💰 Прогноз цены АИ-95</div><div class="chart-container"><canvas id="priceChart"></canvas></div></div>
    <div class="card"><div class="card-title">📊 Сводка по месяцам</div>
      <div class="table-wrap"><table><thead><tr><th>Месяц</th><th>Дефицит (медиана)</th><th>Цена (медиана)</th><th>Мощность (медиана)</th><th>P(дефицит>30%)</th><th>P(талоны)</th></tr></thead>
      <tbody>${fc.map(m=>`<tr><td>${m.month_name}</td>
        <td class="${m.deficit.p50>30?'di-crisis':m.deficit.p50>15?'di-deficit':'di-tension'}">${m.deficit.p50}%</td>
        <td>${m.price.p50} ₽</td><td>${m.capacity.p50} млн т</td>
        <td>${m.prob_deficit_30}%</td><td>${m.prob_rationing}%</td></tr>`).join('')}</tbody></table></div></div>
  `;
  // Deficit chart
  const labels = fc.map(m=>m.month_name);
  charts.deficit = new Chart(document.getElementById('deficitChart'),{
    type:'line',
    data:{labels,datasets:[
      {label:'95-й перцентиль',data:fc.map(m=>m.deficit.p95),borderColor:'rgba(231,76,60,0.3)',backgroundColor:'rgba(231,76,60,0.05)',fill:'+1',pointRadius:0,borderWidth:1},
      {label:'75-й перцентиль',data:fc.map(m=>m.deficit.p75),borderColor:'rgba(231,76,60,0.4)',backgroundColor:'rgba(231,76,60,0.08)',fill:'+1',pointRadius:0,borderWidth:1},
      {label:'Медиана',data:fc.map(m=>m.deficit.p50),borderColor:'#e74c3c',backgroundColor:'transparent',borderWidth:2.5,pointRadius:4,pointBackgroundColor:'#e74c3c'},
      {label:'25-й перцентиль',data:fc.map(m=>m.deficit.p25),borderColor:'rgba(245,166,35,0.4)',backgroundColor:'rgba(245,166,35,0.08)',fill:'+1',pointRadius:0,borderWidth:1},
      {label:'5-й перцентиль',data:fc.map(m=>m.deficit.p5),borderColor:'rgba(46,204,113,0.3)',backgroundColor:'rgba(46,204,113,0.05)',fill:false,pointRadius:0,borderWidth:1},
    ]},
    options:{responsive:true,maintainAspectRatio:false,
      plugins:{legend:{labels:{color:'#e0dfe6',font:{size:11}}}},
      scales:{y:{title:{display:true,text:'Дефицит, %',color:'#8a89a0'},ticks:{color:'#8a89a0'},grid:{color:'rgba(255,255,255,0.05)'}},x:{ticks:{color:'#8a89a0'},grid:{color:'rgba(255,255,255,0.05)'}}}
    }
  });
  // Price chart
  charts.price = new Chart(document.getElementById('priceChart'),{
    type:'line',
    data:{labels,datasets:[
      {label:'95-й перцентиль',data:fc.map(m=>m.price.p95),borderColor:'rgba(231,76,60,0.3)',backgroundColor:'rgba(231,76,60,0.05)',fill:'+1',pointRadius:0,borderWidth:1},
      {label:'75-й перцентиль',data:fc.map(m=>m.price.p75),borderColor:'rgba(245,166,35,0.4)',backgroundColor:'rgba(245,166,35,0.08)',fill:'+1',pointRadius:0,borderWidth:1},
      {label:'Медиана',data:fc.map(m=>m.price.p50),borderColor:'#f5a623',backgroundColor:'transparent',borderWidth:2.5,pointRadius:4,pointBackgroundColor:'#f5a623'},
      {label:'25-й перцентиль',data:fc.map(m=>m.price.p25),borderColor:'rgba(46,204,113,0.3)',backgroundColor:'rgba(46,204,113,0.05)',fill:'+1',pointRadius:0,borderWidth:1},
      {label:'5-й перцентиль',data:fc.map(m=>m.price.p5),borderColor:'rgba(46,204,113,0.2)',backgroundColor:'transparent',fill:false,pointRadius:0,borderWidth:1},
    ]},
    options:{responsive:true,maintainAspectRatio:false,
      plugins:{legend:{labels:{color:'#e0dfe6',font:{size:11}}}},
      scales:{y:{title:{display:true,text:'Цена АИ-95, ₽/л',color:'#8a89a0'},ticks:{color:'#8a89a0'},grid:{color:'rgba(255,255,255,0.05)'}},x:{ticks:{color:'#8a89a0'},grid:{color:'rgba(255,255,255,0.05)'}}}
    }
  });
}

// ═══════════════════════════════════════════════════════════
// TAB 5: FORECAST (auto-run baseline)
// ═══════════════════════════════════════════════════════════
async function renderForecast(el){
  el.innerHTML = `<div class="card"><div class="card-title">📈 Monte Carlo прогноз — базовый сценарий</div><p style="color:var(--text2)">Расчёт 1000 симуляций...</p></div>`;
  const res = await fetch('/api/simulate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({attack_freq:8,air_defense_eff:60,repair_speed:6,import_volume:0,panic_level:4,season_month:7})});
  const data = await res.json();
  const fc = data.forecast;
  const last = fc[fc.length-1];
  el.innerHTML = `
    <div class="grid-3" style="margin-bottom:16px">
      <div class="card insight"><div class="big" style="color:var(--red)">${last.deficit.p50}%</div><div class="label">Медианный дефицит через 6 мес.</div></div>
      <div class="card insight"><div class="big" style="color:var(--amber)">${last.price.p50} ₽</div><div class="label">Медианная цена АИ-95</div></div>
      <div class="card insight"><div class="big" style="color:${last.prob_rationing>30?'var(--red)':'var(--amber)'};">${last.prob_rationing}%</div><div class="label">Вероятность талонов</div></div>
    </div>
    <div class="card"><div class="card-title">📉 Fan Chart — дефицит бензина (6 мес.)</div><div class="chart-container"><canvas id="forecastDeficit"></canvas></div></div>
    <div class="card"><div class="card-title">💰 Fan Chart — цена АИ-95 (6 мес.)</div><div class="chart-container"><canvas id="forecastPrice"></canvas></div></div>
    <div class="card"><div class="card-title">🏭 Fan Chart — действующие мощности (6 мес.)</div><div class="chart-container"><canvas id="forecastCap"></canvas></div></div>
  `;
  const labels = fc.map(m=>m.month_name);
  function fanChart(canvasId, metric, yLabel, color){
    const rgb = color==='red'?'231,76,60':color==='amber'?'245,166,35':'46,204,113';
    charts['fc_'+canvasId] = new Chart(document.getElementById(canvasId),{
      type:'line',
      data:{labels,datasets:[
        {label:'95%',data:fc.map(m=>m[metric].p95),borderColor:`rgba(${rgb},0.2)`,backgroundColor:`rgba(${rgb},0.04)`,fill:'+1',pointRadius:0,borderWidth:1},
        {label:'75%',data:fc.map(m=>m[metric].p75),borderColor:`rgba(${rgb},0.35)`,backgroundColor:`rgba(${rgb},0.07)`,fill:'+1',pointRadius:0,borderWidth:1},
        {label:'Медиана',data:fc.map(m=>m[metric].p50),borderColor:`rgba(${rgb},1)`,borderWidth:3,pointRadius:5,pointBackgroundColor:`rgba(${rgb},1)`,fill:false},
        {label:'25%',data:fc.map(m=>m[metric].p25),borderColor:`rgba(${rgb},0.35)`,backgroundColor:`rgba(${rgb},0.07)`,fill:'+1',pointRadius:0,borderWidth:1},
        {label:'5%',data:fc.map(m=>m[metric].p5),borderColor:`rgba(${rgb},0.2)`,backgroundColor:`rgba(${rgb},0.04)`,fill:false,pointRadius:0,borderWidth:1},
      ]},
      options:{responsive:true,maintainAspectRatio:false,
        plugins:{legend:{labels:{color:'#e0dfe6',font:{size:11}}}},
        scales:{y:{title:{display:true,text:yLabel,color:'#8a89a0'},ticks:{color:'#8a89a0'},grid:{color:'rgba(255,255,255,0.05)'}},x:{ticks:{color:'#8a89a0'},grid:{color:'rgba(255,255,255,0.05)'}}}
      }
    });
  }
  fanChart('forecastDeficit','deficit','Дефицит, %','red');
  fanChart('forecastPrice','price','Цена, ₽/л','amber');
  fanChart('forecastCap','capacity','Мощности, млн т/год','green');
}

// ═══════════════════════════════════════════════════════════
// TAB 6: TIMELINE
// ═══════════════════════════════════════════════════════════
function renderTimeline(el){
  const types = ['all','attack','restriction','policy','repair'];
  const typeLabels = {all:'Все',attack:'Атаки',restriction:'Ограничения',policy:'Политика',repair:'Ремонт'};
  let filter = 'all';
  el.innerHTML = `<div class="card"><div class="card-title">📅 Хронология кризиса</div>
    <div class="filter-row" id="tlFilters">${types.map(t=>`<button class="filter-chip ${t==='all'?'active':''}" data-type="${t}">${typeLabels[t]}</button>`).join('')}</div>
    <div class="timeline" id="tlBody"></div></div>`;
  function render(){
    const evts = filter==='all' ? state.events : state.events.filter(e=>e.type===filter);
    document.getElementById('tlBody').innerHTML = evts.map(e=>`
      <div class="tl-item type-${e.type}">
        <div class="tl-date">${e.date} <span class="badge badge-${e.type}">${typeLabels[e.type]||e.type}</span></div>
        <div class="tl-title">${esc(e.title)}</div>
        <div class="tl-desc">${esc(e.description)}</div>
      </div>`).join('');
  }
  render();
  document.getElementById('tlFilters').addEventListener('click',e=>{
    const chip = e.target.closest('.filter-chip');
    if(!chip) return;
    filter = chip.dataset.type;
    document.querySelectorAll('#tlFilters .filter-chip').forEach(c=>c.classList.toggle('active',c.dataset.type===filter));
    render();
  });
}
