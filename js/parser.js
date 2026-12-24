(function (root) {
  'use strict';

  var VITAL_FIELDS = ['glicemia', 'temp', 'fc', 'pas', 'pad', 'spo2', 'fr'];
  var INT_FIELDS = ['glicemia', 'fc', 'pas', 'pad', 'spo2', 'fr'];

  var DATE_TOKEN_RE = /\b(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{2,4})\b/;
  var TIME_TOKEN_RE = /\b(\d{1,2})\s*:\s*(\d{2})(?:\s*:\s*\d{2})?\b/;
  var UNIT_HINT_RE = /\(\s*(?:MG\s*[\/\\|I1]?\s*D[L1I]|GRAUS?\s+CELS[I1L]U[S5]?|°\s*C|º\s*C|[B8]PM|MM\s*H[G608Q]|PORCENTAGEM|PERCENTA[G6]E[MN]|PERCENT|RP[MN]|%)\s*\)|MG\s*\/\s*DL|GRAUS?|CELS[I1L]U[S5]?|MMHG|PERCENTA[G6]E[MN]|PORCENTAGEM|\bBPM\b|\bRPM\b/i;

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

  function parseDateTime(dateStr, timeStr) {
    if (!dateStr || !timeStr) return null;
    var dm = String(dateStr).trim().match(/^(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{2,4})$/);
    var tm = String(timeStr).trim().match(/^(\d{1,2})\s*:\s*(\d{2})(?:\s*:\s*(\d{2}))?$/);
    if (!dm || !tm) return null;

    var day = parseInt(dm[1], 10);
    var month = parseInt(dm[2], 10);
    var year = parseInt(dm[3], 10);
    if (dm[3].length === 2) {
      year = 2000 + year;
    }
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
    var s = String(str).trim();
    var m = s.match(/(\d{1,2}\s*[\/.\-]\s*\d{1,2}\s*[\/.\-]\s*\d{2,4})\D{0,10}(\d{1,2}\s*:\s*\d{2}(?:\s*:\s*\d{2})?)/);
    if (!m) return null;
    return parseDateTime(m[1], m[2]);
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
    var out = {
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
    return out;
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

  function extractWordsFromOcrData(data) {
    if (!data) return [];
    if (Array.isArray(data.words) && data.words.length > 0) {
      return data.words;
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
            var line = lines[l];
            var words = (line && Array.isArray(line.words)) ? line.words : [];
            for (var w = 0; w < words.length; w++) {
              collected.push(words[w]);
            }
          }
        }
      }
    }
    if (collected.length > 0) return collected;
    if (Array.isArray(data.lines)) {
      for (var i = 0; i < data.lines.length; i++) {
        var ln = data.lines[i];
        if (ln && Array.isArray(ln.words)) {
          for (var j = 0; j < ln.words.length; j++) {
            collected.push(ln.words[j]);
          }
        }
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

  function countUnitTokens(words) {
    var count = 0;
    for (var i = 0; i < words.length; i++) {
      var t = String(words[i].text || '').toUpperCase();
      if (/MG\s*[\/\\|I1]?\s*D[L1I]|GRAUS?|CELS[I1L]U[S5]?|\bBPM\b|MM\s*H[G608Q]|PORCENTAGEM|PERCENTA[G6]E[MN]|PERCENT|\bRP[MN]\b|\(\s*°?\s*C\s*\)|\(\s*%\s*\)/.test(t)) {
        count++;
      }
    }
    return count;
  }

  function isUnitOnlyRow(rowWords) {
    var joined = rowWords.map(function (w) { return w.text; }).join(' ');
    if (DATE_TOKEN_RE.test(joined)) return false;
    var units = countUnitTokens(rowWords);
    return units >= 2;
  }

  function groupUnitChunks(rowWords) {
    var chunks = [];
    for (var i = 0; i < rowWords.length; i++) {
      var w = rowWords[i];
      var up = String(w.text || '').toUpperCase();
      if (TIME_TOKEN_RE.test(up)) {
        chunks.push({ type: 'time', text: w.text, xMid: w.xMid });
        continue;
      }
      if (/GRAUS?/.test(up) && i + 1 < rowWords.length && /CELS[I1L]U[S5]?/.test(String(rowWords[i + 1].text || '').toUpperCase())) {
        var next = rowWords[i + 1];
        chunks.push({
          type: 'unit',
          text: w.text + ' ' + next.text,
          xMid: (w.x0 + next.x1) / 2
        });
        i++;
        continue;
      }
      if (UNIT_HINT_RE.test(up)) {
        chunks.push({ type: 'unit', text: w.text, xMid: w.xMid });
      }
    }
    return chunks;
  }

  function verticalOverlapRatio(a, b) {
    var top = Math.max(a.y0, b.y0);
    var bot = Math.min(a.y1, b.y1);
    var overlap = Math.max(0, bot - top);
    var minH = Math.max(1, Math.min(a.h, b.h));
    return overlap / minH;
  }

  function reconstructLinesFromOcrData(data) {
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
      return (data && typeof data.text === 'string') ? data.text : '';
    }

    var heights = words.map(function (w) { return w.h; });
    var medH = Math.max(8, Math.min(120, median(heights)));
    var yTol = Math.max(medH * 0.65, 8);

    words.sort(function (a, b) {
      if (a.yMid !== b.yMid) return a.yMid - b.yMid;
      return a.x0 - b.x0;
    });

    var rows = [];
    for (var k = 0; k < words.length; k++) {
      var word = words[k];
      var bestRow = null;
      var bestDist = Infinity;
      for (var r = rows.length - 1; r >= 0; r--) {
        var row = rows[r];
        var dist = Math.abs(word.yMid - row.yMid);
        var hasOverlap = verticalOverlapRatio(word, row) >= 0.35;
        if (dist <= yTol || hasOverlap) {
          if (dist < bestDist) {
            bestDist = dist;
            bestRow = row;
          }
        } else if (word.yMid - row.yMid > yTol * 2.5) {
          break;
        }
      }
      if (bestRow) {
        bestRow.words.push(word);
        var n = bestRow.words.length;
        bestRow.yMid = bestRow.yMid + (word.yMid - bestRow.yMid) / n;
        bestRow.y0 = Math.min(bestRow.y0, word.y0);
        bestRow.y1 = Math.max(bestRow.y1, word.y1);
        bestRow.h = bestRow.y1 - bestRow.y0;
      } else {
        rows.push({
          words: [word],
          yMid: word.yMid,
          y0: word.y0,
          y1: word.y1,
          h: word.h
        });
      }
    }

    rows.sort(function (a, b) { return a.yMid - b.yMid; });
    for (var ri = 0; ri < rows.length; ri++) {
      rows[ri].words.sort(function (a, b) { return a.x0 - b.x0; });
    }

    // Rescue 2-line wrapped cells: attach unit-only row i+1 tokens to nearest xMid token on row i
    var mergedLines = [];
    for (var idx = 0; idx < rows.length; idx++) {
      var cur = rows[idx];
      var nxt = idx + 1 < rows.length ? rows[idx + 1] : null;
      if (nxt && (nxt.yMid - cur.yMid) <= medH * 3.0 && isUnitOnlyRow(nxt.words)) {
        var curTokens = cur.words.map(function (w) {
          return { text: w.text, xMid: w.xMid, suffix: '' };
        });
        var chunks = groupUnitChunks(nxt.words);
        for (var c = 0; c < chunks.length; c++) {
          var ch = chunks[c];
          if (ch.type === 'time') {
            var dateIdx = -1;
            for (var d = 0; d < curTokens.length; d++) {
              if (DATE_TOKEN_RE.test(curTokens[d].text)) {
                dateIdx = d;
                break;
              }
            }
            if (dateIdx >= 0) {
              curTokens[dateIdx].suffix = curTokens[dateIdx].suffix + ' ' + ch.text;
              continue;
            }
          }
          // Pair unit token to nearest value token (preferring tokens containing digits)
          var bestIdx = -1;
          var bestX = Infinity;
          for (var t = 0; t < curTokens.length; t++) {
            if (!/\d/.test(curTokens[t].text)) continue;
            if (DATE_TOKEN_RE.test(curTokens[t].text)) continue;
            var dx = Math.abs(curTokens[t].xMid - ch.xMid);
            if (dx < bestX) {
              bestX = dx;
              bestIdx = t;
            }
          }
          if (bestIdx >= 0) {
            curTokens[bestIdx].suffix = curTokens[bestIdx].suffix + ' ' + ch.text;
          }
        }
        mergedLines.push(curTokens.map(function (tok) { return tok.text + tok.suffix; }).join(' '));
        idx++; // skip consumed unit row
      } else {
        mergedLines.push(cur.words.map(function (w) { return w.text; }).join(' '));
      }
    }

    return mergedLines.join('\n');
  }

  function normalizeTextForParsing(rawText) {
    return String(rawText || '')
      .replace(/\r\n?/g, '\n')
      .replace(/[\u00A0\t]+/g, ' ')
      .replace(/[\u2044\u2215\uFF0F]/g, '/')
      .replace(/[\uFF1A]/g, ':')
      .replace(/[\u2013\u2014\u2212]/g, '-')
      .replace(/[\uFF08]/g, '(')
      .replace(/[\uFF09]/g, ')');
  }

  function normalizeOcrQuirks(str) {
    var s = String(str || '').toUpperCase();
    // Replace decimal commas with dots
    s = s.replace(/(\d)\s*,\s*(\d)/g, '$1.$2');
    // Normalize brackets around unit-like text
    s = s.replace(/[\[{]\s*([^\]})]{1,22}?)\s*[\]}]/g, '($1)');
    // Fix common OCR typos in unit labels
    s = s.replace(/MG\s*[\/\\|I1]\s*D[L1I]/g, 'MG/DL');
    s = s.replace(/GRAUS?\s+CELS[I1L]U[S5]?/g, 'GRAU CELSIUS');
    s = s.replace(/GRAUS?\s*CELSIUS/g, 'GRAU CELSIUS');
    s = s.replace(/PORCENTAGEM|PERCENTA[G6]E[MN]|PERCENT\b/g, 'PERCENTAGEM');
    s = s.replace(/MM\s*H[G608Q]/g, 'MMHG');
    s = s.replace(/\(\s*[B8]PM\s*\)/g, '(BPM)');
    s = s.replace(/\(\s*RP[MN]\s*\)/g, '(RPM)');
    // Also tolerate missing space before paren or stray spaces inside parens
    s = s.replace(/\(\s*MG\s*\/\s*DL\s*\)/g, '(MG/DL)');
    s = s.replace(/\(\s*GRAU\s+CELSIUS\s*\)/g, '(GRAU CELSIUS)');
    s = s.replace(/\(\s*MMHG\s*\)/g, '(MMHG)');
    s = s.replace(/\(\s*PERCENTAGEM\s*\)/g, '(PERCENTAGEM)');
    s = s.replace(/\(\s*°\s*C\s*\)|\(\s*º\s*C\s*\)/g, '(°C)');
    s = s.replace(/\(\s*%\s*\)/g, '(%)');
    // Normalize OCR spaces around slash in BP values (e.g. "120 / 80 (MMHG)")
    s = s.replace(/(\d+(?:\.\d+)?)\s*[/\\|]\s*(\d+(?:\.\d+)?)\s*\(MMHG\)/g, '$1/$2 (MMHG)');
    return s;
  }

  function extractRecordFromSegment(segment) {
    var dateMatch = segment.match(DATE_TOKEN_RE);
    if (!dateMatch) return null;

    var afterDateIdx = dateMatch.index + dateMatch[0].length;
    var restAfterDate = segment.slice(afterDateIdx);
    var timeMatch = restAfterDate.match(/^[^0-9A-Za-z]{0,10}(\d{1,2}\s*:\s*\d{2}(?:\s*:\s*\d{2})?)/);
    var fullDtRangeStart = dateMatch.index;
    var fullDtRangeEnd = afterDateIdx;

    if (!timeMatch) {
      // Allow a slightly broader search within the first ~30 chars (e.g. stray icon word/letter)
      var nearTime = restAfterDate.slice(0, 32).match(/\b(\d{1,2}\s*:\s*\d{2}(?:\s*:\s*\d{2})?)\b/);
      if (nearTime) {
        timeMatch = nearTime;
        fullDtRangeEnd = afterDateIdx + nearTime.index + nearTime[0].length;
      }
    } else {
      fullDtRangeEnd = afterDateIdx + timeMatch[0].length;
    }

    if (!timeMatch) return null;
    var parsedDt = parseDateTime(dateMatch[0], timeMatch[1]);
    if (!parsedDt) return null;

    var working = segment.slice(0, fullDtRangeStart) + ' ' + segment.slice(fullDtRangeEnd);
    var norm = normalizeOcrQuirks(working);

    var glicMatch = norm.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*\(MG\/DL\)/);
    var tempMatch = norm.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*\(GRAU CELSIUS\)/);
    if (!tempMatch) {
      tempMatch = norm.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*\(°C\)/);
    }
    var fcMatch = norm.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*\(BPM\)/);
    var bpMatch = norm.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)\s*\(MMHG\)/);
    var spo2Match = norm.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*\(PERCENTAGEM\)/);
    if (!spo2Match) {
      spo2Match = norm.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*\(%\)/);
    }
    var frMatch = norm.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*\(RPM\)/);

    var reading = {
      datetime: parsedDt.datetime,
      ts: parsedDt.ts,
      glicemia: glicMatch ? parseNumeric(glicMatch[1], false) : null,
      temp: tempMatch ? parseNumeric(tempMatch[1], true) : null,
      fc: fcMatch ? parseNumeric(fcMatch[1], false) : null,
      pas: bpMatch ? parseNumeric(bpMatch[1], false) : null,
      pad: bpMatch ? parseNumeric(bpMatch[2], false) : null,
      spo2: spo2Match ? parseNumeric(spo2Match[1], false) : null,
      fr: frMatch ? parseNumeric(frMatch[1], false) : null
    };

    if (!hasAnyVital(reading)) return null;
    return reading;
  }

  function parseVitalsText(rawText) {
    var normalized = normalizeTextForParsing(rawText);
    if (!normalized.trim()) return [];

    // Split lines that contain multiple dates before each DD/MM/AAAA occurrence
    var rawLines = normalized.split('\n');
    var chunks = [];
    var splitRe = /(?=\b\d{1,2}\s*[\/.\-]\s*\d{1,2}\s*[\/.\-]\s*\d{2,4}\b)/;

    for (var i = 0; i < rawLines.length; i++) {
      var line = rawLines[i].trim();
      if (!line) continue;
      var parts = line.split(splitRe);
      for (var p = 0; p < parts.length; p++) {
        var part = parts[p].trim();
        if (part) chunks.push(part);
      }
    }

    // Group into logical records: each date starts a new record; lines without date append to current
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
      // Header lines before the first date are intentionally ignored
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

  var api = {
    VITAL_FIELDS: VITAL_FIELDS,
    INT_FIELDS: INT_FIELDS,
    parseNumeric: parseNumeric,
    parseDateTime: parseDateTime,
    parseCanonicalDateTime: parseCanonicalDateTime,
    dateKeyFromDatetime: dateKeyFromDatetime,
    timePartFromDatetime: timePartFromDatetime,
    formatTempPt: formatTempPt,
    formatTempInput: formatTempInput,
    formatIntOrNum: formatIntOrNum,
    normalizeReadingFields: normalizeReadingFields,
    hasAnyVital: hasAnyVital,
    getReadingWarnings: getReadingWarnings,
    extractWordsFromOcrData: extractWordsFromOcrData,
    reconstructLinesFromOcrData: reconstructLinesFromOcrData,
    parseVitalsText: parseVitalsText
  };

  root.SinaisVitais = root.SinaisVitais || {};
  root.SinaisVitais.Parser = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
