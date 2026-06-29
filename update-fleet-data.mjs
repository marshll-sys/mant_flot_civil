// scripts/update-fleet-data.mjs
// Ejecutado por la GitHub Action en .github/workflows/update-fleet-data.yml.
// Lee data.json (o crea el estado inicial si no existe), avanza la simulación
// según el tiempo real transcurrido desde la última corrida, y vuelve a
// guardar data.json con el historial recortado a las últimas 30 lecturas.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { buildInitialState, advanceOneStep } from '../fleet-data-core.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_PATH = path.join(__dirname, '..', 'data.json');

const MAX_SUBSTEPS = 120; // tope de seguridad si el Action estuvo inactivo mucho tiempo
const STEP_SECONDS = 30;  // 1 paso ≈ 30 s de operación simulada

function loadOrInit(){
  if(existsSync(DATA_PATH)){
    try{
      const raw = JSON.parse(readFileSync(DATA_PATH, 'utf-8'));
      if(raw && raw.state && raw.state.vehicles && raw.updatedAt){
        return { state: raw.state, updatedAt: raw.updatedAt };
      }
    }catch(err){
      console.warn('data.json no se pudo leer, se regenera el estado inicial:', err.message);
    }
  }
  return { state: buildInitialState(), updatedAt: null };
}

const { state, updatedAt } = loadOrInit();
const now = Date.now();

let substeps = 1;
if(updatedAt){
  const elapsedSec = Math.max(0, (now - new Date(updatedAt).getTime()) / 1000);
  substeps = Math.max(1, Math.min(MAX_SUBSTEPS, Math.round(elapsedSec / STEP_SECONDS)));
}

for(let i=0; i<substeps; i++) advanceOneStep(state);

const payload = {
  updatedAt: new Date(now).toISOString(),
  substeps,
  state
};

writeFileSync(DATA_PATH, JSON.stringify(payload, null, 2));
console.log(`OK: avancé ${substeps} paso(s) (~${substeps*STEP_SECONDS}s simulados). data.json actualizado a las ${payload.updatedAt}.`);
