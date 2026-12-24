(function (root) {
  'use strict';

  var activeCharts = {};

  function getParser() {
    if (root.SinaisVitais && root.SinaisVitais.Parser) {
      return root.SinaisVitais.Parser;
    }
    throw new Error('Parser module not loaded');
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

  function computeAxisBounds(readings) {
    if (!readings || readings.length === 0) {
      var now = Date.now();
      return { xMin: now - 3600 * 6000, xMax: now + 3600 * 6000, spanDays: 0.5 };
    }
    var minTs = readings[0].ts;
    var maxTs = readings[readings.length - 1].ts;
    if (minTs === maxTs) {
      var half = 6 * 3600 * 1000;
      return { xMin: minTs - half, xMax: maxTs + half, spanDays: 0.5 };
    }
    var span = maxTs - minTs;
    var pad = Math.max(span * 0.05, 30 * 60 * 1000);
    return {
      xMin: minTs - pad,
      xMax: maxTs + pad,
      spanDays: span / (24 * 3600 * 1000)
    };
  }

  function filterReadingsByPeriod(readings, period) {
    var sorted = Array.isArray(readings)
      ? readings.filter(function (r) { return r && Number.isFinite(r.ts); }).slice().sort(function (a, b) { return a.ts - b.ts; })
      : [];

    if (sorted.length === 0) {
      return { readings: [], startDateStr: '', endDateStr: '', xMin: 0, xMax: 0, spanDays: 0 };
    }

    var filtered = sorted;
    if (period === '3d' || period === '7d') {
      var daysBack = period === '3d' ? 2 : 6;
      var latest = sorted[sorted.length - 1].ts;
      var latestStart = startOfDay(latest);
      var cutoffDate = new Date(latestStart);
      cutoffDate.setDate(cutoffDate.getDate() - daysBack);
      var minCutoff = cutoffDate.getTime();
      var maxCutoff = endOfDay(latest);
      filtered = sorted.filter(function (r) { return r.ts >= minCutoff && r.ts <= maxCutoff; });
    }

    var bounds = computeAxisBounds(filtered);
    return {
      readings: filtered,
      startDateStr: filtered.length ? formatDateFull(filtered[0].ts) : '',
      endDateStr: filtered.length ? formatDateFull(filtered[filtered.length - 1].ts) : '',
      xMin: bounds.xMin,
      xMax: bounds.xMax,
      spanDays: bounds.spanDays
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

        // Place badge on the right unless a data point sits near the top-right badge area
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
        if (collidesRight) {
          bx = area.left + 8;
        }

        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(bx - 4, by - 1, tw + 8, 15, 4) : ctx.rect(bx - 4, by - 1, tw + 8, 15);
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
          ctx.beginPath();
          ctx.moveTo(area.left, yHigh);
          ctx.lineTo(area.right, yHigh);
          ctx.stroke();
        }
        if (yLow >= area.top && yLow <= area.bottom) {
          ctx.strokeStyle = 'rgba(255, 59, 48, 0.5)';
          ctx.beginPath();
          ctx.moveTo(area.left, yLow);
          ctx.lineTo(area.right, yLow);
          ctx.stroke();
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

  function baseScales(bounds, yOptions, forExport) {
    var showTime = bounds.spanDays <= 8;
    var fontSize = forExport ? 11 : 10;
    return {
      x: {
        type: 'linear',
        min: bounds.xMin,
        max: bounds.xMax,
        grid: {
          color: 'rgba(60, 60, 67, 0.08)',
          drawTicks: false
        },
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
            if (showTime) {
              return [formatDateShort(value), formatTimeShort(value)];
            }
            return formatDateShort(value);
          }
        }
      },
      y: Object.assign({
        grid: {
          color: 'rgba(60, 60, 67, 0.08)',
          drawTicks: false
        },
        border: { display: false },
        ticks: {
          color: '#6E6E73',
          font: { size: fontSize },
          padding: 6,
          maxTicksLimit: 5
        }
      }, yOptions || {})
    };
  }

  function buildChartConfig(key, readings, bounds, forExport) {
    var Parser = getParser();
    var interactive = !forExport;

    var baseOptions = {
      responsive: !forExport,
      maintainAspectRatio: false,
      animation: forExport ? false : { duration: 240 },
      interaction: { mode: 'nearest', axis: 'x', intersect: false },
      layout: {
        padding: { top: 8, right: 12, bottom: 2, left: 4 }
      },
      plugins: {
        legend: {
          display: key === 'pa',
          position: 'top',
          align: 'end',
          labels: {
            boxWidth: 10,
            boxHeight: 10,
            usePointStyle: true,
            pointStyle: 'circle',
            color: '#3A3A3C',
            font: { size: forExport ? 11 : 10, weight: '600' },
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
              return formatDateTimeFull(items[0].parsed.x);
            }
          }
        }
      }
    };

    if (key === 'temp') {
      var tPts = readings
        .filter(function (r) { return r.temp !== null && r.temp !== undefined; })
        .map(function (r) { return { x: r.ts, y: Number(r.temp) }; });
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
      }, forExport);

      baseOptions.plugins.tooltip.callbacks.label = function (ctx) {
        var v = ctx.parsed.y;
        var flag = v >= 37.8 ? ' (Febre)' : '';
        return 'Temp: ' + Parser.formatTempPt(v) + ' °C' + flag;
      };

      return {
        type: 'line',
        data: {
          datasets: [{
            label: 'Temperatura (°C)',
            data: tPts,
            borderColor: '#007AFF',
            backgroundColor: 'rgba(0, 122, 255, 0.08)',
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
      var bpRows = readings.filter(function (r) {
        return (r.pas !== null && r.pas !== undefined) || (r.pad !== null && r.pad !== undefined);
      });
      var pasPts = bpRows.map(function (r) { return { x: r.ts, y: r.pas !== null && r.pas !== undefined ? Number(r.pas) : null }; });
      var padPts = bpRows.map(function (r) { return { x: r.ts, y: r.pad !== null && r.pad !== undefined ? Number(r.pad) : null }; });

      baseOptions.scales = baseScales(bounds, {
        suggestedMin: 50,
        suggestedMax: 150
      }, forExport);

      baseOptions.plugins.tooltip.callbacks.label = function (ctx) {
        if (ctx.parsed.y === null) return null;
        return ctx.dataset.label + ': ' + Math.round(ctx.parsed.y) + ' mmHg';
      };

      return {
        type: 'line',
        data: {
          datasets: [
            {
              label: 'PAS',
              data: pasPts,
              borderColor: '#007AFF',
              backgroundColor: 'rgba(0, 122, 255, 0.14)',
              borderWidth: 2.2,
              tension: 0.2,
              spanGaps: true,
              fill: '+1',
              pointRadius: 4,
              pointHoverRadius: 6.5,
              pointBackgroundColor: '#007AFF',
              pointBorderColor: '#FFFFFF',
              pointBorderWidth: 1.5
            },
            {
              label: 'PAD',
              data: padPts,
              borderColor: '#5856D6',
              backgroundColor: 'rgba(88, 86, 214, 0.1)',
              borderWidth: 2.2,
              tension: 0.2,
              spanGaps: true,
              fill: false,
              pointRadius: 4,
              pointHoverRadius: 6.5,
              pointBackgroundColor: '#5856D6',
              pointBorderColor: '#FFFFFF',
              pointBorderWidth: 1.5
            }
          ]
        },
        options: baseOptions,
        plugins: []
      };
    }

    if (key === 'fc') {
      var fcPts = readings
        .filter(function (r) { return r.fc !== null && r.fc !== undefined; })
        .map(function (r) { return { x: r.ts, y: Number(r.fc) }; });

      baseOptions.scales = baseScales(bounds, {
        suggestedMin: 50,
        suggestedMax: 120
      }, forExport);

      baseOptions.plugins.tooltip.callbacks.label = function (ctx) {
        return 'FC: ' + Math.round(ctx.parsed.y) + ' bpm';
      };

      return {
        type: 'line',
        data: {
          datasets: [{
            label: 'FC (bpm)',
            data: fcPts,
            borderColor: '#FF2D55',
            backgroundColor: 'rgba(255, 45, 85, 0.08)',
            borderWidth: 2.2,
            tension: 0.22,
            fill: 'origin',
            pointRadius: 4,
            pointHoverRadius: 6.5,
            pointBackgroundColor: fcPts.map(function (p) { return (p.y > 100 || p.y < 60) ? '#FF3B30' : '#FF2D55'; }),
            pointBorderColor: '#FFFFFF',
            pointBorderWidth: 1.5
          }]
        },
        options: baseOptions,
        plugins: []
      };
    }

    if (key === 'spo2') {
      var sPts = readings
        .filter(function (r) { return r.spo2 !== null && r.spo2 !== undefined; })
        .map(function (r) { return { x: r.ts, y: Number(r.spo2) }; });

      baseOptions.scales = baseScales(bounds, {
        suggestedMin: 90,
        suggestedMax: 100
      }, forExport);

      baseOptions.plugins.tooltip.callbacks.label = function (ctx) {
        return 'SpO₂: ' + Math.round(ctx.parsed.y) + '%';
      };

      return {
        type: 'line',
        data: {
          datasets: [{
            label: 'SpO₂ (%)',
            data: sPts,
            borderColor: '#34C759',
            backgroundColor: 'rgba(52, 199, 89, 0.09)',
            borderWidth: 2.2,
            tension: 0.22,
            fill: 'origin',
            pointRadius: sPts.map(function (p) { return p.y < 92 ? 5.5 : 4; }),
            pointHoverRadius: 6.5,
            pointBackgroundColor: sPts.map(function (p) {
              if (p.y < 92) return '#FF3B30';
              if (p.y < 95) return '#FF9500';
              return '#34C759';
            }),
            pointBorderColor: '#FFFFFF',
            pointBorderWidth: 1.5
          }]
        },
        options: baseOptions,
        plugins: []
      };
    }

    // Glicemia Capilar (mg/dL)
    var gPts = readings
      .filter(function (r) { return r.glicemia !== null && r.glicemia !== undefined; })
      .map(function (r) { return { x: r.ts, y: Number(r.glicemia) }; });
    var gVals = gPts.map(function (p) { return p.y; });
    var gMin = gVals.length ? Math.min(55, Math.min.apply(null, gVals) - 10) : 55;
    var gMax = gVals.length ? Math.max(160, Math.max.apply(null, gVals) + 15) : 160;

    baseOptions.scales = baseScales(bounds, {
      suggestedMin: Math.max(0, Math.floor(gMin / 10) * 10),
      suggestedMax: Math.ceil(gMax / 10) * 10
    }, forExport);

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
          borderWidth: 1.8,
          tension: 0.16,
          fill: false,
          pointRadius: gPts.map(function (p) { return (p.y < 70 || p.y > 140) ? 6 : 4.5; }),
          pointHoverRadius: 7.5,
          pointBackgroundColor: gPts.map(function (p) {
            if (p.y < 70) return '#FF3B30';
            if (p.y > 140) return '#FF9500';
            return '#34C759';
          }),
          pointBorderColor: '#FFFFFF',
          pointBorderWidth: 1.6
        }]
      },
      options: baseOptions,
      plugins: [glucoseZonePlugin()]
    };
  }

  function computeStatSummary(key, readings) {
    var Parser = getParser();
    if (key === 'temp') {
      var ts = readings.filter(function (r) { return r.temp !== null; }).map(function (r) { return Number(r.temp); });
      if (!ts.length) return { count: 0, text: 'Sem registros', alert: false };
      var maxT = Math.max.apply(null, ts);
      var minT = Math.min.apply(null, ts);
      return {
        count: ts.length,
        text: 'Mín ' + Parser.formatTempPt(minT) + ' · Máx ' + Parser.formatTempPt(maxT) + ' °C',
        alert: maxT >= 37.8
      };
    }
    if (key === 'pa') {
      var ps = readings.filter(function (r) { return r.pas !== null; }).map(function (r) { return Number(r.pas); });
      var pd = readings.filter(function (r) { return r.pad !== null; }).map(function (r) { return Number(r.pad); });
      if (!ps.length && !pd.length) return { count: 0, text: 'Sem registros', alert: false };
      var parts = [];
      if (ps.length) parts.push('PAS ' + Math.min.apply(null, ps) + '–' + Math.max.apply(null, ps));
      if (pd.length) parts.push('PAD ' + Math.min.apply(null, pd) + '–' + Math.max.apply(null, pd));
      return {
        count: Math.max(ps.length, pd.length),
        text: parts.join(' · ') + ' mmHg',
        alert: false
      };
    }
    if (key === 'fc') {
      var fcs = readings.filter(function (r) { return r.fc !== null; }).map(function (r) { return Number(r.fc); });
      if (!fcs.length) return { count: 0, text: 'Sem registros', alert: false };
      return {
        count: fcs.length,
        text: 'Mín ' + Math.min.apply(null, fcs) + ' · Máx ' + Math.max.apply(null, fcs) + ' bpm',
        alert: fcs.some(function (v) { return v > 100 || v < 60; })
      };
    }
    if (key === 'spo2') {
      var sp = readings.filter(function (r) { return r.spo2 !== null; }).map(function (r) { return Number(r.spo2); });
      if (!sp.length) return { count: 0, text: 'Sem registros', alert: false };
      var minS = Math.min.apply(null, sp);
      return {
        count: sp.length,
        text: 'Mín ' + minS + ' · Máx ' + Math.max.apply(null, sp) + '%',
        alert: minS < 92
      };
    }
    var gs = readings.filter(function (r) { return r.glicemia !== null; }).map(function (r) { return Number(r.glicemia); });
    if (!gs.length) return { count: 0, text: 'Sem registros', alert: false };
    var hasAlert = gs.some(function (v) { return v < 70 || v > 140; });
    return {
      count: gs.length,
      text: 'Mín ' + Math.min.apply(null, gs) + ' · Máx ' + Math.max.apply(null, gs) + ' mg/dL',
      alert: hasAlert
    };
  }

  function destroyCharts() {
    var keys = Object.keys(activeCharts);
    for (var i = 0; i < keys.length; i++) {
      try {
        activeCharts[keys[i]].destroy();
      } catch (_) {}
      delete activeCharts[keys[i]];
    }
  }

  function renderCharts(readings, period, canvasMap, statMap) {
    if (typeof root.Chart === 'undefined') {
      throw new Error('Chart.js não encontrado.');
    }
    var filteredInfo = filterReadingsByPeriod(readings, period);
    var chartKeys = ['temp', 'pa', 'fc', 'spo2', 'glicemia'];
    var bounds = {
      xMin: filteredInfo.xMin,
      xMax: filteredInfo.xMax,
      spanDays: filteredInfo.spanDays
    };

    for (var i = 0; i < chartKeys.length; i++) {
      var key = chartKeys[i];
      var canvas = canvasMap && canvasMap[key];
      var stat = computeStatSummary(key, filteredInfo.readings);
      if (statMap && statMap[key]) {
        statMap[key](stat);
      }
      if (!canvas) continue;

      if (activeCharts[key]) {
        try { activeCharts[key].destroy(); } catch (_) {}
        delete activeCharts[key];
      }

      var card = canvas.closest('.chart-card');
      var emptyNote = card ? card.querySelector('.chart-empty-note') : null;
      var wrap = canvas.parentElement;

      if (stat.count === 0) {
        if (wrap) wrap.hidden = true;
        if (emptyNote) emptyNote.hidden = false;
        continue;
      }

      if (wrap) wrap.hidden = false;
      if (emptyNote) emptyNote.hidden = true;

      var cfg = buildChartConfig(key, filteredInfo.readings, bounds, false);
      activeCharts[key] = new root.Chart(canvas.getContext('2d'), cfg);
    }

    return filteredInfo;
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, r);
    } else {
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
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

  async function exportCompositePng(bed, period) {
    if (typeof root.Chart === 'undefined') {
      throw new Error('Chart.js não encontrado.');
    }
    var filteredInfo = filterReadingsByPeriod(bed.readings || [], period);
    var chartMeta = [
      { key: 'temp', title: 'Temperatura (°C)', subtitle: 'Linha vermelha em 37,8 °C (febre)' },
      { key: 'pa', title: 'Pressão Arterial (mmHg)', subtitle: 'PAS e PAD com faixa entre curvas' },
      { key: 'fc', title: 'Frequência Cardíaca (bpm)', subtitle: '' },
      { key: 'spo2', title: 'SpO₂ (%)', subtitle: '' },
      { key: 'glicemia', title: 'Glicemia Capilar (mg/dL)', subtitle: 'Destaque para < 70 (vermelho) e > 140 (âmbar)' }
    ];

    var activeSections = [];
    for (var i = 0; i < chartMeta.length; i++) {
      var m = chartMeta[i];
      var stat = computeStatSummary(m.key, filteredInfo.readings);
      if (stat.count > 0) {
        activeSections.push({ meta: m, stat: stat });
      }
    }

    var dpr = 2;
    var logicalW = 900;
    var padX = 36;
    var headerH = 112;
    var sectionH = 248;
    var sectionGap = 18;
    var footerH = 52;
    var bodyH = activeSections.length > 0
      ? activeSections.length * sectionH + (activeSections.length - 1) * sectionGap
      : 140;
    var logicalH = headerH + bodyH + footerH + 24;

    var outCanvas = document.createElement('canvas');
    outCanvas.width = logicalW * dpr;
    outCanvas.height = logicalH * dpr;
    var ctx = outCanvas.getContext('2d');
    ctx.scale(dpr, dpr);

    // Clean white background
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
    var titleText = bed.leito + (bed.tag ? ' · ' + bed.tag : '');
    ctx.fillText(titleText, padX + 20, 40);

    var periodLabel = period === '3d' ? 'Últimos 3 dias' : (period === '7d' ? 'Últimos 7 dias' : 'Todo o período');
    var rangeLabel = filteredInfo.startDateStr
      ? (filteredInfo.startDateStr === filteredInfo.endDateStr
          ? filteredInfo.startDateStr
          : filteredInfo.startDateStr + ' a ' + filteredInfo.endDateStr)
      : 'Sem aferições';

    ctx.fillStyle = '#6E6E73';
    ctx.font = '500 13px ' + fontFamily;
    ctx.fillText('Sinais Vitais · ' + periodLabel + ' (' + rangeLabel + ')', padX + 20, 70);

    var now = new Date();
    var genText = 'Gerado em ' + formatDateTimeFull(now.getTime());
    ctx.textAlign = 'right';
    ctx.font = '500 12px ' + fontFamily;
    ctx.fillStyle = '#8E8E93';
    ctx.fillText(genText, logicalW - padX - 20, 48);
    ctx.fillText(filteredInfo.readings.length + ' aferição(ões)', logicalW - padX - 20, 68);

    var curY = headerH + 10;
    var bounds = {
      xMin: filteredInfo.xMin,
      xMax: filteredInfo.xMax,
      spanDays: filteredInfo.spanDays
    };

    if (activeSections.length === 0) {
      ctx.fillStyle = '#F9F9FB';
      drawRoundedRect(ctx, padX, curY, logicalW - padX * 2, 120, 14);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#8E8E93';
      ctx.font = '600 16px ' + fontFamily;
      ctx.fillText('Sem sinais vitais registrados para este período.', logicalW / 2, curY + 52);
    } else {
      var chartW = logicalW - padX * 2 - 28;
      var chartH = 186;

      for (var s = 0; s < activeSections.length; s++) {
        var sec = activeSections[s];
        ctx.fillStyle = '#FFFFFF';
        drawRoundedRect(ctx, padX, curY, logicalW - padX * 2, sectionH, 14);
        ctx.fill();
        ctx.strokeStyle = 'rgba(60, 60, 67, 0.14)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#1C1C1E';
        ctx.font = '700 15px ' + fontFamily;
        ctx.fillText(sec.meta.title, padX + 18, curY + 14);

        if (sec.meta.subtitle) {
          ctx.fillStyle = '#8E8E93';
          ctx.font = '500 11.5px ' + fontFamily;
          ctx.fillText(sec.meta.subtitle, padX + 18, curY + 34);
        }

        ctx.textAlign = 'right';
        ctx.fillStyle = sec.stat.alert ? '#D7261C' : '#6E6E73';
        ctx.font = '600 12.5px ' + fontFamily;
        ctx.fillText(sec.stat.text, logicalW - padX - 18, curY + 16);

        // Render offscreen Chart.js canvas at crisp 2x DPR
        var tempCanvas = document.createElement('canvas');
        tempCanvas.width = chartW;
        tempCanvas.height = chartH;
        tempCanvas.style.width = chartW + 'px';
        tempCanvas.style.height = chartH + 'px';

        var cfg = buildChartConfig(sec.meta.key, filteredInfo.readings, bounds, true);
        cfg.options.devicePixelRatio = dpr;
        var tempChart = new root.Chart(tempCanvas.getContext('2d'), cfg);
        ctx.drawImage(tempCanvas, padX + 14, curY + 52, chartW, chartH);
        tempChart.destroy();

        curY += sectionH + sectionGap;
      }
    }

    // Footer
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#8E8E93';
    ctx.font = '500 11.5px ' + fontFamily;
    ctx.fillText('Acompanhamento de enfermaria · Processamento 100% local (sem dados nominais)', logicalW / 2, logicalH - 26);

    var safeName = String(bed.leito || 'leito')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'leito';
    var dateStamp = now.getFullYear() + pad2(now.getMonth() + 1) + pad2(now.getDate());
    var filename = 'sinais-vitais-' + safeName + '-' + dateStamp + '.png';

    var dataUrl = outCanvas.toDataURL('image/png');
    var blob = await new Promise(function (resolve) {
      if (outCanvas.toBlob) {
        outCanvas.toBlob(function (b) { resolve(b); }, 'image/png');
      } else {
        resolve(null);
      }
    });

    return { blob: blob, dataUrl: dataUrl, filename: filename };
  }

  var api = {
    filterReadingsByPeriod: filterReadingsByPeriod,
    computeStatSummary: computeStatSummary,
    renderCharts: renderCharts,
    destroyCharts: destroyCharts,
    exportCompositePng: exportCompositePng
  };

  root.SinaisVitais = root.SinaisVitais || {};
  root.SinaisVitais.Charts = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
