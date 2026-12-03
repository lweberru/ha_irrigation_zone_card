/* Irrigation Zone Card v0.9.0 | MIT License */

// src/operation.js
var hasOperationModes = (config) => typeof config?.main_program_converted === "boolean";
function operationMode(config) {
  if (!config || typeof config.irrigation_enabled !== "boolean") return "unknown";
  if (!config.irrigation_enabled) return "off";
  return config.full_controller === true ? "water" : "calculate";
}
function wateringIssue(system) {
  const config = system?.config;
  if (!config) return "statusUnknown";
  if (config.irrigation_enabled === false) return "masterOff";
  if (hasOperationModes(config) && config.full_controller !== true) return "calculateOnly";
  if (config.watering_enabled === false) return "calculateOnly";
  if (typeof config.direct_valve_control_enabled !== "boolean") return "statusUnknown";
  return config.direct_valve_control_enabled ? null : "enableNative";
}
function operationChanges(config, mode) {
  if (!hasOperationModes(config) || !["off", "water", "calculate"].includes(mode)) return null;
  if (mode === "off") return { irrigation_enabled: false };
  if (mode === "water") return { irrigation_enabled: true, watering_enabled: true, full_controller: true };
  return { irrigation_enabled: true, watering_enabled: true, full_controller: false, direct_valve_control_enabled: false };
}
var operationText = {
  de: { noSchedule: "Kein Programmstart vorgemerkt", stopped: "Berechnung und Bew\xE4sserung gestoppt", title: "Betriebsart", water: "Berechnen und bew\xE4ssern", calculate: "Nur berechnen", off: "Alles stoppen", unknown: "Status unbekannt", note: "Programme und Ventile werden nur bei \u201EBerechnen und bew\xE4ssern\u201C gestartet.", confirmWater: "Berechnen und bew\xE4ssern aktivieren? Smart Irrigation kann Ventile \xF6ffnen und geplante Programme starten.", confirmCalculate: "Auf Nur berechnen wechseln? Laufende native Bew\xE4sserung wird beendet; Berechnungen laufen weiter.", confirmOff: "Alles stoppen? Berechnung und native Bew\xE4sserung werden angehalten.", calculateOnly: "Nur Berechnung aktiv \xB7 native Bew\xE4sserung ist ausgeschaltet." },
  en: { noSchedule: "No program start scheduled", stopped: "Calculation and watering stopped", title: "Operating mode", water: "Calculate and water", calculate: "Calculate only", off: "Stop everything", unknown: "Status unknown", note: "Programs and valves start only in Calculate and water mode.", confirmWater: "Enable Calculate and water? Smart Irrigation may open valves and start scheduled programs.", confirmCalculate: "Switch to Calculate only? Active native watering stops; calculations continue.", confirmOff: "Stop everything? Calculation and native watering will stop.", calculateOnly: "Calculate only \xB7 native watering is disabled." }
};

// src/model.js
var entityKeys = ["entity", "irrigation_needed_entity", "bucket_entity", "water_used_entity", "moisture_entity", "valve_entity", "et_entity", "problem_entity", "irrigate_entity"];
function numeric(value) {
  if (value === null || value === void 0 || String(value).trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
var clamp = (value, min, max) => Math.min(max, Math.max(min, value));
function validateConfig(config) {
  const zone = config?.zone !== void 0 && config.zone !== "";
  if (zone && !(typeof config.zone === "number" && Number.isSafeInteger(config.zone) && config.zone >= 0 || typeof config.zone === "string" && /^(0|[1-9]\d*)$/.test(config.zone) && Number.isSafeInteger(Number(config.zone)))) {
    throw new Error("zone must be a non-negative Smart Irrigation zone ID.");
  }
  if ((!zone || config.entity) && (typeof config?.entity !== "string" || !/^sensor\.[a-z0-9_]+$/.test(config.entity))) {
    throw new Error("Select a Smart Irrigation zone or define a duration sensor entity.");
  }
  for (const key of entityKeys.slice(1)) {
    if (config[key] !== void 0 && config[key] !== "" && (typeof config[key] !== "string" || !/^[a-z_]+\.[a-z0-9_]+$/.test(config[key]))) {
      throw new Error(`${key}: invalid entity ID`);
    }
  }
  if (config.valve_entity && !/^(switch|valve)\./.test(config.valve_entity)) throw new Error("valve_entity must be a switch or valve.");
  for (const key of ["irrigation_needed_entity", "problem_entity"]) {
    if (config[key] && !config[key].startsWith("binary_sensor.")) throw new Error(`${key} must be a binary_sensor.`);
  }
  for (const key of ["bucket_entity", "water_used_entity", "moisture_entity", "et_entity"]) {
    if (config[key] && !config[key].startsWith("sensor.")) throw new Error(`${key} must be a sensor.`);
  }
  if (config.irrigate_entity && !config.irrigate_entity.startsWith("button.")) throw new Error("irrigate_entity must be a button.");
  for (const key of ["bucket_min", "bucket_max"]) {
    if (config[key] !== void 0 && (typeof config[key] !== "number" || !Number.isFinite(config[key]))) throw new Error(`${key} must be a finite number.`);
  }
  if (config.bucket_min !== void 0 && config.bucket_min >= 0) throw new Error("bucket_min must be below zero.");
  if (config.bucket_max !== void 0 && config.bucket_max <= 0) throw new Error("bucket_max must be above zero.");
  for (const key of ["show_control", "confirm_open", "show_rules", "show_irrigate", "confirm_irrigate"]) {
    if (config[key] !== void 0 && typeof config[key] !== "boolean") throw new Error(`${key} must be a boolean.`);
  }
  if (config.language !== void 0 && !["auto", "de", "en"].includes(config.language)) throw new Error("language must be auto, de or en.");
  for (const key of ["name", "icon"]) if (config[key] !== void 0 && typeof config[key] !== "string") throw new Error(`${key} must be a string.`);
  return { show_control: true, confirm_open: true, show_rules: true, show_irrigate: false, confirm_irrigate: true, ...config };
}
function valveAction(entityId, state, features = 3) {
  const domain = entityId?.split(".")[0];
  if (domain === "switch" && ["on", "off"].includes(state)) return { domain, service: state === "on" ? "turn_off" : "turn_on" };
  if (domain !== "valve") return null;
  if (state === "open" && features & 2) return { domain, service: "close_valve" };
  if (state === "closed" && features & 1) return { domain, service: "open_valve" };
  return null;
}
function zoneModel(config, states) {
  const main = states[config.entity];
  const bucket = states[config.bucket_entity];
  const valve = states[config.valve_entity];
  const needed = states[config.irrigation_needed_entity]?.state;
  const active = ["on", "open", "opening", "closing"].includes(valve?.state);
  const balance = numeric(bucket?.state);
  const capacity = numeric(main?.attributes?.maximum_bucket);
  const max = config.bucket_max ?? (capacity > 0 ? capacity : 25);
  const min = config.bucket_min ?? -max;
  const position = balance === null ? null : clamp((balance - min) / (max - min) * 100, 0, 100);
  const zero = -min / (max - min) * 100;
  const moistureEntity = states[config.moisture_entity];
  const moisture = numeric(moistureEntity?.state);
  const moisturePercent = moistureEntity?.attributes?.unit_of_measurement === "%" && moisture !== null;
  const status = active ? "watering" : needed === "on" ? "needed" : needed === "off" ? "balanced" : "unknown";
  const problemEntity = states[config.problem_entity];
  const problem = config.problem_entity || config._problemExpected ? problemEntity?.state === "on" ? "active" : problemEntity?.state === "off" ? "clear" : "unknown" : null;
  const reason = problemEntity?.attributes?.reason;
  const problemReason = problem === "active" && typeof reason === "string" && reason.trim() ? reason.trim() : null;
  return {
    main,
    balance,
    min,
    max,
    zero,
    position,
    moisture,
    et: numeric(states[config.et_entity]?.state),
    problem,
    problemReason,
    moisturePercent,
    moistureFill: moisturePercent ? clamp(moisture, 0, 100) : 0,
    status,
    active,
    valve,
    action: config.valve_entity ? valveAction(config.valve_entity, valve?.state, valve?.attributes?.supported_features ?? 0) : null
  };
}
function durationParts(state) {
  const value = numeric(state?.state);
  if (value === null) return null;
  const factor = { s: 1, sec: 1, min: 60, h: 3600 }[state?.attributes?.unit_of_measurement];
  if (!factor) return { raw: true, value, unit: state?.attributes?.unit_of_measurement || "" };
  const seconds = Math.max(0, Math.round(value * factor));
  if (seconds < 60) return { value: seconds, unit: "s" };
  if (seconds < 3600) return { value: Math.floor(seconds / 60), unit: "min", remainder: seconds % 60, remainderUnit: "s" };
  return { value: Math.floor(seconds / 3600), unit: "h", remainder: Math.floor(seconds % 3600 / 60), remainderUnit: "min" };
}

// src/discovery.js
var hasZone = (config) => config?.zone !== void 0 && config.zone !== "";
var roles = { entity: "duration", irrigation_needed_entity: "irrigation_needed", bucket_entity: "live_bucket", water_used_entity: "water_used", et_entity: "et_value", problem_entity: "problem", irrigate_entity: "irrigate_now" };
function resolveZone(config, discovery) {
  if (!hasZone(config)) return config;
  const zone = discovery?.zones?.find((zone2) => String(zone2.id) === String(config.zone));
  const result = { ...config };
  if (!zone) return { ...result, _discoveryIssue: discovery?.error ? "discoveryFailed" : discovery ? "zoneMissing" : "loading" };
  result.name = config.name || zone.name;
  result._etExpected = true;
  result._problemExpected = true;
  const registry = discovery.registry || [];
  for (const [key, role] of Object.entries(roles)) {
    if (config[key]) continue;
    const candidates = registry.filter((entry) => entry.platform === "smart_irrigation" && !entry.disabled_by && entry.unique_id === `smart_irrigation_${zone.id}_${role}` && entry.entity_id?.startsWith(key === "irrigate_entity" ? "button." : ["irrigation_needed_entity", "problem_entity"].includes(key) ? "binary_sensor." : "sensor."));
    if (candidates.length === 1) result[key] = candidates[0].entity_id;
  }
  if (!config.moisture_entity && /^sensor\.[a-z0-9_]+$/.test(zone.soil_moisture_sensor || "")) result.moisture_entity = zone.soil_moisture_sensor;
  const nativeValves = registry.filter((entry) => entry.platform === "smart_irrigation" && !entry.disabled_by && entry.unique_id === `smart_irrigation_${zone.id}_valve` && entry.entity_id?.startsWith("valve."));
  if (!config.valve_entity && zone.linked_entity && nativeValves.length === 1) result.valve_entity = nativeValves[0].entity_id;
  if (!result.valve_entity && /^(switch|valve)\.[a-z0-9_]+$/.test(zone.linked_entity || "")) result.valve_entity = zone.linked_entity;
  result._nativeValve = nativeValves.some((entry) => entry.entity_id === result.valve_entity);
  const users = discovery.zones.filter((item) => item.linked_entity === result.valve_entity);
  result._sharedValve = result.valve_entity && users.length > 1 ? users.length : 0;
  result._autoMissing = Object.keys(roles).filter((key) => !["et_entity", "problem_entity", "irrigate_entity"].includes(key) && !result[key]);
  if (discovery.error) result._discoveryIssue = "discoveryFailed";
  return result;
}
var readers = /* @__PURE__ */ new WeakMap();
function watchDiscovery(hass, callback) {
  const key = hass.connection || hass;
  let reader = readers.get(key);
  if (!reader) {
    reader = { listeners: /* @__PURE__ */ new Set(), snapshot: null, pending: false, again: false, cleanups: [] };
    readers.set(key, reader);
  }
  reader.hass = hass;
  reader.listeners.add(callback);
  if (reader.snapshot) callback(reader.snapshot);
  const refresh = async () => {
    if (reader.pending) {
      reader.again = true;
      return;
    }
    reader.pending = true;
    const results = await Promise.allSettled([
      Promise.resolve().then(() => reader.hass.callWS({ type: "smart_irrigation/zones" })),
      Promise.resolve().then(() => reader.hass.callWS({ type: "config/entity_registry/list" }))
    ]);
    reader.snapshot = {
      zones: results[0].status === "fulfilled" && Array.isArray(results[0].value) ? results[0].value : [],
      registry: results[1].status === "fulfilled" && Array.isArray(results[1].value) ? results[1].value : [],
      error: results.some((result) => result.status === "rejected" || !Array.isArray(result.value))
    };
    reader.pending = false;
    for (const listener of reader.listeners) listener(reader.snapshot);
    if (reader.again && reader.listeners.size) {
      reader.again = false;
      void refresh();
    }
  };
  if (reader.listeners.size === 1) {
    const connection = hass.connection;
    const subscribe = (promise) => Promise.resolve(promise).then((unsubscribe) => {
      if (reader.listeners.size) reader.cleanups.push(unsubscribe);
      else unsubscribe();
    }).catch(() => {
    });
    if (connection?.subscribeEvents) subscribe(connection.subscribeEvents(refresh, "entity_registry_updated"));
    if (connection?.subscribeMessage) subscribe(connection.subscribeMessage(refresh, { type: "smart_irrigation_config_updated" }));
    if (connection?.addEventListener) {
      connection.addEventListener("ready", refresh);
      reader.cleanups.push(() => connection.removeEventListener("ready", refresh));
    }
    void refresh();
  }
  return () => {
    reader.listeners.delete(callback);
    if (!reader.listeners.size) {
      reader.cleanups.splice(0).forEach((cleanup) => cleanup());
      readers.delete(key);
    }
  };
}
function sameEntities(a, b) {
  return entityKeys.every((key) => a?.[key] === b?.[key]);
}

// src/irrigate.js
function irrigateAction(config, states, system, discovery) {
  const entity = config.irrigate_entity;
  const state = states[entity]?.state;
  return config.show_irrigate === true && !irrigateIssue(config, states, system, discovery) && /^button\.[a-z0-9_]+$/.test(entity || "") && state !== void 0 && state !== "unavailable" ? { domain: "button", service: "press", entity } : null;
}
function irrigateIssue(config, states, system, discovery) {
  const issue = wateringIssue(system);
  if (issue) return issue;
  if (!config.irrigate_entity) return "missingButton";
  if (!states[config.irrigate_entity] || states[config.irrigate_entity].state === "unavailable") return "buttonUnavailable";
  if (config.entity && numeric(states[config.entity]?.state) !== null && numeric(states[config.entity]?.state) <= 0) return "noDemand";
  if (!config.entity && !discovery?.error && Array.isArray(discovery?.zones)) {
    const zones = discovery.zones.filter((zone) => zone.linked_entity && zone.state !== "disabled");
    if (zones.length && zones.every((zone) => {
      const entity = resolveZone({ zone: zone.id }, discovery).entity;
      const duration = numeric(entity ? states[entity]?.state : zone.duration);
      return duration !== null && duration <= 0;
    })) return "noDemand";
  }
  return null;
}
var irrigateText = {
  de: { masterOff: "Berechnen und Bew\xE4ssern ist zentral ausgeschaltet. Hauptschalter in Smart Irrigation aktivieren.", noDemand: "Kein berechneter Bew\xE4sserungsbedarf \xB7 Dauer 0 s.", now: "Jetzt bew\xE4ssern", all: "Alle Zonen bew\xE4ssern", detail: "Berechneter Lauf \xB7 Smart Irrigation", statusUnknown: "Status der nativen Steuerung noch nicht verf\xFCgbar. Verbindung zu Smart Irrigation pr\xFCfen.", enableNative: "Direkte Ventilsteuerung in Smart Irrigation aktivieren.", missingButton: "Native Steuerung ist aktiv, aber der Bew\xE4sserungsbutton fehlt. Smart-Irrigation-Integration einmal neu laden. Erscheint nur der globale Button, Home Assistant neu starten. Danach das Dashboard aktualisieren.", buttonUnavailable: "Native Steuerung ist aktiv, aber der konfigurierte Bew\xE4sserungsbutton ist nicht verf\xFCgbar. Entit\xE4t und Integration pr\xFCfen.", confirm: "Den berechneten Bew\xE4sserungslauf \xFCber Smart Irrigation starten?", confirmAll: "Die berechneten Bew\xE4sserungsl\xE4ufe aller geeigneten Zonen \xFCber Smart Irrigation starten?" },
  en: { masterOff: "Calculation and watering are disabled centrally. Enable the Smart Irrigation master switch.", noDemand: "No calculated watering needed \xB7 duration 0 s.", now: "Water now", all: "Water all zones", detail: "Calculated run \xB7 Smart Irrigation", statusUnknown: "Native control status is not available yet. Check the Smart Irrigation connection.", enableNative: "Enable direct valve control in Smart Irrigation.", missingButton: "Native control is enabled, but its watering button is missing. Reload the Smart Irrigation integration once. If only the global button appears, restart Home Assistant. Then refresh the dashboard.", buttonUnavailable: "Native control is enabled, but the configured watering button is unavailable. Check the entity and integration.", confirm: "Start the calculated watering run through Smart Irrigation?", confirmAll: "Start calculated watering runs for all eligible zones through Smart Irrigation?" }
};
for (const lang of ["de", "en"]) irrigateText[lang].calculateOnly = operationText[lang].calculateOnly;

// src/overview-data.js
var readers2 = /* @__PURE__ */ new WeakMap();
function watchOverview(hass, callback) {
  const key = hass.connection || hass;
  let reader = readers2.get(key);
  if (!reader) {
    reader = { hass, listeners: /* @__PURE__ */ new Set(), snapshot: null, pending: false, again: false, cleanup: [], timer: null };
    readers2.set(key, reader);
  }
  reader.hass = hass;
  reader.listeners.add(callback);
  if (reader.snapshot) callback(reader.snapshot);
  const refresh = async () => {
    if (reader.pending) {
      reader.again = true;
      return;
    }
    reader.pending = true;
    const results = await Promise.allSettled(["info", "config"].map((path) => Promise.resolve().then(() => reader.hass.callWS({ type: `smart_irrigation/${path}` }))));
    const valid = (result) => result.status === "fulfilled" && result.value !== null && typeof result.value === "object" && !Array.isArray(result.value);
    const config = valid(results[1]) ? results[1].value : null;
    let controller = null, controllerError = false;
    if (config?.full_controller === true) {
      try {
        controller = await reader.hass.callWS({ type: "smart_irrigation/programs_state" });
        if (!controller?.live || typeof controller.live !== "object") throw new Error("Missing runtime state");
      } catch {
        controller = null;
        controllerError = true;
      }
    }
    reader.snapshot = { info: valid(results[0]) ? results[0].value : null, config, controller, controllerError, error: results.some((result) => !valid(result)) };
    reader.pending = false;
    for (const listener of reader.listeners) listener(reader.snapshot);
    if (reader.again && reader.listeners.size) {
      reader.again = false;
      void refresh();
    }
  };
  if (reader.listeners.size === 1) {
    const connection = hass.connection;
    if (connection?.subscribeMessage) Promise.resolve(connection.subscribeMessage(refresh, { type: "smart_irrigation_config_updated" })).then((unsubscribe) => {
      if (reader.listeners.size) reader.cleanup.push(unsubscribe);
      else unsubscribe();
    }).catch(() => {
    });
    if (connection?.addEventListener) {
      connection.addEventListener("ready", refresh);
      reader.cleanup.push(() => connection.removeEventListener("ready", refresh));
    }
    reader.timer = setInterval(refresh, 15e3);
    reader.timer.unref?.();
    void refresh();
  }
  return { refresh, setHass: (value) => {
    reader.hass = value;
  }, unsubscribe: () => {
    reader.listeners.delete(callback);
    if (!reader.listeners.size) {
      clearInterval(reader.timer);
      reader.cleanup.splice(0).forEach((cleanup) => cleanup());
      readers2.delete(key);
    }
  } };
}

// src/rules.js
function zoneRules(config, discovery, system) {
  if (config.show_rules === false || config.zone === void 0 || config.zone === "") return null;
  const zone = discovery?.zones?.find((item) => String(item.id) === String(config.zone));
  if (!zone) return null;
  const ownDays = numeric(zone.days_between_irrigation);
  const rawChecks = system?.info?.skip_preview?.checks;
  const checks = Array.isArray(rawChecks) ? rawChecks : null;
  const dayCheck = checks?.find((item) => item.id === "days_between");
  const soilCheck = checks?.find((item) => item.id === "soil_moisture");
  const soil = soilCheck?.zones?.find((item) => String(item.zone_id) === String(zone.id));
  const unit = system?.config?.stored_units || system?.config?.units;
  const held = [];
  if (dayCheck?.enabled === true && dayCheck.available === true && dayCheck.zones_held?.some((item) => String(item?.zone_id ?? item?.id ?? item) === String(zone.id))) held.push("intervalHeld");
  if (soilCheck?.enabled === true && soilCheck.available === true && soil?.held === true) held.push("moistureHeld");
  const globalHolds = checks?.filter((item) => !["days_between", "soil_moisture"].includes(item.id) && item.enabled === true && item.available === true && item.skip === true) || [];
  if (globalHolds.length) held.push("globalHeld");
  return {
    threshold: numeric(zone.irrigation_threshold),
    unit: unit === "metric" ? "mm" : unit === "imperial" ? "in" : null,
    days: ownDays ?? numeric(system?.config?.days_between_irrigation),
    inherited: ownDays === null,
    moisture: zone.soil_moisture_sensor ? numeric(zone.soil_moisture_threshold) : null,
    hasMoisture: !!zone.soil_moisture_sensor,
    maxSeconds: numeric(zone.maximum_duration),
    held,
    checksKnown: !!checks?.length && !system?.error && checks.every((item) => item.enabled !== true || item.available === true)
  };
}
var ruleLabels = {
  de: { title: "Bew\xE4sserungsregeln", threshold: "Defizitschwelle", thresholdHint: "Konfigurierte Startschwelle \xB7 kein Zielwert der Wasserbilanz", interval: "Mindestabstand", day: "Tag", days: "Tage", own: "Zone", global: "Global", moisture: "Bodenfeuchte-Sperre", noSensor: "Kein Sensor", at: "ab", limit: "Laufzeitlimit", unlimited: "Ohne Limit", intervalHeld: "Mindestabstand noch nicht erreicht", moistureHeld: "Bodenfeuchte h\xE4lt die Zone zur\xFCck", globalHeld: "Zentrale Schutzpr\xFCfung h\xE4lt den Start zur\xFCck", unknown: "Aktuelle Schutzpr\xFCfung nicht verf\xFCgbar", source: "Konfigurierte Werte \xB7 \xC4nderungen in Smart Irrigation" },
  en: { title: "Irrigation rules", threshold: "Deficit threshold", thresholdHint: "Configured start threshold \xB7 not a water balance target", interval: "Minimum interval", day: "day", days: "days", own: "Zone", global: "Global", moisture: "Soil moisture hold", noSensor: "No sensor", at: "from", limit: "Runtime limit", unlimited: "No limit", intervalHeld: "Minimum interval not yet reached", moistureHeld: "Soil moisture is holding this zone", globalHeld: "A central protection check is holding the start", unknown: "Current protection preview unavailable", source: "Configured values \xB7 edit in Smart Irrigation" }
};

// src/styles.js
var styles = `
:host { display:block; container-type:inline-size; --iz-green:#36856b; --iz-blue:#498bb0; --iz-amber:#ad722c; }
:host([dark]) { --iz-green:#83c6a5; --iz-blue:#8dbdd8; --iz-amber:#dfb777; --iz-button-text:#132c21; --iz-problem:var(--error-color,#f2a69f); }
* { box-sizing:border-box; }
ha-card { display:block; overflow:hidden; position:relative; border-radius:var(--ha-card-border-radius,24px); background:var(--ha-card-background,var(--card-background-color,#fff)); color:var(--primary-text-color,#233c33); border:1px solid var(--ha-card-border-color,var(--divider-color,#e1e9e3)); font-family:var(--paper-font-body1_-_font-family,inherit); }
.wrap { padding:24px; background:radial-gradient(ellipse at 100% 0%,color-mix(in srgb,var(--iz-green) 9%,transparent),transparent 65%); }
header { display:flex; gap:12px; align-items:center; }
.zone-icon { width:44px; height:44px; border-radius:15px; display:grid; place-items:center; background:color-mix(in srgb,var(--iz-green) 12%,transparent); color:var(--iz-green); flex-shrink:0; }
ha-icon { --mdc-icon-size:22px; display:inline-flex; }
.heading { min-width:0; flex:1; }
.eyebrow { font-size:10px; font-weight:700; letter-spacing:1.8px; text-transform:uppercase; color:var(--secondary-text-color,#77877f); }
h2 { margin:4px 0 0; font-size:23px; line-height:1.2; font-weight:650; letter-spacing:-.6px; overflow-wrap:anywhere; }
button { font:inherit; color:inherit; cursor:pointer; -webkit-tap-highlight-color:transparent; }
button:focus-visible { outline:3px solid var(--primary-color,#498bb0); outline-offset:3px; }
button:disabled { cursor:default; opacity:.55; }
.more { border:0; background:transparent; padding:10px; border-radius:50%; color:var(--secondary-text-color,#77877f); }
.status { display:inline-flex; gap:7px; align-items:center; font-size:11px; font-weight:600; margin-top:18px; padding:7px 11px; border-radius:24px; color:var(--iz-green); background:color-mix(in srgb,var(--iz-green) 10%,transparent); }
.status.needed { color:var(--iz-amber); background:color-mix(in srgb,var(--iz-amber) 12%,transparent); }
.status.watering { color:var(--iz-blue); background:color-mix(in srgb,var(--iz-blue) 12%,transparent); }
.status.unknown { color:var(--secondary-text-color,#77877f); background:var(--secondary-background-color,#f1f3f1); }
.dot { width:6px; height:6px; border-radius:50%; background:currentColor; }
.watering .dot { animation:breathe 2s ease-in-out infinite; }
.overview { display:flex; align-items:center; gap:22px; margin:25px 0; }
.ring { width:136px; height:136px; flex-shrink:0; position:relative; display:grid; place-items:center; color:var(--iz-green); }
.ring svg { position:absolute; inset:0; width:100%; height:100%; transform:rotate(-90deg); overflow:visible; }
.track { stroke:color-mix(in srgb,var(--iz-green) 12%,transparent); }
.arc { stroke:var(--iz-green); transition:stroke-dasharray .6s ease; stroke-linecap:round; }
.ring-content { text-align:center; padding:16px; }
.ring-content ha-icon { --mdc-icon-size:20px; }
.ring-value { font-size:32px; font-weight:600; letter-spacing:-1.5px; line-height:1.3; font-variant-numeric:tabular-nums; }
.ring-value small { font-size:14px; font-weight:500; letter-spacing:0; margin-left:2px; }
.ring-label { font-size:10px; color:var(--secondary-text-color,#77877f); }
.balance { flex:1; min-width:0; }
.balance-detail { display:block; width:100%; padding:0; border:0; background:transparent; text-align:start; border-radius:6px; }
.balance-label { display:flex; align-items:center; justify-content:space-between; gap:4px; }
.balance-label ha-icon { --mdc-icon-size:14px; flex-shrink:0; }
.label { font-size:12px; color:var(--secondary-text-color,#77877f); line-height:1.4; }
.balance-value { font-size:29px; font-weight:550; letter-spacing:-1px; margin:5px 0 3px; font-variant-numeric:tabular-nums; }
.balance-value small { font-size:13px; font-weight:400; letter-spacing:0; }
.hint { font-size:11px; color:var(--iz-green); }
.deficit .hint,.deficit .balance-value { color:var(--iz-amber); }
.balance-bar { height:8px; border-radius:10px; position:relative; margin-top:19px; background:linear-gradient(to right,color-mix(in srgb,var(--iz-amber) 22%,transparent) var(--zero),color-mix(in srgb,var(--iz-blue) 17%,transparent) var(--zero)); }
.zero { position:absolute; left:var(--zero); height:14px; top:-3px; width:1px; background:var(--secondary-text-color,#77877f); opacity:.5; }
.marker { position:absolute; top:-3px; left:var(--position); width:14px; height:14px; margin-left:-7px; border:3px solid var(--ha-card-background,var(--card-background-color,#fff)); border-radius:50%; background:var(--iz-green); box-shadow:0 0 0 1px var(--iz-green); transition:left .5s ease; }
.deficit .marker { background:var(--iz-amber); box-shadow:0 0 0 1px var(--iz-amber); }
.scale { position:relative; display:flex; justify-content:space-between; margin-top:8px; font-size:9px; color:var(--secondary-text-color,#77877f); }
.scale .center { position:absolute; left:var(--zero); transform:translateX(-50%); }
.stats { display:grid; grid-template-columns:1fr 1fr; gap:10px; }
.stat { display:flex; flex-direction:column; gap:10px; align-items:flex-start; border:0; text-align:start; background:color-mix(in srgb,var(--primary-text-color,#233c33) 4%,transparent); border-radius:16px; padding:16px; min-width:0; }
.stat ha-icon { color:var(--iz-green); --mdc-icon-size:21px; }
.stat:last-child ha-icon { color:var(--iz-blue); }
.stat-value { font-size:23px; font-weight:550; letter-spacing:-.6px; overflow-wrap:anywhere; }
.stat-value small { font-size:12px; letter-spacing:0; font-weight:400; }
.stat .label { font-size:10px; margin-top:3px; }
.control { display:flex; gap:12px; align-items:center; margin-top:18px; padding-top:18px; border-top:1px solid var(--divider-color,#e1e9e3); }
.control-copy { flex:1; min-width:0; }
.control-title { font-size:12px; font-weight:600; }
.control-state { font-size:10px; margin-top:4px; color:var(--secondary-text-color,#77877f); }
.control button { border:0; border-radius:12px; padding:11px 15px; min-height:44px; background:var(--iz-green); color:var(--iz-button-text,#fff); font-size:12px; font-weight:600; }
.control button.close { background:color-mix(in srgb,var(--iz-blue) 14%,transparent); color:var(--iz-blue); }
.notice { font-size:11px; line-height:1.5; margin-top:14px; color:var(--secondary-text-color,#77877f); overflow-wrap:anywhere; }
.error { color:var(--error-color,#b34b43); }
.empty-overview { margin:24px 0; }
.ring-button { border:0; padding:0; border-radius:50%; background:transparent; }
.et-detail { display:flex; align-items:center; gap:5px; width:100%; border:0; background:transparent; padding:10px 0 0; text-align:start; font-size:9px; color:var(--secondary-text-color,#77877f); line-height:1.4; }
.et-detail ha-icon { --mdc-icon-size:15px; color:var(--iz-amber); flex-shrink:0; }
.et-detail strong { margin-left:auto; font-size:12px; font-weight:550; white-space:nowrap; color:var(--primary-text-color,#233c33); }
.et-detail small { font-size:9px; font-weight:400; }
.problem-banner { margin-top:16px; padding:12px; border-radius:13px; color:var(--iz-problem,var(--error-color,#b34b43)); background:color-mix(in srgb,var(--iz-problem,var(--error-color,#b34b43)) 9%,transparent); border:1px solid color-mix(in srgb,var(--iz-problem,var(--error-color,#b34b43)) 30%,transparent); }
.problem-banner.unknown { color:var(--iz-amber); background:color-mix(in srgb,var(--iz-amber) 9%,transparent); border-color:color-mix(in srgb,var(--iz-amber) 30%,transparent); }
.problem-content { display:flex; align-items:flex-start; gap:10px; width:100%; padding:0; border:0; background:transparent; color:inherit; text-align:start; }
.problem-content ha-icon { flex-shrink:0; --mdc-icon-size:20px; }
.problem-content>span { min-width:0; overflow-wrap:anywhere; }
.problem-content strong { display:block; font-size:12px; line-height:1.4; }
.problem-content span span { display:block; font-size:10px; line-height:1.5; margin-top:3px; }
@keyframes breathe { 50% { opacity:.35; } }
@media (prefers-reduced-motion:reduce) { *,*::before,*::after { animation:none!important; transition:none!important; } }
@container (max-width:340px) { .wrap { padding:18px; } .overview { gap:16px; } .ring { width:112px; height:112px; } .ring-value { font-size:27px; } .balance-value { font-size:25px; } .stat { padding:13px; } }
@container (max-width:260px) { .overview { flex-direction:column; align-items:stretch; } .ring { margin:auto; } .stats { grid-template-columns:1fr; } .control { flex-wrap:wrap; } }

.rules { margin:20px 0; padding:16px 0 0; border-top:1px solid var(--divider-color,#e1e9e3); }
.rules-heading { display:flex; align-items:center; gap:8px; font-size:12px; font-weight:650; color:var(--iz-green); margin-bottom:14px; }
.rules-heading ha-icon { --mdc-icon-size:18px; }
.rules-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:16px 12px; }
.rule { display:flex; gap:8px; min-width:0; align-items:flex-start; }
.rule > ha-icon { --mdc-icon-size:18px; color:var(--secondary-text-color,#77877f); flex-shrink:0; margin-top:2px; }
.rule .label { font-size:10px; overflow-wrap:anywhere; }
.rule-value { font-size:15px; font-weight:650; margin-top:3px; overflow-wrap:anywhere; }
.rule-value small { font-size:11px; font-weight:500; }
.rule-source { font-size:10px; color:var(--secondary-text-color,#77877f); margin-top:2px; }
.rule-note { font-size:10px; line-height:1.6; color:var(--secondary-text-color,#77877f); margin-top:12px; }
.rule-holds { padding:10px; margin-top:14px; border-radius:12px; color:var(--iz-amber); background:color-mix(in srgb,var(--iz-amber) 10%,transparent); font-size:11px; line-height:1.5; }
.rule-holds > div { display:flex; gap:7px; align-items:center; }
.rule-holds ha-icon { --mdc-icon-size:16px; flex-shrink:0; }

.zone-summary { display:flex; gap:12px; justify-content:space-between; align-items:center; margin-top:18px; }
.zone-summary .status { margin:0; min-width:0; line-height:1.4; }
.zone-summary .dot { flex-shrink:0; }
.zone-summary .control { margin:0; padding:0; border:0; gap:8px; min-width:0; justify-content:flex-end; }
.zone-summary .control > ha-icon { display:none; }
.zone-summary .control-title { font-size:10px; max-width:105px; line-height:1.5; color:var(--secondary-text-color,#77877f); }
.zone-summary .control button { padding:10px; font-size:11px; }
@container(max-width:280px) { .zone-summary { flex-wrap:wrap; } .zone-summary .control { flex:1; } }

.irrigate-control { margin-top:14px; }
.irrigate-control button { display:flex; align-items:center; justify-content:center; gap:10px; width:100%; padding:12px; border:1px solid color-mix(in srgb,var(--iz-blue) 30%,transparent); border-radius:14px; background:color-mix(in srgb,var(--iz-blue) 10%,transparent); color:var(--iz-blue); font-size:12px; font-weight:650; }
.irrigate-control small { display:block; margin-top:4px; font-size:10px; font-weight:400; }
`;

// src/editor.js
var labels = {
  de: { entity: "Berechnete Dauer (Smart Irrigation)", name: "Zonenname", icon: "Symbol", irrigation_needed_entity: "Bew\xE4sserung n\xF6tig", bucket_entity: "Wasserbilanz (live)", water_used_entity: "Wasserverbrauch", moisture_entity: "Bodenfeuchte", valve_entity: "Ventil (optional)", bucket_min: "Wasserbilanz: Skalenminimum (< 0)", bucket_max: "Wasserbilanz: Skalenmaximum (> 0)", show_control: "Manuelle Ventilsteuerung anzeigen", confirm_open: "Vor manuellem \xD6ffnen best\xE4tigen", language: "Sprache" },
  en: { entity: "Calculated duration (Smart Irrigation)", name: "Zone name", icon: "Icon", irrigation_needed_entity: "Irrigation needed", bucket_entity: "Water balance (live)", water_used_entity: "Water used", moisture_entity: "Soil moisture", valve_entity: "Valve (optional)", bucket_min: "Water balance: scale minimum (< 0)", bucket_max: "Water balance: scale maximum (> 0)", show_control: "Show manual valve control", confirm_open: "Confirm before opening manually", language: "Language" }
};
Object.assign(labels.de, { show_irrigate: "Jetzt bew\xE4ssern anzeigen (Smart Irrigation)", confirm_irrigate: "Vor Bew\xE4sserungslauf best\xE4tigen", irrigate_entity: "Jetzt bew\xE4ssern (nativer Button, optional)", show_rules: "Bew\xE4sserungsregeln anzeigen", zone: "Smart-Irrigation-Zone", overrides: "Sensoren \xFCberschreiben (optional)", et_entity: "Angewandte ET", problem_entity: "Zonenproblem" });
Object.assign(labels.en, { show_irrigate: "Show water now (Smart Irrigation)", confirm_irrigate: "Confirm before starting a watering run", irrigate_entity: "Water now (native button, optional)", show_rules: "Show irrigation rules", zone: "Smart Irrigation zone", overrides: "Override sensors (optional)", et_entity: "Applied ET", problem_entity: "Zone problem" });
var IrrigationZoneEditor = class extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }
  setConfig(config) {
    this._config = { ...config };
    this._render();
  }
  connectedCallback() {
    this._watch();
    this._render();
  }
  disconnectedCallback() {
    this._unwatch?.();
    this._unwatch = null;
    this._connection = null;
  }
  set hass(hass) {
    this._hass = hass;
    this._watch();
    this._render();
  }
  _watch() {
    if (!this.isConnected || !this._hass?.callWS) return;
    const connection = this._hass.connection || this._hass;
    if (this._connection === connection) return;
    this._unwatch?.();
    this._discovery = null;
    this._connection = connection;
    this._unwatch = watchDiscovery(this._hass, (snapshot) => {
      this._discovery = snapshot;
      this._render();
    });
  }
  _render() {
    if (!this._config || !this._hass) return;
    if (!this._form) {
      this.shadowRoot.innerHTML = '<style>.notice{font-size:12px;color:var(--secondary-text-color);margin:12px 0}summary{cursor:pointer;padding:16px 0}</style><ha-form id="main"></ha-form><div class="notice" role="status"></div><details><summary></summary><ha-form id="overrides"></ha-form></details>';
      this._form = this.shadowRoot.querySelector("#main");
      this._overrides = this.shadowRoot.querySelector("#overrides");
      const onChange = (event) => {
        event.stopPropagation();
        const config = { ...this._config, ...event.detail.value };
        if (String(config.zone ?? "") !== String(this._config.zone ?? "")) {
          for (const key of entityKeys) delete config[key];
          delete config.name;
        }
        for (const key of Object.keys(config)) if (config[key] === "" || config[key] === null || config[key] === void 0) delete config[key];
        this._config = config;
        this._render();
        this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
      };
      this._form.addEventListener("value-changed", onChange);
      this._overrides.addEventListener("value-changed", onChange);
    }
    const lang = this._config.language && this._config.language !== "auto" ? this._config.language : this._hass.language;
    const de = lang?.startsWith("de");
    const label = (schema) => labels[de ? "de" : "en"][schema.name] || schema.name;
    const zones = this._discovery?.zones || [];
    const options = [{ value: "", label: de ? "Manuell konfigurieren" : "Configure manually" }, ...zones.map((zone) => ({ value: String(zone.id), label: `${zone.name} (${zone.id})` }))];
    if (hasZone(this._config) && !zones.some((zone) => String(zone.id) === String(this._config.zone))) options.push({ value: String(this._config.zone), label: `Zone ${this._config.zone}` });
    this._form.schema = [
      { name: "zone", selector: { select: { options } } },
      { name: "name", selector: { text: {} } },
      { name: "icon", selector: { icon: {} } },
      { name: "show_irrigate", selector: { boolean: {} } },
      { name: "confirm_irrigate", selector: { boolean: {} } },
      { name: "show_rules", selector: { boolean: {} } },
      { name: "show_control", selector: { boolean: {} } },
      { name: "confirm_open", selector: { boolean: {} } },
      { name: "language", selector: { select: { options: [{ value: "auto", label: "Auto" }, { value: "de", label: "Deutsch" }, { value: "en", label: "English" }] } } }
    ];
    this._overrides.schema = [
      ...entityKeys.map((name) => ({ name, required: name === "entity" && !hasZone(this._config), selector: { entity: { domain: name === "irrigate_entity" ? "button" : name === "valve_entity" ? ["switch", "valve"] : ["irrigation_needed_entity", "problem_entity"].includes(name) ? "binary_sensor" : "sensor" } } })),
      { name: "bucket_min", selector: { number: { mode: "box", min: -1e4, max: -0.01, step: "any" } } },
      { name: "bucket_max", selector: { number: { mode: "box", min: 0.01, max: 1e4, step: "any" } } }
    ];
    for (const form of [this._form, this._overrides]) {
      form.hass = this._hass;
      form.data = { show_irrigate: false, confirm_irrigate: true, show_rules: true, show_control: true, confirm_open: true, language: "auto", ...this._config, zone: hasZone(this._config) ? String(this._config.zone) : "" };
      form.computeLabel = label;
    }
    this.shadowRoot.querySelector("summary").textContent = label({ name: "overrides" });
    if (!hasZone(this._config)) this.shadowRoot.querySelector("details").open = true;
    this.shadowRoot.querySelector(".notice").textContent = this._discovery?.error ? de ? "Automatische Zuordnung nicht verf\xFCgbar. Entit\xE4ten k\xF6nnen manuell eingetragen werden." : "Automatic discovery unavailable. You can configure entities manually." : de ? "Die Zone ordnet Sensoren, Bodenfeuchte und verkn\xFCpftes Ventil automatisch zu. Ein Zonenwechsel setzt manuelle Sensorzuordnungen und den Namen zur\xFCck." : "The zone automatically assigns sensors, soil moisture and the linked valve. Changing zones clears sensor overrides and the name.";
  }
};
if (!customElements.get("irrigation-zone-card-editor")) customElements.define("irrigation-zone-card-editor", IrrigationZoneEditor);

// src/controller.js
function controllerModel(system) {
  const supported = system?.config?.full_controller === true;
  const live = system?.controller?.live;
  const programs = Array.isArray(live?.programs) ? live.programs : [];
  const paused = live?.paused === true;
  const busy = live?.cycle === true || programs.length > 0 || ["valves", "soaking", "starting"].some((key) => Array.isArray(live?.[key]) && live[key].length > 0);
  return {
    supported,
    live,
    programs,
    paused,
    busy,
    available: supported && !!live && !system?.controllerError,
    enabled: !wateringIssue(system),
    state: !live || system?.controllerError ? "unknown" : paused ? "paused" : busy ? "running" : "idle"
  };
}
function controllerAction(config, system, key) {
  const model = controllerModel(system);
  if (config.show_actions === false || config.show_controller === false || !model.available) return null;
  const service = key === "controller_stop" && (model.busy || model.paused) ? "stop_watering" : key === "controller_resume" && model.paused && model.enabled ? "resume_watering" : key === "controller_pause" && model.busy && !model.paused && model.enabled ? "pause_watering" : null;
  return service ? { domain: "smart_irrigation", service, data: service === "pause_watering" ? { minutes: config.pause_minutes ?? 60 } : {} } : null;
}
var controllerText = {
  de: { title: "Nativer Controller", master: "Berechnen & bew\xE4ssern", on: "Zentrale Steuerung aktiv", off: "Zentrale Steuerung aus", masterNote: "Aus stoppt Berechnung und Bew\xE4sserung.", confirm: "Berechnung und automatische Bew\xE4sserung wieder aktivieren?", idle: "Bereit \xB7 kein Lauf aktiv", running: "Bew\xE4sserung l\xE4uft", paused: "Lauf pausiert", unknown: "Controller-Status nicht verf\xFCgbar", pause: "Pause", resume: "Fortsetzen", stop: "Stoppen", open: "Programme & Planung \xF6ffnen", remaining: "verbleibend", step: "Schritt", until: "Pause bis", error: "Controller-Daten nicht verf\xFCgbar.", resumeConfirm: "Den pausierten Bew\xE4sserungslauf fortsetzen?" },
  en: { title: "Native controller", master: "Calculate & water", on: "Central control enabled", off: "Central control disabled", masterNote: "Off stops calculation and watering.", confirm: "Enable calculation and automatic watering again?", idle: "Ready \xB7 no active run", running: "Watering in progress", paused: "Run paused", unknown: "Controller status unavailable", pause: "Pause", resume: "Resume", stop: "Stop", open: "Open programs & planning", remaining: "remaining", step: "Step", until: "Paused until", error: "Controller data unavailable.", resumeConfirm: "Resume the paused watering run?" }
};

// src/overview-model.js
var overviewEntityKeys = ["automation_entity", "main_valve_entity", "calculate_entity", "update_weather_entity", "precipitation_switch_entity", "precipitation_threshold_entity", "irrigate_entity", "irrigation_enabled_entity"];
var globalRoles = {
  irrigation_enabled_entity: ["switch", "smart_irrigation_irrigation_enabled"],
  irrigate_entity: ["button", "smart_irrigation_irrigate_all"],
  calculate_entity: ["button", "smart_irrigation_calculate_all"],
  update_weather_entity: ["button", "smart_irrigation_update_weather"],
  precipitation_switch_entity: ["switch", "smart_irrigation_skip_irrigation_on_precipitation"],
  precipitation_threshold_entity: ["number", "smart_irrigation_precipitation_threshold"]
};
function validateOverviewConfig(config) {
  if (!config || typeof config !== "object") throw new Error("Invalid overview configuration.");
  for (const key of overviewEntityKeys) {
    if (config[key] !== void 0 && config[key] !== "" && (typeof config[key] !== "string" || !/^[a-z_]+\.[a-z0-9_]+$/.test(config[key]))) throw new Error(`${key}: invalid entity ID`);
    if (!config[key]) continue;
    const domains = key === "automation_entity" ? ["automation"] : key === "main_valve_entity" ? ["switch", "valve"] : [globalRoles[key][0]];
    if (!domains.includes(config[key].split(".")[0])) throw new Error(`${key}: expected ${domains.join(" or ")}.`);
  }
  if (config.language !== void 0 && !["auto", "de", "en"].includes(config.language)) throw new Error("language must be auto, de or en.");
  for (const key of ["name", "icon", "automation_name"]) if (config[key] !== void 0 && typeof config[key] !== "string") throw new Error(`${key} must be a string.`);
  for (const key of ["show_actions", "show_control", "show_irrigate", "show_native_control", "show_master_control", "show_controller", "confirm_native", "confirm_open", "confirm_irrigate"]) if (config[key] !== void 0 && typeof config[key] !== "boolean") throw new Error(`${key} must be a boolean.`);
  if (config.pause_minutes !== void 0 && (!Number.isInteger(config.pause_minutes) || config.pause_minutes < 1 || config.pause_minutes > 1440)) throw new Error("pause_minutes must be an integer from 1 to 1440.");
  return { show_actions: true, show_master_control: true, show_controller: true, pause_minutes: 60, show_native_control: true, confirm_native: true, show_control: true, show_irrigate: false, confirm_irrigate: true, confirm_open: true, ...config };
}
function resolveOverview(config, discovery) {
  const result = { ...config };
  for (const [key, [domain, uniqueId]] of Object.entries(globalRoles)) {
    if (result[key]) continue;
    const entries = (discovery?.registry || []).filter((entry) => entry.platform === "smart_irrigation" && entry.unique_id === uniqueId && !entry.disabled_by && entry.entity_id?.startsWith(domain + "."));
    if (entries.length === 1) result[key] = entries[0].entity_id;
  }
  return result;
}
function overviewModel(config, states, system, discovery) {
  const modes = hasOperationModes(system?.config);
  const mode = operationMode(system?.config);
  const info = system?.info;
  const settings = system?.config;
  const allChecks = Array.isArray(info?.skip_preview?.checks) ? info.skip_preview.checks : [];
  const checks = allChecks.filter((check) => check.enabled === true);
  const rain = allChecks.find((check) => check.id === "precipitation");
  const forecast = numeric(rain?.forecast_mm);
  const threshold = numeric(rain?.threshold_mm);
  const duration = numeric(info?.next_irrigation_duration);
  const zoneCount = Array.isArray(discovery?.zones) && !discovery?.error ? discovery.zones.length : null;
  const needed = Array.isArray(info?.next_irrigation_zones) ? info.next_irrigation_zones.length : null;
  const automation = states[config.automation_entity]?.state;
  const controller = controllerModel(system);
  const running = controller.busy || Array.isArray(settings?.active_valve_runs) && settings.active_valve_runs.length > 0;
  let status = "unknown";
  if (system?.error || !info || !settings) status = "unknown";
  else if (settings.irrigation_enabled === false || controller.paused) status = "paused";
  else if (running) status = "running";
  else if (modes && mode === "calculate") status = "calculateOnly";
  else if (settings.direct_valve_control_enabled !== true && automation === "off") status = "paused";
  else if (settings.direct_valve_control_enabled !== true && config.automation_entity && automation !== "on") status = "unknown";
  else if (info.skip_preview?.should_skip === true) status = "blocked";
  else if (duration === 0) status = "noDemand";
  else if (duration > 0) status = info.start_trigger_armed === true ? "scheduled" : "demand";
  const programs = Array.isArray(system?.controller?.programs) ? system.controller.programs : [];
  const nextProgram = modes ? programs.filter((p) => p.next_start && Number.isFinite(Date.parse(p.next_start))).sort((a, b) => Date.parse(a.next_start) - Date.parse(b.next_start))[0] : null;
  const nextStart = modes && mode !== "water" ? null : modes ? nextProgram?.next_start ?? null : info?.next_irrigation_start;
  const armed = modes ? !!nextStart : info?.start_trigger_armed;
  return {
    modes,
    mode,
    nextStart,
    armed,
    nextProgram,
    info,
    settings,
    checks,
    rain,
    forecast,
    threshold,
    duration,
    zoneCount,
    needed,
    automation,
    running,
    status,
    rainFill: forecast !== null && threshold > 0 ? Math.min(100, forecast / threshold * 100) : null,
    estimated: info?.durations_estimated === true,
    valveState: states[config.main_valve_entity]?.state,
    stale: Array.isArray(info?.stale_zones) && info.stale_zones.length > 0
  };
}
function overviewAction(config, states, key, system) {
  const entity = config[key];
  const state = states[entity]?.state;
  if (!entity || state === void 0 || state === "unavailable") return null;
  if (key === "calculate_entity" && system?.config?.irrigation_enabled === false) return null;
  if (key === "irrigation_enabled_entity" && config.show_master_control !== false && entity.startsWith("switch.") && ["on", "off"].includes(state)) return { domain: "switch", service: state === "on" ? "turn_off" : "turn_on", entity };
  if (key === "main_valve_entity") {
    const action = valveAction(entity, state, states[entity]?.attributes?.supported_features ?? 0);
    return action ? { ...action, entity } : null;
  }
  if (["calculate_entity", "update_weather_entity"].includes(key) && entity.startsWith("button.")) return { domain: "button", service: "press", entity };
  if (key === "automation_entity" && entity.startsWith("automation.") && ["on", "off"].includes(state)) return { domain: "automation", service: state === "on" ? "turn_off" : "turn_on", entity };
  if (key === "precipitation_switch_entity" && entity.startsWith("switch.") && ["on", "off"].includes(state)) return { domain: "switch", service: state === "on" ? "turn_off" : "turn_on", entity };
  return null;
}

// src/overview-editor.js
var labels2 = {
  de: { irrigation_enabled_entity: "Zentraler Hauptschalter (automatisch erkannt)", show_master_control: "Zentralen Hauptschalter anzeigen", show_controller: "Controller und Laufaktionen anzeigen", pause_minutes: "Pausendauer (Minuten)", automation_name: "Bezeichnung der optionalen Automation", show_native_control: "Native Ventilsteuerung anzeigen", confirm_native: "Vor Aktivierung der nativen Steuerung best\xE4tigen", show_control: "Hauptventil direkt steuern", show_irrigate: "Alle Zonen bew\xE4ssern anzeigen (Smart Irrigation)", confirm_irrigate: "Vor Bew\xE4sserungslauf best\xE4tigen", irrigate_entity: "Alle Zonen bew\xE4ssern (nativer Button, optional)", name: "Titel", icon: "Symbol", language: "Sprache", show_actions: "Zentrale Aktionen anzeigen", automation_entity: "Eigene Bew\xE4sserungsautomation (optional)", confirm_open: "Vor manuellem \xD6ffnen best\xE4tigen", main_valve_entity: "Hauptventil (optional, direkt schaltbar)", calculate_entity: "Alle berechnen (automatisch erkannt)", update_weather_entity: "Wetter aktualisieren (automatisch erkannt)", precipitation_switch_entity: "Regenprognose-Sperre (automatisch erkannt)", precipitation_threshold_entity: "Regenschwelle (automatisch erkannt)" },
  en: { irrigation_enabled_entity: "Central master switch (auto-discovered)", show_master_control: "Show central master switch", show_controller: "Show controller and runtime actions", pause_minutes: "Pause duration (minutes)", automation_name: "Optional automation label", show_native_control: "Show native valve control", confirm_native: "Confirm enabling native control", show_control: "Control main valve directly", show_irrigate: "Show water all zones (Smart Irrigation)", confirm_irrigate: "Confirm before starting watering", irrigate_entity: "Water all zones (native button, optional)", name: "Title", icon: "Icon", language: "Language", show_actions: "Show central actions", automation_entity: "External irrigation automation (optional)", confirm_open: "Confirm before opening manually", main_valve_entity: "Main valve (optional, direct control)", calculate_entity: "Calculate all (auto-discovered)", update_weather_entity: "Update weather (auto-discovered)", precipitation_switch_entity: "Forecast rain protection (auto-discovered)", precipitation_threshold_entity: "Rain threshold (auto-discovered)" }
};
var IrrigationOverviewEditor = class extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }
  setConfig(config) {
    this._config = { ...config };
    this._render();
  }
  set hass(hass) {
    this._hass = hass;
    this._render();
  }
  _render() {
    if (!this._config || !this._hass) return;
    if (!this._form) {
      this.shadowRoot.innerHTML = "<ha-form></ha-form>";
      this._form = this.shadowRoot.firstElementChild;
      this._form.schema = [
        { name: "name", selector: { text: {} } },
        { name: "automation_name", selector: { text: {} } },
        { name: "icon", selector: { icon: {} } },
        ...overviewEntityKeys.map((name) => ({ name, selector: { entity: { domain: name === "automation_entity" ? "automation" : name === "main_valve_entity" ? ["switch", "valve"] : name.endsWith("switch_entity") || name === "irrigation_enabled_entity" ? "switch" : name.endsWith("threshold_entity") ? "number" : "button" } } })),
        { name: "show_master_control", selector: { boolean: {} } },
        { name: "show_controller", selector: { boolean: {} } },
        { name: "pause_minutes", selector: { number: { min: 1, max: 1440, mode: "box" } } },
        { name: "show_native_control", selector: { boolean: {} } },
        { name: "confirm_native", selector: { boolean: {} } },
        { name: "show_control", selector: { boolean: {} } },
        { name: "show_irrigate", selector: { boolean: {} } },
        { name: "confirm_irrigate", selector: { boolean: {} } },
        { name: "show_actions", selector: { boolean: {} } },
        { name: "confirm_open", selector: { boolean: {} } },
        { name: "language", selector: { select: { options: [{ value: "auto", label: "Auto" }, { value: "de", label: "Deutsch" }, { value: "en", label: "English" }] } } }
      ];
      this._form.addEventListener("value-changed", (event) => {
        event.stopPropagation();
        const config = { ...this._config, ...event.detail.value };
        for (const key of Object.keys(config)) if (config[key] === "" || config[key] === null || config[key] === void 0) delete config[key];
        this._config = config;
        this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
      });
    }
    const lang = this._config.language && this._config.language !== "auto" ? this._config.language : this._hass.language;
    this._form.hass = this._hass;
    this._form.data = { show_master_control: true, show_controller: true, pause_minutes: 60, show_native_control: true, confirm_native: true, show_control: true, show_irrigate: false, confirm_irrigate: true, show_actions: true, confirm_open: true, language: "auto", ...this._config };
    this._form.computeLabel = (field) => labels2[lang?.startsWith("de") ? "de" : "en"][field.name] || field.name;
  }
};
if (!customElements.get("irrigation-overview-card-editor")) customElements.define("irrigation-overview-card-editor", IrrigationOverviewEditor);

// src/overview-card.js
var text = {
  de: { title: "Bew\xE4sserung", eyebrow: "Smart Irrigation \xB7 Zentrale", unknown: "Status unbekannt", running: "Bew\xE4sserung aktiv", paused: "Automatik pausiert", blocked: "Bew\xE4sserung zur\xFCckgestellt", noDemand: "Kein Bedarf eingeplant", scheduled: "Start vorgemerkt", demand: "Wasserbedarf vorhanden", planning: "N\xE4chster Planzeitpunkt", notArmed: "Start nicht vorgemerkt", armed: "Start vorgemerkt", noStart: "Kein Startzeitpunkt gew\xE4hlt", duration: "Gesamtbedarf", estimated: "Prognose", calculated: "Berechnet", zones: "Zonen mit Bedarf", of: "von", forecast: "Regenprognose", threshold: "Regengrenze", window: "Zeitraum", hours: "h", rainProtection: "Regenprognose-Sperre", freeze: "Frostschutz", rain_sensor: "Regensensor", wind: "Windschutz", precipitation: "Regenprognose", soil_moisture: "Bodenfeuchte", days_between: "Bew\xE4sserungsabstand", postponed: "Aufschub", clear: "Freigegeben", held: "Sperrt", unavailable: "Nicht verf\xFCgbar", disabled: "Ausgeschaltet", active: "Aktiv", inactive: "Aus", limit: "Grenze", heldZones: "Zonen zur\xFCckgestellt", checks: "Schutz & Sperrgr\xFCnde", weather: "Wetterquelle", calculation: "Automatische Berechnung", automatic: "Aktiv", manual: "Aus", calculate: "Alle berechnen", update: "Wetter aktualisieren", automation: "Bew\xE4sserungsautomatik", enable: "Aktivieren", pause: "Pausieren", disable: "Deaktivieren", mainValve: "Hauptventil", on: "Ge\xF6ffnet", off: "Geschlossen", opening: "\xD6ffnet", closing: "Schlie\xDFt", refresh: "Planung neu laden", sending: "Wird gesendet \u2026", error: "Aktion fehlgeschlagen.", offline: "Zentrale Daten nicht verf\xFCgbar. Verbindung und Smart Irrigation pr\xFCfen.", loading: "Planung wird geladen \u2026", stale: "Smart Irrigation meldet veraltete Zonendaten.", external: "Ventile werden \xFCber eigene Automationen gesteuert.", direct: "Direkte Ventilsteuerung durch Smart Irrigation.", forecastNote: "Vorschau der Integrationsplanung; Bedarf und Sperren k\xF6nnen sich bis zum Start \xE4ndern.", noChecks: "Keine aktiven Schutzpr\xFCfungen gemeldet.", missing: "Konfigurierte Entit\xE4t nicht verf\xFCgbar", day: "Tage", freezeOff: "Der Frostschutz ist in Smart Irrigation ausgeschaltet.", freezeUnknown: "Kein g\xFCltiger Temperaturwert verf\xFCgbar.", at: "um", freezeLimit: "Frostgrenze", noFreeze: "Kein Frosthindernis", freezeBlocked: "Frostsperre aktiv", pendingCheck: "Pr\xFCfung nicht gemeldet" },
  en: { title: "Irrigation", eyebrow: "Smart Irrigation \xB7 Overview", unknown: "Status unknown", running: "Irrigation active", paused: "Automation paused", blocked: "Irrigation deferred", noDemand: "No demand planned", scheduled: "Start armed", demand: "Water demand detected", planning: "Next planned start", notArmed: "Start not armed", armed: "Start armed", noStart: "No start trigger selected", duration: "Total demand", estimated: "Forecast", calculated: "Calculated", zones: "Zones needing water", of: "of", forecast: "Rain forecast", threshold: "Rain threshold", window: "Window", hours: "h", rainProtection: "Forecast rain protection", freeze: "Frost protection", rain_sensor: "Rain sensor", wind: "Wind protection", precipitation: "Rain forecast", soil_moisture: "Soil moisture", days_between: "Watering interval", postponed: "Postponed", clear: "Clear", held: "Blocking", unavailable: "Unavailable", disabled: "Disabled", active: "Active", inactive: "Off", limit: "Limit", heldZones: "zones deferred", checks: "Protection & skip conditions", weather: "Weather source", calculation: "Automatic calculation", automatic: "Enabled", manual: "Off", calculate: "Calculate all", update: "Update weather", automation: "Irrigation automation", enable: "Enable", pause: "Pause", disable: "Disable", mainValve: "Main valve", on: "Open", off: "Closed", opening: "Opening", closing: "Closing", refresh: "Reload planning", sending: "Sending \u2026", error: "Action failed.", offline: "Central data unavailable. Check the connection and Smart Irrigation.", loading: "Loading planning \u2026", stale: "Smart Irrigation reports stale zone data.", external: "Valves are controlled by external automations.", direct: "Smart Irrigation controls valves directly.", forecastNote: "Integration planning preview; demand and skip conditions may change before the start.", noChecks: "No active protection checks reported.", missing: "Configured entity unavailable", day: "days", freezeOff: "Frost protection is disabled in Smart Irrigation.", freezeUnknown: "No valid temperature reading available.", at: "at", freezeLimit: "Frost threshold", noFreeze: "No frost restriction", freezeBlocked: "Frost protection blocking", pendingCheck: "Check not reported" }
};
Object.assign(text.de, { native: "Smart Irrigation steuert Ventile", nativeOn: "Native Steuerung aktiv", nativeOff: "Native Steuerung aus", nativeNote: "Gilt f\xFCr k\xFCnftige L\xE4ufe \xB7 kein Not-Aus", nativeConfirm: "Direkte Ventilsteuerung aktivieren? Smart Irrigation \xFCbernimmt k\xFCnftige L\xE4ufe. Andere Automationen d\xFCrfen dieselben Bew\xE4sserungsl\xE4ufe nicht zus\xE4tzlich starten.", nativeUnverified: "Die \xC4nderung wurde nicht best\xE4tigt. Aktuellen Integrationsstatus pr\xFCfen.", automationLabel: "Automatik", automationOn: "Automatik aktiv", open: "\xD6ffnen", close: "Schlie\xDFen", confirm: "Hauptventil manuell \xF6ffnen? Die Karte startet keinen Abschalttimer. Externe Sicherheitsabschaltungen bleiben wirksam.", manualValve: "Manuell \xB7 kein Kartentimer" });
Object.assign(text.en, { native: "Smart Irrigation valve control", nativeOn: "Native control enabled", nativeOff: "Native control disabled", nativeNote: "Applies to future runs \xB7 not an emergency stop", nativeConfirm: "Enable direct valve control? Smart Irrigation will execute future runs. Other automations must not start the same watering runs in parallel.", nativeUnverified: "The change could not be verified. Check the current integration setting.", automationLabel: "Automation", automationOn: "Automation enabled", open: "Open", close: "Close", confirm: "Open main valve manually? The card does not start a shutoff timer. External safety shutoffs still apply.", manualValve: "Manual \xB7 no card timer" });
var esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
var icon = (value) => `<ha-icon icon="${esc(value)}"></ha-icon>`;
var extraStyles = `
.native-control{grid-column:1/-1}.top-controls{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;margin-top:20px}.top-control{display:flex;align-items:flex-start;gap:10px;text-align:left;border:1px solid var(--divider-color,#e1e9e3);border-radius:16px;padding:14px 12px;background:color-mix(in srgb,var(--iz-green) 5%,transparent);min-width:0}.top-control>ha-icon{--mdc-icon-size:21px;color:var(--iz-green);flex-shrink:0}.top-copy{display:flex;flex-direction:column;gap:6px;min-width:0}.top-label{overflow-wrap:anywhere;font-size:10px;color:var(--secondary-text-color,#77877f)}.top-copy strong{font-size:13px;line-height:1.35;overflow-wrap:anywhere}.top-command{font-size:11px;color:var(--iz-green);font-weight:650}.top-control.is-active{border-color:color-mix(in srgb,var(--iz-green) 45%,transparent);background:color-mix(in srgb,var(--iz-green) 11%,transparent)}

.system-status{margin:24px 0 4px;display:flex;gap:12px;align-items:center}.system-status .symbol{height:42px;width:42px;display:grid;place-items:center;background:color-mix(in srgb,var(--iz-green) 12%,transparent);color:var(--iz-green);border-radius:50%;flex-shrink:0}.system-status strong{font-size:18px;font-weight:550;line-height:1.35}.system-status.blocked .symbol,.system-status.paused .symbol{color:var(--iz-amber);background:color-mix(in srgb,var(--iz-amber) 12%,transparent)}.plan{margin-top:22px;padding:19px;border-radius:18px;background:color-mix(in srgb,var(--iz-green) 7%,transparent)}.plan-date{font-size:22px;font-weight:550;letter-spacing:-.6px;margin:8px 0;line-height:1.3}.plan-note{font-size:11px;color:var(--secondary-text-color,#77877f)}.totals{display:grid;grid-template-columns:1fr 1fr;margin-top:18px;padding-top:16px;border-top:1px solid var(--divider-color,#e1e9e3);gap:12px}.total strong{display:block;font-size:25px;font-weight:550;letter-spacing:-.5px}.total small{font-size:11px;font-weight:400;letter-spacing:0}.total .label{font-size:10px;margin-top:4px}.section-label{font-size:10px;font-weight:650;letter-spacing:1.3px;text-transform:uppercase;color:var(--secondary-text-color,#77877f);margin:22px 0 12px}.frost{display:flex;align-items:center;gap:14px;padding:16px;border:1px solid color-mix(in srgb,var(--iz-blue) 22%,transparent);border-radius:16px;background:color-mix(in srgb,var(--iz-blue) 6%,transparent)}.frost>ha-icon{--mdc-icon-size:28px;color:var(--iz-blue)}.frost .reading{font-size:23px;font-weight:550;white-space:nowrap}.frost .frost-copy{flex:1;min-width:0}.frost strong{font-size:12px;display:block}.frost p{font-size:10px;margin:5px 0 0;color:var(--secondary-text-color,#77877f);line-height:1.4}.frost.blocking{border-color:var(--iz-amber)}.frost.blocking>ha-icon{color:var(--iz-amber)}.frost.unknown{opacity:.8}.protections{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:10px}.check{padding:12px;border-radius:12px;background:color-mix(in srgb,var(--primary-text-color,#233c33) 4%,transparent);min-width:0}.check-title{display:flex;align-items:center;gap:6px;font-size:11px}.check-title ha-icon{--mdc-icon-size:16px;color:var(--iz-green)}.check.blocking .check-title ha-icon{color:var(--iz-amber)}.check.unknown .check-title ha-icon{color:var(--secondary-text-color,#77877f)}.check-result{font-size:10px;color:var(--secondary-text-color,#77877f);margin-top:6px;overflow-wrap:anywhere}.rain{margin:18px 0}.rain-heading{display:flex;align-items:baseline;justify-content:space-between;gap:12px}.rain-heading strong{font-size:25px;font-weight:550;color:var(--iz-blue);white-space:nowrap}.rain-heading small{font-size:12px}.rain-track{height:7px;border-radius:8px;background:color-mix(in srgb,var(--iz-blue) 15%,transparent);margin:10px 0 7px;overflow:hidden}.rain-fill{height:100%;background:var(--iz-blue);border-radius:8px}.rain-limit{font-size:10px;color:var(--secondary-text-color,#77877f)}.settings{margin-top:20px;border-top:1px solid var(--divider-color,#e1e9e3);padding-top:6px}.setting{display:flex;align-items:center;gap:12px;padding:11px 0;font-size:12px;min-height:48px}.setting>ha-icon{color:var(--iz-green);--mdc-icon-size:19px}.setting-copy{flex:1;min-width:0}.setting-copy .label{font-size:10px;margin-top:4px}.text-action{border:0;background:color-mix(in srgb,var(--iz-green) 10%,transparent);color:var(--iz-green);padding:9px 12px;min-height:40px;border-radius:10px;font-size:11px;font-weight:550;max-width:55%;overflow-wrap:anywhere}.facts{display:flex;justify-content:space-between;gap:12px;font-size:10px;margin-top:18px;color:var(--secondary-text-color,#77877f);line-height:1.6}.facts span{max-width:52%;overflow-wrap:anywhere}.actions{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:18px}.actions button{display:flex;justify-content:center;align-items:center;gap:7px;border:0;padding:13px 8px;border-radius:12px;min-height:46px;background:var(--iz-green);color:var(--iz-button-text,#fff);font-size:11px;font-weight:600}.actions button.secondary{background:color-mix(in srgb,var(--iz-blue) 12%,transparent);color:var(--iz-blue)}.actions ha-icon{--mdc-icon-size:18px}.footnote{font-size:10px;line-height:1.5;color:var(--secondary-text-color,#77877f);margin-top:14px}.unknown .symbol{color:var(--secondary-text-color,#77877f)}@container(max-width:300px){.protections,.actions{grid-template-columns:1fr}.plan-date{font-size:19px}.frost{gap:8px;padding:12px}.frost .reading{font-size:19px}}
`;
var IrrigationOverviewCard = class extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._pending = null;
  }
  setConfig(config) {
    this._config = validateOverviewConfig(config);
    this._watch();
    this._render();
  }
  set hass(hass) {
    const old = this._hass;
    this._hass = hass;
    this._systemReader?.setHass(hass);
    this._watch();
    if (!this._config) return;
    const ids = /* @__PURE__ */ new Set([...overviewEntityKeys.map((key) => this._resolved()[key]), ...(this._discovery?.registry || []).filter((entry) => entry.platform === "smart_irrigation").map((entry) => entry.entity_id), this._system?.config?.rain_sensor, this._system?.config?.freeze_sensor, this._system?.config?.wind_sensor]);
    const changed = !old || [...ids].some((id) => id && old.states[id] !== hass.states[id]);
    if (changed || old.language !== hass.language || old.locale !== hass.locale || old.themes !== hass.themes) this._render();
    if (old && changed && this._systemReader && !this._refreshTimer) this._refreshTimer = setTimeout(() => {
      this._refreshTimer = null;
      void this._systemReader?.refresh();
    }, 300);
  }
  connectedCallback() {
    this._watch();
    this._render();
  }
  disconnectedCallback() {
    this._stop();
  }
  _stop() {
    this._unwatch?.();
    this._systemReader?.unsubscribe();
    this._unwatch = null;
    this._systemReader = null;
    this._connection = null;
    clearTimeout(this._refreshTimer);
    this._refreshTimer = null;
  }
  _watch() {
    if (!this.isConnected || !this._config || !this._hass?.callWS) return;
    const connection = this._hass.connection || this._hass;
    if (this._connection === connection) return;
    this._stop();
    this._connection = connection;
    this._discovery = null;
    this._system = null;
    this._unwatch = watchDiscovery(this._hass, (snapshot) => {
      this._discovery = snapshot;
      this._render();
    });
    this._systemReader = watchOverview(this._hass, (snapshot) => {
      this._system = snapshot;
      this._render();
    });
  }
  _resolved() {
    return resolveOverview(this._config, this._discovery);
  }
  getCardSize() {
    return 15;
  }
  getGridOptions() {
    return { columns: 12, rows: "auto", min_columns: 6 };
  }
  static getStubConfig() {
    return {};
  }
  static getConfigElement() {
    return document.createElement("irrigation-overview-card-editor");
  }
  _number(value) {
    return value === null ? "\u2014" : new Intl.NumberFormat(this._hass.locale?.language || this._hass.language || "en", { maximumFractionDigits: 1 }).format(value);
  }
  _date(value) {
    if (!value || !Number.isFinite(Date.parse(value))) return "\u2014";
    return new Intl.DateTimeFormat(this._hass.locale?.language || this._hass.language || "en", { dateStyle: "medium", timeStyle: "short", timeZone: this._hass.config?.time_zone || "UTC" }).format(new Date(value));
  }
  _duration(seconds) {
    if (seconds === null) return "\u2014";
    if (seconds < 60) return `${this._number(seconds)} s`;
    return `${this._number(seconds / 60)} min`;
  }
  _state(id) {
    const state = this._hass.states[id];
    if (!state || ["unknown", "unavailable"].includes(state.state)) return this._t.unavailable;
    return this._hass.formatEntityState?.(state) || `${state.state} ${state.attributes?.unit_of_measurement || ""}`.trim();
  }
  _more(entityId) {
    if (entityId) this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
  }
  async _action(key) {
    if (this._pending) return;
    const config = this._resolved();
    if (!config.show_actions) return;
    if (key === "native_control") {
      await this._nativeControl(config);
      return;
    }
    if (key.startsWith("controller_")) {
      const action2 = controllerAction(config, this._system, key);
      if (!action2 || this._pending) return;
      if (key === "controller_resume" && config.confirm_irrigate && !window.confirm(this._ct.resumeConfirm)) return;
      this._pending = key;
      this._error = "";
      this._render();
      try {
        await this._hass.callService(action2.domain, action2.service, action2.data);
        await this._systemReader?.refresh();
      } catch (error) {
        this._error = `${this._t.error} ${error?.message || ""}`;
      } finally {
        this._pending = null;
        this._render();
      }
      return;
    }
    if (key === "irrigation_enabled_entity" && overviewAction(config, this._hass.states, key, this._system)?.service === "turn_on" && config.confirm_native && !window.confirm(this._ct.confirm)) return;
    if (key === "main_valve_entity" && !config.show_control) return;
    const action = key === "irrigate_entity" ? irrigateAction(config, this._hass.states, this._system, this._discovery) : overviewAction(config, this._hass.states, key, this._system);
    if (!action) return;
    if (key === "irrigate_entity" && config.confirm_irrigate && !window.confirm(this._it.confirmAll)) return;
    if (key === "main_valve_entity" && ["turn_on", "open_valve"].includes(action.service) && config.confirm_open && !window.confirm(this._t.confirm)) return;
    this._pending = key;
    this._error = "";
    this._render();
    try {
      await this._hass.callService(action.domain, action.service, { entity_id: action.entity });
      await this._systemReader?.refresh();
    } catch (error) {
      this._error = `${this._t.error} ${error?.message || ""}`;
    } finally {
      this._pending = null;
      this._render();
    }
  }
  async _operationMode(mode) {
    const config = this._resolved(), current = operationMode(this._system?.config);
    const changes = operationChanges(this._system?.config, mode);
    if (this._pending || !config.show_actions || !config.show_master_control || !changes || mode === current || !this._hass.callApi) return;
    const lang = config.language && config.language !== "auto" ? config.language : this._hass.language;
    const t = operationText[lang?.startsWith("de") ? "de" : "en"];
    const message = mode === "water" ? t.confirmWater : mode === "off" ? t.confirmOff : current === "water" ? t.confirmCalculate : null;
    if (message && config.confirm_native && !window.confirm(message)) {
      this._render();
      return;
    }
    this._pending = "operation_mode";
    this._error = "";
    this._render();
    try {
      await this._hass.callApi("POST", "smart_irrigation/config", changes);
      await this._systemReader?.refresh();
      if (operationMode(this._system?.config) !== mode) throw new Error(this._t.nativeUnverified);
    } catch (error) {
      this._error = `${this._t.error} ${error?.message || ""}`;
    } finally {
      this._pending = null;
      this._render();
    }
  }
  _operationHTML(config, model, lang) {
    if (!model.modes || !config.show_master_control) return "";
    const t = operationText[lang?.startsWith("de") ? "de" : "en"];
    return `<div class="top-control native-control"><span class="top-copy"><label class="top-label" for="operation_mode">${esc(t.title)}</label><select id="operation_mode" style="font:inherit;color:var(--primary-text-color);background:var(--ha-card-background,#fff);padding:10px;border-radius:10px;max-width:100%" ${!config.show_actions || !this._hass.callApi || this._pending || model.mode === "unknown" ? "disabled" : ""}>${model.mode === "unknown" ? `<option value="unknown">${esc(t.unknown)}</option>` : ""}${["water", "calculate", "off"].map((mode) => `<option value="${mode}" ${mode === model.mode ? "selected" : ""}>${esc(t[mode])}</option>`).join("")}</select><span class="top-label">${esc(t.note)}</span></span></div>`;
  }
  async _nativeControl(config) {
    const current = this._system?.config?.direct_valve_control_enabled;
    if (!config.show_native_control || hasOperationModes(this._system?.config) || this._system?.config?.full_controller === true || typeof current !== "boolean" || !this._hass.callApi) return;
    if (!current && config.confirm_native && !window.confirm(this._t.nativeConfirm)) return;
    this._pending = "native_control";
    this._error = "";
    this._render();
    try {
      await this._hass.callApi("POST", "smart_irrigation/config", { direct_valve_control_enabled: !current });
      await this._systemReader?.refresh();
      if (this._system?.config?.direct_valve_control_enabled !== !current) throw new Error(this._t.nativeUnverified);
    } catch (error) {
      this._error = `${this._t.error} ${error?.message || ""}`;
    } finally {
      this._pending = null;
      this._render();
    }
  }
  _checkDetail(check) {
    const t = this._t;
    if (check.available === false) return t.unavailable;
    if (check.id === "soil_moisture" && Array.isArray(check.zones)) {
      const held = check.zones.filter((zone) => zone.held).length;
      return held ? `${held} ${t.heldZones}` : t.clear;
    }
    if (check.id === "days_between" && numeric(check.days_since) !== null && numeric(check.days_required) !== null) return `${this._number(check.days_since)} / ${this._number(check.days_required)} ${t.day}`;
    if (check.id === "rain_sensor") return check.raining === true ? t.held : check.raining === false ? t.clear : t.unavailable;
    if (check.id === "postponed" && check.until) return this._date(check.until);
    if (numeric(check.value) !== null) return `${this._number(numeric(check.value))} ${check.unit || ""}${numeric(check.threshold) !== null ? ` \xB7 ${t.limit} ${this._number(numeric(check.threshold))} ${check.unit || ""}` : ""}`;
    return check.skip === true ? t.held : check.skip === false ? t.clear : t.unavailable;
  }
  _controllerHTML(config) {
    const model = controllerModel(this._system), t = this._ct;
    if (!config.show_controller || !model.supported) return "";
    const action = (key, label, ico) => `<button id="${key}" data-action="${key}" ${!controllerAction(config, this._system, key) || this._pending ? "disabled" : ""}>${icon(ico)}${esc(label)}</button>`;
    return `<section class="controller rules" aria-label="${esc(t.title)}"><div class="rules-heading">${icon("mdi:irrigation")}<span>${esc(t.title)}</span></div><p role="status">${esc(t[model.state])}</p>${model.paused && model.live?.paused_until ? `<div class="rule-note">${esc(t.until)} ${esc(this._date(model.live.paused_until))}</div>` : ""}${model.programs.map((program) => `<div class="controller-program"><strong>${esc(program.name || program.program_id || "Smart Irrigation")}</strong><div class="rule-note">${esc(t.step)} ${esc(program.step ?? "\u2014")} / ${esc(program.steps ?? "\u2014")} \xB7 ${esc(this._duration(numeric(program.remaining_seconds)))} ${esc(t.remaining)}</div><progress max="100" value="${Math.max(0, Math.min(100, numeric(program.percent) ?? 0))}" aria-label="${esc(program.name || t.title)}"></progress></div>`).join("")}${config.show_actions ? `<div class="actions controller-actions">${action("controller_pause", t.pause + " (" + config.pause_minutes + " min)", "mdi:pause")}${action("controller_resume", t.resume, "mdi:play")}${action("controller_stop", t.stop, "mdi:stop")}</div>` : ""}<a class="text-action controller-link" href="/smart_irrigation">${esc(t.open)}</a></section>`;
  }
  _render() {
    if (!this._config || !this._hass) return;
    const config = this._resolved(), m = overviewModel(config, this._hass.states, this._system, this._discovery);
    const lang = config.language && config.language !== "auto" ? config.language : this._hass.language;
    const t = this._t = text[lang?.startsWith("de") ? "de" : "en"];
    const it = this._it = irrigateText[lang?.startsWith("de") ? "de" : "en"];
    const ct = this._ct = controllerText[lang?.startsWith("de") ? "de" : "en"];
    this.toggleAttribute("dark", !!this._hass.themes?.darkMode);
    const focus = this.shadowRoot.activeElement?.id;
    const rawFreeze = Array.isArray(m.info?.skip_preview?.checks) ? m.info.skip_preview.checks.find((check) => check.id === "freeze") : null;
    const freezeEnabled = rawFreeze?.enabled === true;
    const freezeValid = freezeEnabled && rawFreeze.available !== false && numeric(rawFreeze.value) !== null;
    const freezeClass = freezeEnabled && rawFreeze.skip === true ? "blocking" : !rawFreeze || freezeEnabled && !freezeValid ? "unknown" : "";
    const freezeCaption = !rawFreeze ? t.pendingCheck : !freezeEnabled ? t.freezeOff : !freezeValid ? t.freezeUnknown : rawFreeze.skip === true ? t.freezeBlocked : t.noFreeze;
    const checkIcons = { rain_sensor: "mdi:weather-rainy", wind: "mdi:weather-windy", precipitation: "mdi:weather-pouring", soil_moisture: "mdi:sprout", days_between: "mdi:calendar-clock", postponed: "mdi:pause-circle-outline" };
    const checks = m.checks.filter((check) => !["freeze", "precipitation"].includes(check.id));
    const ot = operationText[lang?.startsWith("de") ? "de" : "en"];
    const statusIcon = { calculateOnly: "mdi:calculator-variant-outline", blocked: "mdi:shield-alert-outline", running: "mdi:sprinkler", paused: "mdi:pause-circle-outline", unknown: "mdi:help-circle-outline", noDemand: "mdi:check", scheduled: "mdi:calendar-check", demand: "mdi:water-alert" }[m.status];
    const actionButton = (key, label, ico, secondary = false) => `<button id="${key}" data-action="${key}" class="${secondary ? "secondary" : ""}" ${!(key === "native_control" ? nativeSupported : overviewAction(config, this._hass.states, key, this._system)) || this._pending ? "disabled" : ""}>${icon(ico)}${esc(this._pending === key ? t.sending : label)}</button>`;
    const precipitationState = this._hass.states[config.precipitation_switch_entity]?.state;
    const missing = overviewEntityKeys.filter((key) => config[key] && (!this._hass.states[config[key]] || this._hass.states[config[key]].state === "unavailable" || !config[key].startsWith("button.") && this._hass.states[config[key]].state === "unknown"));
    const valveText = { on: t.on, open: t.on, off: t.off, closed: t.off, opening: t.opening, closing: t.closing }[m.valveState] || t.unavailable;
    const native = this._system?.config?.direct_valve_control_enabled;
    const showNative = !m.modes && config.show_native_control && this._system?.config?.full_controller !== true;
    const showMaster = !m.modes && config.show_master_control && !!config.irrigation_enabled_entity;
    const masterState = this._hass.states[config.irrigation_enabled_entity]?.state;
    const nativeSupported = typeof native === "boolean" && !!this._hass.callApi;
    const topControl = (key, title, state, actionText, symbol, active = false) => {
      const interactive = config.show_actions && (key !== "main_valve_entity" || config.show_control);
      return `<${interactive ? "button" : "div"} ${interactive ? `id="${key}" data-action="${key}" ${!(key === "native_control" ? nativeSupported : overviewAction(config, this._hass.states, key, this._system)) || this._pending ? "disabled" : ""}` : ""} class="top-control ${key === "native_control" ? "native-control" : ""} ${active ? "is-active" : ""}" ${key === "main_valve_entity" ? `title="${esc(t.manualValve)}"` : ""}>${icon(symbol)}<span class="top-copy"><span class="top-label">${esc(title)}</span><strong>${esc(state)}</strong>${key === "native_control" || key === "irrigation_enabled_entity" ? `<span class="top-label">${esc(key === "irrigation_enabled_entity" ? ct.masterNote : t.nativeNote)}</span>` : ""}${interactive ? `<span class="top-command">${esc(this._pending === key ? t.sending : actionText)}</span>` : ""}</span></${interactive ? "button" : "div"}>`;
    };
    const mainAction = overviewAction(config, this._hass.states, "main_valve_entity", this._system);
    const mainClose = ["turn_off", "close_valve"].includes(mainAction?.service);
    this.shadowRoot.innerHTML = `<style>${styles}${extraStyles}.controller progress{width:100%;accent-color:var(--iz-green);margin-top:8px}.controller-program{margin:12px 0}.controller-actions{grid-template-columns:repeat(3,minmax(0,1fr))}.controller-link{display:inline-block;margin-top:12px;max-width:100%;text-decoration:none}</style><ha-card><div class="wrap">
      <header><div class="zone-icon">${icon(config.icon || "mdi:sprinkler-variant")}</div><div class="heading"><div class="eyebrow">${esc(t.eyebrow)}</div><h2>${esc(config.name || t.title)}</h2></div><button id="refresh" class="more" aria-label="${esc(t.refresh)}" ${!this._systemReader ? "disabled" : ""}>${icon("mdi:refresh")}</button></header>
      ${m.modes && config.show_master_control || showMaster || showNative || config.automation_entity || config.main_valve_entity ? `<div class="top-controls">${this._operationHTML(config, m, lang)}${showMaster ? topControl("irrigation_enabled_entity", ct.master, masterState === "on" ? ct.on : masterState === "off" ? ct.off : t.unavailable, masterState === "on" ? t.disable : t.enable, "mdi:power", masterState === "on") : ""}${showNative ? topControl("native_control", t.native, native === true ? t.nativeOn : native === false ? t.nativeOff : t.unavailable, native === true ? t.disable : t.enable, "mdi:sprinkler-variant", native === true) : ""}${config.automation_entity ? topControl("automation_entity", config.automation_name || t.automationLabel, m.automation === "off" ? t.paused : m.automation === "on" ? config.automation_name ? t.active : t.automationOn : t.unavailable, m.automation === "on" ? t.pause : t.enable, "mdi:autorenew", m.automation === "on") : ""}${config.main_valve_entity ? topControl("main_valve_entity", t.mainValve, valveText, mainClose ? t.close : t.open, "mdi:pipe-valve", ["on", "open", "opening", "closing"].includes(m.valveState)) : ""}</div>` : ""}
      ${config.show_irrigate && config.show_actions ? `<div class="irrigate-control"><button id="irrigate_entity" data-action="irrigate_entity" ${!irrigateAction(config, this._hass.states, this._system, this._discovery) || this._pending ? "disabled" : ""}>${icon("mdi:sprinkler")}<span>${esc(this._pending === "irrigate_entity" ? t.sending : it.all)}<small>${esc(it.detail)}</small></span></button>${!irrigateAction(config, this._hass.states, this._system, this._discovery) ? `<div class="rule-note" role="status">${esc(it[irrigateIssue(config, this._hass.states, this._system, this._discovery)])}</div>` : ""}</div>` : ""}
      ${m.status === "paused" && config.automation_entity && !showMaster && this._system?.config?.full_controller !== true ? "" : `<div class="system-status ${m.status}" role="status"><div class="symbol">${icon(statusIcon)}</div><strong>${esc(m.modes && m.mode === "off" ? ot.stopped : m.status === "calculateOnly" ? ot.calculateOnly : t[m.status])}</strong></div>`}
      ${this._controllerHTML(config)}
      <div class="plan"><div class="label">${esc(t.planning)}</div><div class="plan-date">${esc(m.modes ? m.nextStart ? this._date(m.nextStart) : ot.noSchedule : m.info?.active_start_trigger === "none" ? t.noStart : this._date(m.nextStart))}</div><div class="plan-note">${esc(m.nextStart && m.nextProgram?.name || (m.armed === true ? t.armed : m.armed === false ? t.notArmed : t.unavailable))}</div><div class="totals"><div class="total"><strong>${esc(this._duration(m.duration))}</strong><div class="label">${esc(t.duration)} \xB7 ${esc(m.estimated ? t.estimated : t.calculated)}</div></div><div class="total"><strong>${esc(this._number(m.needed))}<small> ${esc(t.of)} ${esc(this._number(m.zoneCount))}</small></strong><div class="label">${esc(t.zones)}</div></div></div></div>
      <div class="section-label">${esc(t.checks)}</div><div class="frost ${freezeClass}" role="status">${icon("mdi:snowflake")}<div class="frost-copy"><strong>${esc(t.freeze)}</strong><p>${esc(freezeCaption)}</p>${numeric(rawFreeze?.threshold) !== null ? `<p>${esc(t.freezeLimit)} ${esc(this._number(numeric(rawFreeze.threshold)))} ${esc(rawFreeze.unit || "")}</p>` : ""}</div><div class="reading">${esc(freezeValid ? this._number(numeric(rawFreeze.value)) : "\u2014")}<small>${esc(freezeValid ? rawFreeze.unit || "" : "")}</small></div></div>
      ${m.rain ? `<div class="rain"><div class="rain-heading"><div class="label">${esc(t.forecast)}${numeric(m.rain.window_hours) !== null ? ` \xB7 ${esc(this._number(numeric(m.rain.window_hours)))} ${esc(t.hours)}` : ""}</div><strong>${esc(this._number(m.forecast))} <small>mm</small></strong></div><div class="rain-track" role="img" aria-label="${esc(t.forecast + ": " + this._number(m.forecast) + " mm \xB7 " + t.threshold + ": " + this._number(m.threshold) + " mm")}"><div class="rain-fill" style="width:${m.rainFill ?? 0}%"></div></div><div class="rain-limit">${esc(t.threshold)} ${esc(this._number(m.threshold))} mm \xB7 ${esc(m.rain.enabled !== true ? t.disabled : m.rain.available === false ? t.unavailable : m.rain.skip === true ? t.held : m.rain.skip === false ? t.clear : t.unavailable)}</div></div>` : ""}
      <div class="protections">${checks.map((check) => `<div class="check ${check.available === false ? "unknown" : check.skip === true ? "blocking" : ""}"><div class="check-title">${icon(checkIcons[check.id] || "mdi:shield-check-outline")}${esc(t[check.id] || check.id)}</div><div class="check-result">${esc(this._checkDetail(check))}</div></div>`).join("")}</div>
      <div class="settings">
        ${config.precipitation_switch_entity ? `<div class="setting">${icon("mdi:weather-pouring")}<div class="setting-copy">${esc(t.rainProtection)}<div class="label">${esc(precipitationState === "on" ? t.active : precipitationState === "off" ? t.inactive : t.unavailable)}</div></div>${config.show_actions ? `<button id="precipitation_switch_entity" class="text-action" data-action="precipitation_switch_entity" ${!overviewAction(config, this._hass.states, "precipitation_switch_entity") || this._pending ? "disabled" : ""}>${esc(precipitationState === "on" ? t.disable : t.enable)}</button>` : ""}</div>` : ""}
        ${config.precipitation_threshold_entity ? `<div class="setting">${icon("mdi:water-outline")}<div class="setting-copy">${esc(t.threshold)}</div><button id="rain-threshold" class="text-action" data-entity="${esc(config.precipitation_threshold_entity)}">${esc(this._state(config.precipitation_threshold_entity))}</button></div>` : ""}
      </div>
      <div class="facts"><span>${esc(t.weather)}<br><strong>${esc(m.settings?.use_weather_service === false ? t.inactive : m.settings?.weather_service || "\u2014")}</strong></span><span>${esc(t.calculation)}<br><strong>${esc(m.settings?.irrigation_enabled === false ? t.paused : m.settings?.autocalcenabled === true ? `${t.automatic}${m.settings.calctime ? " \xB7 " + m.settings.calctime : ""}` : m.settings?.autocalcenabled === false ? t.manual : "\u2014")}</strong></span></div>
      ${config.show_actions ? `<div class="actions">${actionButton("calculate_entity", t.calculate, "mdi:calculator-variant-outline")}${actionButton("update_weather_entity", t.update, "mdi:weather-sync", true)}</div>` : ""}
      ${!this._system || this._system.error ? `<div class="notice" role="status">${esc(this._system?.error ? t.offline : t.loading)}</div>` : ""}
      ${this._discovery?.error ? `<div class="notice">${esc(t.offline)}</div>` : ""}
      ${m.stale ? `<div class="notice">${esc(t.stale)}</div>` : ""}
      ${missing.length ? `<div class="notice">${esc(t.missing)}: ${missing.map((key) => esc(config[key])).join(", ")}</div>` : ""}
      ${this._error ? `<div role="alert" class="notice error">${esc(this._error)}</div>` : ""}
      <div class="footnote">${esc(m.modes ? ot[m.mode] : m.settings?.direct_valve_control_enabled === true ? t.direct : m.settings?.direct_valve_control_enabled === false ? t.external : "")} ${esc(t.forecastNote)}</div>
    </div></ha-card>`;
    const modeSelect = this.shadowRoot.querySelector("#operation_mode");
    if (modeSelect) modeSelect.onchange = () => this._operationMode(modeSelect.value);
    this.shadowRoot.querySelector("#refresh").onclick = () => this._systemReader?.refresh();
    this.shadowRoot.querySelectorAll("[data-action]").forEach((button) => button.onclick = () => this._action(button.dataset.action));
    this.shadowRoot.querySelectorAll("[data-entity]").forEach((button) => button.onclick = () => this._more(button.dataset.entity));
    if (focus) this.shadowRoot.getElementById(focus)?.focus({ preventScroll: true });
  }
};
if (!customElements.get("irrigation-overview-card")) customElements.define("irrigation-overview-card", IrrigationOverviewCard);
window.customCards = window.customCards || [];
if (!window.customCards.some((card) => card.type === "irrigation-overview-card")) window.customCards.push({ type: "irrigation-overview-card", name: "Irrigation Overview", description: "Central Smart Irrigation planning, frost protection, rain forecast and actions.", preview: true, documentationURL: "https://github.com/lweberru/ha_irrigation_zone_card" });

// src/card.js
var translations = {
  de: { zone: "Bew\xE4sserungszone", watering: "Ventil aktiv", needed: "Bew\xE4sserung n\xF6tig", balanced: "Kein Wasserbedarf", unknown: "Wasserbedarf unbekannt", moisture: "Bodenfeuchte", balance: "Wasserbilanz \xB7 live", reserve: "Wasservorrat", deficit: "Wasserdefizit", neutral: "Ausgeglichen", duration: "Berechnete Dauer", used: "Wasserverbrauch", valve: "Zonenventil", open: "\xD6ffnen", close: "Schlie\xDFen", opening: "\xD6ffnet \u2026", closing: "Schlie\xDFt \u2026", on: "Ge\xF6ffnet", off: "Geschlossen", unavailable: "Nicht verf\xFCgbar", pending: "Wird gesendet \u2026", confirm: "Ventil manuell \xF6ffnen? Die Karte startet keinen Abschalttimer. Externe Sicherheitsabschaltungen bleiben wirksam.", stop: "Stoppen", manual: "Manuell \xB7 kein Kartentimer", failed: "Ventil konnte nicht geschaltet werden.", missing: "Nicht verf\xFCgbar", details: "Zonendetails \xF6ffnen", noData: "Die konfigurierten Sensoren liefern noch keine Werte." },
  en: { zone: "Irrigation zone", watering: "Valve active", needed: "Irrigation needed", balanced: "No irrigation needed", unknown: "Water demand unknown", moisture: "Soil moisture", balance: "Water balance \xB7 live", reserve: "Water reserve", deficit: "Water deficit", neutral: "Balanced", duration: "Calculated duration", used: "Water used", valve: "Zone valve", open: "Open", close: "Close", opening: "Opening \u2026", closing: "Closing \u2026", on: "Open", off: "Closed", unavailable: "Unavailable", pending: "Sending \u2026", confirm: "Open valve manually? The card does not start a shutoff timer. External safety shutoffs still apply.", stop: "Stop", manual: "Manual \xB7 no card timer", failed: "Could not control the valve.", missing: "Unavailable", details: "Open zone details", noData: "The configured sensors have no readings yet." }
};
Object.assign(translations.de, { sharedValve: "Gemeinsames Ventil", loading: "Zone wird geladen \u2026", zoneMissing: "Die ausgew\xE4hlte Smart-Irrigation-Zone wurde nicht gefunden.", discoveryFailed: "Automatische Zuordnung nicht verf\xFCgbar. Verbindung und Smart-Irrigation-Integration pr\xFCfen oder Entit\xE4ten manuell eintragen.", autoMissing: "Sensoren nicht automatisch gefunden (optional manuell zuweisen)" });
Object.assign(translations.en, { sharedValve: "Shared valve", loading: "Loading zone \u2026", zoneMissing: "The selected Smart Irrigation zone was not found.", discoveryFailed: "Automatic discovery unavailable. Check the connection and Smart Irrigation integration or configure entities manually.", autoMissing: "Sensors not discovered (assign manually if needed)" });
Object.assign(translations.de, { balanceHistory: "Wasserbilanz und Verlauf \xF6ffnen", et: "Angewandte ET", etDescription: "Zuletzt angewandter ET-Wert aus Smart Irrigation; kein Live-Z\xE4hler.", problem: "Zonenproblem gemeldet", problemUnknown: "Problemstatus unbekannt", problemUnknownDetail: "Der Problemsensor ist nicht verf\xFCgbar oder wurde nicht gefunden.", problemDetail: "Details im Problemsensor pr\xFCfen.", problemReasons: { valve_did_not_open: "Ventil hat nicht ge\xF6ffnet", valve_did_not_close: "Ventil hat nicht geschlossen", no_flow: "Kein Durchfluss erkannt" } });
Object.assign(translations.en, { balanceHistory: "Open water balance and history", et: "Applied ET", etDescription: "Last applied ET value from Smart Irrigation; not a live counter.", problem: "Zone problem reported", problemUnknown: "Problem status unknown", problemUnknownDetail: "The problem sensor is unavailable or was not found.", problemDetail: "Check the problem sensor for details.", problemReasons: { valve_did_not_open: "Valve did not open", valve_did_not_close: "Valve did not close", no_flow: "No flow detected" } });
var escape = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
var icon2 = (value) => `<ha-icon icon="${escape(value)}"></ha-icon>`;
var IrrigationZoneCard = class extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._pending = false;
  }
  connectedCallback() {
    this._watchDiscovery();
  }
  disconnectedCallback() {
    this._unwatch?.();
    this._unwatch = null;
    this._connection = null;
    this._systemReader?.unsubscribe();
    this._systemReader = null;
    this._systemConnection = null;
  }
  setConfig(config) {
    this._config = validateConfig(config);
    this._watchDiscovery();
    this._render();
  }
  _watchDiscovery() {
    this._watchRules();
    const connection = this._hass?.connection || this._hass;
    if (!this.isConnected || !hasZone(this._config) || !this._hass?.callWS) {
      if (!hasZone(this._config)) {
        this._unwatch?.();
        this._unwatch = null;
        this._connection = null;
        this._discovery = null;
      }
      return;
    }
    if (this._connection === connection) return;
    this._unwatch?.();
    this._discovery = null;
    this._connection = connection;
    this._unwatch = watchDiscovery(this._hass, (snapshot) => {
      this._discovery = snapshot;
      this._watchRules();
      this._render();
    });
  }
  _watchRules() {
    const connection = this._hass?.connection || this._hass;
    const enabled = this.isConnected && this._config && (hasZone(this._config) && (this._config.show_rules !== false || this._config.show_control) || this._config.show_irrigate) && this._hass?.callWS;
    if (!enabled || connection !== this._systemConnection) {
      this._systemReader?.unsubscribe();
      this._systemReader = null;
      this._systemConnection = null;
      this._system = null;
    }
    if (enabled && !this._systemReader) {
      this._systemConnection = connection;
      this._systemReader = watchOverview(this._hass, (snapshot) => {
        this._system = snapshot;
        this._render();
      });
    }
  }
  _rulesHTML(config, lang) {
    const rules = zoneRules(config, this._discovery, this._system);
    if (!rules) return "";
    const t = ruleLabels[lang?.startsWith("de") ? "de" : "en"];
    const value = (number, unit) => number === null ? "\u2014" : `${escape(unit === "in" ? new Intl.NumberFormat(this._hass.locale?.language || this._hass.language || "en", { maximumFractionDigits: 3 }).format(number) : this._number(number))} <small>${escape(unit)}</small>`;
    const tiles = [
      ["mdi:water-minus-outline", t.threshold, rules.unit ? value(rules.threshold, rules.unit) : "\u2014", t.thresholdHint],
      ["mdi:calendar-clock", t.interval, value(rules.days, rules.days === 1 ? t.day : t.days), rules.inherited ? t.global : t.own],
      ["mdi:sprout", t.moisture, rules.hasMoisture ? `${escape(t.at)} ${value(rules.moisture, "%")}` : escape(t.noSensor), ""],
      ["mdi:timer-outline", t.limit, rules.maxSeconds === null ? "\u2014" : rules.maxSeconds === 0 ? escape(t.unlimited) : value(rules.maxSeconds >= 60 ? rules.maxSeconds / 60 : rules.maxSeconds, rules.maxSeconds >= 60 ? "min" : "s"), ""]
    ];
    return `<section class="rules" aria-label="${escape(t.title)}"><div class="rules-heading">${icon2("mdi:tune-variant")}<span>${escape(t.title)}</span></div><div class="rules-grid">${tiles.map(([symbol, label, content, hint]) => `<div class="rule" title="${escape(hint)}">${icon2(symbol)}<div><div class="label">${escape(label)}</div><div class="rule-value">${content}</div>${hint && label === t.interval ? `<div class="rule-source">${escape(hint)}</div>` : ""}</div></div>`).join("")}</div>${rules.held.length ? `<div class="rule-holds" role="status">${rules.held.map((key) => `<div>${icon2("mdi:pause-circle-outline")}${escape(t[key])}</div>`).join("")}</div>` : ""}${!rules.checksKnown ? `<div class="rule-note">${escape(t.unknown)}</div>` : ""}<div class="rule-note">${escape(t.source)}</div></section>`;
  }
  _resolved() {
    return resolveZone(this._config, this._discovery);
  }
  set hass(value) {
    const old = this._hass;
    const previous = this._config ? this._resolved() : null;
    this._hass = value;
    this._systemReader?.setHass(value);
    if (!this._config) return;
    this._watchDiscovery();
    const resolved = this._resolved();
    if (!old || old.language !== value.language || old.locale !== value.locale || old.themes !== value.themes || !sameEntities(previous, resolved) || entityKeys.some((key) => old.states[resolved[key]] !== value.states[resolved[key]])) this._render();
  }
  getCardSize() {
    const config = this._config ? this._resolved() : {};
    return (config.valve_entity ? 9 : 8) + (hasZone(config) && config.show_rules !== false ? 4 : 0);
  }
  getGridOptions() {
    return { columns: 12, rows: "auto", min_columns: 6 };
  }
  static getConfigElement() {
    return document.createElement("irrigation-zone-card-editor");
  }
  static getStubConfig(hass) {
    const entity = Object.keys(hass?.states || {}).find((id) => id.startsWith("sensor.smart_irrigation_") && hass.states[id].attributes?.device_class === "duration");
    const zone = hass?.states[entity]?.attributes?.id;
    if (Number.isSafeInteger(zone) && zone >= 0) return { zone };
    if (!entity) return { entity: "sensor.smart_irrigation_zone" };
    const result = { entity };
    for (const [key, id] of Object.entries({ irrigation_needed_entity: entity.replace("sensor.", "binary_sensor.") + "_irrigation_needed", bucket_entity: entity + "_live_bucket", water_used_entity: entity + "_water_used", et_entity: entity + "_et_value", problem_entity: entity.replace("sensor.", "binary_sensor.") + "_problem" })) {
      if (hass.states[id]) result[key] = id;
    }
    return result;
  }
  _number(number, signed = false) {
    if (number === null) return "\u2014";
    return new Intl.NumberFormat(this._hass.locale?.language || this._hass.language || "en", { maximumFractionDigits: 1, signDisplay: signed ? "exceptZero" : "auto" }).format(number);
  }
  _state(id) {
    const state = this._hass.states[id];
    if (!state || ["unknown", "unavailable"].includes(state.state)) return "\u2014";
    return this._hass.formatEntityState ? this._hass.formatEntityState(state) : `${state.state} ${state.attributes?.unit_of_measurement || ""}`.trim();
  }
  _more(id) {
    if (id) this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId: id }, bubbles: true, composed: true }));
  }
  async _irrigate() {
    if (this._pending) return;
    const config = this._resolved();
    const action = irrigateAction(config, this._hass.states, this._system);
    if (!action || config.confirm_irrigate && !window.confirm(`${config._sharedValve ? this._t.sharedValve + ": " : ""}${this._it.confirm}`)) return;
    this._pending = true;
    this._error = "";
    this._render();
    try {
      await this._hass.callService(action.domain, action.service, { entity_id: action.entity });
    } catch (error) {
      this._error = `${this._t.failed} ${error?.message || ""}`;
    } finally {
      this._pending = false;
      this._render();
    }
  }
  async _control() {
    if (this._pending) return;
    const config = this._resolved();
    const model = zoneModel(config, this._hass.states);
    const action = this._controlAction(config, model);
    if (!action) return;
    if (["turn_on", "open_valve"].includes(action.service) && config.confirm_open && !window.confirm(`${config._sharedValve ? this._t.sharedValve + " " : ""}${config._nativeValve ? this._it.confirm : this._t.confirm}`)) return;
    this._pending = true;
    this._error = "";
    this._render();
    try {
      await this._hass.callService(action.domain, action.service, { entity_id: config.valve_entity });
    } catch (error) {
      this._error = `${this._t.failed} ${error?.message || ""}`;
    } finally {
      this._pending = false;
      this._render();
    }
  }
  _nativeControlIssue(config, model) {
    if (["turn_off", "close_valve"].includes(model.action?.service)) return null;
    const managed = config._nativeValve || hasOperationModes(this._system?.config) && hasZone(this._config) && !this._config.valve_entity;
    if (!managed) return null;
    if (hasOperationModes(this._system?.config)) {
      const issue = wateringIssue(this._system);
      if (issue) return issue;
    }
    if (this._system?.config?.irrigation_enabled === false) return "masterOff";
    const duration = durationParts(model.main);
    if (duration && duration.value <= 0) return "noDemand";
    return null;
  }
  _controlAction(config, model) {
    return this._nativeControlIssue(config, model) ? null : model.action;
  }
  _render() {
    if (!this._config || !this._hass) return;
    this.toggleAttribute("dark", !!this._hass.themes?.darkMode);
    const focused = this.shadowRoot.activeElement;
    const focusTarget = focused?.id ? { id: focused.id } : focused?.dataset.entity ? { entity: focused.dataset.entity } : focused?.classList.contains("more") ? { more: true } : null;
    const config = this._resolved();
    const lang = config.language === "auto" || !config.language ? this._hass.language : config.language;
    const t = this._t = translations[lang?.startsWith("de") ? "de" : "en"];
    const it = this._it = irrigateText[lang?.startsWith("de") ? "de" : "en"];
    const m = zoneModel(config, this._hass.states);
    const name = config.name || m.main?.attributes?.friendly_name?.replace(/ (Dauer|Duration)$/i, "") || "Smart Irrigation";
    const duration = durationParts(m.main);
    const durationHTML = duration ? `${escape(this._number(duration.value))} <small>${escape(duration.unit)}${duration.remainder ? ` ${duration.remainder} ${duration.remainderUnit}` : ""}</small>` : "\u2014";
    const missing = entityKeys.filter((key) => config[key] && (!this._hass.states[config[key]] || this._hass.states[config[key]].state === "unavailable" || this._hass.states[config[key]].state === "unknown" && key !== "irrigate_entity"));
    const valveState = { on: t.on, open: t.on, off: t.off, closed: t.off, opening: t.opening, closing: t.closing }[m.valve?.state] || t.unavailable;
    const close = ["turn_off", "close_valve"].includes(m.action?.service);
    const moistureUnit = this._hass.states[config.moisture_entity]?.attributes?.unit_of_measurement || "";
    const etUnit = this._hass.states[config.et_entity]?.attributes?.unit_of_measurement || "";
    const etHTML = config.et_entity || config._etExpected ? `<${config.et_entity ? "button" : "div"} class="et-detail" ${config.et_entity ? `data-entity="${escape(config.et_entity)}"` : ""} title="${escape(t.etDescription)}">${icon2("mdi:weather-sunny")}<span>${escape(t.et)}</span><strong>${escape(this._number(m.et, true))}${m.et !== null ? ` <small>${escape(etUnit)}</small>` : ""}</strong></${config.et_entity ? "button" : "div"}>` : "";
    const problemText = m.problemReason && Object.hasOwn(t.problemReasons, m.problemReason) ? t.problemReasons[m.problemReason] : m.problemReason || t.problemDetail;
    this.shadowRoot.innerHTML = `<style>${styles}</style><ha-card><div class="wrap">
      <header><div class="zone-icon">${icon2(config.icon || "mdi:sprinkler-variant")}</div><div class="heading"><div class="eyebrow">${escape(t.zone)}</div><h2>${escape(name)}</h2></div><button class="more" aria-label="${escape(t.details)}">${icon2("mdi:dots-horizontal")}</button></header>
      ${m.problem === "active" || m.problem === "unknown" ? `<div class="problem-banner ${m.problem}" role="${m.problem === "active" ? "alert" : "status"}"><${config.problem_entity ? "button" : "div"} class="problem-content" ${config.problem_entity ? `data-entity="${escape(config.problem_entity)}"` : ""}>${icon2(m.problem === "active" ? "mdi:alert-circle-outline" : "mdi:help-circle-outline")}<span><strong>${escape(m.problem === "active" ? t.problem : t.problemUnknown)}</strong><span>${escape(m.problem === "active" ? problemText : t.problemUnknownDetail)}</span></span></${config.problem_entity ? "button" : "div"}></div>` : ""}
      <div class="zone-summary"><div class="status ${m.status}" role="status"><span class="dot"></span>${escape(t[m.status])}</div>${config.valve_entity ? `<div class="control" title="${escape(config._nativeValve ? it.detail : t.manual)}">${icon2(m.active ? "mdi:pipe-valve" : "mdi:valve-closed")}<div class="control-copy"><div class="control-title">${escape(config._sharedValve ? t.sharedValve : t.valve)} \xB7 ${escape(valveState)}</div></div>${config.show_control ? `<button id="control" class="${close ? "close" : ""}" ${!this._controlAction(config, m) || this._pending ? "disabled" : ""}>${escape(this._pending ? t.pending : close ? config._nativeValve ? t.stop : t.close : config._nativeValve ? it.now : t.open)}</button>` : ""}</div>` : ""}</div>
      ${config.show_control && !config.show_irrigate && this._nativeControlIssue(config, m) ? `<div class="rule-note" role="status">${escape(it[this._nativeControlIssue(config, m)])}</div>` : ""}
      ${config.show_irrigate ? `<div class="irrigate-control"><button id="irrigate" ${!irrigateAction(config, this._hass.states, this._system) || this._pending ? "disabled" : ""}>${icon2("mdi:sprinkler")}<span>${escape(this._pending ? t.pending : it.now)}<small>${escape(it.detail)}</small></span></button>${!irrigateAction(config, this._hass.states, this._system) ? `<div class="rule-note" role="status">${escape(it[irrigateIssue(config, this._hass.states, this._system)])}</div>` : ""}</div>` : ""}
      ${config.moisture_entity || config.bucket_entity ? `<div class="overview">
        ${config.moisture_entity ? `<button class="ring ring-button" data-entity="${escape(config.moisture_entity)}" aria-label="${escape(t.moisture + ": " + this._state(config.moisture_entity))}">
          <svg viewBox="0 0 120 120" aria-hidden="true"><circle class="track" cx="60" cy="60" r="54" fill="none" stroke-width="5"/><circle class="arc" cx="60" cy="60" r="54" fill="none" stroke-width="5" pathLength="100" stroke-dasharray="${m.moistureFill} 100"/></svg>
          <div class="ring-content">${icon2("mdi:sprout")}<div class="ring-value">${escape(this._number(m.moisture))}<small>${escape(m.moisture === null ? "" : moistureUnit)}</small></div><div class="ring-label">${escape(t.moisture)}</div></div>
        </button>` : ""}
        ${config.bucket_entity ? `<div class="balance ${m.balance < 0 ? "deficit" : ""}" style="--zero:${m.zero}%;--position:${m.position ?? m.zero}%">
          <button class="balance-detail" data-entity="${escape(config.bucket_entity)}" aria-label="${escape(t.balanceHistory)}" title="${escape(t.balanceHistory)}"><div class="label balance-label">${escape(t.balance)}${icon2("mdi:chart-line")}</div><div class="balance-value">${escape(this._number(m.balance, true))} <small>${escape(this._hass.states[config.bucket_entity]?.attributes?.unit_of_measurement || "")}</small></div>
          <div class="hint">${escape(m.balance === null ? t.unavailable : m.balance < 0 ? t.deficit : m.balance > 0 ? t.reserve : t.neutral)}</div>
          <div class="balance-bar" role="img" aria-label="${escape(t.balance + ": " + this._state(config.bucket_entity))}"><span class="zero"></span>${m.position === null ? "" : '<span class="marker"></span>'}</div><div class="scale"><span>${escape(this._number(m.min))}</span><span class="center">0</span><span>+${escape(this._number(m.max))}</span></div></button>
          ${etHTML}
        </div>` : ""}
      </div>` : '<div class="empty-overview"></div>'}
      ${!config.bucket_entity ? etHTML : ""}
      <div class="stats"><button class="stat" data-entity="${escape(config.entity)}">${icon2("mdi:timer-outline")}<div><div class="stat-value">${durationHTML}</div><div class="label">${escape(t.duration)}</div></div></button>
      ${config.water_used_entity ? `<button class="stat" data-entity="${escape(config.water_used_entity)}">${icon2("mdi:water-outline")}<div><div class="stat-value">${escape(this._state(config.water_used_entity))}</div><div class="label">${escape(t.used)}</div></div></button>` : ""}</div>
      ${this._rulesHTML(config, lang)}
      ${config._discoveryIssue ? `<div class="notice" role="status">${escape(t[config._discoveryIssue])}</div>` : ""}
      ${config._autoMissing?.length ? `<div class="notice">${escape(t.autoMissing)}: ${config._autoMissing.map(escape).join(", ")}</div>` : ""}
      ${missing.length ? `<div class="notice">${escape(t.missing)}: ${missing.map((key) => escape(config[key])).join(", ")}</div>` : ""}
      ${this._error ? `<div role="alert" class="notice error">${escape(this._error)}</div>` : ""}
    </div></ha-card>`;
    this.shadowRoot.querySelector(".more").addEventListener("click", () => this._more(config.entity));
    this.shadowRoot.querySelectorAll("[data-entity]").forEach((button) => button.addEventListener("click", () => this._more(button.dataset.entity)));
    this.shadowRoot.querySelector("#irrigate")?.addEventListener("click", () => this._irrigate());
    this.shadowRoot.querySelector("#control")?.addEventListener("click", () => this._control());
    if (focusTarget) {
      const buttons = [...this.shadowRoot.querySelectorAll("button")];
      buttons.find((button) => focusTarget.id ? button.id === focusTarget.id : focusTarget.entity ? button.dataset.entity === focusTarget.entity : button.classList.contains("more"))?.focus({ preventScroll: true });
    }
  }
};
if (!customElements.get("irrigation-zone-card")) customElements.define("irrigation-zone-card", IrrigationZoneCard);
window.customCards = window.customCards || [];
if (!window.customCards.some((card) => card.type === "irrigation-zone-card")) window.customCards.push({ type: "irrigation-zone-card", name: "Irrigation Zone", description: "Smart Irrigation: water balance, soil moisture and zone valve.", preview: true, documentationURL: "https://github.com/lweberru/ha_irrigation_zone_card" });
export {
  IrrigationZoneCard,
  translations
};
