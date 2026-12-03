// v2026.12's one-choice configuration, detected from its migration marker.
// Older installations retain their independent direct-control switch.
export const hasOperationModes = config => typeof config?.main_program_converted === 'boolean';
export function operationMode(config) {
  if (!config || typeof config.irrigation_enabled !== 'boolean') return 'unknown';
  if (!config.irrigation_enabled) return 'off';
  return config.full_controller === true ? 'water' : 'calculate';
}
export function wateringIssue(system) {
  const config = system?.config;
  if (!config) return 'statusUnknown';
  if (config.irrigation_enabled === false) return 'masterOff';
  if (hasOperationModes(config) && config.full_controller !== true) return 'calculateOnly';
  if (config.watering_enabled === false) return 'calculateOnly';
  if (typeof config.direct_valve_control_enabled !== 'boolean') return 'statusUnknown';
  return config.direct_valve_control_enabled ? null : 'enableNative';
}
export function operationChanges(config, mode) {
  if (!hasOperationModes(config) || !['off','water','calculate'].includes(mode)) return null;
  if (mode === 'off') return {irrigation_enabled:false};
  if (mode === 'water') return {irrigation_enabled:true,watering_enabled:true,full_controller:true};
  return {irrigation_enabled:true,watering_enabled:true,full_controller:false,direct_valve_control_enabled:false};
}
export const operationText = {
  de:{noSchedule:'Kein Programmstart vorgemerkt',stopped:'Berechnung und Bewässerung gestoppt',title:'Betriebsart',water:'Berechnen und bewässern',calculate:'Nur berechnen',off:'Alles stoppen',unknown:'Status unbekannt',note:'Programme und Ventile werden nur bei „Berechnen und bewässern“ gestartet.',confirmWater:'Berechnen und bewässern aktivieren? Smart Irrigation kann Ventile öffnen und geplante Programme starten.',confirmCalculate:'Auf Nur berechnen wechseln? Laufende native Bewässerung wird beendet; Berechnungen laufen weiter.',confirmOff:'Alles stoppen? Berechnung und native Bewässerung werden angehalten.',calculateOnly:'Nur Berechnung aktiv · native Bewässerung ist ausgeschaltet.'},
  en:{noSchedule:'No program start scheduled',stopped:'Calculation and watering stopped',title:'Operating mode',water:'Calculate and water',calculate:'Calculate only',off:'Stop everything',unknown:'Status unknown',note:'Programs and valves start only in Calculate and water mode.',confirmWater:'Enable Calculate and water? Smart Irrigation may open valves and start scheduled programs.',confirmCalculate:'Switch to Calculate only? Active native watering stops; calculations continue.',confirmOff:'Stop everything? Calculation and native watering will stop.',calculateOnly:'Calculate only · native watering is disabled.'},
};
