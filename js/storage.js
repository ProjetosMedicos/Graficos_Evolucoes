(function (root) {
  'use strict';

  var STORAGE_KEY = 'sinais_vitais_enfermaria_v1';
  var SCHEMA_VERSION = 1;
  var MAX_LEITO_LEN = 24;
  var MAX_TAG_LEN = 16;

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
      periodoGrafico: 'all'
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
      periodoGrafico: (p.periodoGrafico === '3d' || p.periodoGrafico === '7d' || p.periodoGrafico === 'all')
        ? p.periodoGrafico
        : d.periodoGrafico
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

  function sortReadings(readings) {
    readings.sort(function (a, b) {
      if (a.ts !== b.ts) return a.ts - b.ts;
      return a.datetime.localeCompare(b.datetime);
    });
    return readings;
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
            if (ex[k] === null && r[k] !== null) {
              ex[k] = r[k];
            }
          }
        }
      }
    }
    sortReadings(readings);
    return {
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : makeId(),
      leito: leito,
      tag: sanitizeTag(raw.tag),
      archived: Boolean(raw.archived),
      archivedAt: raw.archivedAt || null,
      createdAt: raw.createdAt || new Date().toISOString(),
      prefs: sanitizePrefs(raw.prefs),
      readings: readings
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
      readings: []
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
    if (firstActive) {
      state.activeBedId = firstActive.id;
    } else {
      state.activeBedId = null;
    }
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
      if (beds.length === 0) {
        return createInitialState();
      }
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
    if (!leito) {
      throw new Error('Informe a identificação do leito.');
    }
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
      readings: []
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
    if (o.tag !== undefined) {
      bed.tag = sanitizeTag(o.tag);
    }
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

  function previewMergeStatus(existingReadings, incomingReadings) {
    var Parser = getParser();
    var map = Object.create(null);
    var exList = Array.isArray(existingReadings) ? existingReadings : [];
    for (var i = 0; i < exList.length; i++) {
      if (exList[i] && exList[i].datetime) {
        map[exList[i].datetime] = Object.assign({}, exList[i]);
      }
    }
    var fields = Parser.VITAL_FIELDS;
    var statuses = [];
    var incList = Array.isArray(incomingReadings) ? incomingReadings : [];
    for (var j = 0; j < incList.length; j++) {
      var inc = normalizeReading(incList[j]);
      if (!inc) {
        statuses.push('invalid');
        continue;
      }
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

    var added = 0;
    var merged = 0;
    var skipped = 0;
    var invalid = 0;

    var incList = Array.isArray(incomingReadings) ? incomingReadings : [];
    for (var j = 0; j < incList.length; j++) {
      var inc = normalizeReading(incList[j]);
      if (!inc) {
        invalid++;
        continue;
      }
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
        if (updatedAny) {
          merged++;
        } else {
          skipped++;
        }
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

    var clashIdx = bed.readings.findIndex(function (r, i) {
      return i !== idx && r.datetime === norm.datetime;
    });
    if (clashIdx !== -1) {
      return { ok: false, error: 'Já existe um registro em ' + norm.datetime + '.' };
    }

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
          readings: b.readings.slice()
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
    for (var i = 0; i < parsed.beds.length; i++) {
      var b = sanitizeBed(parsed.beds[i]);
      if (b) {
        beds.push(b);
        totalReadings += b.readings.length;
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
        readingsCount: totalReadings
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
      return { bedsAdded: state.beds.length, readingsAdded: state.beds.reduce(function (s, b) { return s + b.readings.length; }, 0), readingsMerged: 0 };
    }

    // Merge mode: match existing beds by id OR (leito + tag + archived)
    var bedsAdded = 0;
    var readingsAdded = 0;
    var readingsMerged = 0;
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
      } else {
        var res = mergeReadings(state, target.id, incoming.readings);
        readingsAdded += res.added;
        readingsMerged += res.merged;
      }
    }
    ensureActiveBed(state);
    saveState(state);
    return { bedsAdded: bedsAdded, readingsAdded: readingsAdded, readingsMerged: readingsMerged };
  }

  function getDemoReadings() {
    var raw = [
      // Day 1: 4 readings including hypoglycemia (<70), fever spike (38.2), tachypnea (22)
      { datetime: '20/12/2026 06:15', glicemia: 64, temp: 36.7, fc: 74, pas: 112, pad: 70, spo2: 96, fr: 16 },
      { datetime: '20/12/2026 12:30', glicemia: 148, temp: 38.2, fc: 98, pas: 132, pad: 84, spo2: 94, fr: 22 },
      { datetime: '20/12/2026 18:10', glicemia: 122, temp: 37.6, fc: 86, pas: 124, pad: 78, spo2: 97, fr: 19 },
      { datetime: '20/12/2026 23:00', glicemia: 108, temp: 37.1, fc: 72, pas: 116, pad: 72, spo2: 98, fr: 17 },
      // Day 2: 3 readings, afebrile, eupneic, one borderline HGT (140)
      { datetime: '21/12/2026 07:00', glicemia: 95, temp: 36.5, fc: 69, pas: 118, pad: 74, spo2: 97, fr: 16 },
      { datetime: '21/12/2026 14:20', glicemia: 140, temp: 36.9, fc: 81, pas: 126, pad: 80, spo2: 98, fr: 18 },
      { datetime: '21/12/2026 21:45', glicemia: 165, temp: 36.8, fc: 76, pas: 120, pad: 76, spo2: 97, fr: 16 },
      // Day 3: single reading day (no FR to demonstrate single values + absent FR)
      { datetime: '22/12/2026 08:30', glicemia: 102, temp: 36.6, fc: 75, pas: 110, pad: 70, spo2: 98, fr: null }
    ];
    return raw.map(normalizeReading).filter(Boolean);
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY,
    MAX_LEITO_LEN: MAX_LEITO_LEN,
    MAX_TAG_LEN: MAX_TAG_LEN,
    defaultPrefs: defaultPrefs,
    normalizeReading: normalizeReading,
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
    exportBackupJSON: exportBackupJSON,
    validateBackupJSON: validateBackupJSON,
    restoreBackup: restoreBackup,
    getDemoReadings: getDemoReadings
  };

  root.SinaisVitais = root.SinaisVitais || {};
  root.SinaisVitais.Storage = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
