// fleet-data-core.mjs
// Lógica de datos pura (sin DOM) del dashboard de flota.
// Se importa tanto desde el navegador (index-shared.html) como desde el
// script de Node que corre en GitHub Actions (scripts/update-fleet-data.mjs).
// Mantener esta separación es lo que permite que ambos lados avancen
// exactamente el mismo modelo de simulación.

export const HIST_CAP = 30; // últimas 30 lecturas por variable (historial y trend)

// ===================== Helpers =====================
export const clamp = (v,a,b)=>Math.max(a,Math.min(b,v));
export const rand = (a,b)=>Math.random()*(b-a)+a;
export const randInt = (a,b)=>Math.floor(rand(a,b+1));
export const fmt1 = (n)=>n.toFixed(1);

// ===================== Referencia =====================
export const ZONAS = ['Zona Norte','Zona Sur','Obra Central'];
export const ZONA_ABBR = {'Zona Norte':'Z. Norte','Zona Sur':'Z. Sur','Obra Central':'Obra Central'};
export const TIPOS = [
  {code:'EXC', label:'Excavadora', n:8},
  {code:'VOL', label:'Volquete', n:10},
  {code:'CRG', label:'Cargador frontal', n:6}
];
export const COMPONENTES = [
  {key:'hidraulico', label:'Sistema hidráulico/neumático'},
  {key:'motor', label:'Motor'},
  {key:'frenos', label:'Frenos'},
  {key:'transmision', label:'Transmisión'},
  {key:'electrico', label:'Sistema eléctrico'}
];
const NOMBRES_OPERADORES = [
  'J. Ramírez','M. Quispe','P. Fernández','R. Choque','D. Huamán','S. Mamani','F. Rojas','C. Torres',
  'A. Vargas','L. Flores','E. Gonzáles','N. Condori','V. Paredes','K. Salazar','H. Cárdenas','B. Herrera',
  'O. Vega','I. Cusi','G. Apaza','T. Yupanqui','W. Ríos','Y. Castro','Q. Medina','Z. Aranda','U. Soto'
];
const NOMBRES_TECNICOS = [
  'R. Paucar','M. Sullca','J. Quenta','A. Mejía','L. Espinoza','D. Bravo','C. Núñez','F. Chumpitaz',
  'E. Palacios','S. Ñahui','V. Cachay','H. Tello'
];
const TECNICO_ROLES = ['Técnico de mantenimiento','Mecánico de flota'];
// Pool de choferes de reemplazo: 2 por zona, distinto de operadores y técnicos
// (sin nombres compartidos entre poblaciones, para evitar duplicidad de identidad).
const NOMBRES_REEMPLAZO = [
  'E. Maldonado','R. Soncco','A. Ttito','M. Huayllani','C. Ancco','J. Quispealaya'
];

export const SIGNAL_TEXT = {
  hidraulico:{ critico:(p)=>`Vibración +${p}% sobre baseline en sistema hidráulico/neumático`, vigilar:'Presión hidráulica fuera de rango / fuga menor detectada', sano:'Sin anomalías detectadas' },
  motor:{ critico:'Sobrecalentamiento sostenido del motor', vigilar:'Temperatura de motor ligeramente elevada', sano:'Parámetros de motor dentro de rango' },
  frenos:{ critico:'Pérdida de presión en circuito de frenos', vigilar:'Desgaste de pastillas/discos por encima de umbral', sano:'Sistema de frenos sin novedad' },
  transmision:{ critico:'Falla inminente en convertidor de torque', vigilar:'Temperatura de aceite de transmisión elevada', sano:'Transmisión sin novedad' },
  electrico:{ critico:'Falla intermitente en sistema eléctrico', vigilar:'Voltaje de batería/alternador fuera de rango', sano:'Sistema eléctrico sin novedad' }
};
export const ACCION_TEXT = {
  critico:(d)=>`Falla estimada en ${d} días`,
  vigilar:(d)=>`Revisar en próxima parada (${d} días)`
};

export function severityOf(score){ return score<50 ? 'critico' : (score<75 ? 'vigilar' : 'sano'); }

// ===================== Construcción de vehículos =====================
function findByOffset(vehicles, tipoCode, offset){
  const first = vehicles.findIndex(v=>v.tipoCode===tipoCode);
  return vehicles[first+offset];
}

function forceScore(v, key, score, pct){
  if(!v) return;
  const comp = v.componentes[key];
  comp.score = score;
  if(pct!=null) comp._pct = pct;
  const n = HIST_CAP;
  comp.trend = Array.from({length:n},(_,i)=> clamp(92 - i*((92-score)/(n-1)) + rand(-1.2,1.2), score-5, 96));
  comp.trend[n-1] = score;
}

export function recomputeEstado(v){
  let worst = 'sano';
  COMPONENTES.forEach(c=>{
    const sev = severityOf(v.componentes[c.key].score);
    if(sev==='critico') worst='critico';
    else if(sev==='vigilar' && worst!=='critico') worst='vigilar';
  });
  v._worstComp = worst;
  if(worst==='critico') v.estado = 'taller';
  else if(v.refueling) v.estado = 'reabasteciendo';
  else if(worst==='vigilar' || v.combustible<25) v.estado = 'alerta';
  else v.estado = 'ok';
}

function buildVehicles(){
  const vehicles = [];
  let zoneCursor = 0;
  TIPOS.forEach(tipo=>{
    for(let i=1;i<=tipo.n;i++){
      const zona = ZONAS[zoneCursor % ZONAS.length]; zoneCursor++;
      const tag = `${tipo.code}-${String(i).padStart(2,'0')}`;
      const componentes = {};
      COMPONENTES.forEach(c=>{
        const base = rand(78,98);
        componentes[c.key] = { score:base, trend:Array.from({length:HIST_CAP},()=>clamp(base+rand(-2.5,2.5),70,99)) };
      });
      vehicles.push({
        id:tag, tag, tipoCode:tipo.code, tipoLabel:tipo.label, zona,
        km: rand(0.5,7).toFixed(1),
        combustible: randInt(15,98),
        horometro: randInt(800,15400),
        tempMotor: rand(76,94),
        presionAceite: rand(3.2,5.4),
        carga: tipo.code==='VOL' ? randInt(0,12) : null,
        cargaMax: tipo.code==='VOL' ? 15 : null,
        componentes,
        historial: [],
        operador: null,
        refueling: false,
        estado: 'ok'
      });
    }
  });

  // Dos alertas críticas estables (foco principal: hidráulico/neumático y motor),
  // más 2 casos en vigilancia para variedad.
  forceScore(findByOffset(vehicles,'VOL',2), 'hidraulico', 32, 38);
  forceScore(findByOffset(vehicles,'EXC',1), 'motor', 41, null);
  forceScore(findByOffset(vehicles,'CRG',0), 'transmision', 58, null);
  forceScore(findByOffset(vehicles,'VOL',5), 'frenos', 63, null);

  // Caso de demostración: una unidad arranca con combustible muy bajo para que el
  // ciclo de abastecimiento (combustible < 5%) sea visible apenas avanza el estado.
  const grifoDemo = findByOffset(vehicles,'CRG',3);
  if(grifoDemo) grifoDemo.combustible = 4;

  vehicles.forEach(recomputeEstado);
  return vehicles;
}

function assignOperadores(vehicles){
  const operadores = [];
  let ni = 0;
  const zoneCount = {};
  vehicles.forEach(v=>{
    if(v.estado==='taller'){ v.operador = null; return; }
    const nombre = NOMBRES_OPERADORES[ni % NOMBRES_OPERADORES.length]; ni++;
    const horas = randInt(32,54);
    const zi = ZONAS.indexOf(v.zona);
    const cnt = zoneCount[v.zona] || 0;
    const reemplazo = NOMBRES_REEMPLAZO[zi*2 + (cnt%2)];
    zoneCount[v.zona] = cnt+1;
    const relevoActivo = horas>48;
    const turno = relevoActivo ? 'Relevo activo' : (horas>45 ? 'En turno (OT)' : 'En turno');
    const op = { nombre, unidad:v.tag, zona:v.zona, horas, turno, reemplazo, relevoActivo };
    v.operador = op;
    operadores.push(op);
  });
  for(let i=0;i<2;i++){
    operadores.push({ nombre:NOMBRES_OPERADORES[ni % NOMBRES_OPERADORES.length], unidad:null, zona:ZONAS[i % ZONAS.length], horas:null, turno:'Disponible', reemplazo:null, relevoActivo:false });
    ni++;
  }
  vehicles.filter(v=>v.estado==='taller').forEach(v=>{
    operadores.push({ nombre:null, unidad:v.tag, zona:v.zona, horas:null, turno:'Disponible (taller)', reemplazo:null, relevoActivo:false });
  });
  return operadores;
}

function buildTecnicos(){
  const tecnicos = [];
  let ni = 0;
  ZONAS.forEach(zona=>{
    TECNICO_ROLES.forEach(rol=>{
      const nombre = NOMBRES_TECNICOS[ni % NOMBRES_TECNICOS.length]; ni++;
      const turno = Math.random()<0.15 ? 'Disponible' : 'En turno';
      tecnicos.push({ nombre, rol, zona, turno });
    });
  });
  return tecnicos;
}

function statusFromDays(d){ return d<=5 ? 'vencido' : (d<=15 ? 'porvencer' : 'ok'); }

function toolFecha(tag, nombre, categoria, periodicidad, maxDias){
  const dias = randInt(-8, maxDias);
  return { tag, nombre, categoria, periodicidad, dias, status:statusFromDays(dias), kind:'fecha' };
}

function toolCiclos(tag, nombre){
  const limite = 5000;
  const usados = randInt(500,5200);
  const pct = Math.round((usados/limite)*100);
  const dias = randInt(-5,300);
  const statusFecha = statusFromDays(dias);
  const statusCiclos = pct>=100 ? 'vencido' : (pct>=80 ? 'porvencer' : 'ok');
  const order = {ok:0, porvencer:1, vencido:2};
  const status = order[statusCiclos] >= order[statusFecha] ? statusCiclos : statusFecha;
  return { tag, nombre, categoria:'Instrumento de medición', periodicidad:'Calibración cada 12 meses o 5,000 ciclos', dias, usados, limite, pct, status, kind:'ciclos' };
}

function buildCuadrillas(){
  const cuadrillas = {};
  ZONAS.forEach(zona=>{
    const suf = zona==='Zona Norte' ? 'N' : (zona==='Zona Sur' ? 'S' : 'C');
    cuadrillas[zona] = [
      toolFecha(`MM-${suf}01`, 'Multímetro', 'Instrumento de medición', 'Calibración cada 12 meses', 220),
      toolFecha(`MN-${suf}01`, 'Manómetro', 'Instrumento de medición', 'Calibración cada 6 meses', 110),
      toolFecha(`TI-${suf}01`, 'Termómetro infrarrojo', 'Instrumento de medición', 'Calibración cada 12 meses', 220),
      toolCiclos(`LD-${suf}01`, 'Llave dinamométrica'),
      toolFecha(`ESL-${suf}01`, 'Eslinga textil', 'Equipo de izaje', 'Inspección formal cada 3 meses', 55),
      toolFecha(`GRI-${suf}01`, 'Grillete de izaje', 'Equipo de izaje', 'Inspección + certificación anual', 220)
    ];
  });
  return cuadrillas;
}

// ===================== API pública =====================

// Crea el estado inicial completo (primer arranque, sin historial previo).
export function buildInitialState(){
  const vehicles = buildVehicles();
  const operadores = assignOperadores(vehicles);
  const tecnicos = buildTecnicos();
  const cuadrillas = buildCuadrillas();
  return { vehicles, operadores, tecnicos, cuadrillas };
}

// Avanza el estado UN paso (~30 s de operación simulada). Muta `state` en el lugar
// y también lo retorna. Tanto el navegador (cada 30 s) como el script de Node
// (uno o varios pasos por corrida, según el tiempo real transcurrido) llaman a esto.
export function advanceOneStep(state){
  state.vehicles.forEach(v=>{
    if(v.estado==='taller'){
      // Sin cambios mientras la unidad está detenida por falla.
    } else if(v.refueling){
      v.combustible = clamp(v.combustible + rand(16,26), 0, 100);
      v.tempMotor = clamp(v.tempMotor + rand(-0.4,0.4), 70, 102);
      v.presionAceite = clamp(v.presionAceite + rand(-0.05,0.05), 2.8, 5.8);
      if(v.combustible>=92) v.refueling = false;
    } else {
      v.combustible = clamp(v.combustible + rand(-1.6,0.5), 0, 100);
      v.tempMotor = clamp(v.tempMotor + rand(-0.4,0.4), 70, 102);
      v.presionAceite = clamp(v.presionAceite + rand(-0.05,0.05), 2.8, 5.8);
      if(v.carga!=null) v.carga = Math.round(clamp(v.carga + rand(-1,1), 0, v.cargaMax));
      v.km = (parseFloat(v.km) + rand(0,0.06)).toFixed(1);
      if(v.combustible<5) v.refueling = true;
    }
    if(v.estado!=='taller' && !v.refueling) v.horometro += rand(0.1,0.3);

    v.historial.push({ t:Date.now(), combustible:v.combustible });
    if(v.historial.length>HIST_CAP) v.historial.shift();

    COMPONENTES.forEach(c=>{
      const comp = v.componentes[c.key];
      const sev = severityOf(comp.score);
      let next;
      if(sev==='critico') next = clamp(comp.score + rand(-1.1,0.9), 20, 48);
      else if(sev==='vigilar') next = clamp(comp.score + rand(-0.6,0.6), 51, 74);
      else next = clamp(comp.score + rand(-0.5,0.5), 76, 99);
      comp.score = next;
      comp.trend.push(comp.score);
      if(comp.trend.length>HIST_CAP) comp.trend.shift();
    });
  });
  state.vehicles.forEach(recomputeEstado);
  return state;
}
