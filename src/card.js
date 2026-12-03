import { hasOperationModes, wateringIssue } from './operation.js';
import { irrigateAction, irrigateIssue, irrigateText } from './irrigate.js';
import { watchOverview } from './overview-data.js';
import { zoneRules, ruleLabels } from './rules.js';
import { styles } from './styles.js';
import { entityKeys, validateConfig, zoneModel, durationParts } from './model.js';
import './editor.js';
import './overview-card.js';
import { hasZone, resolveZone, watchDiscovery, sameEntities } from './discovery.js';

export const translations = {
  de: { zone:'Bewässerungszone', watering:'Ventil aktiv', needed:'Bewässerung nötig', balanced:'Kein Wasserbedarf', unknown:'Wasserbedarf unbekannt', moisture:'Bodenfeuchte', balance:'Wasserbilanz · live', reserve:'Wasservorrat', deficit:'Wasserdefizit', neutral:'Ausgeglichen', duration:'Berechnete Dauer', used:'Wasserverbrauch', valve:'Zonenventil', open:'Öffnen', close:'Schließen', opening:'Öffnet …', closing:'Schließt …', on:'Geöffnet', off:'Geschlossen', unavailable:'Nicht verfügbar', pending:'Wird gesendet …', confirm:'Ventil manuell öffnen? Die Karte startet keinen Abschalttimer. Externe Sicherheitsabschaltungen bleiben wirksam.', stop:'Stoppen',manual:'Manuell · kein Kartentimer', failed:'Ventil konnte nicht geschaltet werden.', missing:'Nicht verfügbar', details:'Zonendetails öffnen', noData:'Die konfigurierten Sensoren liefern noch keine Werte.' },
  en: { zone:'Irrigation zone', watering:'Valve active', needed:'Irrigation needed', balanced:'No irrigation needed', unknown:'Water demand unknown', moisture:'Soil moisture', balance:'Water balance · live', reserve:'Water reserve', deficit:'Water deficit', neutral:'Balanced', duration:'Calculated duration', used:'Water used', valve:'Zone valve', open:'Open', close:'Close', opening:'Opening …', closing:'Closing …', on:'Open', off:'Closed', unavailable:'Unavailable', pending:'Sending …', confirm:'Open valve manually? The card does not start a shutoff timer. External safety shutoffs still apply.', stop:'Stop',manual:'Manual · no card timer', failed:'Could not control the valve.', missing:'Unavailable', details:'Open zone details', noData:'The configured sensors have no readings yet.' },
};
Object.assign(translations.de, { sharedValve:'Gemeinsames Ventil', loading:'Zone wird geladen …', zoneMissing:'Die ausgewählte Smart-Irrigation-Zone wurde nicht gefunden.', discoveryFailed:'Automatische Zuordnung nicht verfügbar. Verbindung und Smart-Irrigation-Integration prüfen oder Entitäten manuell eintragen.', autoMissing:'Sensoren nicht automatisch gefunden (optional manuell zuweisen)' });
Object.assign(translations.en, { sharedValve:'Shared valve', loading:'Loading zone …', zoneMissing:'The selected Smart Irrigation zone was not found.', discoveryFailed:'Automatic discovery unavailable. Check the connection and Smart Irrigation integration or configure entities manually.', autoMissing:'Sensors not discovered (assign manually if needed)' });
Object.assign(translations.de, { balanceHistory:'Wasserbilanz und Verlauf öffnen', et:'Angewandte ET', etDescription:'Zuletzt angewandter ET-Wert aus Smart Irrigation; kein Live-Zähler.', problem:'Zonenproblem gemeldet', problemUnknown:'Problemstatus unbekannt', problemUnknownDetail:'Der Problemsensor ist nicht verfügbar oder wurde nicht gefunden.', problemDetail:'Details im Problemsensor prüfen.', problemReasons:{valve_did_not_open:'Ventil hat nicht geöffnet',valve_did_not_close:'Ventil hat nicht geschlossen',no_flow:'Kein Durchfluss erkannt'} });
Object.assign(translations.en, { balanceHistory:'Open water balance and history', et:'Applied ET', etDescription:'Last applied ET value from Smart Irrigation; not a live counter.', problem:'Zone problem reported', problemUnknown:'Problem status unknown', problemUnknownDetail:'The problem sensor is unavailable or was not found.', problemDetail:'Check the problem sensor for details.', problemReasons:{valve_did_not_open:'Valve did not open',valve_did_not_close:'Valve did not close',no_flow:'No flow detected'} });
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]);
const icon = value => `<ha-icon icon="${escape(value)}"></ha-icon>`;

export class IrrigationZoneCard extends HTMLElement {
  constructor() { super(); this.attachShadow({ mode:'open' }); this._pending = false; }
  connectedCallback() { this._watchDiscovery(); }
  disconnectedCallback() { this._unwatch?.(); this._unwatch = null; this._connection = null; this._systemReader?.unsubscribe(); this._systemReader = null; this._systemConnection = null; }
  setConfig(config) { this._config = validateConfig(config); this._watchDiscovery(); this._render(); }
  _watchDiscovery() {
    this._watchRules();
    const connection = this._hass?.connection || this._hass;
    if (!this.isConnected || !hasZone(this._config) || !this._hass?.callWS) {
      if (!hasZone(this._config)) { this._unwatch?.(); this._unwatch = null; this._connection = null; this._discovery = null; }
      return;
    }
    if (this._connection === connection) return;
    this._unwatch?.(); this._discovery = null; this._connection = connection;
    this._unwatch = watchDiscovery(this._hass, snapshot => { this._discovery = snapshot; this._watchRules(); this._render(); });
  }
  _watchRules() {
    const connection = this._hass?.connection || this._hass;
    const enabled = this.isConnected && this._config && ((hasZone(this._config) && (this._config.show_rules !== false || this._config.show_control)) || this._config.show_irrigate) && this._hass?.callWS;
    if (!enabled || connection !== this._systemConnection) {
      this._systemReader?.unsubscribe(); this._systemReader = null; this._systemConnection = null; this._system = null;
    }
    if (enabled && !this._systemReader) {
      this._systemConnection = connection;
      this._systemReader = watchOverview(this._hass, snapshot => { this._system = snapshot; this._render(); });
    }
  }
  _rulesHTML(config, lang) {
    const rules = zoneRules(config, this._discovery, this._system);
    if (!rules) return '';
    const t = ruleLabels[lang?.startsWith('de') ? 'de' : 'en'];
    const value = (number, unit) => number === null ? '—' : `${escape(unit === 'in' ? new Intl.NumberFormat(this._hass.locale?.language || this._hass.language || 'en',{maximumFractionDigits:3}).format(number) : this._number(number))} <small>${escape(unit)}</small>`;
    const tiles = [
      ['mdi:water-minus-outline',t.threshold,rules.unit ? value(rules.threshold,rules.unit) : '—',t.thresholdHint],
      ['mdi:calendar-clock',t.interval,value(rules.days,rules.days === 1 ? t.day : t.days),rules.inherited ? t.global : t.own],
      ['mdi:sprout',t.moisture,rules.hasMoisture ? `${escape(t.at)} ${value(rules.moisture,'%')}` : escape(t.noSensor),''],
      ['mdi:timer-outline',t.limit,rules.maxSeconds === null ? '—' : rules.maxSeconds === 0 ? escape(t.unlimited) : value(rules.maxSeconds >= 60 ? rules.maxSeconds / 60 : rules.maxSeconds,rules.maxSeconds >= 60 ? 'min' : 's'),''],
    ];
    return `<section class="rules" aria-label="${escape(t.title)}"><div class="rules-heading">${icon('mdi:tune-variant')}<span>${escape(t.title)}</span></div><div class="rules-grid">${tiles.map(([symbol,label,content,hint])=>`<div class="rule" title="${escape(hint)}">${icon(symbol)}<div><div class="label">${escape(label)}</div><div class="rule-value">${content}</div>${hint && label === t.interval ? `<div class="rule-source">${escape(hint)}</div>` : ''}</div></div>`).join('')}</div>${rules.held.length ? `<div class="rule-holds" role="status">${rules.held.map(key=>`<div>${icon('mdi:pause-circle-outline')}${escape(t[key])}</div>`).join('')}</div>` : ''}${!rules.checksKnown ? `<div class="rule-note">${escape(t.unknown)}</div>` : ''}<div class="rule-note">${escape(t.source)}</div></section>`;
  }
  _resolved() { return resolveZone(this._config, this._discovery); }
  set hass(value) {
    const old = this._hass;
    const previous = this._config ? this._resolved() : null;
    this._hass = value;
    this._systemReader?.setHass(value);
    if (!this._config) return;
    this._watchDiscovery();
    const resolved = this._resolved();
    if (!old || old.language !== value.language || old.locale !== value.locale || old.themes !== value.themes ||
      !sameEntities(previous, resolved) || entityKeys.some(key => old.states[resolved[key]] !== value.states[resolved[key]])) this._render();
  }
  getCardSize() { const config = this._config ? this._resolved() : {}; return (config.valve_entity ? 9 : 8) + (hasZone(config) && config.show_rules !== false ? 4 : 0); }
  getGridOptions() { return { columns:12, rows:'auto', min_columns:6 }; }
  static getConfigElement() { return document.createElement('irrigation-zone-card-editor'); }
  static getStubConfig(hass) {
    const entity = Object.keys(hass?.states || {}).find(id => id.startsWith('sensor.smart_irrigation_') && hass.states[id].attributes?.device_class === 'duration');
    const zone = hass?.states[entity]?.attributes?.id;
    if (Number.isSafeInteger(zone) && zone >= 0) return {zone};
    if (!entity) return { entity:'sensor.smart_irrigation_zone' };
    const result = { entity };
    for (const [key, id] of Object.entries({ irrigation_needed_entity:entity.replace('sensor.', 'binary_sensor.') + '_irrigation_needed', bucket_entity:entity + '_live_bucket', water_used_entity:entity + '_water_used', et_entity:entity + '_et_value', problem_entity:entity.replace('sensor.', 'binary_sensor.') + '_problem' })) {
      if (hass.states[id]) result[key] = id;
    }
    return result;
  }
  _number(number, signed = false) {
    if (number === null) return '—';
    return new Intl.NumberFormat(this._hass.locale?.language || this._hass.language || 'en', { maximumFractionDigits:1, signDisplay:signed ? 'exceptZero' : 'auto' }).format(number);
  }
  _state(id) {
    const state = this._hass.states[id];
    if (!state || ['unknown','unavailable'].includes(state.state)) return '—';
    return this._hass.formatEntityState ? this._hass.formatEntityState(state) : `${state.state} ${state.attributes?.unit_of_measurement || ''}`.trim();
  }
  _more(id) { if (id) this.dispatchEvent(new CustomEvent('hass-more-info', { detail:{entityId:id}, bubbles:true, composed:true })); }
  async _irrigate() {
    if (this._pending) return;
    const config = this._resolved();
    const action = irrigateAction(config, this._hass.states, this._system);
    if (!action || (config.confirm_irrigate && !window.confirm(`${config._sharedValve ? this._t.sharedValve + ': ' : ''}${this._it.confirm}`))) return;
    this._pending = true; this._error = ''; this._render();
    try { await this._hass.callService(action.domain, action.service, {entity_id:action.entity}); }
    catch (error) { this._error = `${this._t.failed} ${error?.message || ''}`; }
    finally { this._pending = false; this._render(); }
  }
  async _control() {
    if (this._pending) return;
    const config = this._resolved();
    const model = zoneModel(config, this._hass.states);
    const action = this._controlAction(config,model);
    if (!action) return;
    if (['turn_on','open_valve'].includes(action.service) && config.confirm_open && !window.confirm(`${config._sharedValve ? this._t.sharedValve + ' ' : ''}${config._nativeValve ? this._it.confirm : this._t.confirm}`)) return;
    this._pending = true; this._error = ''; this._render();
    try {
      await this._hass.callService(action.domain, action.service, { entity_id:config.valve_entity });
    } catch (error) { this._error = `${this._t.failed} ${error?.message || ''}`; }
    finally { this._pending = false; this._render(); }
  }
  _nativeControlIssue(config,model) {
    if (['turn_off','close_valve'].includes(model.action?.service)) return null;
    const managed = config._nativeValve || (hasOperationModes(this._system?.config) && hasZone(this._config) && !this._config.valve_entity);
    if (!managed) return null;
    if (hasOperationModes(this._system?.config)) { const issue = wateringIssue(this._system); if (issue) return issue; }
    if (this._system?.config?.irrigation_enabled === false) return 'masterOff';
    const duration = durationParts(model.main);
    if (duration && duration.value <= 0) return 'noDemand';
    return null;
  }
  _controlAction(config,model) { return this._nativeControlIssue(config,model) ? null : model.action; }
  _render() {
    if (!this._config || !this._hass) return;
    this.toggleAttribute('dark', !!this._hass.themes?.darkMode);
    const focused = this.shadowRoot.activeElement;
    const focusTarget = focused?.id ? {id:focused.id} : focused?.dataset.entity ? {entity:focused.dataset.entity} : focused?.classList.contains('more') ? {more:true} : null;
    const config = this._resolved();
    const lang = config.language === 'auto' || !config.language ? this._hass.language : config.language;
    const t = this._t = translations[lang?.startsWith('de') ? 'de' : 'en'];
    const it = this._it = irrigateText[lang?.startsWith('de') ? 'de' : 'en'];
    const m = zoneModel(config, this._hass.states);
    const name = config.name || m.main?.attributes?.friendly_name?.replace(/ (Dauer|Duration)$/i,'') || 'Smart Irrigation';
    const duration = durationParts(m.main);
    const durationHTML = duration ? `${escape(this._number(duration.value))} <small>${escape(duration.unit)}${duration.remainder ? ` ${duration.remainder} ${duration.remainderUnit}` : ''}</small>` : '—';
    const missing = entityKeys.filter(key => config[key] && (!this._hass.states[config[key]] || this._hass.states[config[key]].state === 'unavailable' || (this._hass.states[config[key]].state === 'unknown' && key !== 'irrigate_entity')));
    const valveState = { on:t.on, open:t.on, off:t.off, closed:t.off, opening:t.opening, closing:t.closing }[m.valve?.state] || t.unavailable;
    const close = ['turn_off','close_valve'].includes(m.action?.service);
    const moistureUnit = this._hass.states[config.moisture_entity]?.attributes?.unit_of_measurement || '';
    const etUnit = this._hass.states[config.et_entity]?.attributes?.unit_of_measurement || '';
    const etHTML = config.et_entity || config._etExpected ? `<${config.et_entity ? 'button' : 'div'} class="et-detail" ${config.et_entity ? `data-entity="${escape(config.et_entity)}"` : ''} title="${escape(t.etDescription)}">${icon('mdi:weather-sunny')}<span>${escape(t.et)}</span><strong>${escape(this._number(m.et,true))}${m.et !== null ? ` <small>${escape(etUnit)}</small>` : ''}</strong></${config.et_entity ? 'button' : 'div'}>` : '';
    const problemText = m.problemReason && Object.hasOwn(t.problemReasons,m.problemReason) ? t.problemReasons[m.problemReason] : m.problemReason || t.problemDetail;
    this.shadowRoot.innerHTML = `<style>${styles}</style><ha-card><div class="wrap">
      <header><div class="zone-icon">${icon(config.icon || 'mdi:sprinkler-variant')}</div><div class="heading"><div class="eyebrow">${escape(t.zone)}</div><h2>${escape(name)}</h2></div><button class="more" aria-label="${escape(t.details)}">${icon('mdi:dots-horizontal')}</button></header>
      ${m.problem === 'active' || m.problem === 'unknown' ? `<div class="problem-banner ${m.problem}" role="${m.problem === 'active' ? 'alert' : 'status'}"><${config.problem_entity ? 'button' : 'div'} class="problem-content" ${config.problem_entity ? `data-entity="${escape(config.problem_entity)}"` : ''}>${icon(m.problem === 'active' ? 'mdi:alert-circle-outline' : 'mdi:help-circle-outline')}<span><strong>${escape(m.problem === 'active' ? t.problem : t.problemUnknown)}</strong><span>${escape(m.problem === 'active' ? problemText : t.problemUnknownDetail)}</span></span></${config.problem_entity ? 'button' : 'div'}></div>` : ''}
      <div class="zone-summary"><div class="status ${m.status}" role="status"><span class="dot"></span>${escape(t[m.status])}</div>${config.valve_entity ? `<div class="control" title="${escape(config._nativeValve ? it.detail : t.manual)}">${icon(m.active ? 'mdi:pipe-valve' : 'mdi:valve-closed')}<div class="control-copy"><div class="control-title">${escape(config._sharedValve ? t.sharedValve : t.valve)} · ${escape(valveState)}</div></div>${config.show_control ? `<button id="control" class="${close ? 'close' : ''}" ${!this._controlAction(config,m) || this._pending ? 'disabled' : ''}>${escape(this._pending ? t.pending : close ? (config._nativeValve ? t.stop : t.close) : (config._nativeValve ? it.now : t.open))}</button>` : ''}</div>` : ''}</div>
      ${config.show_control && !config.show_irrigate && this._nativeControlIssue(config,m) ? `<div class="rule-note" role="status">${escape(it[this._nativeControlIssue(config,m)])}</div>` : ''}
      ${config.show_irrigate ? `<div class="irrigate-control"><button id="irrigate" ${!irrigateAction(config,this._hass.states,this._system) || this._pending ? 'disabled' : ''}>${icon('mdi:sprinkler')}<span>${escape(this._pending ? t.pending : it.now)}<small>${escape(it.detail)}</small></span></button>${!irrigateAction(config,this._hass.states,this._system) ? `<div class="rule-note" role="status">${escape(it[irrigateIssue(config,this._hass.states,this._system)])}</div>` : ''}</div>` : ''}
      ${config.moisture_entity || config.bucket_entity ? `<div class="overview">
        ${config.moisture_entity ? `<button class="ring ring-button" data-entity="${escape(config.moisture_entity)}" aria-label="${escape(t.moisture + ': ' + this._state(config.moisture_entity))}">
          <svg viewBox="0 0 120 120" aria-hidden="true"><circle class="track" cx="60" cy="60" r="54" fill="none" stroke-width="5"/><circle class="arc" cx="60" cy="60" r="54" fill="none" stroke-width="5" pathLength="100" stroke-dasharray="${m.moistureFill} 100"/></svg>
          <div class="ring-content">${icon('mdi:sprout')}<div class="ring-value">${escape(this._number(m.moisture))}<small>${escape(m.moisture === null ? '' : moistureUnit)}</small></div><div class="ring-label">${escape(t.moisture)}</div></div>
        </button>` : ''}
        ${config.bucket_entity ? `<div class="balance ${m.balance < 0 ? 'deficit' : ''}" style="--zero:${m.zero}%;--position:${m.position ?? m.zero}%">
          <button class="balance-detail" data-entity="${escape(config.bucket_entity)}" aria-label="${escape(t.balanceHistory)}" title="${escape(t.balanceHistory)}"><div class="label balance-label">${escape(t.balance)}${icon('mdi:chart-line')}</div><div class="balance-value">${escape(this._number(m.balance,true))} <small>${escape(this._hass.states[config.bucket_entity]?.attributes?.unit_of_measurement || '')}</small></div>
          <div class="hint">${escape(m.balance === null ? t.unavailable : m.balance < 0 ? t.deficit : m.balance > 0 ? t.reserve : t.neutral)}</div>
          <div class="balance-bar" role="img" aria-label="${escape(t.balance + ': ' + this._state(config.bucket_entity))}"><span class="zero"></span>${m.position === null ? '' : '<span class="marker"></span>'}</div><div class="scale"><span>${escape(this._number(m.min))}</span><span class="center">0</span><span>+${escape(this._number(m.max))}</span></div></button>
          ${etHTML}
        </div>` : ''}
      </div>` : '<div class="empty-overview"></div>'}
      ${!config.bucket_entity ? etHTML : ''}
      <div class="stats"><button class="stat" data-entity="${escape(config.entity)}">${icon('mdi:timer-outline')}<div><div class="stat-value">${durationHTML}</div><div class="label">${escape(t.duration)}</div></div></button>
      ${config.water_used_entity ? `<button class="stat" data-entity="${escape(config.water_used_entity)}">${icon('mdi:water-outline')}<div><div class="stat-value">${escape(this._state(config.water_used_entity))}</div><div class="label">${escape(t.used)}</div></div></button>` : ''}</div>
      ${this._rulesHTML(config,lang)}
      ${config._discoveryIssue ? `<div class="notice" role="status">${escape(t[config._discoveryIssue])}</div>` : ''}
      ${config._autoMissing?.length ? `<div class="notice">${escape(t.autoMissing)}: ${config._autoMissing.map(escape).join(', ')}</div>` : ''}
      ${missing.length ? `<div class="notice">${escape(t.missing)}: ${missing.map(key=>escape(config[key])).join(', ')}</div>` : ''}
      ${this._error ? `<div role="alert" class="notice error">${escape(this._error)}</div>` : ''}
    </div></ha-card>`;
    this.shadowRoot.querySelector('.more').addEventListener('click',()=>this._more(config.entity));
    this.shadowRoot.querySelectorAll('[data-entity]').forEach(button=>button.addEventListener('click',()=>this._more(button.dataset.entity)));
    this.shadowRoot.querySelector('#irrigate')?.addEventListener('click',()=>this._irrigate());
    this.shadowRoot.querySelector('#control')?.addEventListener('click',()=>this._control());
    if (focusTarget) {
      const buttons = [...this.shadowRoot.querySelectorAll('button')];
      buttons.find(button => focusTarget.id ? button.id === focusTarget.id : focusTarget.entity ? button.dataset.entity === focusTarget.entity : button.classList.contains('more'))?.focus({preventScroll:true});
    }
  }
}
if (!customElements.get('irrigation-zone-card')) customElements.define('irrigation-zone-card', IrrigationZoneCard);
window.customCards = window.customCards || [];
if (!window.customCards.some(card=>card.type === 'irrigation-zone-card')) window.customCards.push({ type:'irrigation-zone-card', name:'Irrigation Zone', description:'Smart Irrigation: water balance, soil moisture and zone valve.', preview:true, documentationURL:'https://github.com/lweberru/ha_irrigation_zone_card' });
