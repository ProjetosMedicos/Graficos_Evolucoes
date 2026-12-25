(function (root) {
  'use strict';

  var LAB_CATALOG = {
    // Hemo / Inflamação
    HB: { code: 'HB', label: 'Hemoglobina', short: 'Hb', unit: 'g/dL', decimals: 2, thousands: false, refMin: 12, refMax: 16, category: 'hemo', color: '#E53935' },
    HT: { code: 'HT', label: 'Hematócrito', short: 'Ht', unit: '%', decimals: 2, thousands: false, refMin: 36, refMax: 48, category: 'hemo', color: '#D81B60' },
    RDW: { code: 'RDW', label: 'RDW', short: 'RDW', unit: '%', decimals: 2, thousands: false, refMin: 11.5, refMax: 14.5, category: 'hemo', color: '#8E24AA' },
    LEUCO: { code: 'LEUCO', label: 'Leucócitos', short: 'Leuco', unit: '/mm³', decimals: 0, thousands: true, refMin: 4000, refMax: 11000, category: 'hemo', color: '#007AFF' },
    PLAQ: { code: 'PLAQ', label: 'Plaquetas', short: 'Plaq', unit: '/mm³', decimals: 0, thousands: true, refMin: 150000, refMax: 450000, category: 'hemo', color: '#5856D6' },
    PCR: { code: 'PCR', label: 'PCR', short: 'PCR', unit: 'mg/dL', decimals: 1, thousands: false, refMin: 0, refMax: 5, category: 'hemo', color: '#FF9500' },
    VHS: { code: 'VHS', label: 'VHS', short: 'VHS', unit: 'mm/h', decimals: 0, thousands: false, refMin: 0, refMax: 20, category: 'hemo', color: '#FB8C00' },
    PCT: { code: 'PCT', label: 'Procalcitonina', short: 'PCT', unit: 'ng/mL', decimals: 2, thousands: false, refMin: 0, refMax: 0.5, category: 'hemo', color: '#F4511E' },

    // Renal / Eletrólitos
    CR: { code: 'CR', label: 'Creatinina', short: 'Cr', unit: 'mg/dL', decimals: 2, thousands: false, refMin: 0.6, refMax: 1.2, category: 'renal', color: '#007AFF' },
    UREIA: { code: 'UREIA', label: 'Ureia', short: 'Ureia', unit: 'mg/dL', decimals: 0, thousands: false, refMin: 15, refMax: 45, category: 'renal', color: '#3949AB' },
    NA: { code: 'NA', label: 'Sódio', short: 'Na', unit: 'mEq/L', decimals: 0, thousands: false, refMin: 135, refMax: 145, category: 'renal', color: '#00897B' },
    CL: { code: 'CL', label: 'Cloro', short: 'Cl', unit: 'mEq/L', decimals: 0, thousands: false, refMin: 98, refMax: 107, category: 'renal', color: '#26A69A' },
    K: { code: 'K', label: 'Potássio', short: 'K', unit: 'mEq/L', decimals: 1, thousands: false, refMin: 3.5, refMax: 5.1, category: 'renal', color: '#FF3B30' },
    MG: { code: 'MG', label: 'Magnésio', short: 'Mg', unit: 'mg/dL', decimals: 1, thousands: false, refMin: 1.7, refMax: 2.5, category: 'renal', color: '#5856D6' },
    CA: { code: 'CA', label: 'Cálcio Total', short: 'Ca', unit: 'mg/dL', decimals: 1, thousands: false, refMin: 8.5, refMax: 10.5, category: 'renal', color: '#039BE5' },
    CAI: { code: 'CAI', label: 'Cálcio Iônico', short: 'Cai', unit: 'mmol/L', decimals: 2, thousands: false, refMin: 1.1, refMax: 1.35, category: 'renal', color: '#0288D1' },
    P: { code: 'P', label: 'Fósforo', short: 'P', unit: 'mg/dL', decimals: 1, thousands: false, refMin: 2.5, refMax: 4.5, category: 'renal', color: '#7CB342' },
    LACTATO: { code: 'LACTATO', label: 'Lactato', short: 'Lac', unit: 'mmol/L', decimals: 1, thousands: false, refMin: 0.5, refMax: 2.0, category: 'renal', color: '#E53935' },
    BIC: { code: 'BIC', label: 'Bicarbonato', short: 'Bic', unit: 'mEq/L', decimals: 1, thousands: false, refMin: 22, refMax: 26, category: 'renal', color: '#43A047' },

    // Hepático / Pancreático / Outros
    BT: { code: 'BT', label: 'Bilirrubina Total', short: 'BT', unit: 'mg/dL', decimals: 2, thousands: false, refMin: 0, refMax: 1.2, category: 'hepato', color: '#F57C00' },
    BD: { code: 'BD', label: 'Bilirrubina Direta', short: 'BD', unit: 'mg/dL', decimals: 2, thousands: false, refMin: 0, refMax: 0.4, category: 'hepato', color: '#E64A19' },
    BI: { code: 'BI', label: 'Bilirrubina Indireta', short: 'BI', unit: 'mg/dL', decimals: 2, thousands: false, refMin: 0, refMax: 0.8, category: 'hepato', color: '#FBC02D' },
    TGO: { code: 'TGO', label: 'TGO (AST)', short: 'TGO', unit: 'U/L', decimals: 0, thousands: true, refMin: 0, refMax: 40, category: 'hepato', color: '#007AFF' },
    TGP: { code: 'TGP', label: 'TGP (ALT)', short: 'TGP', unit: 'U/L', decimals: 0, thousands: true, refMin: 0, refMax: 41, category: 'hepato', color: '#34C759' },
    LDH: { code: 'LDH', label: 'LDH', short: 'LDH', unit: 'U/L', decimals: 0, thousands: true, refMin: 120, refMax: 246, category: 'hepato', color: '#5856D6' },
    FA: { code: 'FA', label: 'Fosfatase Alcalina', short: 'FA', unit: 'U/L', decimals: 0, thousands: true, refMin: 40, refMax: 130, category: 'hepato', color: '#00897B' },
    GGT: { code: 'GGT', label: 'GGT', short: 'GGT', unit: 'U/L', decimals: 0, thousands: true, refMin: 0, refMax: 60, category: 'hepato', color: '#8E24AA' },
    AMILASE: { code: 'AMILASE', label: 'Amilase', short: 'Amil', unit: 'U/L', decimals: 0, thousands: true, refMin: 28, refMax: 100, category: 'hepato', color: '#FF9500' },
    LIPASE: { code: 'LIPASE', label: 'Lipase', short: 'Lip', unit: 'U/L', decimals: 0, thousands: true, refMin: 13, refMax: 60, category: 'hepato', color: '#FF2D55' },
    ALB: { code: 'ALB', label: 'Albumina', short: 'Alb', unit: 'g/dL', decimals: 1, thousands: false, refMin: 3.5, refMax: 5.0, category: 'hepato', color: '#039BE5' },
    RNI: { code: 'RNI', label: 'RNI (INR)', short: 'RNI', unit: '', decimals: 2, thousands: false, refMin: 0.8, refMax: 1.2, category: 'hepato', color: '#D81B60' },
    TTPA: { code: 'TTPA', label: 'TTPA', short: 'TTPA', unit: 's', decimals: 1, thousands: false, refMin: 25, refMax: 35, category: 'hepato', color: '#6D4C41' },
    CPK: { code: 'CPK', label: 'CPK', short: 'CPK', unit: 'U/L', decimals: 0, thousands: true, refMin: 30, refMax: 200, category: 'hemo', color: '#546E7A' },
    TROP: { code: 'TROP', label: 'Troponina', short: 'Trop', unit: 'ng/L', decimals: 1, thousands: false, refMin: 0, refMax: 14, category: 'hemo', color: '#C62828' },
    BNP: { code: 'BNP', label: 'BNP', short: 'BNP', unit: 'pg/mL', decimals: 0, thousands: true, refMin: 0, refMax: 100, category: 'hemo', color: '#AD1457' },
    GLIC: { code: 'GLIC', label: 'Glicemia', short: 'Glic', unit: 'mg/dL', decimals: 0, thousands: false, refMin: 70, refMax: 140, category: 'renal', color: '#636366' }
  };

  var LAB_ALIASES = {
    HB: 'HB', HGB: 'HB', HEMOGLOBINA: 'HB',
    HT: 'HT', HTC: 'HT', HCT: 'HT', HEMATOCRITO: 'HT',
    RDW: 'RDW',
    LEUCO: 'LEUCO', LEUC: 'LEUCO', LEUCOCITO: 'LEUCO', LEUCOCITOS: 'LEUCO', GB: 'LEUCO', WBC: 'LEUCO',
    PLAQ: 'PLAQ', PLQ: 'PLAQ', PLAQUETA: 'PLAQ', PLAQUETAS: 'PLAQ', PLT: 'PLAQ',
    PCR: 'PCR', CRP: 'PCR',
    VHS: 'VHS',
    PCT: 'PCT', PROCALCITONINA: 'PCT',
    CR: 'CR', CREAT: 'CR', CREATININA: 'CR',
    UR: 'UREIA', UREIA: 'UREIA',
    NA: 'NA', 'NA+': 'NA', SODIO: 'NA',
    CL: 'CL', 'CL-': 'CL', CLORO: 'CL', CLORETO: 'CL',
    K: 'K', 'K+': 'K', POTASSIO: 'K',
    MG: 'MG', 'MG2+': 'MG', MAGNESIO: 'MG',
    CA: 'CA', CALCIO: 'CA',
    CAI: 'CAI', CAION: 'CAI', CAIONICO: 'CAI',
    P: 'P', FOSFORO: 'P',
    LAC: 'LACTATO', LACT: 'LACTATO', LACTATO: 'LACTATO',
    BIC: 'BIC', HCO3: 'BIC', BICARBONATO: 'BIC',
    BT: 'BT', BILT: 'BT', BILIRRUBINATOTAL: 'BT',
    BD: 'BD', BILD: 'BD', BILIRRUBINADIRETA: 'BD',
    BI: 'BI', BILI: 'BI', BILIRRUBINAINDIRETA: 'BI',
    TGO: 'TGO', AST: 'TGO',
    TGP: 'TGP', ALT: 'TGP',
    LDH: 'LDH', DHL: 'LDH',
    FA: 'FA', FAL: 'FA', FOSF: 'FA', FOSFATASEALCALINA: 'FA',
    GGT: 'GGT', GAMAGT: 'GGT',
    AMIL: 'AMILASE', AMILASE: 'AMILASE',
    LIP: 'LIPASE', LIPASE: 'LIPASE',
    ALB: 'ALB', ALBUMINA: 'ALB',
    RNI: 'RNI', INR: 'RNI',
    TTPA: 'TTPA',
    CPK: 'CPK', CK: 'CPK',
    TROP: 'TROP', TROPONINA: 'TROP',
    BNP: 'BNP', NTPROBNP: 'BNP',
    GLIC: 'GLIC', GLICOSE: 'GLIC', GLICEMIA: 'GLIC'
  };

  var QUALITATIVE_LAB_KEYS = [
    'HEMOCULTURA', 'HMC', 'UROCULTURA', 'URC', 'CULTURA',
    'SWAB', 'ANTIBIOGRAMA', 'EAS', 'URINA', 'BACILOSCOPIA',
    'SOROLOGIA', 'COVID', 'PCR COVID'
  ];

  var LAB_CODE_ORDER = [
    'HB', 'HT', 'RDW', 'LEUCO', 'PLAQ', 'PCR', 'VHS', 'PCT',
    'CR', 'UREIA', 'NA', 'K', 'CL', 'MG', 'CA', 'CAI', 'P', 'BIC', 'LACTATO',
    'BT', 'BD', 'BI', 'TGO', 'TGP', 'LDH', 'FA', 'GGT', 'AMILASE', 'LIPASE',
    'ALB', 'RNI', 'TTPA', 'CPK', 'TROP', 'BNP', 'GLIC'
  ];

  var LAB_CHART_PANELS = [
    { key: 'hb', title: 'Hemoglobina (g/dL)', category: 'hemo', codes: ['HB'], unit: 'g/dL', refMin: 12, refMax: 16, refLabel: 'Ref.: 12–16 g/dL' },
    { key: 'ht', title: 'Hematócrito (%)', category: 'hemo', codes: ['HT'], unit: '%', refMin: 36, refMax: 48, refLabel: 'Ref.: 36–48%' },
    { key: 'rdw', title: 'RDW (%)', category: 'hemo', codes: ['RDW'], unit: '%', refMin: 11.5, refMax: 14.5, refLabel: 'Ref.: 11,5–14,5%' },
    { key: 'leuco', title: 'Leucócitos (/mm³)', category: 'hemo', codes: ['LEUCO'], unit: '/mm³', refMin: 4000, refMax: 11000, refLabel: 'Ref.: 4.000–11.000 /mm³' },
    { key: 'plaq', title: 'Plaquetas (/mm³)', category: 'hemo', codes: ['PLAQ'], unit: '/mm³', refMin: 150000, refMax: 450000, refLabel: 'Ref.: 150.000–450.000 /mm³' },
    { key: 'pcr', title: 'PCR (mg/dL)', category: 'hemo', codes: ['PCR'], unit: 'mg/dL', refMin: 0, refMax: 5, refLabel: 'Ref.: até 5 mg/dL' },
    { key: 'cr', title: 'Creatinina (mg/dL)', category: 'renal', codes: ['CR'], unit: 'mg/dL', refMin: 0.6, refMax: 1.2, refLabel: 'Ref.: 0,6–1,2 mg/dL' },
    { key: 'ureia', title: 'Ureia (mg/dL)', category: 'renal', codes: ['UREIA'], unit: 'mg/dL', refMin: 15, refMax: 45, refLabel: 'Ref.: 15–45 mg/dL' },
    { key: 'na_cl', title: 'Sódio & Cloro (mEq/L)', category: 'renal', codes: ['NA', 'CL'], unit: 'mEq/L', refMin: null, refMax: null, refLabel: 'Ref.: Na 135–145 · Cl 98–107' },
    { key: 'k_mg', title: 'Potássio & Magnésio', category: 'renal', codes: ['K', 'MG'], unit: '', refMin: null, refMax: null, refLabel: 'Ref.: K 3,5–5,1 mEq/L · Mg 1,7–2,5 mg/dL' },
    { key: 'bili', title: 'Bilirrubinas (mg/dL)', category: 'hepato', codes: ['BT', 'BD', 'BI'], unit: 'mg/dL', refMin: null, refMax: null, refLabel: 'Ref.: BT ≤1,2 · BD ≤0,4 · BI ≤0,8' },
    { key: 'transam', title: 'TGO & TGP (U/L)', category: 'hepato', codes: ['TGO', 'TGP'], unit: 'U/L', refMin: 0, refMax: 40, refLabel: 'Ref.: TGO ≤40 · TGP ≤41 U/L' },
    { key: 'ldh_fa', title: 'LDH, FA & GGT (U/L)', category: 'hepato', codes: ['LDH', 'FA', 'GGT'], unit: 'U/L', refMin: null, refMax: null, refLabel: 'Ref.: LDH 120–246 · FA 40–130' },
    { key: 'panc', title: 'Amilase & Lipase (U/L)', category: 'hepato', codes: ['AMILASE', 'LIPASE'], unit: 'U/L', refMin: null, refMax: null, refLabel: 'Ref.: Amil 28–100 · Lip 13–60' }
  ];

  function foldToken(token) {
    return String(token || '')
      .toUpperCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[.:]+$/g, '')
      .replace(/\s+/g, '')
      .replace(/\./g, '')
      .trim();
  }

  function resolveLabCode(token) {
    if (!token) return null;
    var key = foldToken(token);
    if (!key) return null;
    if (LAB_ALIASES[key]) return LAB_ALIASES[key];
    return null;
  }

  function isKnownLabCode(code) {
    return Boolean(code && LAB_CATALOG[code]);
  }

  function getLabDef(code) {
    if (code && LAB_CATALOG[code]) return LAB_CATALOG[code];
    return {
      code: String(code || '').toUpperCase(),
      label: String(code || '').toUpperCase(),
      short: String(code || '').toUpperCase(),
      unit: '',
      decimals: 2,
      thousands: false,
      refMin: null,
      refMax: null,
      category: 'hemo',
      color: '#636366'
    };
  }

  function matchQualitativeLabel(segment) {
    var s = String(segment || '').trim();
    if (!s) return null;
    var folded = s.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    for (var i = 0; i < QUALITATIVE_LAB_KEYS.length; i++) {
      var kw = QUALITATIVE_LAB_KEYS[i];
      var re = new RegExp('^(' + kw.replace(/\s+/g, '\\s+') + ')\\b\\s*[:=\\-]?\\s*(.+)$', 'i');
      var m = s.match(re);
      if (m && m[2] && m[2].trim()) {
        // Ensure it wasn't just a short numeric lab like "PCR 9,0"
        if (kw === 'PCR' && /^\d+(?:[.,]\d+)?$/.test(m[2].trim())) continue;
        return { label: kw, text: m[2].trim() };
      }
      if (folded.indexOf(kw + ' ') === 0 && kw !== 'PCR') {
        var rest = s.slice(kw.length).replace(/^[\s:=\-]+/, '').trim();
        if (rest) return { label: kw, text: rest };
      }
    }
    return null;
  }

  function parseLabNumeric(rawStr, code) {
    if (rawStr === null || rawStr === undefined || rawStr === '') return null;
    var s = String(rawStr).trim();
    if (!s || s === '-') return null;
    var def = getLabDef(code);

    // Brazilian thousands dot: "205.000", "11.470", "1.250.000"
    if (def.thousands && /^\d{1,3}(?:\.\d{3})+$/.test(s)) {
      var intN = Number(s.replace(/\./g, ''));
      return Number.isFinite(intN) ? intN : null;
    }

    var normalized = s.replace(/,/g, '.').replace(/\s+/g, '');
    var n = Number(normalized);
    if (!Number.isFinite(n)) return null;
    if (def.decimals === 0 && Math.abs(n - Math.round(n)) < 1e-9) {
      return Math.round(n);
    }
    return Number(n.toFixed(Math.max(2, def.decimals || 2)));
  }

  function formatNumberThousandsPt(intVal) {
    var sign = intVal < 0 ? '-' : '';
    var absStr = String(Math.round(Math.abs(intVal)));
    return sign + absStr.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  function formatLabValue(code, val) {
    if (val === null || val === undefined || !Number.isFinite(Number(val))) return '-';
    var n = Number(val);
    var def = getLabDef(code);
    if (def.thousands && Math.abs(n - Math.round(n)) < 1e-9) {
      return formatNumberThousandsPt(n);
    }
    if (def.decimals === 0 && Math.abs(n - Math.round(n)) < 1e-9) {
      return String(Math.round(n));
    }
    // Format with up to catalog decimals without dropping meaningful digits (keep 0,0 for zero on decimal labs)
    if (n === 0 && def.decimals > 0) {
      return '0,0';
    }
    var fixed = n.toFixed(def.decimals > 0 ? def.decimals : 1);
    // Preserve clean format like 0,1 instead of 0,10 if trailing zero after >=1 decimal, except HB/HT/CR/BT/BI/RDW keep 2 if non-integer
    return fixed.replace('.', ',');
  }

  function isLabOutOfRef(code, val) {
    if (val === null || val === undefined || !Number.isFinite(Number(val))) return false;
    var def = LAB_CATALOG[code];
    if (!def) return false;
    var n = Number(val);
    if (def.refMin !== null && n < def.refMin) return 'low';
    if (def.refMax !== null && n > def.refMax) return 'high';
    return false;
  }

  function sortLabCodes(codes) {
    return codes.slice().sort(function (a, b) {
      var ia = LAB_CODE_ORDER.indexOf(a);
      var ib = LAB_CODE_ORDER.indexOf(b);
      if (ia === -1 && ib === -1) return a.localeCompare(b);
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });
  }

  function buildChartPanelsForLabs(labs, category) {
    var cat = category || 'all';
    var presentCodes = Object.create(null);
    for (var i = 0; i < (labs || []).length; i++) {
      var vals = labs[i] && labs[i].values;
      if (!vals) continue;
      Object.keys(vals).forEach(function (c) {
        if (vals[c] !== null && vals[c] !== undefined && Number.isFinite(Number(vals[c]))) {
          presentCodes[c] = true;
        }
      });
    }

    var covered = Object.create(null);
    var panels = [];

    for (var p = 0; p < LAB_CHART_PANELS.length; p++) {
      var panel = LAB_CHART_PANELS[p];
      if (cat !== 'all' && panel.category !== cat) continue;
      var activeCodes = panel.codes.filter(function (c) { return presentCodes[c]; });
      if (activeCodes.length > 0) {
        activeCodes.forEach(function (c) { covered[c] = true; });
        panels.push(Object.assign({}, panel, { activeCodes: activeCodes }));
      }
    }

    // Fallback panels for any additional numeric lab codes not explicitly listed in LAB_CHART_PANELS
    var extraCodes = Object.keys(presentCodes).filter(function (c) {
      if (covered[c]) return false;
      var def = getLabDef(c);
      return cat === 'all' || def.category === cat;
    });
    extraCodes = sortLabCodes(extraCodes);

    for (var e = 0; e < extraCodes.length; e++) {
      var code = extraCodes[e];
      var def = getLabDef(code);
      var refLabel = '';
      if (def.refMin !== null && def.refMax !== null) {
        refLabel = 'Ref.: ' + formatLabValue(code, def.refMin) + '–' + formatLabValue(code, def.refMax) + (def.unit ? ' ' + def.unit : '');
      }
      panels.push({
        key: 'extra_' + code.toLowerCase(),
        title: def.label + (def.unit ? ' (' + def.unit + ')' : ''),
        category: def.category,
        codes: [code],
        activeCodes: [code],
        unit: def.unit,
        refMin: def.refMin,
        refMax: def.refMax,
        refLabel: refLabel
      });
    }

    return panels;
  }

  var api = {
    LAB_CATALOG: LAB_CATALOG,
    LAB_CHART_PANELS: LAB_CHART_PANELS,
    LAB_CODE_ORDER: LAB_CODE_ORDER,
    QUALITATIVE_LAB_KEYS: QUALITATIVE_LAB_KEYS,
    resolveLabCode: resolveLabCode,
    isKnownLabCode: isKnownLabCode,
    getLabDef: getLabDef,
    matchQualitativeLabel: matchQualitativeLabel,
    parseLabNumeric: parseLabNumeric,
    formatLabValue: formatLabValue,
    isLabOutOfRef: isLabOutOfRef,
    sortLabCodes: sortLabCodes,
    buildChartPanelsForLabs: buildChartPanelsForLabs
  };

  root.SinaisVitais = root.SinaisVitais || {};
  root.SinaisVitais.Labs = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
