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
      } catch (_) {
        // Fallback to HTMLImageElement for Safari edge cases
      }
    }
    var img = await loadImageFromFile(fileOrBlob);
    return { source: img, width: img.naturalWidth || img.width, height: img.naturalHeight || img.height, close: function () {} };
  }

  async function preprocessImageForOcr(fileOrBlob) {
    var decoded = await decodeImageSource(fileOrBlob);
    var srcW = decoded.width;
    var srcH = decoded.height;
    if (!srcW || !srcH) {
      decoded.close();
      throw new Error('Imagem inválida ou sem dimensões.');
    }

    var shouldUpscale = Math.max(srcW, srcH) < 1600 || srcW < 1200;
    var upscaled = false;
    var targetW = srcW;
    var targetH = srcH;

    if (shouldUpscale) {
      var upCap = 3000;
      var scale = Math.min(2, upCap / Math.max(srcW, srcH));
      if (scale > 1.05) {
        targetW = Math.round(srcW * scale);
        targetH = Math.round(srcH * scale);
        upscaled = true;
      }
    } else if (Math.max(srcW, srcH) > 2600) {
      var downScale = 2600 / Math.max(srcW, srcH);
      targetW = Math.round(srcW * downScale);
      targetH = Math.round(srcH * downScale);
    }

    var canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      decoded.close();
      throw new Error('Não foi possível criar o canvas de pré-processamento.');
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(decoded.source, 0, 0, targetW, targetH);
    decoded.close();

    var imageData = ctx.getImageData(0, 0, targetW, targetH);
    var data = imageData.data;
    var pixelCount = targetW * targetH;
    var gray = new Uint8Array(pixelCount);

    // 1. Grayscale luminance
    var sumLum = 0;
    for (var i = 0, p = 0; i < data.length; i += 4, p++) {
      var g = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      var gi = g < 0 ? 0 : (g > 255 ? 255 : Math.round(g));
      gray[p] = gi;
      sumLum += gi;
    }

    // 2. Dark-screen inversion for dark-mode hospital monitors/EMRs
    var avgLum = sumLum / pixelCount;
    var inverted = false;
    if (avgLum < 110) {
      inverted = true;
      for (var k = 0; k < pixelCount; k++) {
        gray[k] = 255 - gray[k];
      }
    }

    // 3. Gentle 3x3 Gaussian smoothing [1,2,1; 2,4,2; 1,2,1]/16 to reduce moiré
    var smooth = new Uint8Array(pixelCount);
    var hist = new Uint32Array(256);
    for (var y = 0; y < targetH; y++) {
      var row = y * targetW;
      var yPrev = y > 0 ? (y - 1) * targetW : row;
      var yNext = y < targetH - 1 ? (y + 1) * targetW : row;
      for (var x = 0; x < targetW; x++) {
        var xPrev = x > 0 ? x - 1 : x;
        var xNext = x < targetW - 1 ? x + 1 : x;
        var acc =
          gray[yPrev + xPrev] + (gray[yPrev + x] << 1) + gray[yPrev + xNext] +
          (gray[row + xPrev] << 1) + (gray[row + x] << 2) + (gray[row + xNext] << 1) +
          gray[yNext + xPrev] + (gray[yNext + x] << 1) + gray[yNext + xNext];
        var v = acc >> 4;
        smooth[row + x] = v;
        hist[v]++;
      }
    }

    // 4. Percentile contrast stretch (2nd to 98th) + gentle 1.3x contrast boost
    var lowTarget = Math.floor(pixelCount * 0.02);
    var highTarget = Math.floor(pixelCount * 0.98);
    var cumulative = 0;
    var pLow = 0;
    var pHigh = 255;
    for (var b = 0; b < 256; b++) {
      cumulative += hist[b];
      if (cumulative >= lowTarget) {
        pLow = b;
        break;
      }
    }
    cumulative = 0;
    for (var b2 = 255; b2 >= 0; b2--) {
      cumulative += hist[b2];
      if (cumulative >= pixelCount - highTarget) {
        pHigh = b2;
        break;
      }
    }

    var range = Math.max(12, pHigh - pLow);
    var lut = new Uint8ClampedArray(256);
    for (var idx = 0; idx < 256; idx++) {
      var stretched = ((idx - pLow) * 255) / range;
      var boosted = (stretched - 128) * 1.3 + 128;
      lut[idx] = boosted < 0 ? 0 : (boosted > 255 ? 255 : Math.round(boosted));
    }

    for (var q = 0, d = 0; q < pixelCount; q++, d += 4) {
      var val = lut[smooth[q]];
      data[d] = val;
      data[d + 1] = val;
      data[d + 2] = val;
      data[d + 3] = 255;
    }
    ctx.putImageData(imageData, 0, 0);

    // Compact JPEG preview data URL for the review screen
    var previewCanvas = canvas;
    var maxPrev = 1200;
    if (Math.max(targetW, targetH) > maxPrev) {
      var ps = maxPrev / Math.max(targetW, targetH);
      previewCanvas = document.createElement('canvas');
      previewCanvas.width = Math.round(targetW * ps);
      previewCanvas.height = Math.round(targetH * ps);
      var pCtx = previewCanvas.getContext('2d');
      if (pCtx) {
        pCtx.drawImage(canvas, 0, 0, previewCanvas.width, previewCanvas.height);
      }
    }
    var previewDataUrl = previewCanvas.toDataURL('image/jpeg', 0.8);

    return {
      canvas: canvas,
      previewDataUrl: previewDataUrl,
      width: targetW,
      height: targetH,
      origWidth: srcW,
      origHeight: srcH,
      upscaled: upscaled,
      inverted: inverted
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
      try {
        await activeWorker.terminate();
      } catch (_) {}
      activeWorker = null;
      activeLang = null;
    }

    var worker = await root.Tesseract.createWorker(lang, 1, {
      cacheMethod: 'write',
      logger: function (m) {
        if (typeof onProgress === 'function' && m) {
          onProgress({
            status: translateStatus(m.status),
            progress: typeof m.progress === 'number' ? Math.max(0, Math.min(1, m.progress)) : 0
          });
        }
      }
    });

    await worker.setParameters({
      tessedit_pageseg_mode: '6',
      preserve_interword_spaces: '1'
    });

    activeWorker = worker;
    activeLang = lang;
    return worker;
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

    onProgress({ status: 'Pré-processando imagem (cinza, contraste e nitidez)...', progress: 0.08 });
    var preprocessed = await preprocessImageForOcr(file);

    var worker;
    try {
      onProgress({ status: 'Carregando motor OCR local...', progress: 0.16 });
      worker = await getWorker(lang, function (info) {
        var scaled = 0.16 + info.progress * 0.78;
        onProgress({ status: info.status, progress: Math.min(0.95, scaled) });
      });

      var result = await worker.recognize(preprocessed.canvas);
      onProgress({ status: 'Reconstruindo linhas e extraindo sinais...', progress: 0.96 });

      var Parser = getParser();
      var data = result && result.data ? result.data : {};
      var reconstructedText = Parser.reconstructLinesFromOcrData(data);
      var readings = Parser.parseVitalsText(reconstructedText);
      var rawText = typeof data.text === 'string' ? data.text : '';

      // Fallback: if reconstructed text found 0 rows, try raw text directly
      if (readings.length === 0 && rawText.trim()) {
        var fallbackReadings = Parser.parseVitalsText(rawText);
        if (fallbackReadings.length > 0) {
          readings = fallbackReadings;
        }
      }

      onProgress({ status: 'Concluído!', progress: 1 });

      return {
        readings: readings,
        reconstructedText: reconstructedText,
        rawText: rawText,
        previewDataUrl: preprocessed.previewDataUrl,
        meta: {
          width: preprocessed.width,
          height: preprocessed.height,
          origWidth: preprocessed.origWidth,
          origHeight: preprocessed.origHeight,
          upscaled: preprocessed.upscaled,
          inverted: preprocessed.inverted,
          lang: lang,
          confidence: typeof data.confidence === 'number' ? Math.round(data.confidence) : null
        }
      };
    } catch (err) {
      // Reset cached worker if initialization failed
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
