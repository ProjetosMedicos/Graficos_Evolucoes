(function (root) {
  'use strict';

  var VITAL_FIELDS = ['glicemia', 'temp', 'fc', 'pas', 'pad', 'spo2', 'fr'];
  var INT_FIELDS = ['glicemia', 'fc', 'pas', 'pad', 'spo2', 'fr'];

  var BR_DATE_SRC = '(?:\\d{1,2}\\s*[\\/\\\\|.\\-]\\s*\\d{1,2}\\s*[\\/\\\\|.\\-]\\s*\\d{2,4})';
  var ISO_DATE_SRC = '(?:20\\d{2}-(?:0?[1-9]|1[0-2])-(?:0?[1-9]|[12]\\d|3[01]))';
  var ANY_DATE_SRC = '(?:' + ISO_DATE_SRC + '|' + BR_DATE_SRC + ')';

  var DATE_TOKEN_RE = new RegExp('\\b' + ANY_DATE_SRC + '\\b');
  var BR_DATE_ONLY_RE = new RegExp('^' + BR_DATE_SRC + '$');
  var ISO_DATE_ONLY_RE = new RegExp('^' + ISO_DATE_SRC + '$');
  var GLUED_DATE_RE = /\b([0-3O]\d)\s*[\/\\|]\s*([01O]\d)[1Il|](\d{4})\b/;
  var TIME_TOKEN_RE = /\b([0-2O]?\d)\s*(?:[:;.,]|H)\s*([0-5O]\d)(?:\s*[:;.,]\s*\d{2})?(?:\s*MIN)?\b/i;
  var TIME_ONLY_RE = /^([0-2O]?\d)\s*(?:[:;.,]|H)\s*([0-5O]\d)(?:\s*[:;.,]\s*\d{2})?$/i;
  var UNIT_HINT_RE = /\(?\s*(?:M[G6Q]\s*[\/\\|I1l.,]?\s*[D0O][L1I]|GRAUS?\s*C[E3]L[S5$][I1L!|N]*U?[S5$]?|C[E3]L[S5$][I1L!|N]*U?[S5$]?|°\s*C|º\s*C|[B83]P[MN]|[MN]{1,2}\s*[HN][G6089QO]|P[E3O]RC[E3]NT[A4]?[G6C]?[E3B]?[MNW]?|PORCENTAGEM|I?M?R[PF][MN]|%)\s*\)?/i;
  var LABELED_KV_GUARD_RE = /\b(?:glic(?:emia|e)?|hgt|dextro|temp(?:eratura)?|tax|f\.?\s*c\.?|freq(?:u[eê]ncia)?\s*card[ií]aca|p\.?\s*a\.?\s*[sdm]?|press[ãa]o|spo2|sat(?:o2|ura[çc][ãa]o)?|f\.?\s*r\.?|freq(?:u[eê]ncia)?\s*resp(?:irat[óo]ria)?)\s*[:=]/i;

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function normalizeNumberString(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .trim()
      .replace(/,/g, '.')
      .replace(/\s+/g, '');
  }

  function parseNumeric(val, isTemp) {
    if (val === null || val === undefined || val === '') return null;
    var cleaned = normalizeNumberString(val);
    if (!cleaned || cleaned === '-') return null;
    var num = Number(cleaned);
    if (!Number.isFinite(num)) return null;
    if (isTemp) {
      return Number(num.toFixed(1));
    }
    var rounded = Math.round(num);
    if (Math.abs(num - rounded) < 1e-9) {
      return rounded;
    }
    return Number(num.toFixed(1));
  }

  function recoverDroppedDecimal(rawStr, field) {
    if (rawStr === null || rawStr === undefined || rawStr === '') return null;
    var cleaned = normalizeNumberString(rawStr);
    if (!cleaned || cleaned === '-') return null;
    var hasDot = cleaned.indexOf('.') !== -1;
    var n = Number(cleaned);
    if (!Number.isFinite(n)) return null;

    var isTemp = field === 'temp';
    if (!hasDot && Math.abs(n - Math.round(n)) < 1e-9) {
      var intVal = Math.round(n);
      if (field === 'temp' && intVal >= 340 && intVal <= 429) {
        return Number((intVal / 10).toFixed(1));
      }
      if (field === 'spo2' && intVal >= 500 && intVal <= 1000) {
        return Math.round(intVal / 10);
      }
      if (field === 'pas' && intVal >= 500 && intVal <= 2600) {
        return Math.round(intVal / 10);
      }
      if (field === 'pad' && intVal >= 200 && intVal <= 1600) {
        return Math.round(intVal / 10);
      }
      if (field === 'fc' && intVal >= 300 && intVal <= 2200) {
        return Math.round(intVal / 10);
      }
      if (field === 'fr' && intVal >= 80 && intVal <= 600 && intVal % 10 === 0) {
        return Math.round(intVal / 10);
      }
      if (field === 'glicemia' && intVal >= 700 && intVal <= 6000 && intVal % 10 === 0) {
        return Math.round(intVal / 10);
      }
    }
    return parseNumeric(cleaned, isTemp);
  }

  function fixDigitConfusions(str) {
    return String(str || '')
      .replace(/[Oo]/g, '0')
      .replace(/[lI]/g, '1');
  }

  function stripMarkdownInline(str) {
    return String(str || '')
      .replace(/\*\*|__/g, '')
      .replace(/`/g, '')
      .replace(/^\s*[-*•]\s+/, '');
  }

  function preCleanDateTimeTokens(text) {
    var s = String(text || '');
    // Recover 10-char glued slash error like "24/1212026" -> "24/12/2026"
    s = s.replace(/\b([0-3O]\d)\s*[\/\\|]\s*([01O]\d)[1Il|](\d{4})\b/g, '$1/$2/$3');
    // Fix O/l/I inside BR date tokens (skip ISO dates)
    s = s.replace(/\b([0-3Oo]?\d)\s*[\/\\|.\-]\s*([01Oo]?\d)\s*[\/\\|.\-]\s*(2[0Oo]\d{2}|\d{2})\b/g, function (_, d, m, y) {
      return fixDigitConfusions(d) + '/' + fixDigitConfusions(m) + '/' + fixDigitConfusions(y);
    });
    return s;
  }

  function parseDateTime(dateStr, timeStr) {
    if (!dateStr || !timeStr) return null;
    var ds = String(dateStr).trim();
    var ts = fixDigitConfusions(String(timeStr).trim());

    var day, month, year;
    var isoM = ds.match(/^(20\d{2})-(\d{1,2})-(\d{1,2})$/);
    if (isoM) {
      year = parseInt(isoM[1], 10);
      month = parseInt(isoM[2], 10);
      day = parseInt(isoM[3], 10);
    } else {
      ds = fixDigitConfusions(ds);
      var dm = ds.match(/^(\d{1,2})\s*[\/\\|.\-]\s*(\d{1,2})\s*[\/\\|.\-]\s*(\d{2,4})$/);
      if (!dm) return null;
      day = parseInt(dm[1], 10);
      month = parseInt(dm[2], 10);
      year = parseInt(dm[3], 10);
      if (dm[3].length === 2) year = 2000 + year;
    }

    var tm = ts.match(/^(\d{1,2})\s*(?:[:;.,\s]|h)\s*(\d{2})(?:\s*[:;.,]\s*(\d{2}))?$/i);
    if (!tm) return null;

    var hour = parseInt(tm[1], 10);
    var minute = parseInt(tm[2], 10);

    if (year < 2000 || year > 2100) return null;
    if (month < 1 || month > 12) return null;
    if (day < 1 || day > 31) return null;
    if (hour < 0 || hour > 23) return null;
    if (minute < 0 || minute > 59) return null;

    var dt = new Date(year, month - 1, day, hour, minute, 0, 0);
    if (
      dt.getFullYear() !== year ||
      dt.getMonth() !== month - 1 ||
      dt.getDate() !== day
    ) {
      return null;
    }

    return {
      datetime: pad2(day) + '/' + pad2(month) + '/' + String(year) + ' ' + pad2(hour) + ':' + pad2(minute),
      ts: dt.getTime()
    };
  }

  function parseCanonicalDateTime(str) {
    if (!str) return null;
    var s = preCleanDateTimeTokens(stripMarkdownInline(String(str).trim()));
    // Support date + connector (space, T, às, as, -, —, ,, |) + time (HH:MM, HH:MM:SS, HHhMM, HH;MM, HH.MM)
    var re = new RegExp(
      '(' + ANY_DATE_SRC + ')' +
      '(?:\\s*(?:[Tt]|[àa]s\\b|[-—,|])\\s*|\\s+)' +
      '([0-2Oo]?\\d\\s*(?:[:;.,]|h)\\s*[0-5Oo]\\d(?:\\s*[:;.,]\\s*\\d{2})?)',
      'i'
    );
    var m = s.match(re);
    if (m) return parseDateTime(m[1], m[2]);

    // Space-separated HH MM right after date
    var reSpace = new RegExp('(' + ANY_DATE_SRC + ')\\s+([0-2]\\d)\\s+([0-5]\\d)\\b');
    var ms = s.match(reSpace);
    if (ms) return parseDateTime(ms[1], ms[2] + ':' + ms[3]);

    return null;
  }

  function dateKeyFromDatetime(datetime) {
    return String(datetime || '').slice(0, 10);
  }

  function timePartFromDatetime(datetime) {
    return String(datetime || '').slice(11, 16);
  }

  function formatTempPt(val) {
    if (val === null || val === undefined || !Number.isFinite(Number(val))) return '';
    return Number(val).toFixed(1).replace('.', ',');
  }

  function formatTempInput(val) {
    if (val === null || val === undefined || !Number.isFinite(Number(val))) return '';
    return Number(val).toFixed(1);
  }

  function formatIntOrNum(val) {
    if (val === null || val === undefined || !Number.isFinite(Number(val))) return '';
    var n = Number(val);
    return Math.abs(n - Math.round(n)) < 1e-9 ? String(Math.round(n)) : String(Number(n.toFixed(1)));
  }

  function normalizeReadingFields(raw) {
    var parsedDt = raw.datetime ? parseCanonicalDateTime(raw.datetime) : null;
    return {
      datetime: parsedDt ? parsedDt.datetime : (raw.datetime || ''),
      ts: parsedDt ? parsedDt.ts : (typeof raw.ts === 'number' ? raw.ts : NaN),
      glicemia: parseNumeric(raw.glicemia, false),
      temp: parseNumeric(raw.temp, true),
      fc: parseNumeric(raw.fc, false),
      pas: parseNumeric(raw.pas, false),
      pad: parseNumeric(raw.pad, false),
      spo2: parseNumeric(raw.spo2, false),
      fr: parseNumeric(raw.fr, false)
    };
  }

  function hasAnyVital(reading) {
    if (!reading) return false;
    for (var i = 0; i < VITAL_FIELDS.length; i++) {
      var v = reading[VITAL_FIELDS[i]];
      if (v !== null && v !== undefined && Number.isFinite(Number(v))) {
        return true;
      }
    }
    return false;
  }

  function getReadingWarnings(reading) {
    var w = {};
    if (!reading) return w;
    if (reading.temp !== null && (reading.temp < 34 || reading.temp > 42)) {
      w.temp = 'Temp. fora da faixa esperada (34–42 °C)';
    }
    if (reading.fc !== null && (reading.fc < 30 || reading.fc > 220)) {
      w.fc = 'FC fora da faixa esperada (30–220 bpm)';
    }
    if (reading.pas !== null && (reading.pas < 50 || reading.pas > 260)) {
      w.pas = 'PAS fora da faixa esperada (50–260 mmHg)';
    }
    if (reading.pad !== null && (reading.pad < 20 || reading.pad > 160)) {
      w.pad = 'PAD fora da faixa esperada (20–160 mmHg)';
    }
    if (reading.pas !== null && reading.pad !== null && reading.pad >= reading.pas) {
      w.pad = 'PAD deve ser menor que PAS';
      if (!w.pas) w.pas = 'PAS deve ser maior que PAD';
    }
    if (reading.spo2 !== null && (reading.spo2 < 50 || reading.spo2 > 100)) {
      w.spo2 = 'SpO₂ fora da faixa esperada (50–100%)';
    }
    if (reading.fr !== null && (reading.fr < 5 || reading.fr > 65)) {
      w.fr = 'FR fora da faixa esperada (5–65 rpm)';
    }
    if (reading.glicemia !== null && (reading.glicemia < 20 || reading.glicemia > 700)) {
      w.glicemia = 'Glicemia fora da faixa esperada (20–700 mg/dL)';
    }
    return w;
  }

  /* ================= JSON & TABULAR PARSERS (GEMINI / PLANILHAS) ================= */

  function isBlankToken(val) {
    if (val === null || val === undefined) return true;
    var s = stripMarkdownInline(String(val)).trim();
    if (!s) return true;
    return /^(?:-|—|–|n\/?a|null|none|s\/?r|s\/?d|sem\s+registro|vazio|\?)$/i.test(s);
  }

  function cleanCellValue(cell) {
    return stripMarkdownInline(String(cell === null || cell === undefined ? '' : cell))
      .replace(/[\u00A0\t]+/g, ' ')
      .replace(/^[●•▲▼↑↓←→◆◇■□\s]+/, '')
      .trim();
  }

  function parseCellNumber(cell, field) {
    if (isBlankToken(cell)) return null;
    var s = cleanCellValue(cell).replace(/,/g, '.');
    var m = s.match(/(\d+(?:\.\d+)?)/);
    if (!m) return null;
    return recoverDroppedDecimal(m[1], field);
  }

  function parseCellBp(cell) {
    if (isBlankToken(cell)) return { pas: null, pad: null };
    var s = cleanCellValue(cell).replace(/,/g, '.');
    var m = s.match(/(\d+(?:\.\d+)?)\s*[\/\\|xX×]\s*(\d+(?:\.\d+)?)/);
    if (!m) return { pas: null, pad: null };
    return {
      pas: recoverDroppedDecimal(m[1], 'pas'),
      pad: recoverDroppedDecimal(m[2], 'pad')
    };
  }

  function normalizeKeyName(key) {
    return String(key || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '');
  }

  function tryParseJsonVitals(rawText) {
    var s = String(rawText || '').trim();
    if (!s) return null;
    // Strip optional markdown code fences
    var fence = s.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
    if (fence) s = fence[1].trim();
    if (s[0] !== '[' && s[0] !== '{') return null;

    var parsed;
    try {
      parsed = JSON.parse(s);
    } catch (_) {
      return null;
    }

    var list = null;
    if (Array.isArray(parsed)) {
      list = parsed;
    } else if (parsed && typeof parsed === 'object') {
      var candidateKeys = ['registros', 'dados', 'leituras', 'sinais_vitais', 'sinais', 'items', 'rows', 'data'];
      for (var c = 0; c < candidateKeys.length; c++) {
        if (Array.isArray(parsed[candidateKeys[c]])) {
          list = parsed[candidateKeys[c]];
          break;
        }
      }
      if (!list && (parsed.datetime || parsed.data_hora || parsed.data)) {
        list = [parsed];
      }
    }
    if (!list || list.length === 0) return null;

    var results = [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item || typeof item !== 'object') continue;
      var normMap = {};
      Object.keys(item).forEach(function (k) {
        normMap[normalizeKeyName(k)] = item[k];
      });

      var dtStr = normMap.datetime || normMap.data_hora || normMap.datahora || normMap.data_e_hora || normMap.data_e_hora_da_coleta || normMap.coleta || '';
      var dateOnly = normMap.data || normMap.date || '';
      var timeOnly = normMap.hora || normMap.time || '';
      var parsedDt = null;
      if (dtStr) parsedDt = parseCanonicalDateTime(String(dtStr));
      if (!parsedDt && dateOnly && timeOnly) parsedDt = parseDateTime(String(dateOnly), String(timeOnly));
      if (!parsedDt) continue;

      var bpObj = { pas: null, pad: null };
      var paRaw = normMap.pa || normMap.pressao || normMap.pressao_arterial || normMap.pas_pad || normMap.p_a_s_p_a_d;
      if (paRaw !== undefined && paRaw !== null) {
        bpObj = parseCellBp(String(paRaw));
      }
      var pasRaw = normMap.pas !== undefined ? normMap.pas : (normMap.p_a_s !== undefined ? normMap.p_a_s : normMap.sistolica);
      var padRaw = normMap.pad !== undefined ? normMap.pad : (normMap.p_a_d !== undefined ? normMap.p_a_d : normMap.diastolica);
      var pasVal = pasRaw !== undefined ? parseCellNumber(pasRaw, 'pas') : bpObj.pas;
      var padVal = padRaw !== undefined ? parseCellNumber(padRaw, 'pad') : bpObj.pad;

      var glicRaw = normMap.glicemia !== undefined ? normMap.glicemia : (normMap.hgt !== undefined ? normMap.hgt : (normMap.glice !== undefined ? normMap.glice : (normMap.dextro !== undefined ? normMap.dextro : normMap.glucose)));
      var tempRaw = normMap.temp !== undefined ? normMap.temp : (normMap.temperatura !== undefined ? normMap.temperatura : (normMap.tax !== undefined ? normMap.tax : normMap.temperature));
      var fcRaw = normMap.fc !== undefined ? normMap.fc : (normMap.f_c !== undefined ? normMap.f_c : (normMap.frequencia_cardiaca !== undefined ? normMap.frequencia_cardiaca : normMap.hr));
      var spo2Raw = normMap.spo2 !== undefined ? normMap.spo2 : (normMap.sat !== undefined ? normMap.sat : (normMap.sato2 !== undefined ? normMap.sato2 : normMap.saturacao));
      var frRaw = normMap.fr !== undefined ? normMap.fr : (normMap.f_r !== undefined ? normMap.f_r : (normMap.frequencia_respiratoria !== undefined ? normMap.frequencia_respiratoria : normMap.rr));

      // Deliberately ignore pam / p_a_m
      var reading = {
        datetime: parsedDt.datetime,
        ts: parsedDt.ts,
        glicemia: glicRaw !== undefined ? parseCellNumber(glicRaw, 'glicemia') : null,
        temp: tempRaw !== undefined ? parseCellNumber(tempRaw, 'temp') : null,
        fc: fcRaw !== undefined ? parseCellNumber(fcRaw, 'fc') : null,
        pas: pasVal,
        pad: padVal,
        spo2: spo2Raw !== undefined ? parseCellNumber(spo2Raw, 'spo2') : null,
        fr: frRaw !== undefined ? parseCellNumber(frRaw, 'fr') : null
      };
      if (hasAnyVital(reading)) results.push(reading);
    }

    if (results.length === 0) return null;
    results.sort(function (a, b) { return a.ts - b.ts; });
    return results;
  }

  function splitTableRow(line, delim) {
    var trimmed = line.trim();
    if (delim === '|') {
      if (trimmed[0] === '|') trimmed = trimmed.slice(1);
      if (trimmed[trimmed.length - 1] === '|') trimmed = trimmed.slice(0, -1);
    }
    return trimmed.split(delim).map(cleanCellValue);
  }

  function isMarkdownSeparatorRow(cells) {
    if (!cells || !cells.length) return false;
    return cells.every(function (c) {
      return /^:?-{2,}:?$/.test(c.trim()) || c.trim() === '';
    });
  }

  function detectHeaderRole(cell) {
    var s = String(cell || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!s) return null;
    if (/data.*hora|coleta|datetime|timestamp/.test(s)) return 'datetime';
    if (/^data$|^dia$|^date$/.test(s)) return 'date';
    if (/^hora$|^hor[aá]rio$|^time$/.test(s)) return 'time';
    if (/p\.?\s*a\.?\s*m\.?|pressao.*media|\bmam\b|\bmap\b/.test(s)) return 'pam'; // ignored!
    if (/p\.?\s*a\.?\s*s\.?\s*\/\s*p\.?\s*a\.?\s*d\.?|^pas\s*\/\s*pad$|^pa\b|pressao/.test(s)) return 'pa';
    if (/p\.?\s*a\.?\s*s\.?|sistol/.test(s)) return 'pas';
    if (/p\.?\s*a\.?\s*d\.?|diastol/.test(s)) return 'pad';
    if (/glic|hgt|dextro|capilar/.test(s)) return 'glicemia';
    if (/temp|tax/.test(s)) return 'temp';
    if (/^f\.?\s*c\.?$|cardiaca|\bbpm\b|pulso/.test(s)) return 'fc';
    if (/spo2|sat|oximetria/.test(s)) return 'spo2';
    if (/^f\.?\s*r\.?$|respirat|\bi?rpm\b/.test(s)) return 'fr';
    return null;
  }

  function tryParseTabularVitals(rawText) {
    var normalized = String(rawText || '').replace(/\r\n?/g, '\n');
    var lines = normalized.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
    if (!lines.length) return null;

    var delims = ['|', '\t', ';'];
    var bestDelim = null;
    var bestCount = 0;

    for (var di = 0; di < delims.length; di++) {
      var d = delims[di];
      var matchingLines = 0;
      for (var li = 0; li < lines.length; li++) {
        var cnt = lines[li].split(d).length - 1;
        if (cnt >= 2) matchingLines++;
      }
      if (matchingLines > bestCount) {
        bestCount = matchingLines;
        bestDelim = d;
      }
    }

    if (!bestDelim || bestCount === 0) return null;

    var rowCellsList = [];
    for (var i = 0; i < lines.length; i++) {
      if (lines[i].split(bestDelim).length - 1 < 2) continue;
      var cells = splitTableRow(lines[i], bestDelim);
      if (isMarkdownSeparatorRow(cells)) continue;
      rowCellsList.push(cells);
    }
    if (!rowCellsList.length) return null;

    // Guard: if data rows contain key-value labels (e.g. "Temp: 36,5 | FC: 78"), defer to KV/unit parser
    var kvRows = 0;
    for (var g = 0; g < rowCellsList.length; g++) {
      var joined = rowCellsList[g].join(' | ');
      if (LABELED_KV_GUARD_RE.test(joined) && !/data\s*[:=]/i.test(rowCellsList[g][0])) {
        kvRows++;
      } else if (LABELED_KV_GUARD_RE.test(joined)) {
        kvRows++;
      }
    }
    if (kvRows > 0) return null;

    // Detect optional header row
    var headerIdx = -1;
    var colMap = {};
    for (var hi = 0; hi < Math.min(3, rowCellsList.length); hi++) {
      var cand = rowCellsList[hi];
      var mappedCount = 0;
      var tmpMap = {};
      for (var ci = 0; ci < cand.length; ci++) {
        var role = detectHeaderRole(cand[ci]);
        if (role) {
          tmpMap[role] = ci;
          mappedCount++;
        }
      }
      if (mappedCount >= 3 && (tmpMap.datetime !== undefined || tmpMap.date !== undefined)) {
        headerIdx = hi;
        colMap = tmpMap;
        break;
      }
    }

    var startIdx = headerIdx >= 0 ? headerIdx + 1 : 0;
    var results = [];

    for (var r = startIdx; r < rowCellsList.length; r++) {
      var row = rowCellsList[r];
      var parsedDt = null;
      var reading = {
        datetime: '',
        ts: NaN,
        glicemia: null,
        temp: null,
        fc: null,
        pas: null,
        pad: null,
        spo2: null,
        fr: null
      };

      if (headerIdx >= 0) {
        if (colMap.datetime !== undefined && row[colMap.datetime] !== undefined) {
          parsedDt = parseCanonicalDateTime(row[colMap.datetime]);
        } else if (colMap.date !== undefined && colMap.time !== undefined && row[colMap.date] !== undefined && row[colMap.time] !== undefined) {
          parsedDt = parseDateTime(row[colMap.date], row[colMap.time]);
        } else if (colMap.date !== undefined && row[colMap.date] !== undefined) {
          parsedDt = parseCanonicalDateTime(row[colMap.date]);
        }
        if (!parsedDt) continue;

        reading.datetime = parsedDt.datetime;
        reading.ts = parsedDt.ts;
        if (colMap.glicemia !== undefined && row[colMap.glicemia] !== undefined) {
          reading.glicemia = parseCellNumber(row[colMap.glicemia], 'glicemia');
        }
        if (colMap.temp !== undefined && row[colMap.temp] !== undefined) {
          reading.temp = parseCellNumber(row[colMap.temp], 'temp');
        }
        if (colMap.fc !== undefined && row[colMap.fc] !== undefined) {
          reading.fc = parseCellNumber(row[colMap.fc], 'fc');
        }
        if (colMap.pa !== undefined && row[colMap.pa] !== undefined) {
          var bp = parseCellBp(row[colMap.pa]);
          reading.pas = bp.pas;
          reading.pad = bp.pad;
        }
        if (colMap.pas !== undefined && row[colMap.pas] !== undefined && reading.pas === null) {
          reading.pas = parseCellNumber(row[colMap.pas], 'pas');
        }
        if (colMap.pad !== undefined && row[colMap.pad] !== undefined && reading.pad === null) {
          reading.pad = parseCellNumber(row[colMap.pad], 'pad');
        }
        if (colMap.spo2 !== undefined && row[colMap.spo2] !== undefined) {
          reading.spo2 = parseCellNumber(row[colMap.spo2], 'spo2');
        }
        if (colMap.fr !== undefined && row[colMap.fr] !== undefined) {
          reading.fr = parseCellNumber(row[colMap.fr], 'fr');
        }
      } else {
        // Headerless canonical positional layouts:
        // 7 cols: [dt, glic, temp, fc, pas/pad, spo2, fr]
        // 8 cols: [dt, glic, temp, fc, pas/pad, pam(ignored), spo2, fr]
        //    OR   [date, time, glic, temp, fc, pas/pad, spo2, fr]
        var offset = 0;
        if (row.length >= 2 && (BR_DATE_ONLY_RE.test(row[0]) || ISO_DATE_ONLY_RE.test(row[0])) && TIME_ONLY_RE.test(row[1])) {
          parsedDt = parseDateTime(row[0], row[1]);
          offset = 1;
        } else {
          parsedDt = parseCanonicalDateTime(row[0]);
        }
        if (!parsedDt) continue;

        reading.datetime = parsedDt.datetime;
        reading.ts = parsedDt.ts;
        var dataCols = row.length - 1 - offset;
        if (dataCols >= 6) {
          reading.glicemia = parseCellNumber(row[1 + offset], 'glicemia');
          reading.temp = parseCellNumber(row[2 + offset], 'temp');
          reading.fc = parseCellNumber(row[3 + offset], 'fc');
          var bpCanon = parseCellBp(row[4 + offset]);
          reading.pas = bpCanon.pas;
          reading.pad = bpCanon.pad;

          // If 7 data cols (8 total with combined dt): index 5+offset is P.A.M. (ignored!)
          if (dataCols >= 7) {
            reading.spo2 = parseCellNumber(row[6 + offset], 'spo2');
            reading.fr = parseCellNumber(row[7 + offset], 'fr');
          } else {
            reading.spo2 = parseCellNumber(row[5 + offset], 'spo2');
            reading.fr = parseCellNumber(row[6 + offset], 'fr');
          }
        } else {
          continue;
        }
      }

      if (hasAnyVital(reading)) {
        results.push(reading);
      }
    }

    if (results.length === 0) return null;
    results.sort(function (a, b) { return a.ts - b.ts; });
    return results;
  }

  /* ================= OCR (x, y) ROW RECONSTRUCTION ================= */

  function extractLinesFromOcrData(data) {
    if (!data) return [];
    if (Array.isArray(data.lines) && data.lines.length > 0) {
      return data.lines;
    }
    var collected = [];
    if (Array.isArray(data.blocks)) {
      for (var b = 0; b < data.blocks.length; b++) {
        var block = data.blocks[b];
        var paragraphs = (block && Array.isArray(block.paragraphs)) ? block.paragraphs : [];
        for (var p = 0; p < paragraphs.length; p++) {
          var para = paragraphs[p];
          var lines = (para && Array.isArray(para.lines)) ? para.lines : [];
          for (var l = 0; l < lines.length; l++) {
            collected.push(lines[l]);
          }
        }
      }
    }
    return collected;
  }

  function extractWordsFromOcrData(data) {
    if (!data) return [];
    if (Array.isArray(data.words) && data.words.length > 0) {
      return data.words;
    }
    var collected = [];
    var lines = extractLinesFromOcrData(data);
    for (var l = 0; l < lines.length; l++) {
      var line = lines[l];
      var words = (line && Array.isArray(line.words)) ? line.words : [];
      for (var w = 0; w < words.length; w++) {
        collected.push(words[w]);
      }
    }
    return collected;
  }

  function median(values) {
    if (!values.length) return 16;
    var sorted = values.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  }

  function estimateSkewSlope(data, words) {
    var slopes = [];
    var lines = extractLinesFromOcrData(data);
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      var ws = (ln && Array.isArray(ln.words)) ? ln.words : [];
      if (ws.length < 2) continue;
      var first = ws[0];
      var last = ws[ws.length - 1];
      if (!first || !last || !first.bbox || !last.bbox) continue;
      var fx = (first.bbox.x0 + first.bbox.x1) / 2;
      var fy = (first.bbox.y0 + first.bbox.y1) / 2;
      var lx = (last.bbox.x0 + last.bbox.x1) / 2;
      var ly = (last.bbox.y0 + last.bbox.y1) / 2;
      var dx = lx - fx;
      if (dx >= 80) {
        var m = (ly - fy) / dx;
        if (Math.abs(m) <= 0.15) slopes.push(m);
      }
    }
    if (slopes.length < 2 && words.length >= 4) {
      var medH = Math.max(8, Math.min(120, median(words.map(function (w) { return w.h; }))));
      var byX = words.slice().sort(function (a, b) { return a.xMid - b.xMid; });
      for (var a = 0; a < byX.length; a++) {
        var wa = byX[a];
        if (wa.text.length < 2) continue;
        for (var b = a + 1; b < Math.min(byX.length, a + 10); b++) {
          var wb = byX[b];
          var dx2 = wb.xMid - wa.xMid;
          if (dx2 < 80 || dx2 > 600) continue;
          var dy2 = wb.yMid - wa.yMid;
          if (Math.abs(dy2) <= medH * 1.1) {
            var m2 = dy2 / dx2;
            if (Math.abs(m2) <= 0.12) slopes.push(m2);
          }
        }
      }
    }
    if (!slopes.length) return 0;
    var med = median(slopes);
    return Math.abs(med) >= 0.004 ? Math.max(-0.15, Math.min(0.15, med)) : 0;
  }

  function countUnitTokens(words) {
    var count = 0;
    for (var i = 0; i < words.length; i++) {
      var t = String(words[i].text || '').toUpperCase();
      if (/M[G6Q]\s*[\/\\|I1l.,]?\s*[D0O][L1I]|GRAUS?|C[E3]L[S5$][I1L!|N]*U?[S5$]?|\b[B83]P[MN]\b|[MN]{1,2}\s*[HN][G6089QO]|P[E3O]RC[E3]NT|PORCENTAGEM|\bI?M?R[PF][MN]\b|\(\s*°?\s*C\s*\)|\(\s*%\s*\)/.test(t)) {
        count++;
      }
    }
    return count;
  }

  function isUnitOnlyRow(rowWords) {
    var joined = rowWords.map(function (w) { return w.text; }).join(' ');
    if (DATE_TOKEN_RE.test(joined) || GLUED_DATE_RE.test(joined)) return false;
    return countUnitTokens(rowWords) >= 2;
  }

  function groupUnitChunks(rowWords) {
    var chunks = [];
    for (var i = 0; i < rowWords.length; i++) {
      var w = rowWords[i];
      var up = String(w.text || '').toUpperCase();
      if (TIME_TOKEN_RE.test(up)) {
        chunks.push({ type: 'time', text: w.text, x0: w.x0, xMid: w.xMid });
        continue;
      }
      if (/GRAUS?/.test(up) && i + 1 < rowWords.length && /C[E3]L[S5$][I1L!|N]*U?[S5$]?/.test(String(rowWords[i + 1].text || '').toUpperCase())) {
        var next = rowWords[i + 1];
        chunks.push({
          type: 'unit',
          text: w.text + ' ' + next.text,
          x0: w.x0,
          xMid: (w.x0 + next.x1) / 2
        });
        i++;
        continue;
      }
      if (UNIT_HINT_RE.test(up)) {
        chunks.push({ type: 'unit', text: w.text, x0: w.x0, xMid: w.xMid });
      }
    }
    return chunks;
  }

  function verticalOverlapRatio(y0a, y1a, y0b, y1b) {
    var top = Math.max(y0a, y0b);
    var bot = Math.min(y1a, y1b);
    var overlap = Math.max(0, bot - top);
    var minH = Math.max(1, Math.min(y1a - y0a, y1b - y0b));
    return overlap / minH;
  }

  function reconstructRowsFromOcrData(data) {
    var rawWords = extractWordsFromOcrData(data);
    var words = [];
    for (var i = 0; i < rawWords.length; i++) {
      var rw = rawWords[i];
      if (!rw || !rw.text || !rw.bbox) continue;
      var text = String(rw.text).trim();
      if (!text) continue;
      var x0 = Number(rw.bbox.x0);
      var y0 = Number(rw.bbox.y0);
      var x1 = Number(rw.bbox.x1);
      var y1 = Number(rw.bbox.y1);
      if (!Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(x1) || !Number.isFinite(y1)) {
        continue;
      }
      var h = Math.max(1, y1 - y0);
      words.push({
        text: text,
        x0: x0,
        y0: y0,
        x1: x1,
        y1: y1,
        xMid: (x0 + x1) / 2,
        yMid: (y0 + y1) / 2,
        h: h
      });
    }

    if (words.length === 0) {
      return { rows: [], skewSlope: 0, text: (data && typeof data.text === 'string') ? data.text : '' };
    }

    var minX = Math.min.apply(null, words.map(function (w) { return w.x0; }));
    var maxX = Math.max.apply(null, words.map(function (w) { return w.x1; }));
    var midX = (minX + maxX) / 2;
    var skewSlope = estimateSkewSlope(data, words);

    for (var s = 0; s < words.length; s++) {
      var offset = skewSlope * (words[s].xMid - midX);
      words[s].yAdj = words[s].yMid - offset;
      words[s].y0Adj = words[s].y0 - offset;
      words[s].y1Adj = words[s].y1 - offset;
    }

    var medH = Math.max(8, Math.min(120, median(words.map(function (w) { return w.h; }))));
    var yTol = Math.max(medH * 0.62, 8);

    words.sort(function (a, b) {
      if (a.yAdj !== b.yAdj) return a.yAdj - b.yAdj;
      return a.x0 - b.x0;
    });

    var rows = [];
    for (var k = 0; k < words.length; k++) {
      var word = words[k];
      var bestRow = null;
      var bestDist = Infinity;
      for (var r = rows.length - 1; r >= 0; r--) {
        var row = rows[r];
        var dist = Math.abs(word.yAdj - row.yAdj);
        var hasOverlap = verticalOverlapRatio(word.y0Adj, word.y1Adj, row.y0Adj, row.y1Adj) >= 0.35;
        if (dist <= yTol || hasOverlap) {
          if (dist < bestDist) {
            bestDist = dist;
            bestRow = row;
          }
        } else if (word.yAdj - row.yAdj > yTol * 2.5) {
          break;
        }
      }
      if (bestRow) {
        bestRow.words.push(word);
        var n = bestRow.words.length;
        bestRow.yAdj = bestRow.yAdj + (word.yAdj - bestRow.yAdj) / n;
        bestRow.y0Adj = Math.min(bestRow.y0Adj, word.y0Adj);
        bestRow.y1Adj = Math.max(bestRow.y1Adj, word.y1Adj);
      } else {
        rows.push({
          words: [word],
          yAdj: word.yAdj,
          y0Adj: word.y0Adj,
          y1Adj: word.y1Adj
        });
      }
    }

    rows.sort(function (a, b) { return a.yAdj - b.yAdj; });
    for (var ri = 0; ri < rows.length; ri++) {
      rows[ri].words.sort(function (a, b) { return a.x0 - b.x0; });
    }

    var structuredRows = [];
    for (var idx = 0; idx < rows.length; idx++) {
      var cur = rows[idx];
      var nxt = idx + 1 < rows.length ? rows[idx + 1] : null;
      if (nxt && (nxt.yAdj - cur.yAdj) <= medH * 3.2 && isUnitOnlyRow(nxt.words)) {
        var curTokens = cur.words.map(function (w) {
          return { text: w.text, x0: w.x0, x1: w.x1, xMid: w.xMid, suffix: '' };
        });
        var chunks = groupUnitChunks(nxt.words);
        for (var c = 0; c < chunks.length; c++) {
          var ch = chunks[c];
          if (ch.type === 'time') {
            var dateIdx = -1;
            for (var d = 0; d < curTokens.length; d++) {
              if (DATE_TOKEN_RE.test(curTokens[d].text) || GLUED_DATE_RE.test(curTokens[d].text)) {
                dateIdx = d;
                break;
              }
            }
            if (dateIdx >= 0) {
              curTokens[dateIdx].suffix = curTokens[dateIdx].suffix + ' ' + ch.text;
              continue;
            }
          }
          var bestIdx = -1;
          var bestScore = Infinity;
          var isMmhg = /[MN]{1,2}\s*[HN][G6089QO]/i.test(ch.text);
          for (var t = 0; t < curTokens.length; t++) {
            var tok = curTokens[t];
            if (!/\d/.test(tok.text)) continue;
            if (DATE_TOKEN_RE.test(tok.text) || GLUED_DATE_RE.test(tok.text)) continue;
            var dxMid = Math.abs(tok.xMid - ch.xMid);
            var dxLeft = Math.abs(tok.x0 - ch.x0);
            var score = Math.min(dxMid, dxLeft * 0.9);
            if (/^\D*\d\D*$/.test(tok.text)) score += medH * 6;
            if (isMmhg && /[\/\\|]/.test(tok.text)) score -= medH * 1.2;
            if (dxMid > Math.max(220, (maxX - minX) * 0.16) && dxLeft > Math.max(160, (maxX - minX) * 0.12)) {
              continue;
            }
            if (score < bestScore) {
              bestScore = score;
              bestIdx = t;
            }
          }
          if (bestIdx >= 0) {
            curTokens[bestIdx].suffix = curTokens[bestIdx].suffix + ' ' + ch.text;
          }
        }
        var mergedWords = curTokens.map(function (tok) {
          return { text: tok.text + tok.suffix, x0: tok.x0, x1: tok.x1, xMid: tok.xMid };
        });
        structuredRows.push({
          words: mergedWords,
          text: mergedWords.map(function (w) { return w.text; }).join(' '),
          yAdj: cur.yAdj
        });
        idx++;
      } else {
        structuredRows.push({
          words: cur.words.map(function (w) {
            return { text: w.text, x0: w.x0, x1: w.x1, xMid: w.xMid };
          }),
          text: cur.words.map(function (w) { return w.text; }).join(' '),
          yAdj: cur.yAdj
        });
      }
    }

    return {
      rows: structuredRows,
      skewSlope: skewSlope,
      text: structuredRows.map(function (r) { return r.text; }).join('\n')
    };
  }

  function reconstructLinesFromOcrData(data) {
    return reconstructRowsFromOcrData(data).text;
  }

  /* ================= UNIT-ANCHORED + LABELED KV PARSER ================= */

  function normalizeTextForParsing(rawText) {
    return String(rawText || '')
      .replace(/\r\n?/g, '\n')
      .replace(/\*\*|__/g, '')
      .replace(/`/g, '')
      .replace(/[\u00A0\t]+/g, ' ')
      .replace(/[\u2044\u2215\uFF0F]/g, '/')
      .replace(/[\uFF1A]/g, ':')
      .replace(/[\u2013\u2014\u2212]/g, '-')
      .replace(/[\uFF08]/g, '(')
      .replace(/[\uFF09]/g, ')');
  }

  function normalizeOcrQuirks(str) {
    var s = String(str || '').toUpperCase();
    // Replace decimal commas between digits with dots
    s = s.replace(/(\d)\s*,\s*(\d)/g, '$1.$2');
    // Normalize brackets around unit-like text
    s = s.replace(/[\[{<]\s*([^\]})>]{1,24}?)\s*[\]}>]/g, '($1)');
    // Normalize rare OCR case where "(" fused as "1" directly before a unit closing with ")" (e.g. "781BPM)")
    s = s.replace(/(\d{2,3})1\s*(M[G6Q]\s*[\/\\|I1l.,]?\s*[D0O][L1I]|GRAUS?\s*C[E3]L[S5$][I1L!|N]*U?[S5$]?|PORCENTAGEM|P[E3O]RC[E3]NT[A4]?[G6C]?[E3B]?[MNW]?|(?:MM|MN|NM)\s*[HN][G6089QO]|[B83]P[MN]|(?:I|M)?R[PF][MN])\s*\)/g, '$1 ($2)');
    // Fix OCR & human unit labels even without parentheses (never strip trailing digit 1 from values!)
    s = s.replace(/[\(\[|]?\s*\bM[G6Q]\s*[\/\\|I1l.,]?\s*[D0O][L1I]\b\s*[\)\]|]?/g, ' (MG/DL) ');
    s = s.replace(/[\(\[|]?\s*\bGRAUS?\s*C[E3]L[S5$][I1L!|N]*U?[S5$]?\s*[\)\]|]?/g, ' (GRAU CELSIUS) ');
    s = s.replace(/\(\s*CELSIUS\s*\)/g, ' (GRAU CELSIUS) ');
    s = s.replace(/[\(\[|]?\s*\b(?:PORCENTAGEM|P[E3O]RC[E3]NT[A4]?[G6C]?[E3B]?[MNW]?)\s*[\)\]|]?/g, ' (PERCENTAGEM) ');
    s = s.replace(/[\(\[|]?\s*\b(?:MM|MN|NM)\s*[HN][G6089QO]\b\s*[\)\]|]?/g, ' (MMHG) ');
    s = s.replace(/[\(\[|]?\s*\b[B83]P[MN]\b\s*[\)\]|]?/g, ' (BPM) ');
    // Support IRPM / MRPM / RPM without eating trailing digits of the preceding number
    s = s.replace(/[\(\[|]?\s*\b(?:I|M)?R[PF][MN]\b\s*[\)\]|]?/g, ' (RPM) ');
    // Bare °C / ºC / %
    s = s.replace(/\(\s*°\s*C\s*\)|\(\s*º\s*C\s*\)|[°º]\s*C\b/g, ' (°C) ');
    s = s.replace(/\(\s*%\s*\)|(\d+(?:\.\d+)?)\s*%/g, function (full, num) {
      return num ? num + ' (%)' : ' (%) ';
    });
    // Collapse double parens/whitespace
    s = s.replace(/\(\s*\(/g, '(').replace(/\)\s*\)/g, ')');
    s = s.replace(/\s+/g, ' ').trim();
    // Clean single stray letter icon glued immediately before >=2 digits right before a unit
    s = s.replace(/(?:^|\s)[A-Z](?=\d{2,}(?:\.\d+)?\s*\((?:MG\/DL|GRAU CELSIUS|BPM|MMHG|PERCENTAGEM|RPM|°C|%)\))/g, ' ');
    // Repair space-split decimal in temperature right before (GRAU CELSIUS)
    s = s.replace(/(?:^|[^\d.])(\d{2})\s+(\d)\s*\(GRAU CELSIUS\)/g, ' $1.$2 (GRAU CELSIUS)');
    // Normalize OCR separators and "x" / "×" in BP values before (MMHG)
    s = s.replace(/(\d+(?:\.\d+)?)\s*[\/\\|lIxX×]\s*(\d+(?:\.\d+)?)\s*\(MMHG\)/g, '$1/$2 (MMHG)');
    return s.replace(/\s+/g, ' ').trim();
  }

  function applyLabeledFallback(rawWorking, reading) {
    // Use accent-folded copy so "Temperatura", "Pressão", "Frequência", "Saturação" match reliably
    var folded = String(rawWorking || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/(\d)\s*,\s*(\d)/g, '$1.$2');

    // Remove PAM / P.A.M. segments so mean arterial pressure never leaks into PA/PAS/PAD
    var noPam = folded.replace(/\bP\.?\s*A\.?\s*M\.?\s*[:=]?\s*\d+(?:\.\d+)?(?:\s*\(?\s*MM\s*HG\s*\)?)?/gi, ' ');

    if (reading.glicemia === null) {
      var gm = noPam.match(/\b(?:GLIC(?:EMIA|E)?|HGT|DEXTRO)\s*[:=]?\s*(\d+(?:\.\d+)?)/i);
      if (gm) reading.glicemia = recoverDroppedDecimal(gm[1], 'glicemia');
    }
    if (reading.temp === null) {
      var tm = noPam.match(/\b(?:TEMP(?:ERATURA)?|TAX)\s*\.?\s*[:=]?\s*(\d+(?:\.\d+)?)/i);
      if (tm) reading.temp = recoverDroppedDecimal(tm[1], 'temp');
    }
    if (reading.fc === null) {
      var fm = noPam.match(/\b(?:F\.?\s*C\.?|FREQ(?:UENCIA)?\s*CARDIACA|PULSO)\s*[:=]?\s*(\d+(?:\.\d+)?)/i);
      if (fm) reading.fc = recoverDroppedDecimal(fm[1], 'fc');
    }
    if (reading.pas === null && reading.pad === null) {
      var bpm = noPam.match(/\b(?:P\.?\s*A\.?|PRESSAO(?:\s*ARTERIAL)?)\s*[:=]?\s*(\d+(?:\.\d+)?)\s*[\/\\|xX×]\s*(\d+(?:\.\d+)?)/i);
      if (bpm) {
        reading.pas = recoverDroppedDecimal(bpm[1], 'pas');
        reading.pad = recoverDroppedDecimal(bpm[2], 'pad');
      }
    }
    if (reading.pas === null) {
      var pasm = noPam.match(/\bP\.?\s*A\.?\s*S\.?\s*[:=]?\s*(\d+(?:\.\d+)?)/i);
      if (pasm) reading.pas = recoverDroppedDecimal(pasm[1], 'pas');
    }
    if (reading.pad === null) {
      var padm = noPam.match(/\bP\.?\s*A\.?\s*D\.?\s*[:=]?\s*(\d+(?:\.\d+)?)/i);
      if (padm) reading.pad = recoverDroppedDecimal(padm[1], 'pad');
    }
    if (reading.spo2 === null) {
      var sm = noPam.match(/\b(?:SPO2|SAT(?:O2|URACAO)?(?:\s*O2)?)\s*[:=]?\s*(\d+(?:\.\d+)?)/i);
      if (sm) reading.spo2 = recoverDroppedDecimal(sm[1], 'spo2');
    }
    if (reading.fr === null) {
      var frm = noPam.match(/\b(?:F\.?\s*R\.?|FREQ(?:UENCIA)?\s*RESP(?:IRATORIA)?)\s*[:=]?\s*(\d+(?:\.\d+)?)/i);
      if (frm) reading.fr = recoverDroppedDecimal(frm[1], 'fr');
    }
  }

  function extractRecordFromSegment(segment) {
    var cleanedSeg = preCleanDateTimeTokens(stripMarkdownInline(segment));
    var dateMatch = cleanedSeg.match(DATE_TOKEN_RE);
    if (!dateMatch) return null;

    var afterDateIdx = dateMatch.index + dateMatch[0].length;
    var restAfterDate = cleanedSeg.slice(afterDateIdx);
    var fullDtRangeStart = dateMatch.index;
    var fullDtRangeEnd = afterDateIdx;
    var timeStr = null;

    // 1. Direct time after optional connector (spaces, T, às, as, -, —, ,, |)
    var timeMatch = restAfterDate.match(/^(?:[^0-9A-Za-z]{0,10}|(?:\s*(?:[Tt]|[àa]s\b)\s*)|\s+)([0-2Oo]?\d\s*(?:[:;.,]|h)\s*[0-5Oo]\d(?:\s*[:;.,]\s*\d{2})?)/i);
    if (timeMatch) {
      timeStr = timeMatch[1];
      fullDtRangeEnd = afterDateIdx + timeMatch[0].length;
    } else {
      // 2. Broader search within first ~32 chars
      var nearTime = restAfterDate.slice(0, 32).match(TIME_TOKEN_RE);
      if (nearTime) {
        timeStr = nearTime[1] + ':' + nearTime[2];
        fullDtRangeEnd = afterDateIdx + nearTime.index + nearTime[0].length;
      } else {
        // 3. Space-separated HH MM right after date
        var spaceTime = restAfterDate.match(/^\s+([0-2]\d)\s+([0-5]\d)\b/);
        if (spaceTime) {
          timeStr = spaceTime[1] + ':' + spaceTime[2];
          fullDtRangeEnd = afterDateIdx + spaceTime[0].length;
        }
      }
    }

    if (!timeStr) return null;
    var parsedDt = parseDateTime(dateMatch[0], timeStr);
    if (!parsedDt) return null;

    var working = cleanedSeg.slice(0, fullDtRangeStart) + ' ' + cleanedSeg.slice(fullDtRangeEnd);
    // Strip PAM labeled entries before unit regexes too so "PAM: 93 mmHg" never causes trouble
    var norm = normalizeOcrQuirks(working);

    var glicMatch = norm.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*\(MG\/DL\)/);
    var tempMatch = norm.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*\(GRAU CELSIUS\)/);
    if (!tempMatch) {
      tempMatch = norm.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*\(°C\)/);
    }
    var fcMatch = norm.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*\(BPM\)/);

    // BP: slash-separated pair before (MMHG), or fallback space-separated pair when pas > pad
    var bpMatch = norm.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)\s*\(MMHG\)/);
    var pasVal = bpMatch ? recoverDroppedDecimal(bpMatch[1], 'pas') : null;
    var padVal = bpMatch ? recoverDroppedDecimal(bpMatch[2], 'pad') : null;
    if (!bpMatch) {
      var bpSpace = norm.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s*\(MMHG\)/);
      if (bpSpace) {
        var cPas = recoverDroppedDecimal(bpSpace[1], 'pas');
        var cPad = recoverDroppedDecimal(bpSpace[2], 'pad');
        if (cPas !== null && cPad !== null && cPas >= 50 && cPas <= 260 && cPad >= 20 && cPad <= 160 && cPas > cPad) {
          pasVal = cPas;
          padVal = cPad;
        }
      }
    }

    var spo2Match = norm.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*\(PERCENTAGEM\)/);
    if (!spo2Match) {
      spo2Match = norm.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*\(%\)/);
    }

    var frIconFused = norm.match(/[IL|](\d(?:\.\d+)?)\s*\(RPM\)/);
    var frMatch = norm.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*\(RPM\)/);
    var frVal = frMatch ? recoverDroppedDecimal(frMatch[1], 'fr') : null;
    if (frIconFused && (frVal === null || frVal < 10)) {
      var candidate = Number('1' + frIconFused[1]);
      if (Number.isFinite(candidate) && candidate >= 10 && candidate <= 19) {
        frVal = Math.round(candidate);
      }
    }

    var reading = {
      datetime: parsedDt.datetime,
      ts: parsedDt.ts,
      glicemia: glicMatch ? recoverDroppedDecimal(glicMatch[1], 'glicemia') : null,
      temp: tempMatch ? recoverDroppedDecimal(tempMatch[1], 'temp') : null,
      fc: fcMatch ? recoverDroppedDecimal(fcMatch[1], 'fc') : null,
      pas: pasVal,
      pad: padVal,
      spo2: spo2Match ? recoverDroppedDecimal(spo2Match[1], 'spo2') : null,
      fr: frVal
    };

    // Labeled Key-Value fallback for Gemini bullet lists / prose (never touches non-null fields, ignores PAM)
    if (
      reading.glicemia === null || reading.temp === null || reading.fc === null ||
      reading.pas === null || reading.pad === null || reading.spo2 === null || reading.fr === null
    ) {
      applyLabeledFallback(working, reading);
    }

    if (!hasAnyVital(reading)) return null;
    return reading;
  }

  function parseVitalsText(rawText) {
    var raw = String(rawText || '').trim();
    if (!raw) return [];

    // 1. JSON array / object support
    var jsonRows = tryParseJsonVitals(raw);
    if (jsonRows && jsonRows.length > 0) {
      return jsonRows;
    }

    // 2. Tabular support (Markdown pipe, bare pipe, TSV, semicolon CSV)
    var tabularRows = tryParseTabularVitals(raw);
    if (tabularRows && tabularRows.length > 0) {
      return tabularRows;
    }

    // 3. Record-grouped unit-anchored + labeled key-value parser (EMR, Gemini bullet lists, Live Text)
    var normalized = normalizeTextForParsing(raw);
    normalized = preCleanDateTimeTokens(normalized);

    var rawLines = normalized.split('\n');
    var chunks = [];
    var splitRe = new RegExp('(?=\\b' + ANY_DATE_SRC + '\\b)');

    for (var i = 0; i < rawLines.length; i++) {
      var line = rawLines[i].replace(/^\s*[-*•]\s+/, '').trim();
      if (!line) continue;
      var parts = line.split(splitRe);
      for (var p = 0; p < parts.length; p++) {
        var part = parts[p].trim();
        if (part) chunks.push(part);
      }
    }

    var records = [];
    var current = null;
    for (var c = 0; c < chunks.length; c++) {
      var ch = chunks[c];
      if (DATE_TOKEN_RE.test(ch)) {
        if (current) records.push(current);
        current = ch;
      } else if (current !== null) {
        current += ' ' + ch;
      }
    }
    if (current) records.push(current);

    var results = [];
    for (var r = 0; r < records.length; r++) {
      var parsed = extractRecordFromSegment(records[r]);
      if (parsed) results.push(parsed);
    }

    results.sort(function (a, b) { return a.ts - b.ts; });
    return results;
  }

  /* ================= OCR HYBRID COLUMN-X RESCUE ================= */

  function isPhysioValid(field, value) {
    if (value === null || value === undefined || !Number.isFinite(value)) return false;
    if (field === 'glicemia') return value >= 25 && value <= 600;
    if (field === 'temp') return value >= 34 && value <= 42;
    if (field === 'fc') return value >= 30 && value <= 220;
    if (field === 'pas') return value >= 50 && value <= 260;
    if (field === 'pad') return value >= 20 && value <= 160;
    if (field === 'spo2') return value >= 50 && value <= 100;
    if (field === 'fr') return value >= 6 && value <= 60;
    return false;
  }

  function learnColumnCenters(structuredRows) {
    var samples = { glicemia: [], temp: [], fc: [], pa: [], pam: [], spo2: [], fr: [] };

    for (var i = 0; i < structuredRows.length; i++) {
      var words = structuredRows[i].words;
      var lineUp = structuredRows[i].text.toUpperCase();
      var isHeader = /DATA|COLETA|GLIC|TEMP|SPO2|P\.?A\.?S|P\.?A\.?M/.test(lineUp);

      for (var w = 0; w < words.length; w++) {
        var tok = words[w];
        var up = tok.text.toUpperCase();
        var prevX = w > 0 ? words[w - 1].xMid : tok.xMid;

        if (isHeader) {
          if (/GLIC/.test(up)) samples.glicemia.push(tok.xMid);
          else if (/TEMP/.test(up)) samples.temp.push(tok.xMid);
          else if (/^F\.?C\.?$/.test(up) || /^FC$/.test(up)) samples.fc.push(tok.xMid);
          else if (/P\.?A\.?S|P\.?A\.?D/.test(up)) samples.pa.push(tok.xMid);
          else if (/P\.?A\.?M/.test(up)) samples.pam.push(tok.xMid);
          else if (/S?PO2|SAT/.test(up)) samples.spo2.push(tok.xMid);
          else if (/^F\.?R\.?$/.test(up) || /^FR$/.test(up)) samples.fr.push(tok.xMid);
        } else {
          var normUp = normalizeOcrQuirks(up);
          if (/\(MG\/DL\)/.test(normUp)) samples.glicemia.push(/\d/.test(tok.text) ? tok.xMid : prevX);
          else if (/\(GRAU CELSIUS\)|\(°C\)/.test(normUp)) samples.temp.push(/\d/.test(tok.text) ? tok.xMid : prevX);
          else if (/\(BPM\)/.test(normUp)) samples.fc.push(/\d/.test(tok.text) ? tok.xMid : prevX);
          else if (/\(MMHG\)/.test(normUp)) {
            if (/[\/\\|]/.test(tok.text) || (w > 0 && /[\/\\|]/.test(words[w - 1].text))) {
              samples.pa.push(/\d/.test(tok.text) ? tok.xMid : prevX);
            }
          } else if (/\(PERCENTAGEM\)|\(%\)/.test(normUp)) samples.spo2.push(/\d/.test(tok.text) ? tok.xMid : prevX);
          else if (/\(RPM\)/.test(normUp)) samples.fr.push(/\d/.test(tok.text) ? tok.xMid : prevX);
        }
      }
    }

    var centers = {};
    Object.keys(samples).forEach(function (k) {
      if (samples[k].length > 0) centers[k] = median(samples[k]);
    });
    return centers;
  }

  function nearestColumn(xMid, centers) {
    var keys = Object.keys(centers);
    var bestKey = null;
    var bestDist = Infinity;
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var d = Math.abs(xMid - centers[k]);
      if (d < bestDist) {
        bestDist = d;
        bestKey = k;
      }
    }
    return bestKey ? { key: bestKey, dist: bestDist } : null;
  }

  function parseOcrData(data) {
    var recon = reconstructRowsFromOcrData(data);
    var text = recon.text || '';
    var structuredRows = recon.rows || [];
    var centers = learnColumnCenters(structuredRows);
    var hasColumns = Object.keys(centers).length >= 3;

    var results = [];
    for (var i = 0; i < structuredRows.length; i++) {
      var row = structuredRows[i];
      var cleanedText = preCleanDateTimeTokens(row.text);
      if (!DATE_TOKEN_RE.test(cleanedText)) continue;
      var parsed = extractRecordFromSegment(cleanedText);

      if (parsed && hasColumns) {
        var missing = [];
        for (var f = 0; f < VITAL_FIELDS.length; f++) {
          if (parsed[VITAL_FIELDS[f]] === null) missing.push(VITAL_FIELDS[f]);
        }
        if (missing.length > 0) {
          for (var w = 0; w < row.words.length; w++) {
            var tok = row.words[w];
            if (DATE_TOKEN_RE.test(preCleanDateTimeTokens(tok.text))) continue;
            if (TIME_TOKEN_RE.test(tok.text)) continue;
            if (!/\d/.test(tok.text)) continue;
            var col = nearestColumn(tok.xMid, centers);
            if (!col || col.key === 'pam') continue;
            if (col.dist > 180) continue;

            var cleanTok = tok.text.replace(/,/g, '.').replace(/^[^0-9]+/, '').replace(/[^0-9./\\|]+$/, '');
            if (col.key === 'pa' && (parsed.pas === null || parsed.pad === null)) {
              var pair = cleanTok.match(/^(\d+(?:\.\d+)?)\s*[\/\\|lI]\s*(\d+(?:\.\d+)?)/);
              if (pair) {
                var cPas = recoverDroppedDecimal(pair[1], 'pas');
                var cPad = recoverDroppedDecimal(pair[2], 'pad');
                if (isPhysioValid('pas', cPas) && isPhysioValid('pad', cPad) && cPas > cPad) {
                  if (parsed.pas === null) parsed.pas = cPas;
                  if (parsed.pad === null) parsed.pad = cPad;
                }
              }
            } else if (col.key !== 'pa' && parsed[col.key] === null) {
              var singleMatch = cleanTok.match(/^(\d+(?:\.\d+)?)/);
              if (singleMatch) {
                var val = recoverDroppedDecimal(singleMatch[1], col.key);
                if (isPhysioValid(col.key, val)) {
                  parsed[col.key] = val;
                }
              }
            }
          }
        }
      }

      if (parsed && hasAnyVital(parsed)) {
        results.push(parsed);
      }
    }

    var fallback = parseVitalsText(text);
    if (results.length === 0 && fallback.length > 0) {
      results = fallback;
    } else if (fallback.length > results.length) {
      results = fallback;
    }

    results.sort(function (a, b) { return a.ts - b.ts; });
    return {
      readings: results,
      reconstructedText: text,
      skewSlope: recon.skewSlope || 0
    };
  }

  /* ================= #CONTROLES & #LAB EVOLUTION NOTE PARSER ================= */

  function getLabs() {
    if (root.SinaisVitais && root.SinaisVitais.Labs) {
      return root.SinaisVitais.Labs;
    }
    if (typeof require === 'function') {
      return require('./labs.js');
    }
    throw new Error('Labs module not loaded');
  }

  function inferYearInfo(rawText, referenceDate) {
    var s = String(rawText || '');
    var yearCounts = Object.create(null);
    var brYears = s.match(/\b\d{1,2}\/\d{1,2}\/(20\d{2})\b/g) || [];
    for (var i = 0; i < brYears.length; i++) {
      var m = brYears[i].match(/(20\d{2})$/);
      if (m) yearCounts[m[1]] = (yearCounts[m[1]] || 0) + 1;
    }
    var isoYears = s.match(/\b(20\d{2})-\d{1,2}-\d{1,2}\b/g) || [];
    for (var j = 0; j < isoYears.length; j++) {
      var m2 = isoYears[j].match(/^(20\d{2})/);
      if (m2) yearCounts[m2[1]] = (yearCounts[m2[1]] || 0) + 1;
    }

    var anchorYear = (referenceDate instanceof Date ? referenceDate.getFullYear() : new Date().getFullYear());
    var bestCount = 0;
    Object.keys(yearCounts).forEach(function (yStr) {
      var y = parseInt(yStr, 10);
      var cnt = yearCounts[yStr];
      if (cnt > bestCount || (cnt === bestCount && y > anchorYear)) {
        bestCount = cnt;
        anchorYear = y;
      }
    });

    // Check Dec/Jan rollover across date tokens in the note
    var hasLateYear = false;
    var hasEarlyYear = false;
    var dayMonthRe = /\b(\d{1,2})\/(\d{1,2})(?:\/(20\d{2}))?\b/g;
    var dm;
    while ((dm = dayMonthRe.exec(s)) !== null) {
      var month = parseInt(dm[2], 10);
      if (month >= 11 && month <= 12) hasLateYear = true;
      if (month >= 1 && month <= 2) hasEarlyYear = true;
    }

    return {
      anchorYear: anchorYear,
      hasRollover: hasLateYear && hasEarlyYear
    };
  }

  function parseDateOnly(dateStr, yearInfoOrDefault) {
    if (!dateStr) return null;
    var s = String(dateStr).trim().replace(/^[(\s]+|[)\s:]+$/g, '');
    var anchorYear;
    var hasRollover = false;
    if (yearInfoOrDefault && typeof yearInfoOrDefault === 'object') {
      anchorYear = yearInfoOrDefault.anchorYear;
      hasRollover = Boolean(yearInfoOrDefault.hasRollover);
    } else if (typeof yearInfoOrDefault === 'number') {
      anchorYear = yearInfoOrDefault;
    } else {
      anchorYear = new Date().getFullYear();
    }

    var day, month, year;
    var isoM = s.match(/^(20\d{2})-(\d{1,2})-(\d{1,2})$/);
    if (isoM) {
      year = parseInt(isoM[1], 10);
      month = parseInt(isoM[2], 10);
      day = parseInt(isoM[3], 10);
    } else {
      var fullM = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
      var shortM = !fullM ? s.match(/^(\d{1,2})[\/.\-](\d{1,2})$/) : null;
      if (fullM) {
        day = parseInt(fullM[1], 10);
        month = parseInt(fullM[2], 10);
        year = parseInt(fullM[3], 10);
        if (fullM[3].length === 2) year = 2000 + year;
      } else if (shortM) {
        day = parseInt(shortM[1], 10);
        month = parseInt(shortM[2], 10);
        year = (hasRollover && month >= 11) ? (anchorYear - 1) : anchorYear;
      } else {
        return null;
      }
    }

    if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
      return null;
    }
    var dt = new Date(year, month - 1, day, 12, 0, 0, 0);
    if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) {
      return null;
    }
    return {
      date: pad2(day) + '/' + pad2(month) + '/' + String(year),
      ts: dt.getTime()
    };
  }

  function parseMinMaxPair(aStr, bStr, isTemp) {
    var a = parseNumeric(aStr, isTemp);
    if (a === null) return null;
    if (bStr === undefined || bStr === null || bStr === '') {
      return { min: a, max: a };
    }
    var b = parseNumeric(bStr, isTemp);
    if (b === null) return { min: a, max: a };
    return { min: Math.min(a, b), max: Math.max(a, b) };
  }

  function hasAnyControlData(dc) {
    if (!dc) return false;
    return Boolean(
      dc.tempStatus !== null ||
      dc.tempPeak !== null ||
      dc.tempMin !== null ||
      dc.tempMax !== null ||
      dc.frStatus !== null ||
      dc.frMin !== null ||
      dc.frMax !== null ||
      dc.fcMin !== null ||
      dc.fcMax !== null ||
      dc.pasMin !== null ||
      dc.pasMax !== null ||
      dc.padMin !== null ||
      dc.padMax !== null ||
      dc.spo2Min !== null ||
      dc.spo2Max !== null ||
      (Array.isArray(dc.hgtEntries) && dc.hgtEntries.length > 0)
    );
  }

  function parseDailyControlLine(bodyText, dateInfo) {
    if (!dateInfo || !dateInfo.date) return null;
    var s = String(bodyText || '')
      .replace(/\*\*|__/g, '')
      .replace(/[\u2013\u2014\u2212]/g, '-')
      .replace(/(\d)\s*,\s*(\d)/g, '$1.$2')
      .trim();
    if (!s) return null;

    var up = s.toUpperCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    var dc = {
      date: dateInfo.date,
      ts: dateInfo.ts,
      tempStatus: null,
      tempPeak: null,
      tempMin: null,
      tempMax: null,
      frStatus: null,
      frMin: null,
      frMax: null,
      fcMin: null,
      fcMax: null,
      pasMin: null,
      pasMax: null,
      padMin: null,
      padMax: null,
      spo2Min: null,
      spo2Max: null,
      hgtEntries: []
    };

    // Temperature status & numeric values
    var peakMatch = up.match(/FEBRIL\s*\(?\s*(?:PICO\s*)?(\d{2}(?:\.\d+)?)\s*(?:°?\s*C|º?\s*C)?\s*\)?/);
    if (peakMatch) {
      dc.tempStatus = 'febril';
      dc.tempPeak = parseNumeric(peakMatch[1], true);
      dc.tempMax = dc.tempPeak;
    } else if (/\bAFEBRIL\b/.test(up)) {
      dc.tempStatus = 'afebril';
    } else if (/\bFEBRIL\b|\bSUBFEBRIL\b|\bHIPERTERMIA\b/.test(up)) {
      dc.tempStatus = 'febril';
    }

    var tempRangeM = up.match(/\b(?:TEMP(?:ERATURA)?|TAX)\s*\.?\s*[:=]?\s*(\d{2}(?:\.\d+)?)(?:\s*-\s*(\d{2}(?:\.\d+)?))?/);
    if (tempRangeM) {
      var tr = parseMinMaxPair(tempRangeM[1], tempRangeM[2], true);
      if (tr) {
        dc.tempMin = tr.min;
        dc.tempMax = tr.max;
        if (dc.tempPeak === null) dc.tempPeak = tr.max;
        if (dc.tempStatus === null) dc.tempStatus = tr.max >= 37.8 ? 'febril' : 'afebril';
      }
    }

    // Respiration status & numeric FR
    var frRangeM = up.match(/\bF\.?\s*R\.?\s*[:=]?\s*(\d{1,2})(?:\s*-\s*(\d{1,2}))?\s*(?:I?RPM)?/);
    if (frRangeM) {
      var frr = parseMinMaxPair(frRangeM[1], frRangeM[2], false);
      if (frr && frr.max <= 70) {
        dc.frMin = frr.min;
        dc.frMax = frr.max;
      }
    }
    if (/\bTAQUIPNEIC[AO]\b/.test(up)) {
      dc.frStatus = 'taquipneica';
    } else if (/\bEUPNEIC[AO]\b/.test(up)) {
      dc.frStatus = 'eupneica';
    } else if (dc.frMax !== null) {
      dc.frStatus = dc.frMax > 20 ? 'taquipneica' : 'eupneica';
    }

    // FC
    var fcM = up.match(/\bF\.?\s*C\.?\s*[:=]?\s*(\d{2,3})(?:\s*-\s*(\d{2,3}))?\s*(?:BPM)?/);
    if (fcM) {
      var fcr = parseMinMaxPair(fcM[1], fcM[2], false);
      if (fcr) {
        dc.fcMin = fcr.min;
        dc.fcMax = fcr.max;
      }
    }

    // PAS & PAD (handles "PAS: 130-150 MMHG", "PAS 140-120MMHG", "PAS 120")
    var pasM = up.match(/\bP\.?\s*A\.?\s*S\.?\s*[:=]?\s*(\d{2,3})(?:\s*-\s*(\d{2,3}))?\s*(?:MMHG)?/);
    if (pasM) {
      var pasr = parseMinMaxPair(pasM[1], pasM[2], false);
      if (pasr) {
        dc.pasMin = pasr.min;
        dc.pasMax = pasr.max;
      }
    }
    var padM = up.match(/\bP\.?\s*A\.?\s*D\.?\s*[:=]?\s*(\d{2,3})(?:\s*-\s*(\d{2,3}))?\s*(?:MMHG)?/);
    if (padM) {
      var padr = parseMinMaxPair(padM[1], padM[2], false);
      if (padr) {
        dc.padMin = padr.min;
        dc.padMax = padr.max;
      }
    }

    // Fallback PA 120/80 or PA 120x80 when PAS/PAD aren't separate
    if (dc.pasMin === null && dc.padMin === null) {
      var paM = up.match(/\bP\.?\s*A\.?\s*[:=]?\s*(\d{2,3})\s*[\/X×]\s*(\d{2,3})/);
      if (paM) {
        var cPas = parseNumeric(paM[1], false);
        var cPad = parseNumeric(paM[2], false);
        if (cPas !== null && cPad !== null) {
          dc.pasMin = cPas; dc.pasMax = cPas;
          dc.padMin = cPad; dc.padMax = cPad;
        }
      }
    }

    // SpO2
    var spo2M = up.match(/\b(?:SPO2|SAT(?:O2)?)\s*[:=]?\s*(\d{2,3})(?:\s*-\s*(\d{2,3}))?\s*%?/);
    if (spo2M) {
      var sp = parseMinMaxPair(spo2M[1], spo2M[2], false);
      if (sp) {
        dc.spo2Min = sp.min;
        dc.spo2Max = sp.max;
      }
    }

    // Optional HGT / Glicemia entries (e.g. "HGT 98 (06:00) / 172* (12:00)" or "HGT 110-165")
    var hgtSegM = s.match(/\b(?:HGT|GLIC(?:EMIA)?|DEXTRO)\s*[:=]?\s*([^|]+)/i);
    if (hgtSegM && hgtSegM[1] && !/^\s*-\s*$/.test(hgtSegM[1])) {
      var hgtPart = hgtSegM[1].trim();
      var timedRe = /(\d{2,3})\*?\s*\(\s*(\d{1,2}:\d{2})\s*\)/g;
      var tm;
      while ((tm = timedRe.exec(hgtPart)) !== null) {
        var hv = parseNumeric(tm[1], false);
        if (hv !== null) dc.hgtEntries.push({ value: hv, time: tm[2] });
      }
      if (dc.hgtEntries.length === 0) {
        var plainHgtM = hgtPart.match(/^(\d{2,3})\*?(?:\s*-\s*(\d{2,3})\*?)?/);
        if (plainHgtM) {
          var h1 = parseNumeric(plainHgtM[1], false);
          if (h1 !== null) dc.hgtEntries.push({ value: h1, time: '' });
          if (plainHgtM[2]) {
            var h2 = parseNumeric(plainHgtM[2], false);
            if (h2 !== null && h2 !== h1) dc.hgtEntries.push({ value: h2, time: '' });
          }
        }
      }
    }

    return hasAnyControlData(dc) ? dc : null;
  }

  var LAB_STOPWORDS = {
    BPM: true, MMHG: true, RPM: true, IRPM: true, MRPM: true,
    PAS: true, PAD: true, PAM: true, PA: true, FC: true, FR: true,
    SPO2: true, SAT: true, TEMP: true, TAX: true, PICO: true,
    DIA: true, HGT: true, DE: true, DO: true, DA: true, COM: true,
    POR: true, EM: true, NO: true, NA: true, AS: true, OS: true,
    AFEBRIL: true, FEBRIL: true, EUPNEICA: true, EUPNEICO: true
  };

  function parseLabLine(bodyText, dateInfo) {
    if (!dateInfo || !dateInfo.date) return null;
    var Labs = getLabs();
    var s = String(bodyText || '')
      .replace(/\*\*|__/g, '')
      .replace(/[\u00A0\t]+/g, ' ')
      .trim();
    if (!s) return null;

    var values = {};
    var notes = [];
    // Split on | or / (note: labs use / as field delimiter, e.g. "LEUCO 11470/ PLAQ 192800")
    var segments = s.split(/[|\/]+/);

    for (var i = 0; i < segments.length; i++) {
      var seg = segments[i].trim();
      if (!seg) continue;

      // 1. Check qualitative exam note first (e.g. "HEMOCULTURA Não houve crescimento")
      var qual = Labs.matchQualitativeLabel(seg);
      if (qual) {
        notes.push(qual);
        continue;
      }

      // 2. Scan all "KEY[:] VALUE" pairs inside segment (handles space-only lists like "HB 15,25 HT 44,31 RDW 11,90")
      var pairRe = /([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9.+-]{0,18})\s*[:=]?\s*(\d+(?:[.,]\d+)*)/g;
      var m;
      while ((m = pairRe.exec(seg)) !== null) {
        var rawKey = m[1];
        var rawVal = m[2];
        var resolved = Labs.resolveLabCode(rawKey);
        if (resolved) {
          var num = Labs.parseLabNumeric(rawVal, resolved);
          if (num !== null && Number.isFinite(num)) {
            values[resolved] = num;
          }
        } else {
          var folded = rawKey.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[.:]+$/g, '');
          if (/^[A-Z]{2,8}$/.test(folded) && !LAB_STOPWORDS[folded]) {
            var unkNum = Labs.parseLabNumeric(rawVal, folded);
            if (unkNum !== null && Number.isFinite(unkNum)) {
              values[folded] = unkNum;
            }
          }
        }
      }
    }

    if (Object.keys(values).length === 0 && notes.length === 0) {
      return null;
    }
    return {
      date: dateInfo.date,
      ts: dateInfo.ts,
      values: values,
      notes: notes
    };
  }

  function looksLikeControlLine(body) {
    return /\b(?:AFEBRIL|FEBRIL|EUPNEIC[AO]|TAQUIPNEIC[AO]|F\.?\s*C\.?|P\.?\s*A\.?\s*S|P\.?\s*A\.?\s*D|SPO2|BPM|MMHG|F\.?\s*R\.?)\b/i.test(body);
  }

  function looksLikeLabLine(body) {
    return /\b(?:HB|HGB|HT|HTC|HCT|RDW|LEUCO|LEUC|PLAQ|PLT|PCR|BT|BD|BI|TGO|TGP|AST|ALT|LDH|DHL|FA|GGT|CR|CREAT|UR|UREIA|NA|SODIO|K|POTASSIO|CL|CLORO|MG|MAGNESIO|AMILASE|LIPASE|ALB|RNI|INR|HEMOCULTURA|UROCULTURA|CULTURA)\b/i.test(body);
  }

  function mergeDailyControlInto(target, inc) {
    var keys = [
      'tempStatus', 'tempPeak', 'tempMin', 'tempMax',
      'frStatus', 'frMin', 'frMax',
      'fcMin', 'fcMax', 'pasMin', 'pasMax', 'padMin', 'padMax',
      'spo2Min', 'spo2Max'
    ];
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if ((target[k] === null || target[k] === undefined) && inc[k] !== null && inc[k] !== undefined) {
        target[k] = inc[k];
      }
    }
    if (Array.isArray(inc.hgtEntries) && inc.hgtEntries.length > 0) {
      if (!Array.isArray(target.hgtEntries)) target.hgtEntries = [];
      for (var h = 0; h < inc.hgtEntries.length; h++) {
        var entry = inc.hgtEntries[h];
        var dup = target.hgtEntries.some(function (x) { return x.value === entry.value && x.time === entry.time; });
        if (!dup) target.hgtEntries.push(entry);
      }
    }
  }

  function mergeLabInto(target, inc) {
    if (inc.values) {
      Object.keys(inc.values).forEach(function (k) {
        if ((target.values[k] === null || target.values[k] === undefined) && inc.values[k] !== null && inc.values[k] !== undefined && Number.isFinite(inc.values[k])) {
          target.values[k] = inc.values[k];
        }
      });
    }
    if (Array.isArray(inc.notes) && inc.notes.length > 0) {
      if (!Array.isArray(target.notes)) target.notes = [];
      for (var n = 0; n < inc.notes.length; n++) {
        var note = inc.notes[n];
        var exists = target.notes.some(function (x) {
          return x.label === note.label && x.text.toLowerCase() === note.text.toLowerCase();
        });
        if (!exists) target.notes.push(note);
      }
    }
  }

  function parseEvolutionNote(rawText, options) {
    var raw = String(rawText || '')
      .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
      .replace(/[\u2028\u2029]/g, '\n')
      .replace(/\u00A0/g, ' ')
      .trim();
    if (!raw) {
      return { readings: [], dailyControls: [], labs: [], mode: 'empty' };
    }
    var opts = options || {};
    var yearInfo = inferYearInfo(raw, opts.referenceDate);

    // Quick path: JSON array/object
    var jsonRows = tryParseJsonVitals(raw);
    if (jsonRows && jsonRows.length > 0) {
      return { readings: jsonRows, dailyControls: [], labs: [], mode: 'hourly' };
    }

    var prepared = raw
      .replace(/\r\n?/g, '\n')
      .replace(/([^\n])\s*(#+\s*(?:CONTROLES?|SINAIS\s*VITAIS|SSVV|LAB(?:ORAT[OÓ]RIO)?|EXAMES?(?:\s*LAB(?:ORATORIAIS)?)?)\b)/gi, '$1\n$2')
      .replace(/([^\n])\s+(\(\s*(?:20\d{2}-\d{1,2}-\d{1,2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\s*\)\s*[:\-–—]?)/g, '$1\n$2');

    var lines = prepared.split('\n');
    var section = null; // 'controles' | 'lab' | null
    var sawSectionHeader = false;
    var dailyControlsMap = Object.create(null);
    var dailyControls = [];
    var labsMap = Object.create(null);
    var labs = [];
    var hourlyLines = [];

    var lineDateOnlyRe = /^\s*(?:[-*•]\s+)?[\[(]?\s*((?:20\d{2}-\d{1,2}-\d{1,2})|(?:\d{1,2}[\/.\-]\d{1,2}(?:[\/.\-]\d{2,4})?))\s*[\])]?\s*(?:[:\-–—]\s*|\s+)(.+)$/;
    var hasTimeAfterDateRe = /^(?:20\d{2}-\d{1,2}-\d{1,2}|\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})\s*(?:[Tt]|[àa]s\b|[-—,|])?\s*[0-2]?\d\s*(?:[:;.,]|h)\s*[0-5]\d\b/i;
    var inlineDateStartRe = /^[\[(]?\s*(?:20\d{2}-\d{1,2}-\d{1,2}|\d{1,2}[\/.\-]\d{1,2})/;

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;

      // Section headers (supports standalone and inline trailing content like "# CONTROLES (11/12): ...")
      var cleanHdr = line.replace(/\*\*|__/g, '').trim();
      var ctrlHdrM = cleanHdr.match(/^(#+)?\s*(?:CONTROLES?|SINAIS\s*VITAIS|SSVV)\b\s*:?\s*(.*)$/i);
      if (ctrlHdrM && (ctrlHdrM[1] || !ctrlHdrM[2] || inlineDateStartRe.test(ctrlHdrM[2]))) {
        section = 'controles';
        sawSectionHeader = true;
        if (!ctrlHdrM[2]) continue;
        line = ctrlHdrM[2].trim();
      } else {
        var labHdrM = cleanHdr.match(/^(#+)?\s*(?:LAB(?:ORAT[OÓ]RIO)?|EXAMES?(?:\s*LAB(?:ORATORIAIS)?)?)\b\s*:?\s*(.*)$/i);
        if (labHdrM && (labHdrM[1] || !labHdrM[2] || inlineDateStartRe.test(labHdrM[2]))) {
          section = 'lab';
          sawSectionHeader = true;
          if (!labHdrM[2]) continue;
          line = labHdrM[2].trim();
        }
      }

      // Check if line starts with a full date + time (hourly vital reading)
      var strippedStart = line.replace(/^\s*(?:[-*•]\s+)?\**\s*/, '');
      if (hasTimeAfterDateRe.test(strippedStart)) {
        hourlyLines.push(line);
        continue;
      }

      // Check if line starts with date-only pattern: "(11/12): ...", "(14/12/2026): ...", "11/12: ..."
      var m = line.replace(/\*\*|__/g, '').match(lineDateOnlyRe);
      if (m) {
        var dateToken = m[1];
        var body = m[2].trim();
        var isCtrl = section === 'controles';
        var isLab = section === 'lab';

        // If no header yet (or line looks strongly like the other category), auto-detect safely
        if (!isCtrl && !isLab) {
          var ctrlScore = looksLikeControlLine(body) ? 1 : 0;
          var labScore = looksLikeLabLine(body) ? 1 : 0;
          if (ctrlScore && !labScore) isCtrl = true;
          else if (labScore && !ctrlScore) isLab = true;
          else if (ctrlScore && labScore) {
            isCtrl = /\b(?:AFEBRIL|FEBRIL|BPM|MMHG|SPO2)\b/i.test(body);
            isLab = !isCtrl;
          }
        }

        var dateInfo = parseDateOnly(dateToken, yearInfo);
        if (dateInfo && isCtrl) {
          var dc = parseDailyControlLine(body, dateInfo);
          if (dc) {
            if (!dailyControlsMap[dc.date]) {
              dailyControlsMap[dc.date] = dc;
              dailyControls.push(dc);
            } else {
              mergeDailyControlInto(dailyControlsMap[dc.date], dc);
            }
            continue;
          }
        }
        if (dateInfo && isLab) {
          var lab = parseLabLine(body, dateInfo);
          if (lab) {
            if (!labsMap[lab.date]) {
              labsMap[lab.date] = lab;
              labs.push(lab);
            } else {
              mergeLabInto(labsMap[lab.date], lab);
            }
            continue;
          }
        }
      }

      // Otherwise keep line in hourly bucket (could be table/bullet list/EMR text)
      hourlyLines.push(line);
    }

    var readings = [];
    if (dailyControls.length === 0 && labs.length === 0 && !sawSectionHeader) {
      // Pure hourly/table/Gemini/EMR input — delegate completely for 100% backward compatibility
      readings = parseVitalsText(raw);
    } else if (hourlyLines.length > 0) {
      readings = parseVitalsText(hourlyLines.join('\n'));
    }

    readings.sort(function (a, b) { return a.ts - b.ts; });
    dailyControls.sort(function (a, b) { return a.ts - b.ts; });
    labs.sort(function (a, b) { return a.ts - b.ts; });

    var mode = 'mixed';
    if (dailyControls.length > 0 && labs.length === 0 && readings.length === 0) mode = 'controles';
    else if (labs.length > 0 && dailyControls.length === 0 && readings.length === 0) mode = 'lab';
    else if (readings.length > 0 && dailyControls.length === 0 && labs.length === 0) mode = 'hourly';

    return {
      readings: readings,
      dailyControls: dailyControls,
      labs: labs,
      mode: mode
    };
  }

  var api = {
    VITAL_FIELDS: VITAL_FIELDS,
    INT_FIELDS: INT_FIELDS,
    parseNumeric: parseNumeric,
    recoverDroppedDecimal: recoverDroppedDecimal,
    parseDateTime: parseDateTime,
    parseCanonicalDateTime: parseCanonicalDateTime,
    parseDateOnly: parseDateOnly,
    inferYearInfo: inferYearInfo,
    dateKeyFromDatetime: dateKeyFromDatetime,
    timePartFromDatetime: timePartFromDatetime,
    formatTempPt: formatTempPt,
    formatTempInput: formatTempInput,
    formatIntOrNum: formatIntOrNum,
    normalizeReadingFields: normalizeReadingFields,
    hasAnyVital: hasAnyVital,
    getReadingWarnings: getReadingWarnings,
    extractWordsFromOcrData: extractWordsFromOcrData,
    reconstructRowsFromOcrData: reconstructRowsFromOcrData,
    reconstructLinesFromOcrData: reconstructLinesFromOcrData,
    parseVitalsText: parseVitalsText,
    parseDailyControlLine: parseDailyControlLine,
    parseLabLine: parseLabLine,
    parseEvolutionNote: parseEvolutionNote,
    parseOcrData: parseOcrData
  };

  root.SinaisVitais = root.SinaisVitais || {};
  root.SinaisVitais.Parser = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
