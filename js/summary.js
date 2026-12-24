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

  function formatInt(n) {
    var num = Number(n);
    return Math.abs(num - Math.round(num)) < 1e-9 ? String(Math.round(num)) : String(Number(num.toFixed(1)));
  }

  function formatRange(values, prefix, unit) {
    if (!values || values.length === 0) {
      return prefix + ' -';
    }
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

  function formatTempSegment(values) {
    var Parser = getParser();
    if (!values || values.length === 0) {
      return 'TEMP -';
    }
    var peak = values[0];
    for (var i = 1; i < values.length; i++) {
      if (values[i] > peak) peak = values[i];
    }
    if (peak >= 37.8) {
      return 'FEBRIL (pico ' + Parser.formatTempPt(peak) + ' °C)';
    }
    return 'AFEBRIL';
  }

  function formatRespSegment(values, genero, frAusenteEupneico) {
    var isMasc = genero === 'M';
    var eupneic = isMasc ? 'EUPNEICO' : 'EUPNEICA';
    var tachypneic = isMasc ? 'TAQUIPNEICO' : 'TAQUIPNEICA';

    if (!values || values.length === 0) {
      return frAusenteEupneico ? eupneic : 'FR -';
    }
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

  function formatHgtSegment(hgtEntries) {
    if (!hgtEntries || hgtEntries.length === 0) {
      return 'HGT -';
    }
    var items = hgtEntries.map(function (entry) {
      var v = entry.value;
      var flag = (v < 70 || v > 140) ? '*' : '';
      return formatInt(v) + flag + ' (' + entry.time + ')';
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
        dayMap[dateKey] = {
          dateStr: dateKey,
          sortTs: r.ts,
          readings: []
        };
        dayOrder.push(dateKey);
      }
      dayMap[dateKey].readings.push(r);
      if (r.ts < dayMap[dateKey].sortTs) {
        dayMap[dateKey].sortTs = r.ts;
      }
    }

    dayOrder.sort(function (a, b) {
      return dayMap[a].sortTs - dayMap[b].sortTs;
    });

    var days = [];
    for (var d = 0; d < dayOrder.length; d++) {
      var bucket = dayMap[dayOrder[d]];
      var list = bucket.readings;

      var temps = [];
      var frs = [];
      var fcs = [];
      var pass = [];
      var pads = [];
      var spo2s = [];
      var hgts = [];

      for (var k = 0; k < list.length; k++) {
        var row = list[k];
        if (row.temp !== null && row.temp !== undefined) temps.push(Number(row.temp));
        if (row.fr !== null && row.fr !== undefined) frs.push(Number(row.fr));
        if (row.fc !== null && row.fc !== undefined) fcs.push(Number(row.fc));
        if (row.pas !== null && row.pas !== undefined) pass.push(Number(row.pas));
        if (row.pad !== null && row.pad !== undefined) pads.push(Number(row.pad));
        if (row.spo2 !== null && row.spo2 !== undefined) spo2s.push(Number(row.spo2));
        if (row.glicemia !== null && row.glicemia !== undefined) {
          hgts.push({
            value: Number(row.glicemia),
            time: Parser.timePartFromDatetime(row.datetime)
          });
        }
      }

      var parts = [
        formatTempSegment(temps),
        formatRespSegment(frs, genero, frAusenteEupneico),
        formatRange(fcs, 'FC', 'bpm'),
        formatRange(pass, 'PAS', 'mmhg'),
        formatRange(pads, 'PAD', 'mmhg'),
        formatRange(spo2s, 'SPO2', '%')
      ];

      if (incluirHgt) {
        parts.push(formatHgtSegment(hgts));
      }

      var line = '(' + bucket.dateStr + '): ' + parts.join(' | ');
      days.push({
        dateStr: bucket.dateStr,
        text: line,
        readingCount: list.length
      });
    }

    return {
      days: days,
      fullText: days.map(function (day) { return day.text; }).join('\n')
    };
  }

  var api = {
    generateEvolution: generateEvolution
  };

  root.SinaisVitais = root.SinaisVitais || {};
  root.SinaisVitais.Summary = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
