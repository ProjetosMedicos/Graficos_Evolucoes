(function (root) {
  'use strict';

  var Storage = root.SinaisVitais.Storage;
  var Parser = root.SinaisVitais.Parser;
  var OCR = root.SinaisVitais.OCR;
  var Charts = root.SinaisVitais.Charts;
  var Summary = root.SinaisVitais.Summary;

  var state = Storage.loadState();
  var currentTab = 'registrar';
  var currentEntryMode = 'text';
  var currentOcrLang = 'por';
  var currentOcrMode = 'auto';
  var selectedEvolutionDay = 'all';
  var toastTimer = null;

  var GEMINI_PROMPT = [
    'Extraia todos os sinais vitais desta imagem de prontuário, ignorando qualquer nome ou dado pessoal do paciente.',
    'Retorne APENAS uma linha por horário, sem explicações e sem markdown extra, exatamente neste formato separado por |:',
    'DD/MM/AAAA HH:MM | GLICEMIA | TEMP | FC | PAS/PAD | SPO2 | FR',
    '',
    'Regras:',
    '- Ignore segundos (:SS) na hora e ignore a coluna P.A.M.',
    '- Use "-" para qualquer campo vazio.',
    '- Remova as unidades e ícones (círculos/setas), deixando só os números (1 casa decimal na temperatura, inteiros nos demais; PAS/PAD como 120/80).'
  ].join('\n');

  // Interactive crop/rotate state
  var cropState = {
    file: null,
    img: null,
    objectUrl: null,
    rotation: 0,
    crop: { x: 0, y: 0, w: 1, h: 1 },
    drag: null,
    viewBox: { x: 0, y: 0, w: 0, h: 0 }
  };

  // Modal working state
  var reviewState = { rows: [], previewDataUrl: null, meta: null, reconstructedText: '' };
  var editingBedId = null;
  var bedFormGenero = 'F';
  var editingReadingOrigDt = null;
  var validatedBackup = null;
  var lastExportedPng = null;

  var SAMPLE_RAW_TEXT = [
    '20/12/2026 06:15 | 64 | 36.7 | 74 | 112/70 | 96 | 16',
    '20/12/2026 12:30 | 148 | 38.2 | 98 | 132/84 | 94 | 22',
    '21/12/2026 07:00 | 95 | 36.5 | 69 | 118/74 | 97 | 16',
    '21/12/2026 14:20 | 140 | 36.9 | 81 | 126/80 | 98 | 18',
    '22/12/2026 08:30 | 102 | 36.6 | 75 | 110/70 | 98 | -'
  ].join('\n');

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function toInputDate(dateObj) {
    return dateObj.getFullYear() + '-' + pad2(dateObj.getMonth() + 1) + '-' + pad2(dateObj.getDate());
  }

  function toInputTime(dateObj) {
    return pad2(dateObj.getHours()) + ':' + pad2(dateObj.getMinutes());
  }

  function brDateToIso(brDate) {
    var m = String(brDate || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!m) return '';
    return m[3] + '-' + m[2] + '-' + m[1];
  }

  function isoDateToBr(isoDate) {
    var m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return '';
    return m[3] + '/' + m[2] + '/' + m[1];
  }

  function showToast(msg, type) {
    var el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'toast show' + (type ? ' ' + type : '');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove('show');
    }, 2800);
  }

  async function copyTextToClipboard(text, successMsg) {
    if (!text) return false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        showToast(successMsg || 'Copiado!', 'success');
        return true;
      }
    } catch (_) {}
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      if (ok) {
        showToast(successMsg || 'Copiado!', 'success');
        return true;
      }
    } catch (_) {}
    showToast('Não foi possível copiar automaticamente. Selecione o texto manualmente.', 'error');
    return false;
  }

  function openModal(id) {
    var el = $(id);
    if (!el) return;
    el.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeModal(id) {
    var el = $(id);
    if (!el) return;
    el.hidden = true;
    var anyOpen = document.querySelector('.modal-backdrop:not([hidden])');
    if (!anyOpen) {
      document.body.style.overflow = '';
    }
  }

  function updateOnlineLabel() {
    var lbl = $('localStatusLabel');
    if (!lbl) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      lbl.textContent = 'Offline · dados salvos localmente';
    } else {
      lbl.textContent = '100% local · sem nomes';
    }
  }

  function setManualNow() {
    var now = new Date();
    if ($('manualDate')) $('manualDate').value = toInputDate(now);
    if ($('manualTime')) $('manualTime').value = toInputTime(now);
  }

  function getActiveBeds() {
    return state.beds.filter(function (b) { return !b.archived; });
  }

  function getArchivedBeds() {
    return state.beds.filter(function (b) { return b.archived; });
  }

  function renderBedStrip() {
    var strip = $('bedStrip');
    var activeBeds = getActiveBeds();
    var active = Storage.getActiveBed(state);
    var html = '';
    for (var i = 0; i < activeBeds.length; i++) {
      var b = activeBeds[i];
      var isAct = active && b.id === active.id;
      html +=
        '<button type="button" class="bed-pill' + (isAct ? ' active' : '') + '" data-select-bed="' + escapeHtml(b.id) + '">' +
        '<span>' + escapeHtml(b.leito) + '</span>' +
        (b.tag ? '<span class="pill-tag">' + escapeHtml(b.tag) + '</span>' : '') +
        '</button>';
    }
    html += '<button type="button" class="bed-pill add-pill" id="btnStripNewBed">+ Leito</button>';
    strip.innerHTML = html;

    var pills = strip.querySelectorAll('[data-select-bed]');
    for (var p = 0; p < pills.length; p++) {
      pills[p].addEventListener('click', function () {
        var id = this.getAttribute('data-select-bed');
        if (id && id !== state.activeBedId) {
          state.activeBedId = id;
          Storage.saveState(state);
          selectedEvolutionDay = 'all';
          renderAll();
        }
      });
    }
    var addBtn = $('btnStripNewBed');
    if (addBtn) {
      addBtn.addEventListener('click', function () {
        openBedFormModal(null);
      });
    }
  }

  function renderActiveBedBanner() {
    var bed = Storage.getActiveBed(state);
    var banner = $('activeBedCard');
    var emptyState = $('noActiveBedState');
    var badge = $('recordsTabBadge');

    if (!bed) {
      banner.hidden = true;
      emptyState.hidden = false;
      badge.hidden = true;
      var views = document.querySelectorAll('.tab-view');
      for (var i = 0; i < views.length; i++) views[i].hidden = true;
      return;
    }

    banner.hidden = false;
    emptyState.hidden = true;

    $('activeBedName').textContent = bed.leito;
    var tagEl = $('activeBedTag');
    if (bed.tag) {
      tagEl.textContent = bed.tag;
      tagEl.hidden = false;
    } else {
      tagEl.hidden = true;
    }

    var count = bed.readings.length;
    if (count === 0) {
      $('activeBedSub').textContent = 'Nenhum sinal vital registrado';
      badge.hidden = true;
      $('demoHelperCard').hidden = false;
    } else {
      var latest = bed.readings[bed.readings.length - 1];
      $('activeBedSub').textContent =
        count + (count === 1 ? ' aferição' : ' aferições') + ' · última em ' + latest.datetime;
      badge.textContent = String(count);
      badge.hidden = false;
      $('demoHelperCard').hidden = true;
    }

    // Show current tab view
    var viewMap = {
      registrar: 'viewRegistrar',
      graficos: 'viewGraficos',
      evolucao: 'viewEvolucao',
      registros: 'viewRegistros'
    };
    Object.keys(viewMap).forEach(function (k) {
      $(viewMap[k]).hidden = k !== currentTab;
    });
  }

  function switchTab(tab) {
    currentTab = tab;
    var btns = document.querySelectorAll('.tab-btn[data-tab]');
    for (var i = 0; i < btns.length; i++) {
      var isAct = btns[i].getAttribute('data-tab') === tab;
      btns[i].classList.toggle('active', isAct);
      if (isAct) {
        btns[i].setAttribute('aria-current', 'page');
      } else {
        btns[i].removeAttribute('aria-current');
      }
    }
    renderActiveBedBanner();
    var bed = Storage.getActiveBed(state);
    if (!bed) return;
    if (tab === 'graficos') renderChartsView(bed);
    if (tab === 'evolucao') renderEvolutionView(bed);
    if (tab === 'registros') renderRecordsView(bed);
  }

  function switchEntryMode(mode) {
    currentEntryMode = mode;
    var map = {
      ocr: 'entryPaneOcr',
      text: 'entryPaneText',
      manual: 'entryPaneManual'
    };
    var btns = document.querySelectorAll('[data-entry-mode]');
    for (var i = 0; i < btns.length; i++) {
      var m = btns[i].getAttribute('data-entry-mode');
      var active = m === mode;
      btns[i].classList.toggle('active', active);
      btns[i].setAttribute('aria-selected', active ? 'true' : 'false');
    }
    Object.keys(map).forEach(function (k) {
      $(map[k]).hidden = k !== mode;
    });
  }

  function renderChartsView(bed) {
    var period = (bed.prefs && bed.prefs.periodoGrafico) || 'all';
    var pBtns = document.querySelectorAll('[data-chart-period]');
    for (var i = 0; i < pBtns.length; i++) {
      pBtns[i].classList.toggle('active', pBtns[i].getAttribute('data-chart-period') === period);
    }

    var empty = $('chartsEmptyState');
    var stack = $('chartsStack');
    var exportBtn = $('btnExportPng');
    var badge = $('chartPeriodBadge');

    if (!bed.readings || bed.readings.length === 0) {
      empty.hidden = false;
      stack.hidden = true;
      exportBtn.disabled = true;
      badge.textContent = 'Sem registros';
      Charts.destroyCharts();
      return;
    }

    empty.hidden = true;
    stack.hidden = false;
    exportBtn.disabled = false;

    var canvasMap = {
      temp: $('chartTemp'),
      pa: $('chartPa'),
      fc: $('chartFc'),
      spo2: $('chartSpo2'),
      glicemia: $('chartGlicemia')
    };

    var statIds = {
      temp: 'statTemp',
      pa: 'statPa',
      fc: 'statFc',
      spo2: 'statSpo2',
      glicemia: 'statGlicemia'
    };

    var statMap = {};
    Object.keys(statIds).forEach(function (key) {
      statMap[key] = function (stat) {
        var el = $(statIds[key]);
        if (!el) return;
        el.textContent = stat.text;
        el.classList.toggle('alert', Boolean(stat.alert));
      };
    });

    try {
      var info = Charts.renderCharts(bed.readings, period, canvasMap, statMap);
      if (info.readings.length === 0) {
        badge.textContent = '0 aferições no período';
      } else if (info.startDateStr === info.endDateStr) {
        badge.textContent = info.startDateStr + ' · ' + info.readings.length + ' afer.';
      } else {
        badge.textContent = info.startDateStr + ' a ' + info.endDateStr + ' · ' + info.readings.length + ' afer.';
      }
    } catch (err) {
      showToast('Erro ao desenhar gráficos: ' + err.message, 'error');
    }
  }

  function renderEvolutionView(bed) {
    var prefs = bed.prefs || Storage.defaultPrefs();
    $('btnGeneroF').classList.toggle('active', prefs.genero !== 'M');
    $('btnGeneroM').classList.toggle('active', prefs.genero === 'M');
    $('toggleIncluirHgt').checked = Boolean(prefs.incluirHgt);
    $('toggleFrAusente').checked = typeof prefs.frAusenteEupneico === 'boolean' ? prefs.frAusenteEupneico : true;

    var empty = $('evolutionEmptyState');
    var content = $('evolutionContent');
    if (!bed.readings || bed.readings.length === 0) {
      empty.hidden = false;
      content.hidden = true;
      return;
    }

    empty.hidden = true;
    content.hidden = false;

    var ev = Summary.generateEvolution(bed.readings, {
      genero: prefs.genero,
      incluirHgt: prefs.incluirHgt,
      frAusenteEupneico: prefs.frAusenteEupneico
    });

    if (selectedEvolutionDay !== 'all') {
      var exists = ev.days.some(function (d) { return d.dateStr === selectedEvolutionDay; });
      if (!exists) selectedEvolutionDay = 'all';
    }

    var pillsHtml =
      '<button type="button" class="day-pill' + (selectedEvolutionDay === 'all' ? ' active' : '') + '" data-ev-day="all">' +
      'Todos (' + ev.days.length + ')' +
      '</button>';
    for (var i = 0; i < ev.days.length; i++) {
      var d = ev.days[i];
      pillsHtml +=
        '<button type="button" class="day-pill tabular' + (selectedEvolutionDay === d.dateStr ? ' active' : '') + '" data-ev-day="' + escapeHtml(d.dateStr) + '">' +
        escapeHtml(d.dateStr.slice(0, 5)) +
        '</button>';
    }
    var pillsEl = $('evolutionDayPills');
    pillsEl.innerHTML = pillsHtml;
    var pButtons = pillsEl.querySelectorAll('[data-ev-day]');
    for (var p = 0; p < pButtons.length; p++) {
      pButtons[p].addEventListener('click', function () {
        selectedEvolutionDay = this.getAttribute('data-ev-day') || 'all';
        renderEvolutionView(bed);
      });
    }

    var previewText = ev.fullText;
    if (selectedEvolutionDay !== 'all') {
      var dayObj = ev.days.find(function (x) { return x.dateStr === selectedEvolutionDay; });
      previewText = dayObj ? dayObj.text : '';
      $('btnCopySummaryLabel').textContent = 'Copiar dia ' + selectedEvolutionDay;
      $('copyAllRow').hidden = false;
    } else {
      $('btnCopySummaryLabel').textContent = 'Copiar resumo (' + ev.days.length + (ev.days.length === 1 ? ' dia)' : ' dias)');
      $('copyAllRow').hidden = true;
    }

    $('evolutionPreviewText').textContent = previewText;
    $('evolutionPreviewText').setAttribute('data-copy-text', previewText);
    $('btnCopyAllDays').setAttribute('data-copy-text', ev.fullText);

    // Quick copy list per day
    var listEl = $('evolutionDailyList');
    var listHtml = '';
    for (var k = 0; k < ev.days.length; k++) {
      var item = ev.days[k];
      listHtml +=
        '<div class="evolution-day-card">' +
        '<div class="evolution-day-text">' + escapeHtml(item.text) + '</div>' +
        '<button type="button" class="copy-mini-btn" data-copy-line="' + escapeHtml(item.dateStr) + '">Copiar</button>' +
        '</div>';
    }
    listEl.innerHTML = listHtml;
    var copyBtns = listEl.querySelectorAll('[data-copy-line]');
    for (var c = 0; c < copyBtns.length; c++) {
      copyBtns[c].addEventListener('click', function () {
        var dtKey = this.getAttribute('data-copy-line');
        var target = ev.days.find(function (x) { return x.dateStr === dtKey; });
        if (target) copyTextToClipboard(target.text, 'Evolução de ' + dtKey + ' copiada!');
      });
    }
  }

  function renderRecordsView(bed) {
    var empty = $('recordsEmptyState');
    var container = $('recordsContainer');
    if (!bed.readings || bed.readings.length === 0) {
      empty.hidden = false;
      container.innerHTML = '';
      return;
    }

    empty.hidden = true;
    // Group newest day first, newest reading first inside day
    var groups = Object.create(null);
    var dayOrder = [];
    var desc = bed.readings.slice().sort(function (a, b) { return b.ts - a.ts; });

    for (var i = 0; i < desc.length; i++) {
      var r = desc[i];
      var dKey = Parser.dateKeyFromDatetime(r.datetime);
      if (!groups[dKey]) {
        groups[dKey] = [];
        dayOrder.push(dKey);
      }
      groups[dKey].push(r);
    }

    var html = '';
    for (var g = 0; g < dayOrder.length; g++) {
      var dk = dayOrder[g];
      var rows = groups[dk];
      html += '<p class="section-label tabular">' + escapeHtml(dk) + ' · ' + rows.length + (rows.length === 1 ? ' aferição' : ' aferições') + '</p>';
      html += '<div class="card card-flush">';
      for (var j = 0; j < rows.length; j++) {
        var row = rows[j];
        var time = Parser.timePartFromDatetime(row.datetime);
        var chips = [];
        if (row.temp !== null) {
          var tCls = row.temp >= 37.8 ? ' alert-red' : '';
          chips.push('<span class="vchip tabular' + tCls + '">T ' + escapeHtml(Parser.formatTempPt(row.temp)) + ' °C</span>');
        }
        if (row.pas !== null || row.pad !== null) {
          var paTxt = (row.pas !== null ? Parser.formatIntOrNum(row.pas) : '-') + '/' + (row.pad !== null ? Parser.formatIntOrNum(row.pad) : '-');
          chips.push('<span class="vchip tabular">PA ' + escapeHtml(paTxt) + '</span>');
        }
        if (row.fc !== null) {
          var fcCls = (row.fc > 100 || row.fc < 60) ? ' alert-orange' : '';
          chips.push('<span class="vchip tabular' + fcCls + '">FC ' + escapeHtml(Parser.formatIntOrNum(row.fc)) + ' bpm</span>');
        }
        if (row.spo2 !== null) {
          var sCls = row.spo2 < 92 ? ' alert-red' : (row.spo2 < 95 ? ' alert-orange' : ' ok-green');
          chips.push('<span class="vchip tabular' + sCls + '">SpO₂ ' + escapeHtml(Parser.formatIntOrNum(row.spo2)) + '%</span>');
        }
        if (row.fr !== null) {
          var frCls = row.fr > 20 ? ' alert-orange' : '';
          chips.push('<span class="vchip tabular' + frCls + '">FR ' + escapeHtml(Parser.formatIntOrNum(row.fr)) + ' rpm</span>');
        }
        if (row.glicemia !== null) {
          var gCls = row.glicemia < 70 ? ' alert-red' : (row.glicemia > 140 ? ' alert-orange' : '');
          chips.push('<span class="vchip tabular' + gCls + '">HGT ' + escapeHtml(Parser.formatIntOrNum(row.glicemia)) + '</span>');
        }
        html +=
          '<button type="button" class="record-item" data-edit-dt="' + escapeHtml(row.datetime) + '">' +
          '<div class="record-top">' +
          '<span class="record-time tabular">' + escapeHtml(time) + '</span>' +
          '<span class="record-edit-hint">Editar</span>' +
          '</div>' +
          '<div class="vital-chips">' + chips.join('') + '</div>' +
          '</button>';
      }
      html += '</div>';
    }
    container.innerHTML = html;

    var items = container.querySelectorAll('[data-edit-dt]');
    for (var m = 0; m < items.length; m++) {
      items[m].addEventListener('click', function () {
        var dt = this.getAttribute('data-edit-dt');
        openEditReadingModal(dt);
      });
    }
  }

  function renderAll() {
    renderBedStrip();
    renderActiveBedBanner();
    var bed = Storage.getActiveBed(state);
    if (!bed) return;
    if (currentTab === 'graficos') renderChartsView(bed);
    if (currentTab === 'evolucao') renderEvolutionView(bed);
    if (currentTab === 'registros') renderRecordsView(bed);
  }

  /* ================= REVIEW MODAL (OCR & TEXT) ================= */

  function rowFromEditable(row) {
    return Parser.normalizeReadingFields({
      datetime: row.datetime,
      glicemia: row.glicemia,
      temp: row.temp,
      fc: row.fc,
      pas: row.pas,
      pad: row.pad,
      spo2: row.spo2,
      fr: row.fr
    });
  }

  function statusLabel(st) {
    if (st === 'new') return 'Novo';
    if (st === 'merge') return 'Mesclar';
    if (st === 'duplicate') return 'Duplicado';
    return 'Inválido';
  }

  function updateReviewIndicatorsOnly() {
    var bed = Storage.getActiveBed(state);
    var existing = bed ? bed.readings : [];
    var normalizedRows = reviewState.rows.map(rowFromEditable);
    var statuses = Storage.previewMergeStatus(existing, normalizedRows);

    var counts = { new: 0, merge: 0, duplicate: 0, invalid: 0 };
    var tbody = $('reviewTableBody');
    var trs = tbody.querySelectorAll('tr[data-row-idx]');

    for (var i = 0; i < trs.length; i++) {
      var st = statuses[i] || 'invalid';
      counts[st] = (counts[st] || 0) + 1;
      var badge = trs[i].querySelector('.status-pill');
      if (badge) {
        badge.className = 'status-pill ' + st;
        badge.textContent = statusLabel(st);
      }

      var warnings = Parser.getReadingWarnings(normalizedRows[i]);
      var inputs = trs[i].querySelectorAll('input[data-field]');
      for (var j = 0; j < inputs.length; j++) {
        var f = inputs[j].getAttribute('data-field');
        if (f === 'datetime') {
          var dtBad = !normalizedRows[i].datetime || !Number.isFinite(normalizedRows[i].ts);
          inputs[j].classList.toggle('warn', dtBad);
          inputs[j].title = dtBad ? 'Formato esperado: DD/MM/AAAA HH:MM' : '';
        } else {
          inputs[j].classList.toggle('warn', Boolean(warnings[f]));
          inputs[j].title = warnings[f] || '';
        }
      }
    }

    var bar = $('reviewSummaryBar');
    var pills = [];
    if (counts.new) pills.push('<span class="status-pill new">' + counts.new + (counts.new === 1 ? ' novo' : ' novos') + '</span>');
    if (counts.merge) pills.push('<span class="status-pill merge">' + counts.merge + ' mesclar</span>');
    if (counts.duplicate) pills.push('<span class="status-pill duplicate">' + counts.duplicate + (counts.duplicate === 1 ? ' duplicado' : ' duplicados') + '</span>');
    if (counts.invalid) pills.push('<span class="status-pill invalid">' + counts.invalid + (counts.invalid === 1 ? ' inválido' : ' inválidos') + '</span>');
    bar.innerHTML = pills.join('');

    var saveCount = counts.new + counts.merge;
    $('btnConfirmReviewSave').textContent = saveCount > 0
      ? 'Confirmar e Salvar (' + saveCount + ')'
      : 'Confirmar e Salvar';
  }

  function renderReviewTable() {
    var tbody = $('reviewTableBody');
    var html = '';
    for (var i = 0; i < reviewState.rows.length; i++) {
      var r = reviewState.rows[i];
      html +=
        '<tr data-row-idx="' + i + '">' +
        '<td><span class="status-pill new">Novo</span></td>' +
        '<td><input type="text" class="review-input dt tabular" data-field="datetime" value="' + escapeHtml(r.datetime || '') + '" placeholder="DD/MM/AAAA HH:MM"></td>' +
        '<td><input type="text" inputmode="decimal" class="review-input num tabular" data-field="glicemia" value="' + escapeHtml(r.glicemia !== null && r.glicemia !== undefined ? r.glicemia : '') + '"></td>' +
        '<td><input type="text" inputmode="decimal" class="review-input num tabular" data-field="temp" value="' + escapeHtml(r.temp !== null && r.temp !== undefined ? r.temp : '') + '"></td>' +
        '<td><input type="text" inputmode="decimal" class="review-input num tabular" data-field="fc" value="' + escapeHtml(r.fc !== null && r.fc !== undefined ? r.fc : '') + '"></td>' +
        '<td><input type="text" inputmode="decimal" class="review-input num tabular" data-field="pas" value="' + escapeHtml(r.pas !== null && r.pas !== undefined ? r.pas : '') + '"></td>' +
        '<td><input type="text" inputmode="decimal" class="review-input num tabular" data-field="pad" value="' + escapeHtml(r.pad !== null && r.pad !== undefined ? r.pad : '') + '"></td>' +
        '<td><input type="text" inputmode="decimal" class="review-input num tabular" data-field="spo2" value="' + escapeHtml(r.spo2 !== null && r.spo2 !== undefined ? r.spo2 : '') + '"></td>' +
        '<td><input type="text" inputmode="decimal" class="review-input num tabular" data-field="fr" value="' + escapeHtml(r.fr !== null && r.fr !== undefined ? r.fr : '') + '"></td>' +
        '<td><button type="button" class="review-del-btn" data-del-row="' + i + '" aria-label="Remover linha">×</button></td>' +
        '</tr>';
    }
    tbody.innerHTML = html;

    var inputs = tbody.querySelectorAll('input[data-field]');
    for (var k = 0; k < inputs.length; k++) {
      inputs[k].addEventListener('input', function () {
        var tr = this.closest('tr[data-row-idx]');
        if (!tr) return;
        var idx = parseInt(tr.getAttribute('data-row-idx'), 10);
        var field = this.getAttribute('data-field');
        if (reviewState.rows[idx]) {
          reviewState.rows[idx][field] = this.value;
          updateReviewIndicatorsOnly();
        }
      });
    }

    var delBtns = tbody.querySelectorAll('[data-del-row]');
    for (var d = 0; d < delBtns.length; d++) {
      delBtns[d].addEventListener('click', function () {
        var idx = parseInt(this.getAttribute('data-del-row'), 10);
        reviewState.rows.splice(idx, 1);
        renderReviewTable();
      });
    }

    updateReviewIndicatorsOnly();
  }

  function openReviewModal(readings, opts) {
    var o = opts || {};
    reviewState.rows = (readings || []).map(function (r) {
      return {
        datetime: r.datetime || '',
        glicemia: r.glicemia !== null && r.glicemia !== undefined ? Parser.formatIntOrNum(r.glicemia) : '',
        temp: r.temp !== null && r.temp !== undefined ? Parser.formatTempInput(r.temp) : '',
        fc: r.fc !== null && r.fc !== undefined ? Parser.formatIntOrNum(r.fc) : '',
        pas: r.pas !== null && r.pas !== undefined ? Parser.formatIntOrNum(r.pas) : '',
        pad: r.pad !== null && r.pad !== undefined ? Parser.formatIntOrNum(r.pad) : '',
        spo2: r.spo2 !== null && r.spo2 !== undefined ? Parser.formatIntOrNum(r.spo2) : '',
        fr: r.fr !== null && r.fr !== undefined ? Parser.formatIntOrNum(r.fr) : ''
      };
    });
    reviewState.previewDataUrl = o.previewDataUrl || null;
    reviewState.meta = o.meta || null;
    reviewState.reconstructedText = o.reconstructedText || '';

    var imgDetails = $('reviewImageDetails');
    if (reviewState.previewDataUrl) {
      imgDetails.hidden = false;
      $('reviewOcrPreviewImg').src = reviewState.previewDataUrl;
      var m = reviewState.meta || {};
      var metaParts = [];
      if (m.modeUsed) metaParts.push('Modo: ' + (m.modeUsed === 'photo' ? 'Foto' : 'Print'));
      if (m.origWidth && m.origHeight) metaParts.push('Original: ' + m.origWidth + '×' + m.origHeight);
      if (m.width && m.height) metaParts.push('Processada: ' + m.width + '×' + m.height + (m.upscaled ? ' (upscale)' : ''));
      if (m.deskewAngle) metaParts.push('alinhado ' + m.deskewAngle + '°');
      if (m.inverted) metaParts.push('fundo escuro invertido');
      if (m.passes === 2) metaParts.push('2 passadas');
      if (m.confidence !== null && m.confidence !== undefined) metaParts.push('confiança média: ' + m.confidence + '%');
      $('reviewOcrMeta').textContent = metaParts.join(' · ');
    } else {
      imgDetails.hidden = true;
    }

    var rawDetails = $('reviewRawDetails');
    if (reviewState.reconstructedText) {
      rawDetails.hidden = false;
      $('reviewRawText').value = reviewState.reconstructedText;
    } else {
      rawDetails.hidden = true;
    }

    $('reviewSubtitle').textContent = reviewState.rows.length > 0
      ? 'Confira ou edite qualquer campo antes de salvar. Campos em âmbar estão fora da faixa esperada.'
      : 'Nenhuma linha completa foi detectada automaticamente. Você pode adicionar uma linha manualmente ou revisar o texto reconstruído abaixo.';

    renderReviewTable();
    openModal('modalReview');
  }

  /* ================= BED FORM & MANAGER MODALS ================= */

  function openBedFormModal(bedId) {
    editingBedId = bedId || null;
    var bed = editingBedId ? Storage.getBedById(state, editingBedId) : null;
    $('modalBedFormTitle').textContent = bed ? 'Editar Leito' : 'Novo Leito';
    $('bedLeitoInput').value = bed ? bed.leito : ('Leito ' + pad2(getActiveBeds().length + 1));
    $('bedTagInput').value = bed ? (bed.tag || '') : '';
    bedFormGenero = (bed && bed.prefs && bed.prefs.genero === 'M') ? 'M' : 'F';
    $('bedFormGeneroF').classList.toggle('active', bedFormGenero === 'F');
    $('bedFormGeneroM').classList.toggle('active', bedFormGenero === 'M');
    openModal('modalBedForm');
    setTimeout(function () { $('bedLeitoInput').focus(); }, 120);
  }

  function renderBedManagerLists() {
    var active = getActiveBeds();
    var archived = getArchivedBeds();

    var activeEl = $('activeBedsManagerList');
    if (active.length === 0) {
      activeEl.innerHTML = '<div class="list-row"><span class="list-row-sub">Nenhum leito ativo.</span></div>';
    } else {
      var ah = '';
      for (var i = 0; i < active.length; i++) {
        var b = active[i];
        var isCur = b.id === state.activeBedId;
        ah +=
          '<div class="bed-mgr-row">' +
          '<div class="bed-mgr-top">' +
          '<div><strong>' + escapeHtml(b.leito) + '</strong>' +
          (b.tag ? ' <span class="tag-badge">' + escapeHtml(b.tag) + '</span>' : '') +
          (isCur ? ' <span class="status-pill new">Atual</span>' : '') +
          '<div class="list-row-sub tabular">' + b.readings.length + (b.readings.length === 1 ? ' aferição' : ' aferições') + '</div></div>' +
          '<button type="button" class="chip-btn" data-mgr-select="' + escapeHtml(b.id) + '">Abrir</button>' +
          '</div>' +
          '<div class="bed-mgr-actions">' +
          '<button type="button" class="chip-btn" data-mgr-edit="' + escapeHtml(b.id) + '">Editar</button>' +
          '<button type="button" class="chip-btn" data-mgr-clear="' + escapeHtml(b.id) + '">Limpar na alta</button>' +
          '<button type="button" class="chip-btn danger" data-mgr-archive="' + escapeHtml(b.id) + '">Arquivar</button>' +
          '</div>' +
          '</div>';
      }
      activeEl.innerHTML = ah;
    }

    $('archivedBedsSummary').textContent = 'Arquivados (' + archived.length + ')';
    var archEl = $('archivedBedsManagerList');
    if (archived.length === 0) {
      archEl.innerHTML = '<div class="list-row"><span class="list-row-sub">Nenhum leito arquivado.</span></div>';
    } else {
      var rh = '';
      for (var j = 0; j < archived.length; j++) {
        var ab = archived[j];
        rh +=
          '<div class="bed-mgr-row">' +
          '<div class="bed-mgr-top">' +
          '<div><strong>' + escapeHtml(ab.leito) + '</strong>' +
          (ab.tag ? ' <span class="tag-badge">' + escapeHtml(ab.tag) + '</span>' : '') +
          '<div class="list-row-sub tabular">' + ab.readings.length + (ab.readings.length === 1 ? ' aferição' : ' aferições') + '</div></div>' +
          '</div>' +
          '<div class="bed-mgr-actions">' +
          '<button type="button" class="chip-btn" data-mgr-restore="' + escapeHtml(ab.id) + '">Restaurar</button>' +
          '<button type="button" class="chip-btn danger" data-mgr-delete="' + escapeHtml(ab.id) + '">Excluir</button>' +
          '</div>' +
          '</div>';
      }
      archEl.innerHTML = rh;
    }

    // Bind manager buttons
    activeEl.querySelectorAll('[data-mgr-select]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.activeBedId = this.getAttribute('data-mgr-select');
        Storage.saveState(state);
        selectedEvolutionDay = 'all';
        closeModal('modalManageBeds');
        renderAll();
      });
    });
    activeEl.querySelectorAll('[data-mgr-edit]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openBedFormModal(this.getAttribute('data-mgr-edit'));
      });
    });
    activeEl.querySelectorAll('[data-mgr-clear]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = this.getAttribute('data-mgr-clear');
        var b = Storage.getBedById(state, id);
        if (!b) return;
        if (confirm('Limpar todas as ' + b.readings.length + ' aferições de "' + b.leito + '" mantendo o leito ativo?')) {
          Storage.clearBedReadings(state, id);
          showToast('Leito limpo para novo paciente.', 'success');
          renderBedManagerLists();
          renderAll();
        }
      });
    });
    activeEl.querySelectorAll('[data-mgr-archive]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = this.getAttribute('data-mgr-archive');
        var b = Storage.getBedById(state, id);
        if (!b) return;
        if (confirm('Arquivar "' + b.leito + '" na alta? Os dados continuam salvos na seção Arquivados.')) {
          Storage.archiveBed(state, id);
          showToast(b.leito + ' arquivado.', 'success');
          renderBedManagerLists();
          renderAll();
        }
      });
    });
    archEl.querySelectorAll('[data-mgr-restore]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = this.getAttribute('data-mgr-restore');
        Storage.unarchiveBed(state, id);
        showToast('Leito restaurado!', 'success');
        renderBedManagerLists();
        renderAll();
      });
    });
    archEl.querySelectorAll('[data-mgr-delete]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = this.getAttribute('data-mgr-delete');
        var b = Storage.getBedById(state, id);
        if (!b) return;
        if (confirm('Excluir definitivamente "' + b.leito + '" e todos os seus registros? Esta ação não pode ser desfeita.')) {
          Storage.deleteBed(state, id);
          showToast('Leito excluído.', 'success');
          renderBedManagerLists();
          renderAll();
        }
      });
    });
  }

  /* ================= BACKUP MODAL ================= */

  function openBackupModal() {
    validatedBackup = null;
    $('backupExportTextarea').value = Storage.exportBackupJSON(state);
    $('backupImportTextarea').value = '';
    $('backupImportStatus').hidden = true;
    $('backupImportError').hidden = true;
    $('backupRestoreActions').hidden = true;
    openModal('modalBackup');
  }

  /* ================= EDIT READING MODAL ================= */

  function openEditReadingModal(datetime) {
    var bed = Storage.getActiveBed(state);
    if (!bed) return;
    var row = bed.readings.find(function (r) { return r.datetime === datetime; });
    if (!row) return;
    editingReadingOrigDt = datetime;

    $('editDate').value = brDateToIso(Parser.dateKeyFromDatetime(row.datetime));
    $('editTime').value = Parser.timePartFromDatetime(row.datetime);
    $('editGlicemia').value = row.glicemia !== null ? Parser.formatIntOrNum(row.glicemia) : '';
    $('editTemp').value = row.temp !== null ? Parser.formatTempInput(row.temp) : '';
    $('editFc').value = row.fc !== null ? Parser.formatIntOrNum(row.fc) : '';
    $('editPas').value = row.pas !== null ? Parser.formatIntOrNum(row.pas) : '';
    $('editPad').value = row.pad !== null ? Parser.formatIntOrNum(row.pad) : '';
    $('editSpo2').value = row.spo2 !== null ? Parser.formatIntOrNum(row.spo2) : '';
    $('editFr').value = row.fr !== null ? Parser.formatIntOrNum(row.fr) : '';
    $('editReadingError').hidden = true;
    openModal('modalEditReading');
  }

  /* ================= OCR CROP & ROTATE + HANDLER ================= */

  function clearCropStage() {
    if (cropState.objectUrl) {
      URL.revokeObjectURL(cropState.objectUrl);
      cropState.objectUrl = null;
    }
    cropState.file = null;
    cropState.img = null;
    cropState.rotation = 0;
    cropState.crop = { x: 0, y: 0, w: 1, h: 1 };
    cropState.drag = null;
    if ($('ocrCropStage')) $('ocrCropStage').hidden = true;
    if ($('ocrDropBox')) $('ocrDropBox').hidden = false;
  }

  function renderCropCanvas() {
    var canvas = $('ocrCropCanvas');
    if (!canvas || !cropState.img) return;
    var wrap = canvas.parentElement;
    var maxW = Math.max(240, (wrap ? wrap.clientWidth : 340));
    var maxH = 340;
    var dpr = Math.min(2, window.devicePixelRatio || 1);

    var swap = cropState.rotation === 90 || cropState.rotation === 270;
    var imgW = swap ? cropState.img.naturalHeight : cropState.img.naturalWidth;
    var imgH = swap ? cropState.img.naturalWidth : cropState.img.naturalHeight;
    if (!imgW || !imgH) return;

    var fitScale = Math.min(maxW / imgW, maxH / imgH);
    var drawW = Math.max(100, Math.round(imgW * fitScale));
    var drawH = Math.max(80, Math.round(imgH * fitScale));

    canvas.width = Math.round(maxW * dpr);
    canvas.height = Math.round(drawH * dpr);
    canvas.style.width = maxW + 'px';
    canvas.style.height = drawH + 'px';

    var ox = Math.round((maxW - drawW) / 2);
    var oy = 0;
    cropState.viewBox = { x: ox, y: oy, w: drawW, h: drawH };

    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#1C1C1E';
    ctx.fillRect(0, 0, maxW, drawH);

    // Draw rotated image inside viewBox
    ctx.save();
    ctx.translate(ox + drawW / 2, oy + drawH / 2);
    ctx.rotate((cropState.rotation * Math.PI) / 180);
    var innerW = swap ? drawH : drawW;
    var innerH = swap ? drawW : drawH;
    ctx.drawImage(cropState.img, -innerW / 2, -innerH / 2, innerW, innerH);
    ctx.restore();

    // Crop box in canvas CSS coords
    var cx = ox + cropState.crop.x * drawW;
    var cy = oy + cropState.crop.y * drawH;
    var cw = cropState.crop.w * drawW;
    var ch = cropState.crop.h * drawH;

    // Dim exterior
    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.fillRect(ox, oy, drawW, cy - oy);
    ctx.fillRect(ox, cy + ch, drawW, oy + drawH - (cy + ch));
    ctx.fillRect(ox, cy, cx - ox, ch);
    ctx.fillRect(cx + cw, cy, ox + drawW - (cx + cw), ch);

    // Subtle rule-of-thirds grid inside crop
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx + cw / 3, cy); ctx.lineTo(cx + cw / 3, cy + ch);
    ctx.moveTo(cx + (2 * cw) / 3, cy); ctx.lineTo(cx + (2 * cw) / 3, cy + ch);
    ctx.moveTo(cx, cy + ch / 3); ctx.lineTo(cx + cw, cy + ch / 3);
    ctx.moveTo(cx, cy + (2 * ch) / 3); ctx.lineTo(cx + cw, cy + (2 * ch) / 3);
    ctx.stroke();

    // Crop border
    ctx.strokeStyle = '#0A84FF';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(cx, cy, cw, ch);

    // 4 large thumb-friendly corner handles
    var corners = [
      [cx, cy],
      [cx + cw, cy],
      [cx, cy + ch],
      [cx + cw, cy + ch]
    ];
    for (var i = 0; i < corners.length; i++) {
      ctx.beginPath();
      ctx.arc(corners[i][0], corners[i][1], 9, 0, Math.PI * 2);
      ctx.fillStyle = '#0A84FF';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();
    }
  }

  function getCanvasPointer(e) {
    var canvas = $('ocrCropCanvas');
    var rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function bindCropCanvasEvents() {
    var canvas = $('ocrCropCanvas');
    if (!canvas) return;

    canvas.addEventListener('pointerdown', function (e) {
      if (!cropState.img) return;
      var pt = getCanvasPointer(e);
      var vb = cropState.viewBox;
      if (vb.w <= 0 || vb.h <= 0) return;

      var cx = vb.x + cropState.crop.x * vb.w;
      var cy = vb.y + cropState.crop.y * vb.h;
      var cw = cropState.crop.w * vb.w;
      var ch = cropState.crop.h * vb.h;
      var hit = 26;

      var handles = [
        { name: 'tl', x: cx, y: cy },
        { name: 'tr', x: cx + cw, y: cy },
        { name: 'bl', x: cx, y: cy + ch },
        { name: 'br', x: cx + cw, y: cy + ch }
      ];
      var chosen = null;
      var bestDist = hit;
      for (var i = 0; i < handles.length; i++) {
        var d = Math.hypot(pt.x - handles[i].x, pt.y - handles[i].y);
        if (d <= bestDist) {
          bestDist = d;
          chosen = handles[i].name;
        }
      }

      if (!chosen && pt.x >= cx && pt.x <= cx + cw && pt.y >= cy && pt.y <= cy + ch) {
        chosen = 'move';
      }
      if (!chosen) return;

      e.preventDefault();
      if (canvas.setPointerCapture) {
        try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      }
      cropState.drag = {
        mode: chosen,
        startX: pt.x,
        startY: pt.y,
        orig: Object.assign({}, cropState.crop)
      };
    });

    canvas.addEventListener('pointermove', function (e) {
      if (!cropState.drag) return;
      e.preventDefault();
      var pt = getCanvasPointer(e);
      var vb = cropState.viewBox;
      var dx = (pt.x - cropState.drag.startX) / vb.w;
      var dy = (pt.y - cropState.drag.startY) / vb.h;
      var o = cropState.drag.orig;
      var minSize = 0.08;
      var x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h;

      if (cropState.drag.mode === 'move') {
        var nx = Math.max(0, Math.min(1 - o.w, o.x + dx));
        var ny = Math.max(0, Math.min(1 - o.h, o.y + dy));
        cropState.crop = { x: nx, y: ny, w: o.w, h: o.h };
      } else {
        if (cropState.drag.mode === 'tl' || cropState.drag.mode === 'bl') {
          x0 = Math.max(0, Math.min(x1 - minSize, o.x + dx));
        }
        if (cropState.drag.mode === 'tr' || cropState.drag.mode === 'br') {
          x1 = Math.min(1, Math.max(x0 + minSize, o.x + o.w + dx));
        }
        if (cropState.drag.mode === 'tl' || cropState.drag.mode === 'tr') {
          y0 = Math.max(0, Math.min(y1 - minSize, o.y + dy));
        }
        if (cropState.drag.mode === 'bl' || cropState.drag.mode === 'br') {
          y1 = Math.min(1, Math.max(y0 + minSize, o.y + o.h + dy));
        }
        cropState.crop = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      }
      renderCropCanvas();
    });

    function endDrag() {
      cropState.drag = null;
    }
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    window.addEventListener('resize', function () {
      if (cropState.img && !$('ocrCropStage').hidden) {
        renderCropCanvas();
      }
    });
  }

  function handleOcrFile(file) {
    if (!file) return;
    var bed = Storage.getActiveBed(state);
    if (!bed) {
      showToast('Crie ou selecione um leito primeiro.', 'error');
      return;
    }

    $('ocrErrorBox').hidden = true;
    $('ocrProgressBox').hidden = true;

    if (cropState.objectUrl) {
      URL.revokeObjectURL(cropState.objectUrl);
    }
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      cropState.file = file;
      cropState.img = img;
      cropState.objectUrl = url;
      cropState.rotation = 0;
      cropState.crop = { x: 0, y: 0, w: 1, h: 1 };
      $('ocrDropBox').hidden = true;
      $('ocrCropStage').hidden = false;
      renderCropCanvas();
    };
    img.onerror = function () {
      URL.revokeObjectURL(url);
      showToast('Não foi possível carregar a imagem.', 'error');
    };
    img.src = url;
  }

  async function runOcrFromCropStage() {
    if (!cropState.file) return;
    var bed = Storage.getActiveBed(state);
    if (!bed) {
      showToast('Crie ou selecione um leito primeiro.', 'error');
      return;
    }

    var progressBox = $('ocrProgressBox');
    var statusEl = $('ocrProgressStatus');
    var pctEl = $('ocrProgressPct');
    var fillEl = $('ocrProgressFill');
    var errorBox = $('ocrErrorBox');
    var runBtn = $('btnRunCroppedOcr');

    errorBox.hidden = true;
    progressBox.hidden = false;
    runBtn.disabled = true;
    statusEl.textContent = 'Preparando imagem...';
    pctEl.textContent = '5%';
    fillEl.style.width = '5%';

    try {
      var res = await OCR.runOcrOnImage(cropState.file, {
        lang: currentOcrLang,
        mode: currentOcrMode,
        crop: cropState.crop,
        rotation: cropState.rotation,
        onProgress: function (p) {
          var pct = Math.round((p.progress || 0) * 100);
          statusEl.textContent = p.status || 'Processando...';
          pctEl.textContent = pct + '%';
          fillEl.style.width = pct + '%';
        }
      });

      progressBox.hidden = true;
      openReviewModal(res.readings, {
        previewDataUrl: res.previewDataUrl,
        meta: res.meta,
        reconstructedText: res.reconstructedText || res.rawText
      });
    } catch (err) {
      progressBox.hidden = true;
      $('ocrErrorText').textContent = err && err.message ? err.message : 'Falha ao ler imagem.';
      errorBox.hidden = false;
    } finally {
      runBtn.disabled = false;
    }
  }

  /* ================= BIND EVENTS ================= */

  function bindEvents() {
    // Header buttons
    $('btnOpenBeds').addEventListener('click', function () {
      renderBedManagerLists();
      openModal('modalManageBeds');
    });
    $('btnOpenBackup').addEventListener('click', openBackupModal);

    // Active bed card quick actions
    $('btnEditActiveBed').addEventListener('click', function () {
      var bed = Storage.getActiveBed(state);
      if (bed) openBedFormModal(bed.id);
    });
    $('btnDischargeActiveBed').addEventListener('click', function () {
      renderBedManagerLists();
      openModal('modalManageBeds');
    });
    $('btnEmptyCreateBed').addEventListener('click', function () { openBedFormModal(null); });
    $('btnEmptyManageBeds').addEventListener('click', function () {
      renderBedManagerLists();
      openModal('modalManageBeds');
    });
    $('btnManagerNewBed').addEventListener('click', function () { openBedFormModal(null); });

    // Bottom tabs
    document.querySelectorAll('.tab-btn[data-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(this.getAttribute('data-tab'));
      });
    });

    // Entry mode segmented control
    document.querySelectorAll('[data-entry-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchEntryMode(this.getAttribute('data-entry-mode'));
      });
    });

    // OCR language toggle
    document.querySelectorAll('[data-ocr-lang]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        currentOcrLang = this.getAttribute('data-ocr-lang');
        document.querySelectorAll('[data-ocr-lang]').forEach(function (b) {
          b.classList.toggle('active', b.getAttribute('data-ocr-lang') === currentOcrLang);
        });
      });
    });

    // OCR preprocessing mode toggle (Auto / Print / Foto)
    document.querySelectorAll('[data-ocr-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        currentOcrMode = this.getAttribute('data-ocr-mode');
        document.querySelectorAll('[data-ocr-mode]').forEach(function (b) {
          b.classList.toggle('active', b.getAttribute('data-ocr-mode') === currentOcrMode);
        });
      });
    });

    // Crop/rotate stage events
    bindCropCanvasEvents();
    $('btnCropRotateLeft').addEventListener('click', function () {
      cropState.rotation = (cropState.rotation + 270) % 360;
      cropState.crop = { x: 0, y: 0, w: 1, h: 1 };
      renderCropCanvas();
    });
    $('btnCropRotateRight').addEventListener('click', function () {
      cropState.rotation = (cropState.rotation + 90) % 360;
      cropState.crop = { x: 0, y: 0, w: 1, h: 1 };
      renderCropCanvas();
    });
    $('btnCropReset').addEventListener('click', function () {
      cropState.crop = { x: 0, y: 0, w: 1, h: 1 };
      renderCropCanvas();
    });
    $('btnCropChangeImage').addEventListener('click', clearCropStage);
    $('btnRunCroppedOcr').addEventListener('click', runOcrFromCropStage);

    // Re-parse edited raw text inside review modal
    $('btnReparseRawText').addEventListener('click', function () {
      var raw = $('reviewRawText').value;
      var reparsed = Parser.parseVitalsText(raw);
      reviewState.reconstructedText = raw;
      reviewState.rows = reparsed.map(function (r) {
        return {
          datetime: r.datetime || '',
          glicemia: r.glicemia !== null && r.glicemia !== undefined ? Parser.formatIntOrNum(r.glicemia) : '',
          temp: r.temp !== null && r.temp !== undefined ? Parser.formatTempInput(r.temp) : '',
          fc: r.fc !== null && r.fc !== undefined ? Parser.formatIntOrNum(r.fc) : '',
          pas: r.pas !== null && r.pas !== undefined ? Parser.formatIntOrNum(r.pas) : '',
          pad: r.pad !== null && r.pad !== undefined ? Parser.formatIntOrNum(r.pad) : '',
          spo2: r.spo2 !== null && r.spo2 !== undefined ? Parser.formatIntOrNum(r.spo2) : '',
          fr: r.fr !== null && r.fr !== undefined ? Parser.formatIntOrNum(r.fr) : ''
        };
      });
      renderReviewTable();
      showToast(
        reparsed.length > 0
          ? reparsed.length + ' linha(s) re-extraída(s)!'
          : 'Nenhuma linha válida encontrada no texto editado.',
        reparsed.length > 0 ? 'success' : 'error'
      );
    });

    // OCR upload triggers
    $('btnChooseOcrImage').addEventListener('click', function () { $('ocrFileInput').click(); });
    $('btnCaptureOcrCamera').addEventListener('click', function () { $('ocrCameraInput').click(); });
    $('ocrFileInput').addEventListener('change', function () {
      var file = this.files && this.files[0];
      this.value = '';
      handleOcrFile(file);
    });
    $('ocrCameraInput').addEventListener('change', function () {
      var file = this.files && this.files[0];
      this.value = '';
      handleOcrFile(file);
    });
    $('btnOcrFallbackText').addEventListener('click', function () { switchEntryMode('text'); });

    // Gemini prompt helper
    if ($('geminiPromptPreview')) {
      $('geminiPromptPreview').textContent = GEMINI_PROMPT;
    }
    if ($('btnCopyGeminiPrompt')) {
      $('btnCopyGeminiPrompt').addEventListener('click', function () {
        copyTextToClipboard(GEMINI_PROMPT, 'Prompt copiado! Envie a foto no Gemini e cole a resposta aqui.');
      });
    }
    if ($('btnPasteClipboard')) {
      $('btnPasteClipboard').addEventListener('click', async function () {
        var ta = $('rawTextInput');
        try {
          if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
            var clip = await navigator.clipboard.readText();
            if (clip && clip.trim()) {
              ta.value = clip;
              ta.focus();
              showToast('Texto colado da área de transferência!', 'success');
              return;
            }
            showToast('A área de transferência está vazia.', 'error');
            return;
          }
        } catch (_) {}
        ta.focus();
        showToast('Toque e segure no campo para colar o texto.', '');
      });
    }

    // Paste text mode
    $('btnParseText').addEventListener('click', function () {
      var bed = Storage.getActiveBed(state);
      if (!bed) return showToast('Crie ou selecione um leito primeiro.', 'error');
      var raw = $('rawTextInput').value;
      if (!raw.trim()) return showToast('Cole o texto com os sinais vitais antes de extrair.', 'error');
      var parsed = Parser.parseVitalsText(raw);
      if (parsed.length === 0) {
        showToast('Nenhuma linha válida encontrada. Confira o formato ou adicione na conferência.', 'error');
      }
      openReviewModal(parsed, { reconstructedText: raw.trim() });
    });
    $('btnClearRawText').addEventListener('click', function () {
      $('rawTextInput').value = '';
      $('rawTextInput').focus();
    });
    $('btnFillSampleText').addEventListener('click', function () {
      $('rawTextInput').value = SAMPLE_RAW_TEXT;
    });

    // Manual form
    $('btnManualNow').addEventListener('click', setManualNow);
    $('manualForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var bed = Storage.getActiveBed(state);
      if (!bed) return showToast('Crie ou selecione um leito primeiro.', 'error');

      var dateBr = isoDateToBr($('manualDate').value);
      var timeStr = $('manualTime').value;
      var dt = Parser.parseDateTime(dateBr, timeStr);
      if (!dt) {
        return showToast('Informe data e hora válidas.', 'error');
      }

      var reading = Parser.normalizeReadingFields({
        datetime: dt.datetime,
        glicemia: $('manualGlicemia').value,
        temp: $('manualTemp').value,
        fc: $('manualFc').value,
        pas: $('manualPas').value,
        pad: $('manualPad').value,
        spo2: $('manualSpo2').value,
        fr: $('manualFr').value
      });

      if (!Parser.hasAnyVital(reading)) {
        return showToast('Preencha ao menos um sinal vital.', 'error');
      }

      var res = Storage.mergeReadings(state, bed.id, [reading]);
      var msg = res.added > 0
        ? 'Aferição salva!'
        : (res.merged > 0 ? 'Campos vazios preenchidos neste horário!' : 'Horário já registrado com esses dados.');
      showToast(msg, res.skipped > 0 ? '' : 'success');

      ['manualGlicemia', 'manualTemp', 'manualFc', 'manualPas', 'manualPad', 'manualSpo2', 'manualFr'].forEach(function (id) {
        $(id).value = '';
      });
      renderAll();
    });

    // Demo loader
    $('btnLoadDemoData').addEventListener('click', function () {
      var bed = Storage.getActiveBed(state);
      if (!bed) return;
      var res = Storage.mergeReadings(state, bed.id, Storage.getDemoReadings());
      showToast(res.added + ' aferições fictícias carregadas!', 'success');
      renderAll();
    });

    // Review modal buttons
    $('btnAddReviewRow').addEventListener('click', function () {
      var now = new Date();
      var dtStr = pad2(now.getDate()) + '/' + pad2(now.getMonth() + 1) + '/' + now.getFullYear() + ' ' + toInputTime(now);
      reviewState.rows.push({
        datetime: dtStr,
        glicemia: '', temp: '', fc: '', pas: '', pad: '', spo2: '', fr: ''
      });
      renderReviewTable();
    });
    $('btnConfirmReviewSave').addEventListener('click', function () {
      var bed = Storage.getActiveBed(state);
      if (!bed) return;
      var toSave = reviewState.rows.map(rowFromEditable);
      var res = Storage.mergeReadings(state, bed.id, toSave);
      closeModal('modalReview');
      var parts = [];
      if (res.added) parts.push(res.added + (res.added === 1 ? ' adicionado' : ' adicionados'));
      if (res.merged) parts.push(res.merged + ' mesclado(s)');
      if (res.skipped) parts.push(res.skipped + ' duplicado(s) ignorado(s)');
      if (res.invalid) parts.push(res.invalid + ' inválido(s)');
      showToast(parts.length ? parts.join(' · ') : 'Nenhum registro salvo.', res.added || res.merged ? 'success' : '');
      renderAll();
    });

    // Bed Form modal
    document.querySelectorAll('[data-bed-genero]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        bedFormGenero = this.getAttribute('data-bed-genero');
        $('bedFormGeneroF').classList.toggle('active', bedFormGenero === 'F');
        $('bedFormGeneroM').classList.toggle('active', bedFormGenero === 'M');
      });
    });
    $('bedForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var leito = $('bedLeitoInput').value.trim();
      var tag = $('bedTagInput').value.trim();
      if (!leito) {
        showToast('Informe a identificação do leito.', 'error');
        return;
      }
      try {
        if (editingBedId) {
          Storage.updateBed(state, editingBedId, { leito: leito, tag: tag, genero: bedFormGenero });
          showToast('Leito atualizado!', 'success');
        } else {
          Storage.createBed(state, { leito: leito, tag: tag, genero: bedFormGenero });
          selectedEvolutionDay = 'all';
          showToast(leito + ' criado!', 'success');
        }
        closeModal('modalBedForm');
        if (!$('modalManageBeds').hidden) renderBedManagerLists();
        renderAll();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Charts toolbar
    document.querySelectorAll('[data-chart-period]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var bed = Storage.getActiveBed(state);
        if (!bed) return;
        Storage.updateBedPrefs(state, bed.id, { periodoGrafico: this.getAttribute('data-chart-period') });
        renderChartsView(bed);
      });
    });
    $('btnGoToRegistrarFromCharts').addEventListener('click', function () { switchTab('registrar'); });
    $('btnExportPng').addEventListener('click', async function () {
      var bed = Storage.getActiveBed(state);
      if (!bed || bed.readings.length === 0) return;
      var btn = this;
      btn.disabled = true;
      try {
        var period = (bed.prefs && bed.prefs.periodoGrafico) || 'all';
        lastExportedPng = await Charts.exportCompositePng(bed, period);
        $('pngPreviewImg').src = lastExportedPng.dataUrl;
        var shareBtn = $('btnSharePngFile');
        var canShareFiles = false;
        if (lastExportedPng.blob && navigator.canShare && typeof File === 'function') {
          try {
            var testFile = new File([lastExportedPng.blob], lastExportedPng.filename, { type: 'image/png' });
            canShareFiles = navigator.canShare({ files: [testFile] });
          } catch (_) {}
        }
        shareBtn.hidden = !canShareFiles;
        openModal('modalPngPreview');
      } catch (err) {
        showToast('Erro ao gerar PNG: ' + err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });
    $('btnDownloadPngFile').addEventListener('click', function () {
      if (!lastExportedPng) return;
      var a = document.createElement('a');
      a.href = lastExportedPng.dataUrl;
      a.download = lastExportedPng.filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast('Download do PNG iniciado!', 'success');
    });
    $('btnSharePngFile').addEventListener('click', async function () {
      if (!lastExportedPng || !lastExportedPng.blob || !navigator.share) return;
      try {
        var file = new File([lastExportedPng.blob], lastExportedPng.filename, { type: 'image/png' });
        await navigator.share({ files: [file], title: lastExportedPng.filename });
      } catch (_) {}
    });

    // Evolution controls
    document.querySelectorAll('[data-genero]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var bed = Storage.getActiveBed(state);
        if (!bed) return;
        Storage.updateBedPrefs(state, bed.id, { genero: this.getAttribute('data-genero') });
        renderEvolutionView(bed);
      });
    });
    $('toggleIncluirHgt').addEventListener('change', function () {
      var bed = Storage.getActiveBed(state);
      if (!bed) return;
      Storage.updateBedPrefs(state, bed.id, { incluirHgt: this.checked });
      renderEvolutionView(bed);
    });
    $('toggleFrAusente').addEventListener('change', function () {
      var bed = Storage.getActiveBed(state);
      if (!bed) return;
      Storage.updateBedPrefs(state, bed.id, { frAusenteEupneico: this.checked });
      renderEvolutionView(bed);
    });
    $('btnCopySummary').addEventListener('click', function () {
      var txt = $('evolutionPreviewText').getAttribute('data-copy-text') || $('evolutionPreviewText').textContent;
      copyTextToClipboard(txt, 'Resumo copiado!');
    });
    $('btnCopyAllDays').addEventListener('click', function () {
      var txt = this.getAttribute('data-copy-text') || '';
      copyTextToClipboard(txt, 'Todos os dias copiados!');
    });

    // Backup modal actions
    $('btnCopyBackupJson').addEventListener('click', function () {
      copyTextToClipboard($('backupExportTextarea').value, 'Backup JSON copiado!');
    });
    $('btnDownloadBackupJson').addEventListener('click', function () {
      var json = $('backupExportTextarea').value;
      var blob = new Blob([json], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      var now = new Date();
      a.href = url;
      a.download = 'backup-sinais-vitais-' + now.getFullYear() + pad2(now.getMonth() + 1) + pad2(now.getDate()) + '.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      showToast('Arquivo .json baixado!', 'success');
    });
    $('btnValidateBackup').addEventListener('click', function () {
      var raw = $('backupImportTextarea').value;
      var check = Storage.validateBackupJSON(raw);
      var statusEl = $('backupImportStatus');
      var errEl = $('backupImportError');
      var actionsEl = $('backupRestoreActions');

      if (!check.ok) {
        validatedBackup = null;
        statusEl.hidden = true;
        actionsEl.hidden = true;
        errEl.textContent = check.error;
        errEl.hidden = false;
        return;
      }
      validatedBackup = check.backup;
      errEl.hidden = true;
      var s = check.summary;
      statusEl.textContent = 'Backup válido: ' + s.bedsCount + ' leito(s) (' + s.activeCount + ' ativo(s), ' + s.archivedCount + ' arquivado(s)) e ' + s.readingsCount + ' aferição(ões).';
      statusEl.hidden = false;
      actionsEl.hidden = false;
    });
    $('btnRestoreMerge').addEventListener('click', function () {
      if (!validatedBackup) return;
      var res = Storage.restoreBackup(state, validatedBackup, 'merge');
      $('backupExportTextarea').value = Storage.exportBackupJSON(state);
      showToast('Mesclado: ' + res.bedsAdded + ' leito(s), ' + res.readingsAdded + ' nova(s), ' + res.readingsMerged + ' completada(s).', 'success');
      closeModal('modalBackup');
      renderAll();
    });
    $('btnRestoreReplace').addEventListener('click', function () {
      if (!validatedBackup) return;
      if (!confirm('Substituir TODOS os leitos e sinais vitais atuais pelo backup colado?')) return;
      var res = Storage.restoreBackup(state, validatedBackup, 'replace');
      selectedEvolutionDay = 'all';
      showToast('Backup restaurado: ' + res.bedsAdded + ' leito(s), ' + res.readingsAdded + ' aferição(ões).', 'success');
      closeModal('modalBackup');
      renderAll();
    });

    // Edit reading modal
    $('editReadingForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var bed = Storage.getActiveBed(state);
      if (!bed || !editingReadingOrigDt) return;
      var dateBr = isoDateToBr($('editDate').value);
      var dt = Parser.parseDateTime(dateBr, $('editTime').value);
      var errEl = $('editReadingError');
      if (!dt) {
        errEl.textContent = 'Informe data e hora válidas.';
        errEl.hidden = false;
        return;
      }
      var res = Storage.updateSingleReading(state, bed.id, editingReadingOrigDt, {
        datetime: dt.datetime,
        glicemia: $('editGlicemia').value,
        temp: $('editTemp').value,
        fc: $('editFc').value,
        pas: $('editPas').value,
        pad: $('editPad').value,
        spo2: $('editSpo2').value,
        fr: $('editFr').value
      });
      if (!res.ok) {
        errEl.textContent = res.error;
        errEl.hidden = false;
        return;
      }
      closeModal('modalEditReading');
      showToast('Registro atualizado!', 'success');
      renderAll();
    });
    $('btnDeleteReading').addEventListener('click', function () {
      var bed = Storage.getActiveBed(state);
      if (!bed || !editingReadingOrigDt) return;
      if (confirm('Excluir a aferição de ' + editingReadingOrigDt + '?')) {
        Storage.deleteReading(state, bed.id, editingReadingOrigDt);
        closeModal('modalEditReading');
        showToast('Registro excluído.', 'success');
        renderAll();
      }
    });

    // Modal close buttons & backdrop click & Escape
    document.querySelectorAll('[data-close-modal]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        closeModal(this.getAttribute('data-close-modal'));
      });
    });
    document.querySelectorAll('.modal-backdrop').forEach(function (backdrop) {
      backdrop.addEventListener('click', function (e) {
        if (e.target === backdrop) closeModal(backdrop.id);
      });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        var openModals = document.querySelectorAll('.modal-backdrop:not([hidden])');
        if (openModals.length) {
          closeModal(openModals[openModals.length - 1].id);
        }
      }
    });

    window.addEventListener('online', updateOnlineLabel);
    window.addEventListener('offline', updateOnlineLabel);
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js').catch(function () {
          // Silently ignore SW registration errors in restricted previews
        });
      });
    }
  }

  function init() {
    setManualNow();
    updateOnlineLabel();
    bindEvents();
    renderAll();
    registerServiceWorker();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
