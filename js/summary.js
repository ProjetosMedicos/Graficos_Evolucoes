(function (root) {
  'use strict';

  function getParser() {
    if (root.SinaisVitais && root.SinaisVitais.Parser) {
      return root.SinaisVitais.Parser;
    }
    if (typeof require === 'function') {
      return require('./parser.js');
    }
    throw new Error('Parser module not loaded');
  }

  function getLabs() {
    if (root.SinaisVitais && root.SinaisVitais.Labs) {
      return root.SinaisVitais.Labs;
    }
    if (typeof require === 'function') {
      return require('./labs.js');
    }
    throw new Error('Labs module not loaded');
  }

  function formatInt(n) {
    var num = Number(n);
    return Math.abs(num - Math.round(num)) < 1e-9 ? String(Math.round(num)) : String(Number(num.toFixed(1)));
  }

  function formatRange(values, prefix, unit) {
    if (!values || values.length === 0) return prefix + ' -';
    var min = values[0];
    var max = values[0];
    for (var i = 1; i < values.length; i++) {
      if (values[i] < min) min = values[i];
      if (values[i] > max) max = values[i];
    }
    var maxStr = formatInt(max);
    var minStr = formatInt(min);
    var rangeStr = maxStr === minStr ? maxStr : (maxStr + '-' + minStr);
    return prefix + ' ' + rangeStr + (unit ? ' ' + unit : '');
  }

  function formatMinMaxPair(minVal, maxVal, prefix, unit) {
    if ((minVal === null || minVal === undefined) && (maxVal === null || maxVal === undefined)) {
      return prefix + ' -';
    }
    var lo = minVal !== null && minVal !== undefined ? Number(minVal) : Number(maxVal);
    var hi = maxVal !== null && maxVal !== undefined ? Number(maxVal) : Number(minVal);
    if (lo > hi) { var tmp = lo; lo = hi; hi = tmp; }
    var maxStr = formatInt(hi);
    var minStr = formatInt(lo);
    var rangeStr = maxStr === minStr ? maxStr : (maxStr + '-' + minStr);
    return prefix + ' ' + rangeStr + (unit ? ' ' + unit : '');
  }

  function formatTempSegment(values, dcFallback) {
    var Parser = getParser();
    if (values && values.length > 0) {
      var peak = values[0];
      for (var i = 1; i < values.length; i++) {
        if (values[i] > peak) peak = values[i];
      }
      if (peak >= 37.8) {
        return 'FEBRIL (pico ' + Parser.formatTempPt(peak) + ' °C)';
      }
      return 'AFEBRIL';
    }
    if (dcFallback) {
      if (dcFallback.tempPeak !== null && dcFallback.tempPeak !== undefined && Number(dcFallback.tempPeak) >= 37.8) {
        return 'FEBRIL (pico ' + Parser.formatTempPt(dcFallback.tempPeak) + ' °C)';
      }
      if (dcFallback.tempStatus === 'febril') {
        return dcFallback.tempPeak !== null && dcFallback.tempPeak !== undefined
          ? 'FEBRIL (pico ' + Parser.formatTempPt(dcFallback.tempPeak) + ' °C)'
          : 'FEBRIL';
      }
      if (dcFallback.tempStatus === 'afebril') {
        return 'AFEBRIL';
      }
    }
    return 'TEMP -';
  }

  function formatRespSegment(values, genero, frAusenteEupneico, dcFallback) {
    var isMasc = genero === 'M';
    var eupneic = isMasc ? 'EUPNEICO' : 'EUPNEICA';
    var tachypneic = isMasc ? 'TAQUIPNEICO' : 'TAQUIPNEICA';

    if (values && values.length > 0) {
      var min = values[0];
      var max = values[0];
      for (var i = 1; i < values.length; i++) {
        if (values[i] < min) min = values[i];
        if (values[i] > max) max = values[i];
      }
      if (max > 20) {
        var maxStr = formatInt(max);
        var minStr = formatInt(min);
        var rangeStr = maxStr === minStr ? maxStr : (maxStr + '-' + minStr);
        return tachypneic + ' (FR ' + rangeStr + ' rpm)';
      }
      return eupneic;
    }

    if (dcFallback) {
      if (dcFallback.frMin !== null || dcFallback.frMax !== null) {
        var fLo = dcFallback.frMin !== null ? dcFallback.frMin : dcFallback.frMax;
        var fHi = dcFallback.frMax !== null ? dcFallback.frMax : dcFallback.frMin;
        if (fHi > 20) {
          var sHi = formatInt(fHi);
          var sLo = formatInt(fLo);
          return tachypneic + ' (FR ' + (sHi === sLo ? sHi : (sHi + '-' + sLo)) + ' rpm)';
        }
        return eupneic;
      }
      if (dcFallback.frStatus === 'taquipneica') return tachypneic;
      if (dcFallback.frStatus === 'eupneica') return eupneic;
    }

    return frAusenteEupneico ? eupneic : 'FR -';
  }

  function formatHgtSegment(hgtEntries) {
    if (!hgtEntries || hgtEntries.length === 0) return 'HGT -';
    var items = hgtEntries.map(function (entry) {
      var v = entry.value;
      var flag = (v < 70 || v > 140) ? '*' : '';
      return formatInt(v) + flag + (entry.time ? ' (' + entry.time + ')' : '');
    });
    return 'HGT ' + items.join(' / ');
  }

  function generateEvolution(readings, options) {
    var Parser = getParser();
    var opts = options || {};
    var genero = opts.genero === 'M' ? 'M' : 'F';
    var incluirHgt = Boolean(opts.incluirHgt);
    var frAusenteEupneico = typeof opts.frAusenteEupneico === 'boolean' ? opts.frAusenteEupneico : true;

    if (!Array.isArray(readings) || readings.length === 0) {
      return { days: [], fullText: '' };
    }

    var sorted = readings.slice().sort(function (a, b) {
      if (a.ts !== b.ts) return a.ts - b.ts;
      return String(a.datetime).localeCompare(String(b.datetime));
    });

    var dayMap = Object.create(null);
    var dayOrder = [];

    for (var i = 0; i < sorted.length; i++) {
      var r = sorted[i];
      if (!r || !r.datetime) continue;
      var dateKey = Parser.dateKeyFromDatetime(r.datetime);
      if (!dayMap[dateKey]) {
        dayMap[dateKey] = { dateStr: dateKey, sortTs: r.ts, readings: [] };
        dayOrder.push(dateKey);
      }
      dayMap[dateKey].readings.push(r);
      if (r.ts < dayMap[dateKey].sortTs) dayMap[dateKey].sortTs = r.ts;
    }

    dayOrder.sort(function (a, b) { return dayMap[a].sortTs - dayMap[b].sortTs; });

    var days = [];
    for (var d = 0; d < dayOrder.length; d++) {
      var bucket = dayMap[dayOrder[d]];
      var list = bucket.readings;
      var temps = [], frs = [], fcs = [], pass = [], pads = [], spo2s = [], hgts = [];

      for (var k = 0; k < list.length; k++) {
        var row = list[k];
        if (row.temp !== null && row.temp !== undefined) temps.push(Number(row.temp));
        if (row.fr !== null && row.fr !== undefined) frs.push(Number(row.fr));
        if (row.fc !== null && row.fc !== undefined) fcs.push(Number(row.fc));
        if (row.pas !== null && row.pas !== undefined) pass.push(Number(row.pas));
        if (row.pad !== null && row.pad !== undefined) pads.push(Number(row.pad));
        if (row.spo2 !== null && row.spo2 !== undefined) spo2s.push(Number(row.spo2));
        if (row.glicemia !== null && row.glicemia !== undefined) {
          hgts.push({ value: Number(row.glicemia), time: Parser.timePartFromDatetime(row.datetime) });
        }
      }

      var parts = [
        formatTempSegment(temps, null),
        formatRespSegment(frs, genero, frAusenteEupneico, null),
        formatRange(fcs, 'FC', 'bpm'),
        formatRange(pass, 'PAS', 'mmhg'),
        formatRange(pads, 'PAD', 'mmhg'),
        formatRange(spo2s, 'SPO2', '%')
      ];
      if (incluirHgt) parts.push(formatHgtSegment(hgts));

      days.push({
        dateStr: bucket.dateStr,
        text: '(' + bucket.dateStr + '): ' + parts.join(' | '),
        readingCount: list.length
      });
    }

    return {
      days: days,
      fullText: days.map(function (day) { return day.text; }).join('\n')
    };
  }

  function generateUnifiedEvolution(bed, options) {
    var Parser = getParser();
    var Labs = getLabs();
    var b = bed || {};
    var opts = options || {};
    var genero = opts.genero === 'M' ? 'M' : 'F';
    var incluirHgt = Boolean(opts.incluirHgt);
    var frAusenteEupneico = typeof opts.frAusenteEupneico === 'boolean' ? opts.frAusenteEupneico : true;

    // 1. CONTROLES (hourly readings merged with dailyControls per calendar date)
    var dayMap = Object.create(null);
    var dayOrder = [];

    function ensureDay(dateKey, sortTs) {
      if (!dayMap[dateKey]) {
        dayMap[dateKey] = { dateStr: dateKey, sortTs: sortTs, readings: [], dc: null };
        dayOrder.push(dateKey);
      } else if (sortTs < dayMap[dateKey].sortTs) {
        dayMap[dateKey].sortTs = sortTs;
      }
      return dayMap[dateKey];
    }

    var readings = Array.isArray(b.readings) ? b.readings : [];
    for (var i = 0; i < readings.length; i++) {
      var r = readings[i];
      if (!r || !r.datetime) continue;
      ensureDay(Parser.dateKeyFromDatetime(r.datetime), r.ts).readings.push(r);
    }

    var dailyControls = Array.isArray(b.dailyControls) ? b.dailyControls : [];
    for (var c = 0; c < dailyControls.length; c++) {
      var dc = dailyControls[c];
      if (!dc || !dc.date) continue;
      ensureDay(dc.date, dc.ts).dc = dc;
    }

    dayOrder.sort(function (a, b2) { return dayMap[a].sortTs - dayMap[b2].sortTs; });

    var controlDays = [];
    for (var d = 0; d < dayOrder.length; d++) {
      var bucket = dayMap[dayOrder[d]];
      var list = bucket.readings.slice().sort(function (a, b2) { return a.ts - b2.ts; });
      var dctrl = bucket.dc;

      var temps = [], frs = [], fcs = [], pass = [], pads = [], spo2s = [], hgts = [];
      for (var k = 0; k < list.length; k++) {
        var row = list[k];
        if (row.temp !== null && row.temp !== undefined) temps.push(Number(row.temp));
        if (row.fr !== null && row.fr !== undefined) frs.push(Number(row.fr));
        if (row.fc !== null && row.fc !== undefined) fcs.push(Number(row.fc));
        if (row.pas !== null && row.pas !== undefined) pass.push(Number(row.pas));
        if (row.pad !== null && row.pad !== undefined) pads.push(Number(row.pad));
        if (row.spo2 !== null && row.spo2 !== undefined) spo2s.push(Number(row.spo2));
        if (row.glicemia !== null && row.glicemia !== undefined) {
          hgts.push({ value: Number(row.glicemia), time: Parser.timePartFromDatetime(row.datetime) });
        }
      }

      if (dctrl) {
        if (fcs.length === 0 && (dctrl.fcMin !== null || dctrl.fcMax !== null)) {
          if (dctrl.fcMin !== null) fcs.push(dctrl.fcMin);
          if (dctrl.fcMax !== null && dctrl.fcMax !== dctrl.fcMin) fcs.push(dctrl.fcMax);
        }
        if (pass.length === 0 && (dctrl.pasMin !== null || dctrl.pasMax !== null)) {
          if (dctrl.pasMin !== null) pass.push(dctrl.pasMin);
          if (dctrl.pasMax !== null && dctrl.pasMax !== dctrl.pasMin) pass.push(dctrl.pasMax);
        }
        if (pads.length === 0 && (dctrl.padMin !== null || dctrl.padMax !== null)) {
          if (dctrl.padMin !== null) pads.push(dctrl.padMin);
          if (dctrl.padMax !== null && dctrl.padMax !== dctrl.padMin) pads.push(dctrl.padMax);
        }
        if (spo2s.length === 0 && (dctrl.spo2Min !== null || dctrl.spo2Max !== null)) {
          if (dctrl.spo2Min !== null) spo2s.push(dctrl.spo2Min);
          if (dctrl.spo2Max !== null && dctrl.spo2Max !== dctrl.spo2Min) spo2s.push(dctrl.spo2Max);
        }
        if (hgts.length === 0 && Array.isArray(dctrl.hgtEntries) && dctrl.hgtEntries.length > 0) {
          hgts = dctrl.hgtEntries.slice();
        }
      }

      var parts = [
        formatTempSegment(temps, dctrl),
        formatRespSegment(frs, genero, frAusenteEupneico, dctrl),
        fcs.length > 0 ? formatRange(fcs, 'FC', 'bpm') : (dctrl ? formatMinMaxPair(dctrl.fcMin, dctrl.fcMax, 'FC', 'bpm') : 'FC -'),
        pass.length > 0 ? formatRange(pass, 'PAS', 'mmhg') : (dctrl ? formatMinMaxPair(dctrl.pasMin, dctrl.pasMax, 'PAS', 'mmhg') : 'PAS -'),
        pads.length > 0 ? formatRange(pads, 'PAD', 'mmhg') : (dctrl ? formatMinMaxPair(dctrl.padMin, dctrl.padMax, 'PAD', 'mmhg') : 'PAD -'),
        spo2s.length > 0 ? formatRange(spo2s, 'SPO2', '%') : (dctrl ? formatMinMaxPair(dctrl.spo2Min, dctrl.spo2Max, 'SPO2', '%') : 'SPO2 -')
      ];
      if (incluirHgt) parts.push(formatHgtSegment(hgts));

      controlDays.push({
        dateStr: bucket.dateStr,
        text: '(' + bucket.dateStr + '): ' + parts.join(' | '),
        readingCount: list.length + (dctrl ? 1 : 0)
      });
    }

    var controlesFull = controlDays.map(function (x) { return x.text; }).join('\n');

    // 2. #LAB (standardized ascending chronological order)
    var labList = Array.isArray(b.labs) ? b.labs.slice().sort(function (a, b2) { return a.ts - b2.ts; }) : [];
    var labDays = [];
    for (var l = 0; l < labList.length; l++) {
      var entry = labList[l];
      if (!entry || !entry.date) continue;
      var codes = Labs.sortLabCodes(Object.keys(entry.values || {}));
      var lParts = [];
      for (var ci = 0; ci < codes.length; ci++) {
        var code = codes[ci];
        var val = entry.values[code];
        if (val !== null && val !== undefined && Number.isFinite(Number(val))) {
          lParts.push(code + ' ' + Labs.formatLabValue(code, val));
        }
      }
      if (Array.isArray(entry.notes)) {
        for (var ni = 0; ni < entry.notes.length; ni++) {
          lParts.push(entry.notes[ni].label + ' ' + entry.notes[ni].text);
        }
      }
      if (lParts.length > 0) {
        labDays.push({
          dateStr: entry.date,
          text: '(' + entry.date + '): ' + lParts.join(' | ')
        });
      }
    }
    var labsFull = labDays.map(function (x) { return x.text; }).join('\n');

    var combinedSections = [];
    if (controlesFull) combinedSections.push('# CONTROLES\n' + controlesFull);
    if (labsFull) combinedSections.push('#LAB\n' + labsFull);

    return {
      controles: { days: controlDays, fullText: controlesFull },
      labs: { days: labDays, fullText: labsFull },
      combinedText: combinedSections.join('\n\n')
    };
  }

  var api = {
    generateEvolution: generateEvolution,
    generateUnifiedEvolution: generateUnifiedEvolution
  };

  root.SinaisVitais = root.SinaisVitais || {};
  root.SinaisVitais.Summary = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
