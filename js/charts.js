(function (root) {
  'use strict';

  var activeVitalCharts = {};
  var activeLabCharts = [];
  var outsideListenerBound = false;

  function getAllActiveCharts() {
    var list = [];
    Object.keys(activeVitalCharts).forEach(function (k) {
      if (activeVitalCharts[k]) list.push(activeVitalCharts[k]);
    });
    for (var i = 0; i < activeLabCharts.length; i++) {
      if (activeLabCharts[i]) list.push(activeLabCharts[i]);
    }
    return list;
  }

  function isTooltipVisible(chart) {
    return Boolean(
      chart &&
      chart.tooltip &&
      chart.tooltip.opacity > 0 &&
      chart.tooltip.dataPoints &&
      chart.tooltip.dataPoints.length > 0
    );
  }

  function clearChartTooltip(chart) {
    if (!chart) return;
    try {
      chart._lastEvent = null;
      chart.setActiveElements([]);
      if (chart.tooltip && typeof chart.tooltip.setActiveElements === 'function') {
        chart.tooltip.setActiveElements([], { x: 0, y: 0 });
      }
      chart.update('none');
    } catch (_) {}
  }

  function isPointInLegend(chart, ev) {
    var leg = chart && chart.legend;
    if (!leg || !leg.options || !leg.options.display) return false;
    return ev.x >= leg.left && ev.x <= leg.right && ev.y >= leg.top && ev.y <= leg.bottom;
  }

  function dismissAllTooltipsExcept(keepChart) {
    var all = getAllActiveCharts();
    for (var i = 0; i < all.length; i++) {
      var c = all[i];
      if (c === keepChart) continue;
      if (isTooltipVisible(c)) {
        clearChartTooltip(c);
      }
    }
  }

  function ensureOutsideDismissListener() {
    if (outsideListenerBound || typeof document === 'undefined') return;
    outsideListenerBound = true;
    document.addEventListener('pointerdown', function (e) {
      var target = e && e.target;
      var all = getAllActiveCharts();
      for (var i = 0; i < all.length; i++) {
        var c = all[i];
        if (!c || !c.canvas) continue;
        if (isTooltipVisible(c) && !c.canvas.contains(target)) {
          clearChartTooltip(c);
        }
      }
    }, { passive: true });
  }

  function tooltipTogglePlugin() {
    return {
      id: 'tooltipTogglePlugin',
      beforeEvent: function (chart, args) {
        var ev = args && args.event;
        if (!ev || args.replay || ev.type !== 'click') return;
        if (isPointInLegend(chart, ev)) return;
        if (isTooltipVisible(chart)) {
          clearChartTooltip(chart);
          return false;
        }
        dismissAllTooltipsExcept(chart);
      }
    };
  }

  function getParser() {
    if (root.SinaisVitais && root.SinaisVitais.Parser) {
      return root.SinaisVitais.Parser;
    }
    throw new Error('Parser module not loaded');
  }

  function getLabs() {
    if (root.SinaisVitais && root.SinaisVitais.Labs) {
      return root.SinaisVitais.Labs;
    }
    throw new Error('Labs module not loaded');
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function formatDateShort(ts) {
    var d = new Date(ts);
    return pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1);
  }

  function formatDateFull(ts) {
    var d = new Date(ts);
    return pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + '/' + d.getFullYear();
  }

  function formatTimeShort(ts) {
    var d = new Date(ts);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function formatDateTimeFull(ts) {
    return formatDateFull(ts) + ' ' + formatTimeShort(ts);
  }

  function startOfDay(ts) {
    var d = new Date(ts);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
  }

  function endOfDay(ts) {
    var d = new Date(ts);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();
  }

  function escapeHtml(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function computeAxisBoundsFromTs(tsList) {
    if (!tsList || tsList.length === 0) {
      var now = Date.now();
      return { xMin: now - 6 * 3600 * 1000, xMax: now + 6 * 3600 * 1000, spanDays: 0.5 };
    }
    var minTs = Math.min.apply(null, tsList);
    var maxTs = Math.max.apply(null, tsList);
    if (minTs === maxTs) {
      var half = 12 * 3600 * 1000;
      return { xMin: minTs - half, xMax: maxTs + half, spanDays: 1 };
    }
    var span = maxTs - minTs;
    var pad = Math.max(span * 0.05, 6 * 3600 * 1000);
    return {
      xMin: minTs - pad,
      xMax: maxTs + pad,
      spanDays: span / (24 * 3600 * 1000)
    };
  }

  function filterItemsByPeriod(items, period) {
    var sorted = Array.isArray(items)
      ? items.filter(function (r) { return r && Number.isFinite(r.ts); }).slice().sort(function (a, b) { return a.ts - b.ts; })
      : [];
    if (sorted.length === 0) {
      return { items: [], startDateStr: '', endDateStr: '', xMin: 0, xMax: 0, spanDays: 0 };
    }
    var filtered = sorted;
    if (period === '3d' || period === '7d') {
      var daysBack = period === '3d' ? 2 : 6;
      var latest = sorted[sorted.length - 1].ts;
      var cutoffDate = new Date(startOfDay(latest));
      cutoffDate.setDate(cutoffDate.getDate() - daysBack);
      var minCutoff = cutoffDate.getTime();
      var maxCutoff = endOfDay(latest);
      filtered = sorted.filter(function (r) { return r.ts >= minCutoff && r.ts <= maxCutoff; });
    }
    var bounds = computeAxisBoundsFromTs(filtered.map(function (r) { return r.ts; }));
    return {
      items: filtered,
      startDateStr: filtered.length ? formatDateFull(filtered[0].ts) : '',
      endDateStr: filtered.length ? formatDateFull(filtered[filtered.length - 1].ts) : '',
      xMin: bounds.xMin,
      xMax: bounds.xMax,
      spanDays: bounds.spanDays
    };
  }

  function filterReadingsByPeriod(readings, period) {
    var res = filterItemsByPeriod(readings, period);
    return {
      readings: res.items,
      startDateStr: res.startDateStr,
      endDateStr: res.endDateStr,
      xMin: res.xMin,
      xMax: res.xMax,
      spanDays: res.spanDays
    };
  }

  function buildTimeTicks(xMin, xMax, targetCount) {
    var count = targetCount || 5;
    if (!(xMax > xMin)) return [{ value: xMin }];
    var span = xMax - xMin;
    var steps = Math.max(2, count - 1);
    var ticks = [];
    for (var i = 0; i <= steps; i++) {
      ticks.push({ value: xMin + (span * i) / steps });
    }
    return ticks;
  }

  function feverLinePlugin(labelText) {
    return {
      id: 'feverLinePlugin',
      beforeDatasetsDraw: function (chart) {
        var yScale = chart.scales && chart.scales.y;
        var xScale = chart.scales && chart.scales.x;
        var area = chart.chartArea;
        if (!yScale || !area) return;
        var y = yScale.getPixelForValue(37.8);
        if (!Number.isFinite(y) || y < area.top - 2 || y > area.bottom + 2) return;

        var ctx = chart.ctx;
        ctx.save();
        ctx.beginPath();
        ctx.setLineDash([6, 4]);
        ctx.strokeStyle = '#FF3B30';
        ctx.lineWidth = 1.5;
        ctx.moveTo(area.left, y);
        ctx.lineTo(area.right, y);
        ctx.stroke();
        ctx.setLineDash([]);

        var text = labelText || 'Febre 37,8 °C';
        ctx.font = '600 10px -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif';
        var tw = ctx.measureText(text).width;

        var bx = area.right - tw - 10;
        var by = y - 19;
        if (by < area.top + 2) by = y + 5;
        var pts = (chart.data && chart.data.datasets && chart.data.datasets[0] && chart.data.datasets[0].data) || [];
        var collidesRight = false;
        if (xScale) {
          for (var i = 0; i < pts.length; i++) {
            var px = xScale.getPixelForValue(pts[i].x);
            var py = yScale.getPixelForValue(pts[i].y);
            if (px >= bx - 14 && px <= bx + tw + 14 && Math.abs(py - (by + 7)) < 18) {
              collidesRight = true;
              break;
            }
          }
        }
        if (collidesRight) bx = area.left + 8;

        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') ctx.roundRect(bx - 4, by - 1, tw + 8, 15, 4);
        else ctx.rect(bx - 4, by - 1, tw + 8, 15);
        ctx.fill();
        ctx.fillStyle = '#FF3B30';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(text, bx, by + 1);
        ctx.restore();
      }
    };
  }

  function glucoseZonePlugin() {
    return {
      id: 'glucoseZonePlugin',
      beforeDatasetsDraw: function (chart) {
        var yScale = chart.scales && chart.scales.y;
        var area = chart.chartArea;
        if (!yScale || !area) return;
        var yHigh = yScale.getPixelForValue(140);
        var yLow = yScale.getPixelForValue(70);
        var topY = Math.max(area.top, Math.min(yHigh, yLow));
        var botY = Math.min(area.bottom, Math.max(yHigh, yLow));

        var ctx = chart.ctx;
        ctx.save();
        if (botY > topY) {
          ctx.fillStyle = 'rgba(52, 199, 89, 0.08)';
          ctx.fillRect(area.left, topY, area.right - area.left, botY - topY);
        }
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1;
        if (yHigh >= area.top && yHigh <= area.bottom) {
          ctx.strokeStyle = 'rgba(255, 149, 0, 0.55)';
          ctx.beginPath(); ctx.moveTo(area.left, yHigh); ctx.lineTo(area.right, yHigh); ctx.stroke();
        }
        if (yLow >= area.top && yLow <= area.bottom) {
          ctx.strokeStyle = 'rgba(255, 59, 48, 0.5)';
          ctx.beginPath(); ctx.moveTo(area.left, yLow); ctx.lineTo(area.right, yLow); ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.font = '600 9.5px -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif';
        ctx.textAlign = 'right';
        if (yHigh >= area.top + 10 && yHigh <= area.bottom) {
          ctx.fillStyle = 'rgba(196, 108, 0, 0.85)';
          ctx.fillText('140', area.right - 4, yHigh - 4);
        }
        if (yLow >= area.top && yLow <= area.bottom - 10) {
          ctx.fillStyle = 'rgba(215, 38, 28, 0.82)';
          ctx.fillText('70', area.right - 4, yLow + 10);
        }
        ctx.restore();
      }
    };
  }

  function refBandPlugin(refMin, refMax) {
    return {
      id: 'refBandPlugin',
      beforeDatasetsDraw: function (chart) {
        if (refMin === null && refMax === null) return;
        var yScale = chart.scales && chart.scales.y;
        var area = chart.chartArea;
        if (!yScale || !area) return;

        var ctx = chart.ctx;
        ctx.save();
        var loVal = refMin !== null ? refMin : yScale.min;
        var hiVal = refMax !== null ? refMax : yScale.max;
        var yHi = yScale.getPixelForValue(hiVal);
        var yLo = yScale.getPixelForValue(loVal);
        var topY = Math.max(area.top, Math.min(yHi, yLo));
        var botY = Math.min(area.bottom, Math.max(yHi, yLo));
        if (botY > topY) {
          ctx.fillStyle = 'rgba(52, 199, 89, 0.08)';
          ctx.fillRect(area.left, topY, area.right - area.left, botY - topY);
        }
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(52, 199, 89, 0.55)';
        if (refMax !== null && yHi >= area.top && yHi <= area.bottom) {
          ctx.beginPath(); ctx.moveTo(area.left, yHi); ctx.lineTo(area.right, yHi); ctx.stroke();
        }
        if (refMin !== null && refMin > 0 && yLo >= area.top && yLo <= area.bottom) {
          ctx.beginPath(); ctx.moveTo(area.left, yLo); ctx.lineTo(area.right, yLo); ctx.stroke();
        }
        ctx.restore();
      }
    };
  }

  function baseScales(bounds, yOptions, forExport, forceDateOnly) {
    var showTime = !forceDateOnly && bounds.spanDays <= 8;
    var fontSize = forExport ? 11 : 10;
    return {
      x: {
        type: 'linear',
        min: bounds.xMin,
        max: bounds.xMax,
        grid: { color: 'rgba(60, 60, 67, 0.08)', drawTicks: false },
        border: { color: 'rgba(60, 60, 67, 0.16)' },
        afterBuildTicks: function (scale) {
          scale.ticks = buildTimeTicks(bounds.xMin, bounds.xMax, forExport ? 6 : 5);
        },
        ticks: {
          color: '#6E6E73',
          font: { size: fontSize },
          maxRotation: 0,
          autoSkip: false,
          padding: 5,
          callback: function (value) {
            return showTime ? [formatDateShort(value), formatTimeShort(value)] : formatDateShort(value);
          }
        }
      },
      y: Object.assign({
        grid: { color: 'rgba(60, 60, 67, 0.08)', drawTicks: false },
        border: { display: false },
        ticks: { color: '#6E6E73', font: { size: fontSize }, padding: 6, maxTicksLimit: 5 }
      }, yOptions || {})
    };
  }

  /* ---- Build unified daily points combining hourly readings & dailyControls ---- */

  function buildDailyAggregates(readings, dailyControls) {
    var Parser = getParser();
    var map = Object.create(null);
    var order = [];

    function ensure(dateStr, ts) {
      if (!map[dateStr]) {
        var dInfo = Parser.parseDateOnly(dateStr);
        map[dateStr] = {
          date: dateStr,
          ts: dInfo ? dInfo.ts : ts,
          fcMin: null, fcMax: null,
          pasMin: null, pasMax: null,
          padMin: null, padMax: null,
          spo2Min: null, spo2Max: null,
          tempStatus: null, tempPeak: null,
          temps: [], fcs: [], pass: [], pads: [], spo2s: [], hgts: []
        };
        order.push(dateStr);
      }
      return map[dateStr];
    }

    for (var i = 0; i < (readings || []).length; i++) {
      var r = readings[i];
      if (!r || !r.datetime) continue;
      var dk = Parser.dateKeyFromDatetime(r.datetime);
      var b = ensure(dk, r.ts);
      if (r.temp !== null && r.temp !== undefined) b.temps.push(Number(r.temp));
      if (r.fc !== null && r.fc !== undefined) b.fcs.push(Number(r.fc));
      if (r.pas !== null && r.pas !== undefined) b.pass.push(Number(r.pas));
      if (r.pad !== null && r.pad !== undefined) b.pads.push(Number(r.pad));
      if (r.spo2 !== null && r.spo2 !== undefined) b.spo2s.push(Number(r.spo2));
      if (r.glicemia !== null && r.glicemia !== undefined) b.hgts.push({ ts: r.ts, val: Number(r.glicemia) });
    }

    for (var c = 0; c < (dailyControls || []).length; c++) {
      var dc = dailyControls[c];
      if (!dc || !dc.date) continue;
      var bd = ensure(dc.date, dc.ts);
      if (dc.fcMin !== null) bd.fcs.push(dc.fcMin);
      if (dc.fcMax !== null) bd.fcs.push(dc.fcMax);
      if (dc.pasMin !== null) bd.pass.push(dc.pasMin);
      if (dc.pasMax !== null) bd.pass.push(dc.pasMax);
      if (dc.padMin !== null) bd.pads.push(dc.padMin);
      if (dc.padMax !== null) bd.pads.push(dc.padMax);
      if (dc.spo2Min !== null) bd.spo2s.push(dc.spo2Min);
      if (dc.spo2Max !== null) bd.spo2s.push(dc.spo2Max);
      if (dc.tempPeak !== null && dc.tempPeak !== undefined) {
        bd.tempPeak = bd.tempPeak !== null ? Math.max(bd.tempPeak, dc.tempPeak) : dc.tempPeak;
      }
      if (dc.tempStatus === 'febril') bd.tempStatus = 'febril';
      else if (dc.tempStatus === 'afebril' && !bd.tempStatus) bd.tempStatus = 'afebril';
      if (Array.isArray(dc.hgtEntries)) {
        for (var h = 0; h < dc.hgtEntries.length; h++) {
          bd.hgts.push({ ts: dc.ts, val: Number(dc.hgtEntries[h].value) });
        }
      }
    }

    var out = order.map(function (k) {
      var it = map[k];
      if (it.temps.length > 0) {
        var pk = Math.max.apply(null, it.temps);
        it.tempPeak = it.tempPeak !== null ? Math.max(it.tempPeak, pk) : pk;
        it.tempStatus = it.tempPeak >= 37.8 ? 'febril' : 'afebril';
      }
      if (it.fcs.length > 0) { it.fcMin = Math.min.apply(null, it.fcs); it.fcMax = Math.max.apply(null, it.fcs); }
      if (it.pass.length > 0) { it.pasMin = Math.min.apply(null, it.pass); it.pasMax = Math.max.apply(null, it.pass); }
      if (it.pads.length > 0) { it.padMin = Math.min.apply(null, it.pads); it.padMax = Math.max.apply(null, it.pads); }
      if (it.spo2s.length > 0) { it.spo2Min = Math.min.apply(null, it.spo2s); it.spo2Max = Math.max.apply(null, it.spo2s); }
      return it;
    });

    out.sort(function (a, b) { return a.ts - b.ts; });
    return out;
  }

  function buildVitalDatasetInfo(bed, period) {
    var readings = (bed && Array.isArray(bed.readings)) ? bed.readings : [];
    var dailyControls = (bed && Array.isArray(bed.dailyControls)) ? bed.dailyControls : [];
    var useDailyMode = dailyControls.length > 0;

    if (!useDailyMode) {
      var fInfo = filterReadingsByPeriod(readings, period);
      return {
        mode: 'hourly',
        readings: fInfo.readings,
        dailyItems: [],
        startDateStr: fInfo.startDateStr,
        endDateStr: fInfo.endDateStr,
        xMin: fInfo.xMin,
        xMax: fInfo.xMax,
        spanDays: fInfo.spanDays,
        countLabel: fInfo.readings.length + (fInfo.readings.length === 1 ? ' afer.' : ' afer.')
      };
    }

    var allDaily = buildDailyAggregates(readings, dailyControls);
    var fd = filterItemsByPeriod(allDaily, period);
    return {
      mode: 'daily',
      readings: filterReadingsByPeriod(readings, period).readings,
      dailyItems: fd.items,
      startDateStr: fd.startDateStr,
      endDateStr: fd.endDateStr,
      xMin: fd.xMin,
      xMax: fd.xMax,
      spanDays: fd.spanDays,
      countLabel: fd.items.length + (fd.items.length === 1 ? ' dia' : ' dias')
    };
  }

  function buildVitalChartConfig(key, info, forExport) {
    var Parser = getParser();
    var interactive = !forExport;
    var bounds = { xMin: info.xMin, xMax: info.xMax, spanDays: info.spanDays };
    var isDaily = info.mode === 'daily';

    var baseOptions = {
      responsive: !forExport,
      maintainAspectRatio: false,
      animation: forExport ? false : { duration: 220 },
      events: forExport ? [] : ['click'],
      interaction: { mode: 'index', axis: 'x', intersect: false },
      layout: { padding: { top: 8, right: 12, bottom: 2, left: 4 } },
      plugins: {
        legend: {
          display: key === 'pa' || (isDaily && (key === 'fc' || key === 'spo2')),
          position: 'top',
          align: 'end',
          labels: {
            boxWidth: 9,
            boxHeight: 9,
            usePointStyle: true,
            pointStyle: 'circle',
            color: '#3A3A3C',
            font: { size: forExport ? 10.5 : 9.5, weight: '600' },
            padding: 8
          }
        },
        tooltip: {
          enabled: interactive,
          backgroundColor: 'rgba(28, 28, 30, 0.92)',
          titleFont: { size: 11, weight: '600' },
          bodyFont: { size: 12 },
          padding: 9,
          cornerRadius: 10,
          callbacks: {
            title: function (items) {
              if (!items || !items.length) return '';
              return isDaily ? formatDateFull(items[0].parsed.x) : formatDateTimeFull(items[0].parsed.x);
            }
          }
        }
      }
    };

    if (key === 'temp') {
      var tPts = [];
      if (isDaily) {
        info.dailyItems.forEach(function (d) {
          if (d.tempPeak !== null && d.tempPeak !== undefined) tPts.push({ x: d.ts, y: Number(d.tempPeak) });
        });
      } else {
        info.readings.forEach(function (r) {
          if (r.temp !== null && r.temp !== undefined) tPts.push({ x: r.ts, y: Number(r.temp) });
        });
      }
      var tVals = tPts.map(function (p) { return p.y; });
      var tMin = tVals.length ? Math.min(35.5, Math.min.apply(null, tVals) - 0.3) : 35.5;
      var tMax = tVals.length ? Math.max(38.5, Math.max.apply(null, tVals) + 0.3) : 38.5;

      baseOptions.scales = baseScales(bounds, {
        suggestedMin: Math.floor(tMin * 2) / 2,
        suggestedMax: Math.ceil(tMax * 2) / 2,
        ticks: {
          color: '#6E6E73',
          font: { size: forExport ? 11 : 10 },
          padding: 6,
          maxTicksLimit: 5,
          callback: function (v) { return Number(v).toFixed(1).replace('.', ','); }
        }
      }, forExport, isDaily);

      baseOptions.plugins.tooltip.callbacks.label = function (ctx) {
        var v = ctx.parsed.y;
        return (isDaily ? 'Pico: ' : 'Temp: ') + Parser.formatTempPt(v) + ' °C' + (v >= 37.8 ? ' (Febre)' : '');
      };

      return {
        type: 'line',
        data: {
          datasets: [{
            label: isDaily ? 'Pico (°C)' : 'Temperatura (°C)',
            data: tPts,
            borderColor: '#007AFF',
            borderWidth: 2.2,
            tension: 0.22,
            fill: false,
            pointRadius: tPts.map(function (p) { return p.y >= 37.8 ? 5.5 : 4; }),
            pointHoverRadius: 7,
            pointBackgroundColor: tPts.map(function (p) { return p.y >= 37.8 ? '#FF3B30' : '#007AFF'; }),
            pointBorderColor: '#FFFFFF',
            pointBorderWidth: 1.5
          }]
        },
        options: baseOptions,
        plugins: [feverLinePlugin('Febre 37,8 °C')]
      };
    }

    if (key === 'pa') {
      baseOptions.scales = baseScales(bounds, { suggestedMin: 50, suggestedMax: 155 }, forExport, isDaily);
      baseOptions.plugins.tooltip.callbacks.label = function (ctx) {
        if (ctx.parsed.y === null) return null;
        return ctx.dataset.label + ': ' + Math.round(ctx.parsed.y) + ' mmHg';
      };

      if (isDaily) {
        var bpDays = info.dailyItems.filter(function (d) { return d.pasMax !== null || d.padMax !== null; });
        return {
          type: 'line',
          data: {
            datasets: [
              {
                label: 'PAS Máx', data: bpDays.map(function (d) { return { x: d.ts, y: d.pasMax }; }),
                borderColor: '#007AFF', backgroundColor: 'rgba(0, 122, 255, 0.14)',
                borderWidth: 2, tension: 0.2, spanGaps: true, fill: '+1',
                pointRadius: 3.5, pointBackgroundColor: '#007AFF', pointBorderColor: '#FFF', pointBorderWidth: 1.2
              },
              {
                label: 'PAS Mín', data: bpDays.map(function (d) { return { x: d.ts, y: d.pasMin }; }),
                borderColor: 'rgba(0, 122, 255, 0.55)', borderDash: [3, 3],
                borderWidth: 1.5, tension: 0.2, spanGaps: true, fill: false,
                pointRadius: 2.8, pointBackgroundColor: '#66AEFF', pointBorderColor: '#FFF', pointBorderWidth: 1
              },
              {
                label: 'PAD Máx', data: bpDays.map(function (d) { return { x: d.ts, y: d.padMax }; }),
                borderColor: '#5856D6', backgroundColor: 'rgba(88, 86, 214, 0.13)',
                borderWidth: 2, tension: 0.2, spanGaps: true, fill: '+1',
                pointRadius: 3.5, pointBackgroundColor: '#5856D6', pointBorderColor: '#FFF', pointBorderWidth: 1.2
              },
              {
                label: 'PAD Mín', data: bpDays.map(function (d) { return { x: d.ts, y: d.padMin }; }),
                borderColor: 'rgba(88, 86, 214, 0.55)', borderDash: [3, 3],
                borderWidth: 1.5, tension: 0.2, spanGaps: true, fill: false,
                pointRadius: 2.8, pointBackgroundColor: '#9A98EC', pointBorderColor: '#FFF', pointBorderWidth: 1
              }
            ]
          },
          options: baseOptions,
          plugins: []
        };
      }

      var bpRows = info.readings.filter(function (r) { return r.pas !== null || r.pad !== null; });
      return {
        type: 'line',
        data: {
          datasets: [
            {
              label: 'PAS',
              data: bpRows.map(function (r) { return { x: r.ts, y: r.pas !== null ? Number(r.pas) : null }; }),
              borderColor: '#007AFF', backgroundColor: 'rgba(0, 122, 255, 0.14)',
              borderWidth: 2.2, tension: 0.2, spanGaps: true, fill: '+1',
              pointRadius: 4, pointHoverRadius: 6.5, pointBackgroundColor: '#007AFF', pointBorderColor: '#FFFFFF', pointBorderWidth: 1.5
            },
            {
              label: 'PAD',
              data: bpRows.map(function (r) { return { x: r.ts, y: r.pad !== null ? Number(r.pad) : null }; }),
              borderColor: '#5856D6',
              borderWidth: 2.2, tension: 0.2, spanGaps: true, fill: false,
              pointRadius: 4, pointHoverRadius: 6.5, pointBackgroundColor: '#5856D6', pointBorderColor: '#FFFFFF', pointBorderWidth: 1.5
            }
          ]
        },
        options: baseOptions,
        plugins: []
      };
    }

    if (key === 'fc') {
      baseOptions.scales = baseScales(bounds, { suggestedMin: 55, suggestedMax: 120 }, forExport, isDaily);
      baseOptions.plugins.tooltip.callbacks.label = function (ctx) {
        return ctx.dataset.label + ': ' + Math.round(ctx.parsed.y) + ' bpm';
      };

      if (isDaily) {
        var fcDays = info.dailyItems.filter(function (d) { return d.fcMax !== null; });
        return {
          type: 'line',
          data: {
            datasets: [
              {
                label: 'FC Máx', data: fcDays.map(function (d) { return { x: d.ts, y: d.fcMax }; }),
                borderColor: '#FF2D55', backgroundColor: 'rgba(255, 45, 85, 0.14)',
                borderWidth: 2.1, tension: 0.22, fill: '+1',
                pointRadius: 3.8, pointBackgroundColor: fcDays.map(function (d) { return d.fcMax > 100 ? '#FF3B30' : '#FF2D55'; }),
                pointBorderColor: '#FFF', pointBorderWidth: 1.3
              },
              {
                label: 'FC Mín', data: fcDays.map(function (d) { return { x: d.ts, y: d.fcMin }; }),
                borderColor: 'rgba(255, 45, 85, 0.55)', borderDash: [3, 3],
                borderWidth: 1.6, tension: 0.22, fill: false,
                pointRadius: 3, pointBackgroundColor: '#FF859D', pointBorderColor: '#FFF', pointBorderWidth: 1.1
              }
            ]
          },
          options: baseOptions,
          plugins: []
        };
      }

      var fcPts = info.readings.filter(function (r) { return r.fc !== null; }).map(function (r) { return { x: r.ts, y: Number(r.fc) }; });
      return {
        type: 'line',
        data: {
          datasets: [{
            label: 'FC',
            data: fcPts,
            borderColor: '#FF2D55', backgroundColor: 'rgba(255, 45, 85, 0.08)',
            borderWidth: 2.2, tension: 0.22, fill: 'origin',
            pointRadius: 4, pointHoverRadius: 6.5,
            pointBackgroundColor: fcPts.map(function (p) { return (p.y > 100 || p.y < 60) ? '#FF3B30' : '#FF2D55'; }),
            pointBorderColor: '#FFFFFF', pointBorderWidth: 1.5
          }]
        },
        options: baseOptions,
        plugins: []
      };
    }

    if (key === 'spo2') {
      baseOptions.scales = baseScales(bounds, { suggestedMin: 92, suggestedMax: 100 }, forExport, isDaily);
      baseOptions.plugins.tooltip.callbacks.label = function (ctx) {
        return ctx.dataset.label + ': ' + Math.round(ctx.parsed.y) + '%';
      };

      if (isDaily) {
        var spDays = info.dailyItems.filter(function (d) { return d.spo2Max !== null; });
        return {
          type: 'line',
          data: {
            datasets: [
              {
                label: 'SpO₂ Máx', data: spDays.map(function (d) { return { x: d.ts, y: d.spo2Max }; }),
                borderColor: '#34C759', backgroundColor: 'rgba(52, 199, 89, 0.14)',
                borderWidth: 2.1, tension: 0.22, fill: '+1',
                pointRadius: 3.5, pointBackgroundColor: '#34C759', pointBorderColor: '#FFF', pointBorderWidth: 1.2
              },
              {
                label: 'SpO₂ Mín', data: spDays.map(function (d) { return { x: d.ts, y: d.spo2Min }; }),
                borderColor: 'rgba(52, 199, 89, 0.6)', borderDash: [3, 3],
                borderWidth: 1.6, tension: 0.22, fill: false,
                pointRadius: spDays.map(function (d) { return d.spo2Min < 92 ? 5 : 3.2; }),
                pointBackgroundColor: spDays.map(function (d) { return d.spo2Min < 92 ? '#FF3B30' : (d.spo2Min < 95 ? '#FF9500' : '#7DD894'); }),
                pointBorderColor: '#FFF', pointBorderWidth: 1.2
              }
            ]
          },
          options: baseOptions,
          plugins: []
        };
      }

      var sPts = info.readings.filter(function (r) { return r.spo2 !== null; }).map(function (r) { return { x: r.ts, y: Number(r.spo2) }; });
      return {
        type: 'line',
        data: {
          datasets: [{
            label: 'SpO₂',
            data: sPts,
            borderColor: '#34C759', backgroundColor: 'rgba(52, 199, 89, 0.09)',
            borderWidth: 2.2, tension: 0.22, fill: 'origin',
            pointRadius: sPts.map(function (p) { return p.y < 92 ? 5.5 : 4; }),
            pointHoverRadius: 6.5,
            pointBackgroundColor: sPts.map(function (p) { return p.y < 92 ? '#FF3B30' : (p.y < 95 ? '#FF9500' : '#34C759'); }),
            pointBorderColor: '#FFFFFF', pointBorderWidth: 1.5
          }]
        },
        options: baseOptions,
        plugins: []
      };
    }

    // Glicemia Capilar
    var gPts = [];
    if (isDaily) {
      info.dailyItems.forEach(function (d) {
        d.hgts.forEach(function (h) { gPts.push({ x: h.ts, y: h.val }); });
      });
      gPts.sort(function (a, b) { return a.x - b.x; });
    } else {
      gPts = info.readings.filter(function (r) { return r.glicemia !== null; }).map(function (r) { return { x: r.ts, y: Number(r.glicemia) }; });
    }
    var gVals = gPts.map(function (p) { return p.y; });
    var gMin = gVals.length ? Math.min(55, Math.min.apply(null, gVals) - 10) : 55;
    var gMax = gVals.length ? Math.max(160, Math.max.apply(null, gVals) + 15) : 160;

    baseOptions.scales = baseScales(bounds, {
      suggestedMin: Math.max(0, Math.floor(gMin / 10) * 10),
      suggestedMax: Math.ceil(gMax / 10) * 10
    }, forExport, isDaily);
    baseOptions.plugins.tooltip.callbacks.label = function (ctx) {
      var v = Math.round(ctx.parsed.y);
      if (v < 70) return 'Glicemia: ' + v + ' mg/dL — Hipoglicemia (<70)';
      if (v > 140) return 'Glicemia: ' + v + ' mg/dL — Hiperglicemia (>140)';
      return 'Glicemia: ' + v + ' mg/dL';
    };

    return {
      type: 'line',
      data: {
        datasets: [{
          label: 'Glicemia (mg/dL)',
          data: gPts,
          borderColor: '#636366',
          borderWidth: 1.8, tension: 0.16, fill: false,
          pointRadius: gPts.map(function (p) { return (p.y < 70 || p.y > 140) ? 6 : 4.5; }),
          pointHoverRadius: 7.5,
          pointBackgroundColor: gPts.map(function (p) { return p.y < 70 ? '#FF3B30' : (p.y > 140 ? '#FF9500' : '#34C759'); }),
          pointBorderColor: '#FFFFFF', pointBorderWidth: 1.6
        }]
      },
      options: baseOptions,
      plugins: [glucoseZonePlugin()]
    };
  }

  function computeVitalStat(key, info) {
    var Parser = getParser();
    if (info.mode === 'daily') {
      var list = info.dailyItems;
      if (key === 'temp') {
        var peaks = list.filter(function (d) { return d.tempPeak !== null; }).map(function (d) { return d.tempPeak; });
        var statusCount = list.filter(function (d) { return d.tempStatus !== null; }).length;
        if (!peaks.length && !statusCount) return { count: 0, statusCount: 0, text: 'Sem registros', alert: false };
        if (!peaks.length) {
          var febrilDays = list.filter(function (d) { return d.tempStatus === 'febril'; }).length;
          return {
            count: 0,
            statusCount: statusCount,
            text: febrilDays > 0 ? febrilDays + ' dia(s) febril' : 'Afebril em ' + statusCount + (statusCount === 1 ? ' dia' : ' dias'),
            alert: febrilDays > 0
          };
        }
        var maxP = Math.max.apply(null, peaks);
        return { count: peaks.length, statusCount: statusCount, text: 'Pico máx ' + Parser.formatTempPt(maxP) + ' °C', alert: maxP >= 37.8 };
      }
      if (key === 'pa') {
        var pMaxs = list.filter(function (d) { return d.pasMax !== null; }).map(function (d) { return d.pasMax; });
        var pMins = list.filter(function (d) { return d.pasMin !== null; }).map(function (d) { return d.pasMin; });
        var dMaxs = list.filter(function (d) { return d.padMax !== null; }).map(function (d) { return d.padMax; });
        var dMins = list.filter(function (d) { return d.padMin !== null; }).map(function (d) { return d.padMin; });
        if (!pMaxs.length && !dMaxs.length) return { count: 0, text: 'Sem registros', alert: false };
        var parts = [];
        if (pMaxs.length) parts.push('PAS ' + Math.min.apply(null, pMins) + '–' + Math.max.apply(null, pMaxs));
        if (dMaxs.length) parts.push('PAD ' + Math.min.apply(null, dMins) + '–' + Math.max.apply(null, dMaxs));
        return { count: Math.max(pMaxs.length, dMaxs.length), text: parts.join(' · ') + ' mmHg', alert: false };
      }
      if (key === 'fc') {
        var fMaxs = list.filter(function (d) { return d.fcMax !== null; }).map(function (d) { return d.fcMax; });
        var fMins = list.filter(function (d) { return d.fcMin !== null; }).map(function (d) { return d.fcMin; });
        if (!fMaxs.length) return { count: 0, text: 'Sem registros', alert: false };
        var mxF = Math.max.apply(null, fMaxs);
        var mnF = Math.min.apply(null, fMins);
        return { count: fMaxs.length, text: 'Mín ' + mnF + ' · Máx ' + mxF + ' bpm', alert: mxF > 100 || mnF < 60 };
      }
      if (key === 'spo2') {
        var sMaxs = list.filter(function (d) { return d.spo2Max !== null; }).map(function (d) { return d.spo2Max; });
        var sMins = list.filter(function (d) { return d.spo2Min !== null; }).map(function (d) { return d.spo2Min; });
        if (!sMaxs.length) return { count: 0, text: 'Sem registros', alert: false };
        var mnS = Math.min.apply(null, sMins);
        return { count: sMaxs.length, text: 'Mín ' + mnS + ' · Máx ' + Math.max.apply(null, sMaxs) + '%', alert: mnS < 92 };
      }
      var hgts = [];
      list.forEach(function (d) { d.hgts.forEach(function (h) { hgts.push(h.val); }); });
      if (!hgts.length) return { count: 0, text: 'Sem registros', alert: false };
      return {
        count: hgts.length,
        text: 'Mín ' + Math.min.apply(null, hgts) + ' · Máx ' + Math.max.apply(null, hgts) + ' mg/dL',
        alert: hgts.some(function (v) { return v < 70 || v > 140; })
      };
    }

    // Hourly mode
    var r = info.readings;
    if (key === 'temp') {
      var ts = r.filter(function (x) { return x.temp !== null; }).map(function (x) { return Number(x.temp); });
      if (!ts.length) return { count: 0, statusCount: 0, text: 'Sem registros', alert: false };
      var maxT = Math.max.apply(null, ts);
      return { count: ts.length, statusCount: 0, text: 'Mín ' + Parser.formatTempPt(Math.min.apply(null, ts)) + ' · Máx ' + Parser.formatTempPt(maxT) + ' °C', alert: maxT >= 37.8 };
    }
    if (key === 'pa') {
      var ps = r.filter(function (x) { return x.pas !== null; }).map(function (x) { return Number(x.pas); });
      var pd = r.filter(function (x) { return x.pad !== null; }).map(function (x) { return Number(x.pad); });
      if (!ps.length && !pd.length) return { count: 0, text: 'Sem registros', alert: false };
      var p2 = [];
      if (ps.length) p2.push('PAS ' + Math.min.apply(null, ps) + '–' + Math.max.apply(null, ps));
      if (pd.length) p2.push('PAD ' + Math.min.apply(null, pd) + '–' + Math.max.apply(null, pd));
      return { count: Math.max(ps.length, pd.length), text: p2.join(' · ') + ' mmHg', alert: false };
    }
    if (key === 'fc') {
      var fcs = r.filter(function (x) { return x.fc !== null; }).map(function (x) { return Number(x.fc); });
      if (!fcs.length) return { count: 0, text: 'Sem registros', alert: false };
      return { count: fcs.length, text: 'Mín ' + Math.min.apply(null, fcs) + ' · Máx ' + Math.max.apply(null, fcs) + ' bpm', alert: fcs.some(function (v) { return v > 100 || v < 60; }) };
    }
    if (key === 'spo2') {
      var sp = r.filter(function (x) { return x.spo2 !== null; }).map(function (x) { return Number(x.spo2); });
      if (!sp.length) return { count: 0, text: 'Sem registros', alert: false };
      var minS = Math.min.apply(null, sp);
      return { count: sp.length, text: 'Mín ' + minS + ' · Máx ' + Math.max.apply(null, sp) + '%', alert: minS < 92 };
    }
    var gs = r.filter(function (x) { return x.glicemia !== null; }).map(function (x) { return Number(x.glicemia); });
    if (!gs.length) return { count: 0, text: 'Sem registros', alert: false };
    return { count: gs.length, text: 'Mín ' + Math.min.apply(null, gs) + ' · Máx ' + Math.max.apply(null, gs) + ' mg/dL', alert: gs.some(function (v) { return v < 70 || v > 140; }) };
  }

  function computeStatSummary(key, readings) {
    var info = buildVitalDatasetInfo({ readings: readings, dailyControls: [] }, 'all');
    return computeVitalStat(key, info);
  }

  function destroyVitalCharts() {
    Object.keys(activeVitalCharts).forEach(function (k) {
      try { activeVitalCharts[k].destroy(); } catch (_) {}
      delete activeVitalCharts[k];
    });
  }

  function destroyLabCharts() {
    while (activeLabCharts.length) {
      var c = activeLabCharts.pop();
      try { c.destroy(); } catch (_) {}
    }
  }

  function destroyCharts() {
    destroyVitalCharts();
    destroyLabCharts();
  }

  function renderVitalCharts(bed, period, canvasMap, statMap, uiHooks) {
    if (typeof root.Chart === 'undefined') throw new Error('Chart.js não encontrado.');
    destroyVitalCharts();
    ensureOutsideDismissListener();
    var info = buildVitalDatasetInfo(bed, period);
    var chartKeys = ['temp', 'pa', 'fc', 'spo2', 'glicemia'];
    var hooks = uiHooks || {};

    for (var i = 0; i < chartKeys.length; i++) {
      var key = chartKeys[i];
      var canvas = canvasMap && canvasMap[key];
      var stat = computeVitalStat(key, info);
      if (statMap && statMap[key]) statMap[key](stat);
      if (!canvas) continue;

      var card = canvas.closest('.chart-card');
      var emptyNote = card ? card.querySelector('.chart-empty-note') : null;
      var wrap = canvas.parentElement;

      if (key === 'temp' && typeof hooks.onTempStatusStrip === 'function') {
        hooks.onTempStatusStrip(info.dailyItems, stat);
      }

      // Hide Glicemia card entirely in daily mode when no HGT exists so layout stays clean
      if (key === 'glicemia' && stat.count === 0 && info.mode === 'daily') {
        if (card) card.hidden = true;
        continue;
      }
      if (card) card.hidden = false;

      if (stat.count === 0) {
        if (wrap) wrap.hidden = true;
        if (emptyNote) emptyNote.hidden = (key === 'temp' && stat.statusCount > 0);
        continue;
      }

      if (wrap) wrap.hidden = false;
      if (emptyNote) emptyNote.hidden = true;

      var cfg = buildVitalChartConfig(key, info, false);
      cfg.plugins = (cfg.plugins || []).concat([tooltipTogglePlugin()]);
      activeVitalCharts[key] = new root.Chart(canvas.getContext('2d'), cfg);
    }

    return info;
  }

  function renderCharts(readings, period, canvasMap, statMap) {
    return renderVitalCharts({ readings: readings, dailyControls: [] }, period, canvasMap, statMap, null);
  }

  /* ---- Dynamic Clinical Lab Charts ---- */

  function buildLabChartConfig(panel, labItems, bounds, forExport) {
    var Labs = getLabs();
    var seriesColors = ['#007AFF', '#FF9500', '#5856D6', '#34C759', '#FF2D55'];
    var datasets = [];

    for (var s = 0; s < panel.activeCodes.length; s++) {
      var code = panel.activeCodes[s];
      var def = Labs.getLabDef(code);
      var pts = [];
      for (var i = 0; i < labItems.length; i++) {
        var val = labItems[i].values ? labItems[i].values[code] : null;
        if (val !== null && val !== undefined && Number.isFinite(Number(val))) {
          pts.push({ x: labItems[i].ts, y: Number(val) });
        }
      }
      var color = panel.activeCodes.length === 1 ? (def.color || '#007AFF') : seriesColors[s % seriesColors.length];
      datasets.push({
        label: def.short || code,
        labCode: code,
        data: pts,
        borderColor: color,
        backgroundColor: panel.activeCodes.length === 1 ? 'rgba(0, 122, 255, 0.08)' : 'transparent',
        borderWidth: 2.2,
        tension: 0.2,
        fill: panel.activeCodes.length === 1 ? 'origin' : false,
        pointRadius: pts.map(function (p) { return Labs.isLabOutOfRef(code, p.y) ? 4.8 : 3.8; }),
        pointHoverRadius: 6.5,
        pointBackgroundColor: pts.map(function (p) {
          var out = Labs.isLabOutOfRef(code, p.y);
          if (out === 'high') return '#FF3B30';
          if (out === 'low') return '#FF9500';
          return color;
        }),
        pointBorderColor: '#FFFFFF',
        pointBorderWidth: 1.4
      });
    }

    var options = {
      responsive: !forExport,
      maintainAspectRatio: false,
      animation: forExport ? false : { duration: 220 },
      events: forExport ? [] : ['click'],
      interaction: { mode: 'index', axis: 'x', intersect: false },
      layout: { padding: { top: 8, right: 12, bottom: 2, left: 4 } },
      scales: baseScales(bounds, {
        ticks: {
          color: '#6E6E73',
          font: { size: forExport ? 11 : 10 },
          padding: 6,
          maxTicksLimit: 5,
          callback: function (v) {
            if (Math.abs(v) >= 1000) return Math.round(v).toLocaleString('pt-BR');
            return Number.isInteger(v) ? String(v) : Number(v).toFixed(1).replace('.', ',');
          }
        }
      }, forExport, true),
      plugins: {
        legend: {
          display: panel.activeCodes.length > 1,
          position: 'top',
          align: 'end',
          labels: {
            boxWidth: 9, boxHeight: 9, usePointStyle: true, pointStyle: 'circle',
            color: '#3A3A3C', font: { size: forExport ? 10.5 : 9.5, weight: '600' }, padding: 8
          }
        },
        tooltip: {
          enabled: !forExport,
          backgroundColor: 'rgba(28, 28, 30, 0.92)',
          titleFont: { size: 11, weight: '600' },
          bodyFont: { size: 12 },
          padding: 9,
          cornerRadius: 10,
          callbacks: {
            title: function (items) { return items && items.length ? formatDateFull(items[0].parsed.x) : ''; },
            label: function (ctx) {
              var code = ctx.dataset.labCode;
              var def = Labs.getLabDef(code);
              var flag = Labs.isLabOutOfRef(code, ctx.parsed.y);
              var suffix = flag === 'high' ? ' ↑' : (flag === 'low' ? ' ↓' : '');
              return ctx.dataset.label + ': ' + Labs.formatLabValue(code, ctx.parsed.y) + (def.unit ? ' ' + def.unit : '') + suffix;
            }
          }
        }
      }
    };

    var plugins = [];
    if (panel.refMin !== null || panel.refMax !== null) {
      plugins.push(refBandPlugin(panel.refMin, panel.refMax));
    }
    return { type: 'line', data: { datasets: datasets }, options: options, plugins: plugins };
  }

  function computeLabPanelStat(panel, labItems) {
    var Labs = getLabs();
    var latestParts = [];
    var anyAlert = false;
    for (var s = 0; s < panel.activeCodes.length; s++) {
      var code = panel.activeCodes[s];
      var lastVal = null;
      var lastTs = -1;
      for (var i = 0; i < labItems.length; i++) {
        var v = labItems[i].values ? labItems[i].values[code] : null;
        if (v !== null && v !== undefined && Number.isFinite(Number(v)) && labItems[i].ts >= lastTs) {
          lastVal = Number(v);
          lastTs = labItems[i].ts;
        }
      }
      if (lastVal !== null) {
        if (Labs.isLabOutOfRef(code, lastVal)) anyAlert = true;
        var label = panel.activeCodes.length > 1 ? Labs.getLabDef(code).short + ' ' : 'Últ.: ';
        latestParts.push(label + Labs.formatLabValue(code, lastVal));
      }
    }
    return { text: latestParts.join(' · ') || '—', alert: anyAlert };
  }

  function renderLabCharts(labs, period, category, containerEl) {
    if (typeof root.Chart === 'undefined') throw new Error('Chart.js não encontrado.');
    destroyLabCharts();
    if (!containerEl) return { count: 0, panels: 0 };

    var Labs = getLabs();
    var filtered = filterItemsByPeriod(labs, period);
    var labItems = filtered.items;
    var panels = Labs.buildChartPanelsForLabs(labItems, category || 'all');

    // Qualitative notes (cultures etc.)
    var notesRows = [];
    for (var i = labItems.length - 1; i >= 0; i--) {
      if (Array.isArray(labItems[i].notes) && labItems[i].notes.length > 0) {
        labItems[i].notes.forEach(function (n) {
          notesRows.push({ date: labItems[i].date, label: n.label, text: n.text });
        });
      }
    }

    if (panels.length === 0 && notesRows.length === 0) {
      containerEl.innerHTML = '<div class="card"><div class="chart-empty-note">Nenhum exame laboratorial neste filtro.</div></div>';
      return { count: labItems.length, panels: 0, startDateStr: filtered.startDateStr, endDateStr: filtered.endDateStr };
    }

    var html = '';
    for (var p = 0; p < panels.length; p++) {
      var panel = panels[p];
      var stat = computeLabPanelStat(panel, labItems);
      html +=
        '<article class="chart-card">' +
        '<div class="chart-header">' +
        '<div>' +
        '<h3 class="chart-title">' + escapeHtml(panel.title) + '</h3>' +
        (panel.refLabel ? '<p class="chart-sub">' + escapeHtml(panel.refLabel) + '</p>' : '') +
        '</div>' +
        '<span class="chart-stat tabular' + (stat.alert ? ' alert' : '') + '">' + escapeHtml(stat.text) + '</span>' +
        '</div>' +
        '<div class="chart-canvas-wrap"><canvas data-lab-panel="' + escapeHtml(panel.key) + '"></canvas></div>' +
        '</article>';
    }

    if (notesRows.length > 0) {
      html += '<article class="card card-flush" style="margin-top:12px;">';
      html += '<div class="list-row" style="background:var(--bg-subtle);min-height:40px;"><span class="list-row-title" style="font-size:13px;font-weight:700;">Culturas &amp; Exames Qualitativos</span></div>';
      for (var n = 0; n < notesRows.length; n++) {
        html +=
          '<div class="list-row">' +
          '<div class="list-row-text">' +
          '<span class="list-row-title" style="font-size:14px;">' + escapeHtml(notesRows[n].label) + '</span>' +
          '<span class="list-row-sub">' + escapeHtml(notesRows[n].text) + '</span>' +
          '</div>' +
          '<span class="tag-badge tabular">' + escapeHtml(notesRows[n].date.slice(0, 5)) + '</span>' +
          '</div>';
      }
      html += '</article>';
    }

    containerEl.innerHTML = html;

    var bounds = { xMin: filtered.xMin, xMax: filtered.xMax, spanDays: filtered.spanDays };
    for (var k = 0; k < panels.length; k++) {
      var canvas = containerEl.querySelector('canvas[data-lab-panel="' + panels[k].key + '"]');
      if (!canvas) continue;
      var cfg = buildLabChartConfig(panels[k], labItems, bounds, false);
      cfg.plugins = (cfg.plugins || []).concat([tooltipTogglePlugin()]);
      ensureOutsideDismissListener();
      activeLabCharts.push(new root.Chart(canvas.getContext('2d'), cfg));
    }

    return {
      count: labItems.length,
      panels: panels.length,
      startDateStr: filtered.startDateStr,
      endDateStr: filtered.endDateStr
    };
  }

  /* ---- Composite 2x PNG Export (Vitals + Labs) ---- */

  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, r);
    } else {
      ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
    }
  }

  async function exportCompositePng(bed, period, scope, labCategory) {
    if (typeof root.Chart === 'undefined') throw new Error('Chart.js não encontrado.');
    var effScope = scope || 'all';
    var includeVitals = effScope === 'all' || effScope === 'vitals';
    var includeLabs = effScope === 'all' || effScope === 'labs';

    var vitalInfo = buildVitalDatasetInfo(bed, period);
    var labFiltered = filterItemsByPeriod(bed.labs || [], period);
    var Labs = getLabs();
    var sections = [];

    if (includeVitals) {
      var vMeta = [
        { key: 'temp', title: 'Temperatura (°C)', subtitle: vitalInfo.mode === 'daily' ? 'Status térmico diário / pico' : 'Linha vermelha em 37,8 °C (febre)' },
        { key: 'pa', title: 'Pressão Arterial (mmHg)', subtitle: vitalInfo.mode === 'daily' ? 'Faixas diárias Máx–Mín (PAS e PAD)' : 'PAS e PAD com faixa entre curvas' },
        { key: 'fc', title: 'Frequência Cardíaca (bpm)', subtitle: vitalInfo.mode === 'daily' ? 'Faixa diária Máx–Mín' : '' },
        { key: 'spo2', title: 'SpO₂ (%)', subtitle: vitalInfo.mode === 'daily' ? 'Faixa diária Máx–Mín' : '' },
        { key: 'glicemia', title: 'Glicemia Capilar (mg/dL)', subtitle: 'Destaque para < 70 e > 140 mg/dL' }
      ];
      vMeta.forEach(function (m) {
        var st = computeVitalStat(m.key, vitalInfo);
        if (st.count > 0) {
          sections.push({
            kind: 'vital', key: m.key, title: m.title, subtitle: m.subtitle, stat: st
          });
        } else if (m.key === 'temp' && st.statusCount > 0) {
          sections.push({
            kind: 'tempStrip', title: 'Temperatura — Status Diário', subtitle: '', stat: st, items: vitalInfo.dailyItems
          });
        }
      });
    }

    if (includeLabs && labFiltered.items.length > 0) {
      var labPanels = Labs.buildChartPanelsForLabs(labFiltered.items, labCategory || 'all');
      labPanels.forEach(function (panel) {
        var st = computeLabPanelStat(panel, labFiltered.items);
        sections.push({
          kind: 'lab', panel: panel, title: panel.title, subtitle: panel.refLabel || '', stat: st
        });
      });
    }

    var dpr = 2;
    var logicalW = 900;
    var padX = 36;
    var headerH = 112;
    var sectionGap = 16;
    var footerH = 48;

    function secHeight(sec) {
      return sec.kind === 'tempStrip' ? 92 : 242;
    }

    var bodyH = sections.length > 0
      ? sections.reduce(function (sum, s) { return sum + secHeight(s); }, 0) + (sections.length - 1) * sectionGap
      : 140;
    var logicalH = headerH + bodyH + footerH + 24;

    var outCanvas = document.createElement('canvas');
    outCanvas.width = logicalW * dpr;
    outCanvas.height = logicalH * dpr;
    var ctx = outCanvas.getContext('2d');
    ctx.scale(dpr, dpr);

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, logicalW, logicalH);

    // Header band
    ctx.fillStyle = '#F2F2F7';
    drawRoundedRect(ctx, padX, 24, logicalW - padX * 2, 74, 14);
    ctx.fill();

    var fontFamily = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = '#1C1C1E';
    ctx.font = '700 22px ' + fontFamily;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(bed.leito + (bed.tag ? ' · ' + bed.tag : ''), padX + 20, 40);

    var periodLabel = period === '3d' ? 'Últimos 3 dias' : (period === '7d' ? 'Últimos 7 dias' : 'Todo o período');
    var scopeLabel = effScope === 'labs' ? 'Exames (#LAB)' : (effScope === 'vitals' ? 'Controles' : 'Controles & Exames');
    ctx.fillStyle = '#6E6E73';
    ctx.font = '500 13px ' + fontFamily;
    ctx.fillText(scopeLabel + ' · ' + periodLabel, padX + 20, 70);

    var now = new Date();
    ctx.textAlign = 'right';
    ctx.font = '500 12px ' + fontFamily;
    ctx.fillStyle = '#8E8E93';
    ctx.fillText('Gerado em ' + formatDateTimeFull(now.getTime()), logicalW - padX - 20, 48);

    var curY = headerH + 10;
    var chartW = logicalW - padX * 2 - 28;
    var chartH = 180;
    var labBounds = { xMin: labFiltered.xMin, xMax: labFiltered.xMax, spanDays: labFiltered.spanDays };

    if (sections.length === 0) {
      ctx.fillStyle = '#F9F9FB';
      drawRoundedRect(ctx, padX, curY, logicalW - padX * 2, 120, 14);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#8E8E93';
      ctx.font = '600 16px ' + fontFamily;
      ctx.fillText('Sem dados registrados para este período.', logicalW / 2, curY + 52);
    } else {
      for (var i = 0; i < sections.length; i++) {
        var sec = sections[i];
        var h = secHeight(sec);
        ctx.fillStyle = '#FFFFFF';
        drawRoundedRect(ctx, padX, curY, logicalW - padX * 2, h, 14);
        ctx.fill();
        ctx.strokeStyle = 'rgba(60, 60, 67, 0.14)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#1C1C1E';
        ctx.font = '700 15px ' + fontFamily;
        ctx.fillText(sec.title, padX + 18, curY + 13);

        if (sec.subtitle) {
          ctx.fillStyle = '#8E8E93';
          ctx.font = '500 11.5px ' + fontFamily;
          ctx.fillText(sec.subtitle, padX + 18, curY + 32);
        }

        ctx.textAlign = 'right';
        ctx.fillStyle = sec.stat.alert ? '#D7261C' : '#6E6E73';
        ctx.font = '600 12px ' + fontFamily;
        ctx.fillText(sec.stat.text, logicalW - padX - 18, curY + 15);

        if (sec.kind === 'tempStrip') {
          var px = padX + 18;
          var py = curY + 46;
          var items = sec.items.filter(function (d) { return d.tempStatus !== null; });
          items.forEach(function (d) {
            if (px + 54 > logicalW - padX - 18) return;
            var isF = d.tempStatus === 'febril';
            ctx.fillStyle = isF ? 'rgba(255,59,48,0.14)' : 'rgba(52,199,89,0.14)';
            drawRoundedRect(ctx, px, py, 50, 28, 7);
            ctx.fill();
            ctx.fillStyle = isF ? '#C9231B' : '#1B7E37';
            ctx.font = '700 11px ' + fontFamily;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(d.date.slice(0, 5), px + 25, py + 14);
            px += 55;
          });
        } else {
          var tempCanvas = document.createElement('canvas');
          tempCanvas.width = chartW;
          tempCanvas.height = chartH;
          tempCanvas.style.width = chartW + 'px';
          tempCanvas.style.height = chartH + 'px';

          var cfg = sec.kind === 'vital'
            ? buildVitalChartConfig(sec.key, vitalInfo, true)
            : buildLabChartConfig(sec.panel, labFiltered.items, labBounds, true);
          cfg.options.devicePixelRatio = dpr;
          var tempChart = new root.Chart(tempCanvas.getContext('2d'), cfg);
          ctx.drawImage(tempCanvas, padX + 14, curY + 50, chartW, chartH);
          tempChart.destroy();
        }

        curY += h + sectionGap;
      }
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#8E8E93';
    ctx.font = '500 11.5px ' + fontFamily;
    ctx.fillText('Acompanhamento de enfermaria · Processamento 100% local (sem dados nominais)', logicalW / 2, logicalH - 24);

    var safeName = String(bed.leito || 'leito').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'leito';
    var dateStamp = now.getFullYear() + pad2(now.getMonth() + 1) + pad2(now.getDate());
    var filename = 'evolucao-' + safeName + '-' + dateStamp + '.png';
    var dataUrl = outCanvas.toDataURL('image/png');
    var blob = await new Promise(function (resolve) {
      if (outCanvas.toBlob) outCanvas.toBlob(function (b) { resolve(b); }, 'image/png');
      else resolve(null);
    });
    return { blob: blob, dataUrl: dataUrl, filename: filename };
  }

  var api = {
    filterReadingsByPeriod: filterReadingsByPeriod,
    filterItemsByPeriod: filterItemsByPeriod,
    computeStatSummary: computeStatSummary,
    buildVitalDatasetInfo: buildVitalDatasetInfo,
    renderVitalCharts: renderVitalCharts,
    renderLabCharts: renderLabCharts,
    renderCharts: renderCharts,
    destroyVitalCharts: destroyVitalCharts,
    destroyLabCharts: destroyLabCharts,
    destroyCharts: destroyCharts,
    exportCompositePng: exportCompositePng
  };

  root.SinaisVitais = root.SinaisVitais || {};
  root.SinaisVitais.Charts = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
