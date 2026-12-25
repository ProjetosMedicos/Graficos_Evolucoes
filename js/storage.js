(function (root) {
  'use strict';

  var STORAGE_KEY = 'sinais_vitais_enfermaria_v1';
  var SCHEMA_VERSION = 1;
  var MAX_LEITO_LEN = 24;
  var MAX_TAG_LEN = 16;

  var CONTROL_SCALAR_KEYS = [
    'tempStatus', 'tempPeak', 'tempMin', 'tempMax',
    'frStatus', 'frMin', 'frMax',
    'fcMin', 'fcMax', 'pasMin', 'pasMax', 'padMin', 'padMax',
    'spo2Min', 'spo2Max'
  ];

  function getParser() {
    if (root.SinaisVitais && root.SinaisVitais.Parser) {
      return root.SinaisVitais.Parser;
    }
    if (typeof require === 'function') {
      return require('./parser.js');
    }
    throw new Error('Parser module not loaded');
  }

  function makeId() {
    return 'bed_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  function defaultPrefs() {
    return {
      genero: 'F',
      incluirHgt: false,
      frAusenteEupneico: true,
      periodoGrafico: 'all',
      chartScope: 'all',
      labCategory: 'all',
      evolucaoScope: 'all'
    };
  }

  function sanitizeLeito(val) {
    return String(val || '').trim().slice(0, MAX_LEITO_LEN);
  }

  function sanitizeTag(val) {
    return String(val || '').trim().slice(0, MAX_TAG_LEN);
  }

  function sanitizePrefs(prefs) {
    var d = defaultPrefs();
    var p = prefs && typeof prefs === 'object' ? prefs : {};
    return {
      genero: p.genero === 'M' ? 'M' : 'F',
      incluirHgt: Boolean(p.incluirHgt),
      frAusenteEupneico: typeof p.frAusenteEupneico === 'boolean' ? p.frAusenteEupneico : d.frAusenteEupneico,
      periodoGrafico: (p.periodoGrafico === '3d' || p.periodoGrafico === '7d' || p.periodoGrafico === 'all') ? p.periodoGrafico : d.periodoGrafico,
      chartScope: (p.chartScope === 'vitals' || p.chartScope === 'labs' || p.chartScope === 'all') ? p.chartScope : d.chartScope,
      labCategory: (p.labCategory === 'hemo' || p.labCategory === 'renal' || p.labCategory === 'hepato' || p.labCategory === 'all') ? p.labCategory : d.labCategory,
      evolucaoScope: (p.evolucaoScope === 'controles' || p.evolucaoScope === 'lab' || p.evolucaoScope === 'all') ? p.evolucaoScope : d.evolucaoScope
    };
  }

  function normalizeReading(raw) {
    var Parser = getParser();
    if (!raw || typeof raw !== 'object') return null;
    var norm = Parser.normalizeReadingFields(raw);
    if (!norm.datetime || !Number.isFinite(norm.ts)) return null;
    if (!Parser.hasAnyVital(norm)) return null;
    return norm;
  }

  function normalizeNumOrNull(v, isTemp) {
    if (v === null || v === undefined || v === '') return null;
    var n = Number(String(v).replace(/,/g, '.'));
    if (!Number.isFinite(n)) return null;
    return isTemp ? Number(n.toFixed(1)) : Math.round(n);
  }

  function normalizePair(minV, maxV, isTemp) {
    var a = normalizeNumOrNull(minV, isTemp);
    var b = normalizeNumOrNull(maxV, isTemp);
    if (a === null && b === null) return [null, null];
    if (a === null) return [b, b];
    if (b === null) return [a, a];
    return [Math.min(a, b), Math.max(a, b)];
  }

  function hasAnyControlField(dc) {
    if (!dc) return false;
    for (var i = 0; i < CONTROL_SCALAR_KEYS.length; i++) {
      var v = dc[CONTROL_SCALAR_KEYS[i]];
      if (v !== null && v !== undefined && v !== '') return true;
    }
    return Array.isArray(dc.hgtEntries) && dc.hgtEntries.length > 0;
  }

  function normalizeDailyControl(raw) {
    var Parser = getParser();
    if (!raw || typeof raw !== 'object') return null;
    var dateInfo = raw.date ? Parser.parseDateOnly(raw.date) : null;
    if (!dateInfo) return null;

    var tPair = normalizePair(raw.tempMin, raw.tempMax, true);
    var frPair = normalizePair(raw.frMin, raw.frMax, false);
    var fcPair = normalizePair(raw.fcMin, raw.fcMax, false);
    var pasPair = normalizePair(raw.pasMin, raw.pasMax, false);
    var padPair = normalizePair(raw.padMin, raw.padMax, false);
    var spo2Pair = normalizePair(raw.spo2Min, raw.spo2Max, false);

    var hgtEntries = [];
    if (Array.isArray(raw.hgtEntries)) {
      for (var i = 0; i < raw.hgtEntries.length; i++) {
        var he = raw.hgtEntries[i];
        if (!he || typeof he !== 'object') continue;
        var hv = normalizeNumOrNull(he.value, false);
        if (hv !== null) {
          hgtEntries.push({ value: hv, time: String(he.time || '').trim() });
        }
      }
    }

    var dc = {
      date: dateInfo.date,
      ts: dateInfo.ts,
      tempStatus: (raw.tempStatus === 'febril' || raw.tempStatus === 'afebril') ? raw.tempStatus : null,
      tempPeak: normalizeNumOrNull(raw.tempPeak, true),
      tempMin: tPair[0],
      tempMax: tPair[1],
      frStatus: (raw.frStatus === 'taquipneica' || raw.frStatus === 'eupneica') ? raw.frStatus : null,
      frMin: frPair[0],
      frMax: frPair[1],
      fcMin: fcPair[0],
      fcMax: fcPair[1],
      pasMin: pasPair[0],
      pasMax: pasPair[1],
      padMin: padPair[0],
      padMax: padPair[1],
      spo2Min: spo2Pair[0],
      spo2Max: spo2Pair[1],
      hgtEntries: hgtEntries
    };
    return hasAnyControlField(dc) ? dc : null;
  }

  function normalizeLabEntry(raw) {
    var Parser = getParser();
    if (!raw || typeof raw !== 'object') return null;
    var dateInfo = raw.date ? Parser.parseDateOnly(raw.date) : null;
    if (!dateInfo) return null;

    var values = {};
    if (raw.values && typeof raw.values === 'object') {
      Object.keys(raw.values).forEach(function (k) {
        var val = raw.values[k];
        if (val !== null && val !== undefined && val !== '') {
          var n = Number(val);
          if (Number.isFinite(n)) {
            values[String(k).toUpperCase()] = n;
          }
        }
      });
    }

    var notes = [];
    if (Array.isArray(raw.notes)) {
      for (var i = 0; i < raw.notes.length; i++) {
        var nt = raw.notes[i];
        if (nt && typeof nt === 'object' && nt.label && nt.text) {
          notes.push({ label: String(nt.label).trim().toUpperCase(), text: String(nt.text).trim() });
        }
      }
    }

    if (Object.keys(values).length === 0 && notes.length === 0) return null;
    return {
      date: dateInfo.date,
      ts: dateInfo.ts,
      values: values,
      notes: notes
    };
  }

  function sortReadings(readings) {
    readings.sort(function (a, b) {
      if (a.ts !== b.ts) return a.ts - b.ts;
      return a.datetime.localeCompare(b.datetime);
    });
    return readings;
  }

  function sortByDateTs(list) {
    list.sort(function (a, b) {
      if (a.ts !== b.ts) return a.ts - b.ts;
      return a.date.localeCompare(b.date);
    });
    return list;
  }

  function cloneControl(dc) {
    return Object.assign({}, dc, {
      hgtEntries: Array.isArray(dc.hgtEntries) ? dc.hgtEntries.map(function (h) { return Object.assign({}, h); }) : []
    });
  }

  function cloneLab(lab) {
    return {
      date: lab.date,
      ts: lab.ts,
      values: Object.assign({}, lab.values),
      notes: Array.isArray(lab.notes) ? lab.notes.map(function (n) { return Object.assign({}, n); }) : []
    };
  }

  function fillControlEmptyFields(target, inc) {
    var changed = false;
    for (var i = 0; i < CONTROL_SCALAR_KEYS.length; i++) {
      var k = CONTROL_SCALAR_KEYS[i];
      if ((target[k] === null || target[k] === undefined) && inc[k] !== null && inc[k] !== undefined) {
        target[k] = inc[k];
        changed = true;
      }
    }
    if (Array.isArray(inc.hgtEntries) && inc.hgtEntries.length > 0) {
      if (!Array.isArray(target.hgtEntries)) target.hgtEntries = [];
      for (var h = 0; h < inc.hgtEntries.length; h++) {
        var entry = inc.hgtEntries[h];
        var exists = target.hgtEntries.some(function (x) { return x.value === entry.value && x.time === entry.time; });
        if (!exists) {
          target.hgtEntries.push(Object.assign({}, entry));
          changed = true;
        }
      }
    }
    return changed;
  }

  function fillLabEmptyFields(target, inc) {
    var changed = false;
    if (inc.values) {
      Object.keys(inc.values).forEach(function (k) {
        var hasEx = target.values[k] !== null && target.values[k] !== undefined && Number.isFinite(Number(target.values[k]));
        var hasInc = inc.values[k] !== null && inc.values[k] !== undefined && Number.isFinite(Number(inc.values[k]));
        if (!hasEx && hasInc) {
          target.values[k] = Number(inc.values[k]);
          changed = true;
        }
      });
    }
    if (Array.isArray(inc.notes) && inc.notes.length > 0) {
      if (!Array.isArray(target.notes)) target.notes = [];
      for (var n = 0; n < inc.notes.length; n++) {
        var nt = inc.notes[n];
        var exists = target.notes.some(function (x) {
          return x.label === nt.label && x.text.toLowerCase() === nt.text.toLowerCase();
        });
        if (!exists) {
          target.notes.push(Object.assign({}, nt));
          changed = true;
        }
      }
    }
    return changed;
  }

  function sanitizeBed(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var leito = sanitizeLeito(raw.leito);
    if (!leito) return null;

    var readings = [];
    var seen = Object.create(null);
    if (Array.isArray(raw.readings)) {
      for (var i = 0; i < raw.readings.length; i++) {
        var r = normalizeReading(raw.readings[i]);
        if (!r) continue;
        if (!seen[r.datetime]) {
          seen[r.datetime] = r;
          readings.push(r);
        } else {
          var ex = seen[r.datetime];
          var fields = getParser().VITAL_FIELDS;
          for (var f = 0; f < fields.length; f++) {
            var k = fields[f];
            if (ex[k] === null && r[k] !== null) ex[k] = r[k];
          }
        }
      }
    }
    sortReadings(readings);

    var dailyControls = [];
    var seenCtrl = Object.create(null);
    if (Array.isArray(raw.dailyControls)) {
      for (var c = 0; c < raw.dailyControls.length; c++) {
        var dc = normalizeDailyControl(raw.dailyControls[c]);
        if (!dc) continue;
        if (!seenCtrl[dc.date]) {
          seenCtrl[dc.date] = dc;
          dailyControls.push(dc);
        } else {
          fillControlEmptyFields(seenCtrl[dc.date], dc);
        }
      }
    }
    sortByDateTs(dailyControls);

    var labs = [];
    var seenLab = Object.create(null);
    if (Array.isArray(raw.labs)) {
      for (var l = 0; l < raw.labs.length; l++) {
        var lb = normalizeLabEntry(raw.labs[l]);
        if (!lb) continue;
        if (!seenLab[lb.date]) {
          seenLab[lb.date] = lb;
          labs.push(lb);
        } else {
          fillLabEmptyFields(seenLab[lb.date], lb);
        }
      }
    }
    sortByDateTs(labs);

    return {
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : makeId(),
      leito: leito,
      tag: sanitizeTag(raw.tag),
      archived: Boolean(raw.archived),
      archivedAt: raw.archivedAt || null,
      createdAt: raw.createdAt || new Date().toISOString(),
      prefs: sanitizePrefs(raw.prefs),
      readings: readings,
      dailyControls: dailyControls,
      labs: labs
    };
  }

  function createInitialState() {
    var firstBed = {
      id: makeId(),
      leito: 'Leito 01',
      tag: '',
      archived: false,
      archivedAt: null,
      createdAt: new Date().toISOString(),
      prefs: defaultPrefs(),
      readings: [],
      dailyControls: [],
      labs: []
    };
    return {
      version: SCHEMA_VERSION,
      activeBedId: firstBed.id,
      beds: [firstBed]
    };
  }

  function ensureActiveBed(state) {
    var active = state.beds.find(function (b) { return b.id === state.activeBedId && !b.archived; });
    if (active) return state;
    var firstActive = state.beds.find(function (b) { return !b.archived; });
    state.activeBedId = firstActive ? firstActive.id : null;
    return state;
  }

  function getLocalStorage() {
    try {
      if (typeof root.localStorage !== 'undefined' && root.localStorage) {
        return root.localStorage;
      }
    } catch (_) {
      return null;
    }
    return null;
  }

  function loadState() {
    var ls = getLocalStorage();
    if (!ls) return createInitialState();
    try {
      var raw = ls.getItem(STORAGE_KEY);
      if (!raw) {
        var init = createInitialState();
        saveState(init);
        return init;
      }
      var parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.beds)) {
        return createInitialState();
      }
      var beds = [];
      for (var i = 0; i < parsed.beds.length; i++) {
        var b = sanitizeBed(parsed.beds[i]);
        if (b) beds.push(b);
      }
      if (beds.length === 0) return createInitialState();
      var state = {
        version: SCHEMA_VERSION,
        activeBedId: typeof parsed.activeBedId === 'string' ? parsed.activeBedId : null,
        beds: beds
      };
      ensureActiveBed(state);
      return state;
    } catch (_) {
      return createInitialState();
    }
  }

  function saveState(state) {
    var ls = getLocalStorage();
    if (!ls) return false;
    try {
      ls.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (_) {
      return false;
    }
  }

  function getBedById(state, bedId) {
    if (!state || !Array.isArray(state.beds)) return null;
    return state.beds.find(function (b) { return b.id === bedId; }) || null;
  }

  function getActiveBed(state) {
    if (!state || !Array.isArray(state.beds)) return null;
    var active = state.beds.find(function (b) { return b.id === state.activeBedId && !b.archived; });
    if (active) return active;
    var fallback = state.beds.find(function (b) { return !b.archived; });
    if (fallback) {
      state.activeBedId = fallback.id;
      return fallback;
    }
    return null;
  }

  function createBed(state, opts) {
    var o = opts || {};
    var leito = sanitizeLeito(o.leito);
    if (!leito) throw new Error('Informe a identificação do leito.');
    var prefs = defaultPrefs();
    if (o.genero === 'M' || o.genero === 'F') prefs.genero = o.genero;
    var bed = {
      id: makeId(),
      leito: leito,
      tag: sanitizeTag(o.tag),
      archived: false,
      archivedAt: null,
      createdAt: new Date().toISOString(),
      prefs: prefs,
      readings: [],
      dailyControls: [],
      labs: []
    };
    state.beds.push(bed);
    state.activeBedId = bed.id;
    saveState(state);
    return bed;
  }

  function updateBed(state, bedId, opts) {
    var bed = getBedById(state, bedId);
    if (!bed) return null;
    var o = opts || {};
    if (o.leito !== undefined) {
      var leito = sanitizeLeito(o.leito);
      if (!leito) throw new Error('Informe a identificação do leito.');
      bed.leito = leito;
    }
    if (o.tag !== undefined) bed.tag = sanitizeTag(o.tag);
    if (o.genero === 'M' || o.genero === 'F') {
      bed.prefs = sanitizePrefs(Object.assign({}, bed.prefs, { genero: o.genero }));
    }
    saveState(state);
    return bed;
  }

  function updateBedPrefs(state, bedId, partialPrefs) {
    var bed = getBedById(state, bedId);
    if (!bed) return null;
    bed.prefs = sanitizePrefs(Object.assign({}, bed.prefs, partialPrefs || {}));
    saveState(state);
    return bed.prefs;
  }

  function archiveBed(state, bedId) {
    var bed = getBedById(state, bedId);
    if (!bed) return null;
    bed.archived = true;
    bed.archivedAt = new Date().toISOString();
    ensureActiveBed(state);
    saveState(state);
    return bed;
  }

  function unarchiveBed(state, bedId) {
    var bed = getBedById(state, bedId);
    if (!bed) return null;
    bed.archived = false;
    bed.archivedAt = null;
    state.activeBedId = bed.id;
    saveState(state);
    return bed;
  }

  function clearBedReadings(state, bedId) {
    var bed = getBedById(state, bedId);
    if (!bed) return null;
    bed.readings = [];
    bed.dailyControls = [];
    bed.labs = [];
    saveState(state);
    return bed;
  }

  function deleteBed(state, bedId) {
    var idx = state.beds.findIndex(function (b) { return b.id === bedId; });
    if (idx === -1) return false;
    state.beds.splice(idx, 1);
    ensureActiveBed(state);
    saveState(state);
    return true;
  }

  /* ---- Hourly Readings ---- */

  function previewMergeStatus(existingReadings, incomingReadings) {
    var Parser = getParser();
    var map = Object.create(null);
    var exList = Array.isArray(existingReadings) ? existingReadings : [];
    for (var i = 0; i < exList.length; i++) {
      if (exList[i] && exList[i].datetime) map[exList[i].datetime] = Object.assign({}, exList[i]);
    }
    var fields = Parser.VITAL_FIELDS;
    var statuses = [];
    var incList = Array.isArray(incomingReadings) ? incomingReadings : [];
    for (var j = 0; j < incList.length; j++) {
      var inc = normalizeReading(incList[j]);
      if (!inc) { statuses.push('invalid'); continue; }
      var existing = map[inc.datetime];
      if (!existing) {
        statuses.push('new');
        map[inc.datetime] = Object.assign({}, inc);
        continue;
      }
      var fillsEmpty = false;
      for (var f = 0; f < fields.length; f++) {
        var k = fields[f];
        if ((existing[k] === null || existing[k] === undefined) && inc[k] !== null && inc[k] !== undefined) {
          existing[k] = inc[k];
          fillsEmpty = true;
        }
      }
      statuses.push(fillsEmpty ? 'merge' : 'duplicate');
    }
    return statuses;
  }

  function mergeReadings(state, bedId, incomingReadings) {
    var bed = getBedById(state, bedId);
    if (!bed) throw new Error('Leito não encontrado.');
    var Parser = getParser();
    var fields = Parser.VITAL_FIELDS;

    var map = Object.create(null);
    for (var i = 0; i < bed.readings.length; i++) {
      map[bed.readings[i].datetime] = bed.readings[i];
    }

    var added = 0, merged = 0, skipped = 0, invalid = 0;
    var incList = Array.isArray(incomingReadings) ? incomingReadings : [];
    for (var j = 0; j < incList.length; j++) {
      var inc = normalizeReading(incList[j]);
      if (!inc) { invalid++; continue; }
      var existing = map[inc.datetime];
      if (!existing) {
        bed.readings.push(inc);
        map[inc.datetime] = inc;
        added++;
      } else {
        var updatedAny = false;
        for (var f = 0; f < fields.length; f++) {
          var k = fields[f];
          if ((existing[k] === null || existing[k] === undefined) && inc[k] !== null && inc[k] !== undefined) {
            existing[k] = inc[k];
            updatedAny = true;
          }
        }
        if (updatedAny) merged++;
        else skipped++;
      }
    }

    sortReadings(bed.readings);
    saveState(state);
    return { added: added, merged: merged, skipped: skipped, invalid: invalid };
  }

  function updateSingleReading(state, bedId, originalDatetime, updatedReading) {
    var bed = getBedById(state, bedId);
    if (!bed) return { ok: false, error: 'Leito não encontrado.' };
    var idx = bed.readings.findIndex(function (r) { return r.datetime === originalDatetime; });
    if (idx === -1) return { ok: false, error: 'Registro não encontrado.' };
    var norm = normalizeReading(updatedReading);
    if (!norm) return { ok: false, error: 'Informe data/hora válida e ao menos um sinal vital.' };
    var clashIdx = bed.readings.findIndex(function (r, i) { return i !== idx && r.datetime === norm.datetime; });
    if (clashIdx !== -1) return { ok: false, error: 'Já existe um registro em ' + norm.datetime + '.' };
    bed.readings[idx] = norm;
    sortReadings(bed.readings);
    saveState(state);
    return { ok: true, reading: norm };
  }

  function deleteReading(state, bedId, datetime) {
    var bed = getBedById(state, bedId);
    if (!bed) return false;
    var idx = bed.readings.findIndex(function (r) { return r.datetime === datetime; });
    if (idx === -1) return false;
    bed.readings.splice(idx, 1);
    saveState(state);
    return true;
  }

  /* ---- Daily Controls (# CONTROLES) ---- */

  function previewDailyControlsMergeStatus(existingControls, incomingControls) {
    var map = Object.create(null);
    var ex = Array.isArray(existingControls) ? existingControls : [];
    for (var i = 0; i < ex.length; i++) {
      if (ex[i] && ex[i].date) map[ex[i].date] = cloneControl(ex[i]);
    }
    var statuses = [];
    var incList = Array.isArray(incomingControls) ? incomingControls : [];
    for (var j = 0; j < incList.length; j++) {
      var inc = normalizeDailyControl(incList[j]);
      if (!inc) { statuses.push('invalid'); continue; }
      var existing = map[inc.date];
      if (!existing) {
        statuses.push('new');
        map[inc.date] = cloneControl(inc);
        continue;
      }
      var fills = fillControlEmptyFields(existing, inc);
      statuses.push(fills ? 'merge' : 'duplicate');
    }
    return statuses;
  }

  function mergeDailyControls(state, bedId, incomingControls) {
    var bed = getBedById(state, bedId);
    if (!bed) throw new Error('Leito não encontrado.');
    if (!Array.isArray(bed.dailyControls)) bed.dailyControls = [];

    var map = Object.create(null);
    for (var i = 0; i < bed.dailyControls.length; i++) {
      map[bed.dailyControls[i].date] = bed.dailyControls[i];
    }

    var added = 0, merged = 0, skipped = 0, invalid = 0;
    var incList = Array.isArray(incomingControls) ? incomingControls : [];
    for (var j = 0; j < incList.length; j++) {
      var inc = normalizeDailyControl(incList[j]);
      if (!inc) { invalid++; continue; }
      var existing = map[inc.date];
      if (!existing) {
        bed.dailyControls.push(inc);
        map[inc.date] = inc;
        added++;
      } else if (fillControlEmptyFields(existing, inc)) {
        merged++;
      } else {
        skipped++;
      }
    }

    sortByDateTs(bed.dailyControls);
    saveState(state);
    return { added: added, merged: merged, skipped: skipped, invalid: invalid };
  }

  function updateDailyControl(state, bedId, originalDate, updatedControl) {
    var bed = getBedById(state, bedId);
    if (!bed) return { ok: false, error: 'Leito não encontrado.' };
    if (!Array.isArray(bed.dailyControls)) bed.dailyControls = [];
    var idx = bed.dailyControls.findIndex(function (c) { return c.date === originalDate; });
    if (idx === -1) return { ok: false, error: 'Controle diário não encontrado.' };
    var norm = normalizeDailyControl(updatedControl);
    if (!norm) return { ok: false, error: 'Informe data válida e ao menos um controle.' };
    var clash = bed.dailyControls.findIndex(function (c, i) { return i !== idx && c.date === norm.date; });
    if (clash !== -1) return { ok: false, error: 'Já existe controle em ' + norm.date + '.' };
    bed.dailyControls[idx] = norm;
    sortByDateTs(bed.dailyControls);
    saveState(state);
    return { ok: true, control: norm };
  }

  function deleteDailyControl(state, bedId, date) {
    var bed = getBedById(state, bedId);
    if (!bed || !Array.isArray(bed.dailyControls)) return false;
    var idx = bed.dailyControls.findIndex(function (c) { return c.date === date; });
    if (idx === -1) return false;
    bed.dailyControls.splice(idx, 1);
    saveState(state);
    return true;
  }

  /* ---- Lab Entries (#LAB) ---- */

  function previewLabsMergeStatus(existingLabs, incomingLabs) {
    var map = Object.create(null);
    var ex = Array.isArray(existingLabs) ? existingLabs : [];
    for (var i = 0; i < ex.length; i++) {
      if (ex[i] && ex[i].date) map[ex[i].date] = cloneLab(ex[i]);
    }
    var statuses = [];
    var incList = Array.isArray(incomingLabs) ? incomingLabs : [];
    for (var j = 0; j < incList.length; j++) {
      var inc = normalizeLabEntry(incList[j]);
      if (!inc) { statuses.push('invalid'); continue; }
      var existing = map[inc.date];
      if (!existing) {
        statuses.push('new');
        map[inc.date] = cloneLab(inc);
        continue;
      }
      var fills = fillLabEmptyFields(existing, inc);
      statuses.push(fills ? 'merge' : 'duplicate');
    }
    return statuses;
  }

  function mergeLabs(state, bedId, incomingLabs) {
    var bed = getBedById(state, bedId);
    if (!bed) throw new Error('Leito não encontrado.');
    if (!Array.isArray(bed.labs)) bed.labs = [];

    var map = Object.create(null);
    for (var i = 0; i < bed.labs.length; i++) {
      map[bed.labs[i].date] = bed.labs[i];
    }

    var added = 0, merged = 0, skipped = 0, invalid = 0;
    var incList = Array.isArray(incomingLabs) ? incomingLabs : [];
    for (var j = 0; j < incList.length; j++) {
      var inc = normalizeLabEntry(incList[j]);
      if (!inc) { invalid++; continue; }
      var existing = map[inc.date];
      if (!existing) {
        bed.labs.push(inc);
        map[inc.date] = inc;
        added++;
      } else if (fillLabEmptyFields(existing, inc)) {
        merged++;
      } else {
        skipped++;
      }
    }

    sortByDateTs(bed.labs);
    saveState(state);
    return { added: added, merged: merged, skipped: skipped, invalid: invalid };
  }

  function updateLabEntry(state, bedId, originalDate, updatedLab) {
    var bed = getBedById(state, bedId);
    if (!bed) return { ok: false, error: 'Leito não encontrado.' };
    if (!Array.isArray(bed.labs)) bed.labs = [];
    var idx = bed.labs.findIndex(function (l) { return l.date === originalDate; });
    if (idx === -1) return { ok: false, error: 'Registro de exames não encontrado.' };
    var norm = normalizeLabEntry(updatedLab);
    if (!norm) return { ok: false, error: 'Informe data válida e ao menos um exame.' };
    var clash = bed.labs.findIndex(function (l, i) { return i !== idx && l.date === norm.date; });
    if (clash !== -1) return { ok: false, error: 'Já existem exames em ' + norm.date + '.' };
    bed.labs[idx] = norm;
    sortByDateTs(bed.labs);
    saveState(state);
    return { ok: true, lab: norm };
  }

  function deleteLabEntry(state, bedId, date) {
    var bed = getBedById(state, bedId);
    if (!bed || !Array.isArray(bed.labs)) return false;
    var idx = bed.labs.findIndex(function (l) { return l.date === date; });
    if (idx === -1) return false;
    bed.labs.splice(idx, 1);
    saveState(state);
    return true;
  }

  /* ---- Backup & Restore ---- */

  function exportBackupJSON(state) {
    var payload = {
      app: 'sinais-vitais-enfermaria',
      version: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      activeBedId: state.activeBedId || null,
      beds: state.beds.map(function (b) {
        return {
          id: b.id,
          leito: sanitizeLeito(b.leito),
          tag: sanitizeTag(b.tag),
          archived: Boolean(b.archived),
          archivedAt: b.archivedAt || null,
          createdAt: b.createdAt || new Date().toISOString(),
          prefs: sanitizePrefs(b.prefs),
          readings: (b.readings || []).slice(),
          dailyControls: (b.dailyControls || []).slice(),
          labs: (b.labs || []).slice()
        };
      })
    };
    return JSON.stringify(payload, null, 2);
  }

  function validateBackupJSON(rawJson) {
    if (!rawJson || typeof rawJson !== 'string' || !rawJson.trim()) {
      return { ok: false, error: 'Cole o conteúdo JSON do backup.' };
    }
    var parsed;
    try {
      parsed = JSON.parse(rawJson);
    } catch (_) {
      return { ok: false, error: 'JSON inválido. Verifique se o texto foi copiado por completo.' };
    }
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.beds)) {
      return { ok: false, error: 'Formato de backup não reconhecido (lista de leitos ausente).' };
    }
    var beds = [];
    var totalReadings = 0;
    var totalControls = 0;
    var totalLabs = 0;
    for (var i = 0; i < parsed.beds.length; i++) {
      var b = sanitizeBed(parsed.beds[i]);
      if (b) {
        beds.push(b);
        totalReadings += b.readings.length;
        totalControls += b.dailyControls.length;
        totalLabs += b.labs.length;
      }
    }
    if (beds.length === 0) {
      return { ok: false, error: 'Nenhum leito válido encontrado neste backup.' };
    }
    return {
      ok: true,
      backup: {
        version: SCHEMA_VERSION,
        activeBedId: typeof parsed.activeBedId === 'string' ? parsed.activeBedId : null,
        exportedAt: parsed.exportedAt || null,
        beds: beds
      },
      summary: {
        bedsCount: beds.length,
        activeCount: beds.filter(function (b) { return !b.archived; }).length,
        archivedCount: beds.filter(function (b) { return b.archived; }).length,
        readingsCount: totalReadings,
        controlsCount: totalControls,
        labsCount: totalLabs
      }
    };
  }

  function restoreBackup(state, parsedBackup, mode) {
    if (!parsedBackup || !Array.isArray(parsedBackup.beds)) {
      throw new Error('Backup inválido.');
    }
    if (mode === 'replace') {
      state.version = SCHEMA_VERSION;
      state.beds = parsedBackup.beds.map(sanitizeBed).filter(Boolean);
      state.activeBedId = parsedBackup.activeBedId || null;
      ensureActiveBed(state);
      saveState(state);
      return {
        bedsAdded: state.beds.length,
        readingsAdded: state.beds.reduce(function (s, b) { return s + b.readings.length; }, 0),
        readingsMerged: 0,
        controlsAdded: state.beds.reduce(function (s, b) { return s + b.dailyControls.length; }, 0),
        labsAdded: state.beds.reduce(function (s, b) { return s + b.labs.length; }, 0)
      };
    }

    var bedsAdded = 0, readingsAdded = 0, readingsMerged = 0, controlsAdded = 0, labsAdded = 0;
    for (var i = 0; i < parsedBackup.beds.length; i++) {
      var incoming = sanitizeBed(parsedBackup.beds[i]);
      if (!incoming) continue;
      var target = state.beds.find(function (b) { return b.id === incoming.id; });
      if (!target) {
        target = state.beds.find(function (b) {
          return !b.archived && !incoming.archived &&
            b.leito.toLowerCase() === incoming.leito.toLowerCase() &&
            b.tag.toLowerCase() === incoming.tag.toLowerCase();
        });
      }
      if (!target) {
        state.beds.push(incoming);
        bedsAdded++;
        readingsAdded += incoming.readings.length;
        controlsAdded += incoming.dailyControls.length;
        labsAdded += incoming.labs.length;
      } else {
        var rr = mergeReadings(state, target.id, incoming.readings);
        var rc = mergeDailyControls(state, target.id, incoming.dailyControls);
        var rl = mergeLabs(state, target.id, incoming.labs);
        readingsAdded += rr.added;
        readingsMerged += rr.merged;
        controlsAdded += rc.added;
        labsAdded += rl.added;
      }
    }
    ensureActiveBed(state);
    saveState(state);
    return {
      bedsAdded: bedsAdded,
      readingsAdded: readingsAdded,
      readingsMerged: readingsMerged,
      controlsAdded: controlsAdded,
      labsAdded: labsAdded
    };
  }

  function getDemoReadings() {
    var raw = [
      { datetime: '20/12/2026 06:15', glicemia: 64, temp: 36.7, fc: 74, pas: 112, pad: 70, spo2: 96, fr: 16 },
      { datetime: '20/12/2026 12:30', glicemia: 148, temp: 38.2, fc: 98, pas: 132, pad: 84, spo2: 94, fr: 22 },
      { datetime: '20/12/2026 18:10', glicemia: 122, temp: 37.6, fc: 86, pas: 124, pad: 78, spo2: 97, fr: 19 },
      { datetime: '20/12/2026 23:00', glicemia: 108, temp: 37.1, fc: 72, pas: 116, pad: 72, spo2: 98, fr: 17 },
      { datetime: '21/12/2026 07:00', glicemia: 95, temp: 36.5, fc: 69, pas: 118, pad: 74, spo2: 97, fr: 16 },
      { datetime: '21/12/2026 14:20', glicemia: 140, temp: 36.9, fc: 81, pas: 126, pad: 80, spo2: 98, fr: 18 },
      { datetime: '21/12/2026 21:45', glicemia: 165, temp: 36.8, fc: 76, pas: 120, pad: 76, spo2: 97, fr: 16 },
      { datetime: '22/12/2026 08:30', glicemia: 102, temp: 36.6, fc: 75, pas: 110, pad: 70, spo2: 98, fr: null }
    ];
    return raw.map(normalizeReading).filter(Boolean);
  }

  function getDemoEvolutionText() {
    return [
      '# CONTROLES',
      '(18/12): AFEBRIL | FC 92-79 BPM | PAS 150-130 MMHG | PAD 90-74 MMHG | SPO2 99-97%',
      '(19/12): FEBRIL (pico 38,3 °C) | FC 114-86 BPM | PAS 146-126 MMHG | PAD 88-78 MMHG | SPO2 98-95%',
      '(20/12): AFEBRIL | FC 104-72 BPM | PAS 138-118 MMHG | PAD 84-70 MMHG | SPO2 98-96%',
      '(21/12): AFEBRIL | FC 96-80 BPM | PAS 132-116 MMHG | PAD 82-68 MMHG | SPO2 99-96%',
      '(22/12): AFEBRIL | FC 88-74 BPM | PAS 128-112 MMHG | PAD 80-68 MMHG | SPO2 99-97%',
      '',
      '#LAB',
      '(18/12/2026): HB 12,80 HT 38,10 RDW 12,10 | LEUCO 15400 | PLAQ 210.000 | PCR 24,5 | CR 1,10 UREIA 52 | NA 134 K 3,9 CL 99 MG 2,0',
      '(20/12/2026): HB 12,20 HT 36,40 RDW 12,20 | LEUCO 11800 | PLAQ 298.000 | PCR 12,3 | BT 0,34 BD 0,14 BI 0,20 TGO 32 TGP 28 LDH 248 | CR 0,80 UREIA 34',
      '(22/12/2026): HB 12,45 HT 37,20 RDW 12,05 | LEUCO 8450 | PLAQ 356.000 | PCR 3,8 | BT 0,22 BD 0,0 BI 0,22 TGO 24 TGP 21 LDH 215 | CR 0,70 UREIA 22 | HEMOCULTURA Não houve crescimento'
    ].join('\n');
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY,
    MAX_LEITO_LEN: MAX_LEITO_LEN,
    MAX_TAG_LEN: MAX_TAG_LEN,
    CONTROL_SCALAR_KEYS: CONTROL_SCALAR_KEYS,
    defaultPrefs: defaultPrefs,
    normalizeReading: normalizeReading,
    normalizeDailyControl: normalizeDailyControl,
    normalizeLabEntry: normalizeLabEntry,
    loadState: loadState,
    saveState: saveState,
    getBedById: getBedById,
    getActiveBed: getActiveBed,
    createBed: createBed,
    updateBed: updateBed,
    updateBedPrefs: updateBedPrefs,
    archiveBed: archiveBed,
    unarchiveBed: unarchiveBed,
    clearBedReadings: clearBedReadings,
    deleteBed: deleteBed,
    previewMergeStatus: previewMergeStatus,
    mergeReadings: mergeReadings,
    updateSingleReading: updateSingleReading,
    deleteReading: deleteReading,
    previewDailyControlsMergeStatus: previewDailyControlsMergeStatus,
    mergeDailyControls: mergeDailyControls,
    updateDailyControl: updateDailyControl,
    deleteDailyControl: deleteDailyControl,
    previewLabsMergeStatus: previewLabsMergeStatus,
    mergeLabs: mergeLabs,
    updateLabEntry: updateLabEntry,
    deleteLabEntry: deleteLabEntry,
    exportBackupJSON: exportBackupJSON,
    validateBackupJSON: validateBackupJSON,
    restoreBackup: restoreBackup,
    getDemoReadings: getDemoReadings,
    getDemoEvolutionText: getDemoEvolutionText
  };

  root.SinaisVitais = root.SinaisVitais || {};
  root.SinaisVitais.Storage = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
