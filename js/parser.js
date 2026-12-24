(function (root) {
  'use strict';

  var VITAL_FIELDS = ['glicemia', 'temp', 'fc', 'pas', 'pad', 'spo2', 'fr'];
  var INT_FIELDS = ['glicemia', 'fc', 'pas', 'pad', 'spo2', 'fr'];

  var DATE_TOKEN_RE = /\b(\d{1,2})\s*[\/\\|.\-]\s*(\d{1,2})\s*[\/\\|.\-]\s*(\d{2,4})\b/;
  var GLUED_DATE_RE = /\b([0-3O]\d)\s*[\/\\|]\s*([01O]\d)[1Il|](\d{4})\b/;
  var TIME_TOKEN_RE = /\b([0-2O]?\d)\s*[:;.,]\s*([0-5O]\d)(?:\s*[:;.,]\s*\d{2})?\b/;
  var UNIT_HINT_RE = /\(?\s*(?:M[G6Q]\s*[\/\\|I1l.,]?\s*[D0O][L1I]|GRAUS?\s*C[E3]L[S5$][I1L!|N]*U?[S5$]?|C[E3]L[S5$][I1L!|N]*U?[S5$]?|°\s*C|º\s*C|[B83]P[MN]|[MN]{1,2}\s*[HN][G6089QO]|P[E3O]RC[E3]NT[A4]?[G6C]?[E3B]?[MNW]?|PORCENTAGEM|R[PF][MN]|%)\s*\)?/i;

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

  function preCleanDateTimeTokens(text) {
    var s = String(text || '');
    // Recover 10-char glued slash error like "24/1212026" -> "24/12/2026"
    s = s.replace(/\b([0-3O]\d)\s*[\/\\|]\s*([01O]\d)[1Il|](\d{4})\b/g, '$1/$2/$3');
    // Fix O/l/I inside date tokens
    s = s.replace(/\b([0-3Oo]?\d)\s*[\/\\|.\-]\s*([01Oo]?\d)\s*[\/\\|.\-]\s*(2[0Oo]\d{2}|\d{2})\b/g, function (_, d, m, y) {
      return fixDigitConfusions(d) + '/' + fixDigitConfusions(m) + '/' + fixDigitConfusions(y);
    });
    return s;
  }

  function parseDateTime(dateStr, timeStr) {
    if (!dateStr || !timeStr) return null;
    var ds = fixDigitConfusions(String(dateStr).trim());
    var ts = fixDigitConfusions(String(timeStr).trim());
    var dm = ds.match(/^(\d{1,2})\s*[\/\\|.\-]\s*(\d{1,2})\s*[\/\\|.\-]\s*(\d{2,4})$/);
    var tm = ts.match(/^(\d{1,2})\s*[:;.,\s]\s*(\d{2})(?:\s*[:;.,]\s*(\d{2}))?$/);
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
    var s = preCleanDateTimeTokens(String(str).trim());
    var m = s.match(/(\d{1,2}\s*[\/\\|.\-]\s*\d{1,2}\s*[\/\\|.\-]\s*\d{2,4})\D{0,10}(\d{1,2}\s*[:;.,]\s*\d{2}(?:\s*[:;.,]\s*\d{2})?)/);
    if (!m) {
      m = s.match(/(\d{1,2}\s*[\/\\|.\-]\s*\d{1,2}\s*[\/\\|.\-]\s*\d{2,4})\s+([0-2]\d)\s+([0-5]\d)\b/);
      if (!m) return null;
      return parseDateTime(m[1], m[2] + ':' + m[3]);
    }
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
    // Fallback: pairwise adjacent words at similar height (handles PSM 11 where lines have 1 word)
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
      if (/M[G6Q]\s*[\/\\|I1l.,]?\s*[D0O][L1I]|GRAUS?|C[E3]L[S5$][I1L!|N]*U?[S5$]?|\b[B83]P[MN]\b|[MN]{1,2}\s*[HN][G6089QO]|P[E3O]RC[E3]NT|PORCENTAGEM|\bR[PF][MN]\b|\(\s*°?\s*C\s*\)|\(\s*%\s*\)/.test(t)) {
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

    // Rescue 2-line wrapped cells: attach unit-only row i+1 tokens to nearest value token on row i
    var structuredRows = [];
    for (var idx = 0; idx < rows.length; idx++) {
      var cur = rows[idx];
      var nxt = idx + 1 < rows.length ? rows[idx + 1] : null;
      if (nxt && (nxt.yAdj - cur.yAdj) <= medH * 3.2 && isUnitOnlyRow(nxt.words)) {
        var curTokens = cur.words.map(function (w) {
          return { text: w.text, x0: w.x0, x1: w.x1, xMid: w.xMid, suffix: '', origWord: w };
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
          // Prefer numeric value tokens aligned on left-edge (x0) or xMid; skip single-digit icon noise (e.g. "4" from ▲)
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
            // Penalize stray single-digit icon reads like "4" / "1"
            if (/^\D*\d\D*$/.test(tok.text)) score += medH * 6;
            // Slightly prefer slash-separated tokens for (MMHG) when close
            if (isMmhg && /[\/\\|]/.test(tok.text)) score -= medH * 1.2;
            // Never jump way across another column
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
          return {
            text: tok.text + tok.suffix,
            x0: tok.x0,
            x1: tok.x1,
            xMid: tok.xMid
          };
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
    // Replace decimal commas between digits with dots
    s = s.replace(/(\d)\s*,\s*(\d)/g, '$1.$2');
    // Normalize brackets around unit-like text
    s = s.replace(/[\[{<]\s*([^\]})>]{1,24}?)\s*[\]}>]/g, '($1)');
    // Fix common OCR unit labels even when parentheses are missing or fused with icon letters
    // 1. MG/DL
    s = s.replace(/[\(\[|Il1]?\s*M[G6Q]\s*[\/\\|I1l.,]?\s*[D0O][L1I]\s*[\)\]|Il]?/g, ' (MG/DL) ');
    // 2. GRAU CELSIUS
    s = s.replace(/[\(\[|Il1]?\s*GRAUS?\s*C[E3]L[S5$][I1L!|N]*U?[S5$]?\s*[\)\]|Il]?/g, ' (GRAU CELSIUS) ');
    s = s.replace(/\(\s*CELSIUS\s*\)/g, ' (GRAU CELSIUS) ');
    // 3. PERCENTAGEM (separate fused trailing junk like "PERCENTAGEMNL6.0" -> "(PERCENTAGEM) NL6.0")
    s = s.replace(/[\(\[|Il1]?\s*(?:PORCENTAGEM|P[E3O]RC[E3]NT[A4]?[G6C]?[E3B]?[MNW]?)\s*[\)\]|]?/g, ' (PERCENTAGEM) ');
    // 4. MMHG
    s = s.replace(/[\(\[|Il1]?\s*(?:MM|MN|NM)\s*[HN][G6089QO]\s*[\)\]|Il]?/g, ' (MMHG) ');
    // 5. BPM
    s = s.replace(/[\(\[|Il1]?\s*[B83]P[MN]\s*[\)\]|Il]?/g, ' (BPM) ');
    // 6. RPM
    s = s.replace(/[\(\[|Il1]?\s*R[PF][MN]\s*[\)\]|Il]?/g, ' (RPM) ');
    // 7. Fallback °C and %
    s = s.replace(/\(\s*°\s*C\s*\)|\(\s*º\s*C\s*\)/g, ' (°C) ');
    s = s.replace(/\(\s*%\s*\)/g, ' (%) ');
    // Collapse double parens/whitespace created by replacements
    s = s.replace(/\(\s*\(/g, '(').replace(/\)\s*\)/g, ')');
    s = s.replace(/\s+/g, ' ').trim();
    // Clean single stray letter/symbol icon glued immediately before >=2 digits right before a unit
    s = s.replace(/(?:^|\s)[A-Z](?=\d{2,}(?:\.\d+)?\s*\((?:MG\/DL|GRAU CELSIUS|BPM|MMHG|PERCENTAGEM|RPM|°C|%)\))/g, ' ');
    // Repair space-split decimal in temperature right before (GRAU CELSIUS): "36 5 (GRAU CELSIUS)" -> "36.5 (GRAU CELSIUS)"
    s = s.replace(/(?:^|[^\d.])(\d{2})\s+(\d)\s*\(GRAU CELSIUS\)/g, ' $1.$2 (GRAU CELSIUS)');
    // Normalize OCR separators around slash in BP values (e.g. "120 / 80 (MMHG)", "120 | 80 (MMHG)", "120 l 80 (MMHG)")
    s = s.replace(/(\d+(?:\.\d+)?)\s*[\/\\|lI]\s*(\d+(?:\.\d+)?)\s*\(MMHG\)/g, '$1/$2 (MMHG)');
    return s.replace(/\s+/g, ' ').trim();
  }

  function extractRecordFromSegment(segment) {
    var cleanedSeg = preCleanDateTimeTokens(segment);
    var dateMatch = cleanedSeg.match(DATE_TOKEN_RE);
    if (!dateMatch) return null;

    var afterDateIdx = dateMatch.index + dateMatch[0].length;
    var restAfterDate = cleanedSeg.slice(afterDateIdx);
    var fullDtRangeStart = dateMatch.index;
    var fullDtRangeEnd = afterDateIdx;
    var timeStr = null;

    // 1. Direct time with separator (: ; . ,)
    var timeMatch = restAfterDate.match(/^[^0-9A-Za-z]{0,10}([0-2Oo]?\d\s*[:;.,]\s*[0-5Oo]\d(?:\s*[:;.,]\s*\d{2})?)/);
    if (timeMatch) {
      timeStr = timeMatch[1];
      fullDtRangeEnd = afterDateIdx + timeMatch[0].length;
    } else {
      // 2. Broader search within first ~32 chars (stray icon word/letter between date and time)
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
    var norm = normalizeOcrQuirks(working);

    var glicMatch = norm.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*\(MG\/DL\)/);
    var tempMatch = norm.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*\(GRAU CELSIUS\)/);
    if (!tempMatch) {
      tempMatch = norm.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*\(°C\)/);
    }
    var fcMatch = norm.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*\(BPM\)/);

    // BP: slash-separated pair before (MMHG), or fallback space-separated pair when pas > pad (ignores single-value P.A.M.)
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

    // FR: normal match before (RPM), plus recovery if "PERCENTAGEM" fused with icon + "16.0" -> "NL6.0" / "I6.0"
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

    if (!hasAnyVital(reading)) return null;
    return reading;
  }

  function parseVitalsText(rawText) {
    var normalized = normalizeTextForParsing(rawText);
    if (!normalized.trim()) return [];

    // Pre-clean glued dates before splitting lines
    normalized = preCleanDateTimeTokens(normalized);

    var rawLines = normalized.split('\n');
    var chunks = [];
    var splitRe = /(?=\b\d{1,2}\s*[\/\\|.\-]\s*\d{1,2}\s*[\/\\|.\-]\s*\d{2,4}\b)/;

    for (var i = 0; i < rawLines.length; i++) {
      var line = rawLines[i].trim();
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
          // Anchor from matched unit tokens in body rows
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

      // Hybrid column-X rescue for missing fields in rows whose date+time matched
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

            // Clean stray icon prefix/suffix from numeric candidate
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

    // Fallback to plain parseVitalsText if structured row pass found fewer rows (e.g., multiline cells)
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

  var api = {
    VITAL_FIELDS: VITAL_FIELDS,
    INT_FIELDS: INT_FIELDS,
    parseNumeric: parseNumeric,
    recoverDroppedDecimal: recoverDroppedDecimal,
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
    reconstructRowsFromOcrData: reconstructRowsFromOcrData,
    reconstructLinesFromOcrData: reconstructLinesFromOcrData,
    parseVitalsText: parseVitalsText,
    parseOcrData: parseOcrData
  };

  root.SinaisVitais = root.SinaisVitais || {};
  root.SinaisVitais.Parser = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
