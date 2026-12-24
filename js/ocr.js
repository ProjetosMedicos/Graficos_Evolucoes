(function (root) {
  'use strict';

  var activeWorker = null;
  var activeLang = null;

  function getParser() {
    if (root.SinaisVitais && root.SinaisVitais.Parser) {
      return root.SinaisVitais.Parser;
    }
    throw new Error('Módulo de análise não carregado.');
  }

  function loadImageFromFile(fileOrBlob) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(fileOrBlob);
      var img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('Não foi possível abrir a imagem selecionada.'));
      };
      img.src = url;
    });
  }

  async function decodeImageSource(fileOrBlob) {
    if (typeof createImageBitmap === 'function') {
      try {
        var bitmap = await createImageBitmap(fileOrBlob);
        return { source: bitmap, width: bitmap.width, height: bitmap.height, close: function () { bitmap.close(); } };
      } catch (_) {}
    }
    var img = await loadImageFromFile(fileOrBlob);
    return { source: img, width: img.naturalWidth || img.width, height: img.naturalHeight || img.height, close: function () {} };
  }

  function renderRotatedCropped(decoded, rotation, crop) {
    var rot = ((Math.round((rotation || 0) / 90) * 90) % 360 + 360) % 360;
    var swap = rot === 90 || rot === 270;
    var rotW = swap ? decoded.height : decoded.width;
    var rotH = swap ? decoded.width : decoded.height;

    var rotCanvas = document.createElement('canvas');
    rotCanvas.width = rotW;
    rotCanvas.height = rotH;
    var rCtx = rotCanvas.getContext('2d');
    rCtx.fillStyle = '#FFFFFF';
    rCtx.fillRect(0, 0, rotW, rotH);
    rCtx.save();
    rCtx.translate(rotW / 2, rotH / 2);
    rCtx.rotate((rot * Math.PI) / 180);
    rCtx.drawImage(decoded.source, -decoded.width / 2, -decoded.height / 2);
    rCtx.restore();

    var sx = 0, sy = 0, sw = rotW, sh = rotH;
    if (crop && crop.w > 0.02 && crop.h > 0.02) {
      sx = Math.max(0, Math.min(rotW - 1, Math.round(crop.x * rotW)));
      sy = Math.max(0, Math.min(rotH - 1, Math.round(crop.y * rotH)));
      sw = Math.max(16, Math.min(rotW - sx, Math.round(crop.w * rotW)));
      sh = Math.max(16, Math.min(rotH - sy, Math.round(crop.h * rotH)));
    }
    return { canvas: rotCanvas, sx: sx, sy: sy, sw: sw, sh: sh };
  }

  function computeGrayHistogramStats(gray) {
    var hist = new Uint32Array(256);
    var n = gray.length;
    var sum = 0;
    for (var i = 0; i < n; i++) {
      var v = gray[i];
      hist[v]++;
      sum += v;
    }
    var mean = sum / n;
    // Measure how much of the image falls into a very tight bright peak (digital print vs noisy photo)
    var brightBand = 0;
    for (var b = 225; b <= 255; b++) brightBand += hist[b];
    var brightRatio = brightBand / n;

    // Count distinct populated levels in upper half (digital UI uses very few flat gray values)
    var peakLevels = 0;
    var peakThresh = n * 0.015;
    for (var k = 180; k < 256; k++) {
      if (hist[k] >= peakThresh) peakLevels++;
    }
    var isLikelyPrint = brightRatio > 0.52 && peakLevels <= 8;
    return { mean: mean, brightRatio: brightRatio, isLikelyPrint: isLikelyPrint };
  }

  function computeHorizontalProjectionScore(bin, w, h, angleDeg) {
    var rad = (angleDeg * Math.PI) / 180;
    var sin = Math.sin(rad);
    var cos = Math.cos(rad);
    var cx = w / 2;
    var cy = h / 2;
    var proj = new Float64Array(h);

    for (var y = 0; y < h; y += 2) {
      var row = y * w;
      for (var x = 0; x < w; x += 2) {
        if (bin[row + x]) {
          var ny = Math.round(-(x - cx) * sin + (y - cy) * cos + cy);
          if (ny >= 0 && ny < h) proj[ny]++;
        }
      }
    }
    var sumSq = 0;
    var sumDiffSq = 0;
    for (var i = 1; i < h; i++) {
      var d = proj[i] - proj[i - 1];
      sumDiffSq += d * d;
      sumSq += proj[i] * proj[i];
    }
    return sumDiffSq + sumSq * 0.25;
  }

  function estimateDeskewAngle(gray, srcW, srcH) {
    // Downscale to ~420px wide for fast projection scoring
    var scale = Math.min(1, 420 / Math.max(srcW, srcH));
    var w = Math.max(60, Math.round(srcW * scale));
    var h = Math.max(40, Math.round(srcH * scale));
    var small = new Uint8Array(w * h);

    // Quick box subsample + global threshold relative to row/local mean
    var sum = 0;
    for (var y = 0; y < h; y++) {
      var sy = Math.min(srcH - 1, Math.floor(y / scale));
      var sRow = sy * srcW;
      var dRow = y * w;
      for (var x = 0; x < w; x++) {
        var sx = Math.min(srcW - 1, Math.floor(x / scale));
        var val = gray[sRow + sx];
        small[dRow + x] = val;
        sum += val;
      }
    }
    var thresh = Math.max(40, (sum / small.length) - 24);
    var bin = new Uint8Array(w * h);
    for (var i = 0; i < small.length; i++) {
      bin[i] = small[i] < thresh ? 1 : 0;
    }

    var baseScore = computeHorizontalProjectionScore(bin, w, h, 0);
    var bestAngle = 0;
    var bestScore = baseScore;

    for (var a = -4.5; a <= 4.501; a += 0.5) {
      if (Math.abs(a) < 0.01) continue;
      var sc = computeHorizontalProjectionScore(bin, w, h, a);
      if (sc > bestScore) {
        bestScore = sc;
        bestAngle = a;
      }
    }
    // Fine search +/- 0.5 deg around bestAngle
    if (bestAngle !== 0) {
      for (var d = -0.5; d <= 0.501; d += 0.25) {
        if (Math.abs(d) < 0.01) continue;
        var fa = bestAngle + d;
        var fsc = computeHorizontalProjectionScore(bin, w, h, fa);
        if (fsc > bestScore) {
          bestScore = fsc;
          bestAngle = fa;
        }
      }
    }

    if (Math.abs(bestAngle) >= 0.45 && bestScore > baseScore * 1.07) {
      return Number(bestAngle.toFixed(2));
    }
    return 0;
  }

  function normalizeIlluminationIntegral(gray, w, h) {
    // O(N) summed-area table for mean and variance
    var stride = w + 1;
    var sat = new Float64Array(stride * (h + 1));
    var satSq = new Float64Array(stride * (h + 1));

    for (var y = 0; y < h; y++) {
      var rowSum = 0;
      var rowSqSum = 0;
      var gRow = y * w;
      var curRow = (y + 1) * stride;
      var prevRow = y * stride;
      for (var x = 0; x < w; x++) {
        var v = gray[gRow + x];
        rowSum += v;
        rowSqSum += v * v;
        sat[curRow + x + 1] = sat[prevRow + x + 1] + rowSum;
        satSq[curRow + x + 1] = satSq[prevRow + x + 1] + rowSqSum;
      }
    }

    var r = Math.round(Math.max(22, Math.min(48, w * 0.02)));
    var out = new Uint8Array(w * h);

    for (var yy = 0; yy < h; yy++) {
      var y0 = Math.max(0, yy - r);
      var y1 = Math.min(h - 1, yy + r);
      var r0 = y0 * stride;
      var r1 = (y1 + 1) * stride;
      var oRow = yy * w;
      var winH = y1 - y0 + 1;
      for (var xx = 0; xx < w; xx++) {
        var x0 = Math.max(0, xx - r);
        var x1 = Math.min(w - 1, xx + r);
        var area = (x1 - x0 + 1) * winH;

        var s = sat[r1 + x1 + 1] - sat[r0 + x1 + 1] - sat[r1 + x0] + sat[r0 + x0];
        var sq = satSq[r1 + x1 + 1] - satSq[r0 + x1 + 1] - satSq[r1 + x0] + satSq[r0 + x0];
        var mean = s / area;
        var variance = Math.max(0, sq / area - mean * mean);
        var std = Math.sqrt(variance);
        var bg = Math.max(85, mean + 0.35 * std);

        var norm = (gray[oRow + xx] / bg) * 248;
        out[oRow + xx] = norm < 0 ? 0 : (norm > 255 ? 255 : Math.round(norm));
      }
    }
    return out;
  }

  function applySoftToneAndFilter(src, w, h, modeUsed) {
    var out = new Uint8Array(w * h);
    var isPhoto = modeUsed === 'photo';

    for (var y = 0; y < h; y++) {
      var row = y * w;
      var yPrev = y > 0 ? (y - 1) * w : row;
      var yNext = y < h - 1 ? (y + 1) * w : row;
      for (var x = 0; x < w; x++) {
        var xPrev = x > 0 ? x - 1 : x;
        var xNext = x < w - 1 ? x + 1 : x;
        var center = src[row + x];
        var v;

        if (isPhoto) {
          // Light moiré attenuation on already upscaled pixels + mild contrast preservation
          var gauss = (
            src[yPrev + xPrev] + (src[yPrev + x] << 1) + src[yPrev + xNext] +
            (src[row + xPrev] << 1) + (center << 2) + (src[row + xNext] << 1) +
            src[yNext + xPrev] + (src[yNext + x] << 1) + src[yNext + xNext]
          ) >> 4;
          v = 0.6 * center + 0.4 * gauss;
        } else {
          // Print mode: ZERO blur, mild unsharp sharpening keeps decimal dots and slashes crisp
          var box = (
            src[yPrev + xPrev] + src[yPrev + x] + src[yPrev + xNext] +
            src[row + xPrev] + center + src[row + xNext] +
            src[yNext + xPrev] + src[yNext + x] + src[yNext + xNext]
          ) / 9;
          v = 1.2 * center - 0.2 * box;
        }

        // Soft tone curve: smoothly suppress faint gray borders/backgrounds (>=212 -> 255)
        // and deepen ink (<=165 -> 0..40) while preserving anti-aliased LSTM edges
        var mapped;
        if (v >= 212) {
          mapped = 255;
        } else if (v <= 105) {
          mapped = v * 0.22;
        } else if (v <= 165) {
          mapped = 23 + ((v - 105) / 60) * 52;
        } else {
          mapped = 75 + ((v - 165) / 47) * 180;
        }
        out[row + x] = mapped < 0 ? 0 : (mapped > 255 ? 255 : Math.round(mapped));
      }
    }
    return out;
  }

  async function preprocessImageForOcr(fileOrBlob, opts) {
    var options = opts || {};
    var decoded = await decodeImageSource(fileOrBlob);
    var srcOrigW = decoded.width;
    var srcOrigH = decoded.height;
    if (!srcOrigW || !srcOrigH) {
      decoded.close();
      throw new Error('Imagem inválida ou sem dimensões.');
    }

    // 1. Apply rotation and crop FIRST at native resolution
    var rc = renderRotatedCropped(decoded, options.rotation || 0, options.crop || null);
    decoded.close();

    var sw = rc.sw;
    var sh = rc.sh;

    // 2. Smart upscaling into Tesseract LSTM sweet spot (2200-3000px target width)
    var maxPixels = 9000000;
    var maxDim = 3400;
    var scale = 1;
    var upscaled = false;

    if (sw < 2200) {
      scale = Math.min(3, 2500 / sw);
    } else if (Math.max(sw, sh) > maxDim) {
      scale = maxDim / Math.max(sw, sh);
    }
    if (sw * scale * sh * scale > maxPixels) {
      scale = Math.sqrt(maxPixels / (sw * sh));
    }
    if (Math.max(sw, sh) * scale > maxDim) {
      scale = Math.min(scale, maxDim / Math.max(sw, sh));
    }
    if (scale > 1.05) upscaled = true;

    var targetW = Math.max(32, Math.round(sw * scale));
    var targetH = Math.max(32, Math.round(sh * scale));

    var canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Não foi possível criar o canvas de pré-processamento.');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(rc.canvas, rc.sx, rc.sy, sw, sh, 0, 0, targetW, targetH);

    // 3. Grayscale + dark-screen inversion check
    var imageData = ctx.getImageData(0, 0, targetW, targetH);
    var data = imageData.data;
    var pixelCount = targetW * targetH;
    var gray = new Uint8Array(pixelCount);

    var sumLum = 0;
    for (var i = 0, p = 0; i < data.length; i += 4, p++) {
      var gi = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
      if (gi < 0) gi = 0;
      else if (gi > 255) gi = 255;
      gray[p] = gi;
      sumLum += gi;
    }

    var inverted = false;
    if (sumLum / pixelCount < 115) {
      inverted = true;
      for (var k = 0; k < pixelCount; k++) gray[k] = 255 - gray[k];
    }

    // 4. Auto-detect print vs photo when mode === 'auto'
    var requestedMode = options.mode === 'print' || options.mode === 'photo' ? options.mode : 'auto';
    var modeUsed = requestedMode;
    if (requestedMode === 'auto') {
      var stats = computeGrayHistogramStats(gray);
      modeUsed = stats.isLikelyPrint ? 'print' : 'photo';
    }

    // 5. Fast auto-deskew (+/- 4.5 deg) for photos
    var deskewAngle = 0;
    if (modeUsed === 'photo') {
      deskewAngle = estimateDeskewAngle(gray, targetW, targetH);
      if (deskewAngle !== 0) {
        // Put inverted gray onto canvas then rotate cleanly with white fill
        for (var q0 = 0, d0 = 0; q0 < pixelCount; q0++, d0 += 4) {
          var gv = gray[q0];
          data[d0] = gv; data[d0 + 1] = gv; data[d0 + 2] = gv; data[d0 + 3] = 255;
        }
        ctx.putImageData(imageData, 0, 0);

        var rotOut = document.createElement('canvas');
        rotOut.width = targetW;
        rotOut.height = targetH;
        var roCtx = rotOut.getContext('2d', { willReadFrequently: true });
        roCtx.fillStyle = '#FFFFFF';
        roCtx.fillRect(0, 0, targetW, targetH);
        roCtx.save();
        roCtx.translate(targetW / 2, targetH / 2);
        roCtx.rotate((-deskewAngle * Math.PI) / 180);
        roCtx.drawImage(canvas, -targetW / 2, -targetH / 2);
        roCtx.restore();

        canvas = rotOut;
        ctx = roCtx;
        imageData = ctx.getImageData(0, 0, targetW, targetH);
        data = imageData.data;
        for (var r1 = 0, p1 = 0; r1 < data.length; r1 += 4, p1++) {
          gray[p1] = data[r1];
        }
      }
    }

    // 6. O(N) integral-image local illumination normalization (removes glare, shadows, zebra rows)
    var normalized = normalizeIlluminationIntegral(gray, targetW, targetH);

    // 7. Mode-aware filtering + soft tone curve
    var finalGray = applySoftToneAndFilter(normalized, targetW, targetH, modeUsed);

    for (var q = 0, d = 0; q < pixelCount; q++, d += 4) {
      var val = finalGray[q];
      data[d] = val;
      data[d + 1] = val;
      data[d + 2] = val;
      data[d + 3] = 255;
    }
    ctx.putImageData(imageData, 0, 0);

    // 8. Add 24px white quiet border for cleaner Tesseract edge detection
    var border = 24;
    var bordered = document.createElement('canvas');
    bordered.width = targetW + border * 2;
    bordered.height = targetH + border * 2;
    var bCtx = bordered.getContext('2d');
    bCtx.fillStyle = '#FFFFFF';
    bCtx.fillRect(0, 0, bordered.width, bordered.height);
    bCtx.drawImage(canvas, border, border);

    // Compact JPEG preview data URL for the review screen
    var previewCanvas = bordered;
    var maxPrev = 1200;
    if (Math.max(bordered.width, bordered.height) > maxPrev) {
      var ps = maxPrev / Math.max(bordered.width, bordered.height);
      previewCanvas = document.createElement('canvas');
      previewCanvas.width = Math.round(bordered.width * ps);
      previewCanvas.height = Math.round(bordered.height * ps);
      var pCtx = previewCanvas.getContext('2d');
      if (pCtx) {
        pCtx.drawImage(bordered, 0, 0, previewCanvas.width, previewCanvas.height);
      }
    }
    var previewDataUrl = previewCanvas.toDataURL('image/jpeg', 0.82);

    return {
      canvas: bordered,
      previewDataUrl: previewDataUrl,
      width: bordered.width,
      height: bordered.height,
      origWidth: srcOrigW,
      origHeight: srcOrigH,
      cropWidth: sw,
      cropHeight: sh,
      upscaled: upscaled,
      inverted: inverted,
      modeUsed: modeUsed,
      deskewAngle: deskewAngle
    };
  }

  function translateStatus(status) {
    if (!status) return 'Preparando OCR...';
    var s = String(status).toLowerCase();
    if (s.indexOf('loading tesseract') !== -1) return 'Carregando motor OCR...';
    if (s.indexOf('initializing tesseract') !== -1) return 'Inicializando leitor local...';
    if (s.indexOf('loading language') !== -1) return 'Carregando idioma (cache offline)...';
    if (s.indexOf('initializing api') !== -1) return 'Preparando reconhecimento...';
    if (s.indexOf('recognizing text') !== -1) return 'Lendo números e unidades da tabela...';
    return status;
  }

  async function getWorker(lang, onProgress) {
    if (!root.Tesseract || typeof root.Tesseract.createWorker !== 'function') {
      throw new Error('Biblioteca Tesseract.js não encontrada neste dispositivo.');
    }
    if (activeWorker && activeLang === lang) {
      return activeWorker;
    }
    if (activeWorker) {
      try { await activeWorker.terminate(); } catch (_) {}
      activeWorker = null;
      activeLang = null;
    }

    var worker = await root.Tesseract.createWorker(
      lang,
      1,
      {
        cacheMethod: 'write',
        logger: function (m) {
          if (typeof onProgress === 'function' && m) {
            onProgress({
              status: translateStatus(m.status),
              progress: typeof m.progress === 'number' ? Math.max(0, Math.min(1, m.progress)) : 0
            });
          }
        }
      },
      {
        load_system_dawg: '0',
        load_freq_dawg: '0',
        load_punc_dawg: '0',
        load_unambig_dawg: '0'
      }
    );

    await worker.setParameters({
      tessedit_pageseg_mode: '6',
      preserve_interword_spaces: '1',
      user_defined_dpi: '300'
    });

    activeWorker = worker;
    activeLang = lang;
    return worker;
  }

  function avgPopulatedFields(readings) {
    if (!readings || !readings.length) return 0;
    var fields = ['glicemia', 'temp', 'fc', 'pas', 'pad', 'spo2', 'fr'];
    var total = 0;
    for (var i = 0; i < readings.length; i++) {
      for (var f = 0; f < fields.length; f++) {
        if (readings[i][fields[f]] !== null && readings[i][fields[f]] !== undefined) {
          total++;
        }
      }
    }
    return total / readings.length;
  }

  function mergeOcrPassReadings(primary, secondary) {
    var fields = ['glicemia', 'temp', 'fc', 'pas', 'pad', 'spo2', 'fr'];
    var baseList = (primary.length >= secondary.length ? primary : secondary).map(function (r) {
      return Object.assign({}, r);
    });
    var donorList = primary.length >= secondary.length ? secondary : primary;
    var byDt = Object.create(null);
    for (var i = 0; i < baseList.length; i++) {
      byDt[baseList[i].datetime] = baseList[i];
    }
    for (var j = 0; j < donorList.length; j++) {
      var donor = donorList[j];
      var existing = byDt[donor.datetime];
      if (!existing) {
        var clone = Object.assign({}, donor);
        baseList.push(clone);
        byDt[clone.datetime] = clone;
      } else {
        for (var f = 0; f < fields.length; f++) {
          var k = fields[f];
          if ((existing[k] === null || existing[k] === undefined) && donor[k] !== null && donor[k] !== undefined) {
            existing[k] = donor[k];
          }
        }
      }
    }
    baseList.sort(function (a, b) { return a.ts - b.ts; });
    return baseList;
  }

  function friendlyOcrError(err) {
    var msg = err && err.message ? String(err.message) : String(err || '');
    if (/fetch|network|failed to load|importscripts|networkerror|offline|load failed/i.test(msg)) {
      return new Error(
        'Não foi possível baixar os arquivos do OCR agora (sem conexão ou bloqueio de rede). ' +
        'O modelo de idioma precisa ser carregado 1 vez com internet para ficar salvo offline. ' +
        'Enquanto isso, use a aba "Colar Texto" com o "Escanear Texto" nativo do celular!'
      );
    }
    return new Error('Falha ao processar a imagem no OCR: ' + msg + ' Tente recortar apenas a tabela ou usar "Colar Texto".');
  }

  async function runOcrOnImage(file, options) {
    var opts = options || {};
    var lang = opts.lang === 'eng' ? 'eng' : 'por';
    var onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : function () {};

    onProgress({ status: 'Pré-processando imagem (iluminação, nitidez e alinhamento)...', progress: 0.08 });
    var preprocessed = await preprocessImageForOcr(file, {
      crop: opts.crop || null,
      rotation: opts.rotation || 0,
      mode: opts.mode || 'auto'
    });

    var worker;
    try {
      onProgress({ status: 'Carregando motor OCR local...', progress: 0.14 });
      worker = await getWorker(lang, function (info) {
        var scaled = 0.14 + info.progress * 0.56;
        onProgress({ status: info.status, progress: Math.min(0.7, scaled) });
      });

      var Parser = getParser();
      await worker.setParameters({ tessedit_pageseg_mode: '6', user_defined_dpi: '300', preserve_interword_spaces: '1' });
      var result1 = await worker.recognize(preprocessed.canvas);
      var data1 = result1 && result1.data ? result1.data : {};
      var parsed1 = Parser.parseOcrData(data1);
      var conf1 = typeof data1.confidence === 'number' ? data1.confidence : 0;
      var passes = 1;

      var bestReadings = parsed1.readings;
      var bestText = parsed1.reconstructedText;
      var bestRaw = typeof data1.text === 'string' ? data1.text : '';
      var bestConf = conf1;

      // Smart Pass 2 (PSM 11 sparse text) when Pass 1 missed rows/columns or confidence is low
      var avgFields = avgPopulatedFields(parsed1.readings);
      if (parsed1.readings.length === 0 || avgFields < 4.5 || conf1 < 68) {
        onProgress({ status: 'Refinando leitura de colunas esparsas (2ª passada)...', progress: 0.76 });
        await worker.setParameters({ tessedit_pageseg_mode: '11', user_defined_dpi: '300', preserve_interword_spaces: '1' });
        var result2 = await worker.recognize(preprocessed.canvas);
        var data2 = result2 && result2.data ? result2.data : {};
        var parsed2 = Parser.parseOcrData(data2);
        var conf2 = typeof data2.confidence === 'number' ? data2.confidence : 0;
        passes = 2;

        bestReadings = mergeOcrPassReadings(parsed1.readings, parsed2.readings);
        if (parsed2.readings.length > parsed1.readings.length || (parsed1.readings.length === 0 && parsed2.readings.length > 0)) {
          bestText = parsed2.reconstructedText;
          bestRaw = typeof data2.text === 'string' ? data2.text : bestRaw;
        }
        bestConf = Math.max(conf1, conf2);
      }

      // Restore PSM 6 for subsequent calls
      await worker.setParameters({ tessedit_pageseg_mode: '6', user_defined_dpi: '300', preserve_interword_spaces: '1' });

      onProgress({ status: 'Concluído!', progress: 1 });

      return {
        readings: bestReadings,
        reconstructedText: bestText,
        rawText: bestRaw,
        previewDataUrl: preprocessed.previewDataUrl,
        meta: {
          width: preprocessed.width,
          height: preprocessed.height,
          origWidth: preprocessed.origWidth,
          origHeight: preprocessed.origHeight,
          upscaled: preprocessed.upscaled,
          inverted: preprocessed.inverted,
          modeUsed: preprocessed.modeUsed,
          deskewAngle: preprocessed.deskewAngle,
          passes: passes,
          lang: lang,
          confidence: bestConf ? Math.round(bestConf) : null
        }
      };
    } catch (err) {
      if (!worker && activeWorker) {
        try { await activeWorker.terminate(); } catch (_) {}
        activeWorker = null;
        activeLang = null;
      }
      var wrapped = friendlyOcrError(err);
      wrapped.previewDataUrl = preprocessed.previewDataUrl;
      wrapped.meta = {
        width: preprocessed.width,
        height: preprocessed.height,
        origWidth: preprocessed.origWidth,
        origHeight: preprocessed.origHeight,
        upscaled: preprocessed.upscaled,
        inverted: preprocessed.inverted,
        modeUsed: preprocessed.modeUsed,
        deskewAngle: preprocessed.deskewAngle,
        lang: lang
      };
      throw wrapped;
    }
  }

  async function terminateOcrWorker() {
    if (activeWorker) {
      try { await activeWorker.terminate(); } catch (_) {}
      activeWorker = null;
      activeLang = null;
    }
  }

  var api = {
    preprocessImageForOcr: preprocessImageForOcr,
    runOcrOnImage: runOcrOnImage,
    terminateOcrWorker: terminateOcrWorker
  };

  root.SinaisVitais = root.SinaisVitais || {};
  root.SinaisVitais.OCR = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
