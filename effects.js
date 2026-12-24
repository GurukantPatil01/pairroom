// Real-time canvas video filters & on-device AI Auto-Light pipeline.
// When filter === "none" and autoLight === false, zero canvas overhead runs
// and the raw camera track is passed straight through.

export const FILTERS = [
  { id: "none", label: "Original", css: "none", swatch: "linear-gradient(135deg,#6f6d82,#3c3a4f)" },
  { id: "warm", label: "Warm", css: "sepia(0.24) saturate(1.22) brightness(1.04) hue-rotate(-6deg)", swatch: "linear-gradient(135deg,#f5b971,#b5653b)" },
  { id: "cool", label: "Cool", css: "saturate(1.08) brightness(1.03) hue-rotate(12deg) contrast(1.04)", swatch: "linear-gradient(135deg,#7dd3fc,#3b6fd8)" },
  { id: "vivid", label: "Vivid", css: "saturate(1.42) contrast(1.1) brightness(1.03)", swatch: "linear-gradient(135deg,#a855f7,#ec4899)" },
  { id: "portrait", label: "Portrait", css: "contrast(1.06) brightness(1.05) saturate(1.12)", vignette: 0.34, swatch: "linear-gradient(135deg,#d8b4fe,#6548ed)" },
  { id: "bokeh", label: "Focus Blur", css: "contrast(1.04) saturate(1.08)", bokeh: true, swatch: "linear-gradient(135deg,#94a3b8,#475569)" },
  { id: "soft", label: "Soft Glow", css: "brightness(1.07) contrast(0.95) saturate(1.06)", glow: true, swatch: "linear-gradient(135deg,#fde68a,#f9a8d4)" },
  { id: "vintage", label: "Vintage", css: "sepia(0.45) contrast(0.94) brightness(1.02) saturate(0.85)", vignette: 0.42, swatch: "linear-gradient(135deg,#d6b88d,#7c5c3e)" },
  { id: "noir", label: "Noir", css: "grayscale(1) contrast(1.25) brightness(1.02)", vignette: 0.5, swatch: "linear-gradient(135deg,#d4d4d8,#18181b)" },
  { id: "cinema", label: "Cinema", css: "contrast(1.14) saturate(1.12) brightness(0.98) hue-rotate(-4deg)", vignette: 0.46, letterbox: true, swatch: "linear-gradient(135deg,#0f766e,#b45309)" },
];

const byId = Object.fromEntries(FILTERS.map((f) => [f.id, f]));

export function getFilter(id) {
  return byId[id] || FILTERS[0];
}

function buildAdjustedFilter(baseCss, strength, autoBoost) {
  const parts = [];
  const t = Math.max(0, Math.min(1, strength / 100));
  if (autoBoost && (Math.abs(autoBoost.brightness - 1) > 0.01 || Math.abs(autoBoost.contrast - 1) > 0.01)) {
    parts.push(`brightness(${autoBoost.brightness.toFixed(2)})`);
    parts.push(`contrast(${autoBoost.contrast.toFixed(2)})`);
    if (autoBoost.saturate !== 1) parts.push(`saturate(${autoBoost.saturate.toFixed(2)})`);
  }
  if (baseCss && baseCss !== "none" && t > 0) {
    // Scale simple numeric filter functions by strength
    const scaled = baseCss.replace(/([a-z-]+)\(([\d.-]+)(deg)?\)/gi, (_, fn, num, unit = "") => {
      const val = parseFloat(num);
      let neutral = 0;
      if (fn === "brightness" || fn === "contrast" || fn === "saturate") neutral = 1;
      const out = neutral + (val - neutral) * t;
      return `${fn}(${out.toFixed(2)}${unit})`;
    });
    parts.push(scaled);
  }
  return parts.length ? parts.join(" ") : "none";
}

function analyzeFrame(sampleCtx, video, w, h) {
  sampleCtx.drawImage(video, 0, 0, w, h);
  const { data } = sampleCtx.getImageData(0, 0, w, h);
  let sum = 0, sumSq = 0, dark = 0, bright = 0;
  const total = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    const luma = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    sum += luma;
    sumSq += luma * luma;
    if (luma < 45) dark++;
    else if (luma > 220) bright++;
  }
  const mean = sum / total;
  const variance = Math.max(0, sumSq / total - mean * mean);
  const std = Math.sqrt(variance);
  const darkRatio = dark / total;
  const brightRatio = bright / total;
  return { mean, std, darkRatio, brightRatio };
}

function computeLighting(stats, autoLight) {
  const { mean, std, darkRatio, brightRatio } = stats;
  let boost = { brightness: 1, contrast: 1, saturate: 1 };
  let status = "good";
  let label = "Balanced lighting";

  if (mean < 72 || darkRatio > 0.45) {
    status = "low";
    label = autoLight ? "Low light · Auto-Light boosting" : "Low light detected";
    const gain = Math.min(1.42, 1 + (108 - mean) / 140);
    boost = { brightness: Math.max(1.08, gain), contrast: 1.07, saturate: 1.06 };
  } else if (mean > 195 || brightRatio > 0.35) {
    status = "bright";
    label = autoLight ? "Bright scene · Balancing exposure" : "Overexposed / backlit";
    boost = { brightness: Math.max(0.84, 1 - (mean - 165) / 210), contrast: 1.06, saturate: 1.04 };
  } else if (std < 34) {
    status = "flat";
    label = autoLight ? "Flat light · Lifting contrast" : "Low contrast lighting";
    boost = { brightness: 1.03, contrast: 1.12, saturate: 1.08 };
  } else {
    status = "good";
    label = autoLight ? "Great lighting · Fine-tuned" : "Great lighting";
    boost = { brightness: 1.02, contrast: 1.03, saturate: 1.02 };
  }

  return {
    boost,
    tip: { status, label, brightness: Math.round((mean / 255) * 100) },
  };
}

export function createVideoProcessor() {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.autoplay = true;

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { alpha: false });

  const blurCanvas = document.createElement("canvas");
  const blurCtx = blurCanvas.getContext("2d", { alpha: false });

  const maskCanvas = document.createElement("canvas");
  const maskCtx = maskCanvas.getContext("2d");

  const sampleCanvas = document.createElement("canvas");
  sampleCanvas.width = 48;
  sampleCanvas.height = 36;
  const sampleCtx = sampleCanvas.getContext("2d", { willReadFrequently: true });

  let outputStream = null;
  let outputTrack = null;
  let activeSourceTrack = null;
  let raf = 0;
  let frameCount = 0;
  let config = { filter: "none", strength: 85, autoLight: false };
  let autoBoost = { brightness: 1, contrast: 1, saturate: 1 };
  let targetBoost = { ...autoBoost };
  let onTip = null;
  let lastTipTime = 0;
  let running = false;

  function drawVignette(w, h, alpha) {
    const grad = ctx.createRadialGradient(
      w / 2, h / 2, Math.min(w, h) * 0.28,
      w / 2, h / 2, Math.max(w, h) * 0.72,
    );
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, `rgba(10,8,20,${alpha})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  function render() {
    if (!running) return;
    raf = requestAnimationFrame(render);
    if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;

    const maxW = 1280;
    const scale = video.videoWidth > maxW ? maxW / video.videoWidth : 1;
    const w = Math.round(video.videoWidth * scale);
    const h = Math.round(video.videoHeight * scale);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      blurCanvas.width = Math.max(160, Math.round(w / 2));
      blurCanvas.height = Math.max(90, Math.round(h / 2));
      maskCanvas.width = w;
      maskCanvas.height = h;
    }

    frameCount++;
    if (frameCount === 1 || frameCount % 18 === 0) {
      try {
        const stats = analyzeFrame(sampleCtx, video, 48, 36);
        const result = computeLighting(stats, config.autoLight);
        targetBoost = config.autoLight
          ? result.boost
          : { brightness: 1, contrast: 1, saturate: 1 };
        const now = performance.now();
        if (onTip && now - lastTipTime > 900) {
          lastTipTime = now;
          onTip(result.tip);
        }
      } catch {
        // Ignore transient readback issues
      }
    }

    // Smoothly interpolate AI Auto-Light adjustments so exposure never flickers.
    autoBoost.brightness += (targetBoost.brightness - autoBoost.brightness) * 0.12;
    autoBoost.contrast += (targetBoost.contrast - autoBoost.contrast) * 0.12;
    autoBoost.saturate += (targetBoost.saturate - autoBoost.saturate) * 0.12;

    const def = getFilter(config.filter);
    const t = Math.max(0, Math.min(1, config.strength / 100));
    const filterCss = buildAdjustedFilter(def.css, config.strength, config.autoLight ? autoBoost : null);

    if (def.bokeh && t > 0.05) {
      // Draw blurred full frame first
      const blurPx = Math.round(6 + 12 * t);
      blurCtx.filter = `${filterCss === "none" ? "" : filterCss + " "}blur(${blurPx}px)`;
      blurCtx.drawImage(video, 0, 0, blurCanvas.width, blurCanvas.height);
      blurCtx.filter = "none";
      ctx.filter = "none";
      ctx.drawImage(blurCanvas, 0, 0, w, h);

      // Composite crisp center portrait ellipse with feathered edge
      maskCtx.clearRect(0, 0, w, h);
      maskCtx.globalCompositeOperation = "source-over";
      maskCtx.filter = filterCss;
      maskCtx.drawImage(video, 0, 0, w, h);
      maskCtx.filter = "none";
      maskCtx.globalCompositeOperation = "destination-in";
      const mask = maskCtx.createRadialGradient(
        w * 0.5, h * 0.45, Math.min(w, h) * 0.22,
        w * 0.5, h * 0.48, Math.min(w, h) * 0.56,
      );
      mask.addColorStop(0, "rgba(0,0,0,1)");
      mask.addColorStop(0.62, "rgba(0,0,0,0.95)");
      mask.addColorStop(1, "rgba(0,0,0,0)");
      maskCtx.fillStyle = mask;
      maskCtx.fillRect(0, 0, w, h);
      maskCtx.globalCompositeOperation = "source-over";
      ctx.drawImage(maskCanvas, 0, 0, w, h);
    } else {
      ctx.filter = filterCss;
      ctx.drawImage(video, 0, 0, w, h);
      ctx.filter = "none";
    }

    if (def.glow && t > 0.05) {
      ctx.save();
      ctx.globalAlpha = 0.22 * t;
      ctx.globalCompositeOperation = "screen";
      ctx.filter = "blur(10px) brightness(1.15)";
      ctx.drawImage(video, 0, 0, w, h);
      ctx.restore();
    }

    if (def.vignette && t > 0.05) {
      drawVignette(w, h, def.vignette * t);
    }

    if (def.letterbox && t > 0.2) {
      const bar = Math.round(h * 0.08 * t);
      ctx.fillStyle = "rgba(8,8,14,0.95)";
      ctx.fillRect(0, 0, w, bar);
      ctx.fillRect(0, h - bar, w, bar);
    }
  }

  function stopLoop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function stop() {
    stopLoop();
    if (outputTrack) {
      outputTrack.stop();
      outputTrack = null;
    }
    outputStream = null;
    activeSourceTrack = null;
    video.srcObject = null;
    if (onTip) onTip(null);
  }

  function needsProcessing(cfg) {
    return cfg.filter !== "none" || cfg.autoLight;
  }

  async function apply(rawVideoTrack, nextConfig, tipCallback) {
    config = { ...config, ...nextConfig };
    onTip = tipCallback || null;

    if (!rawVideoTrack || rawVideoTrack.readyState !== "live") {
      stop();
      return null;
    }

    if (!needsProcessing(config)) {
      stop();
      return rawVideoTrack;
    }

    if (activeSourceTrack !== rawVideoTrack) {
      activeSourceTrack = rawVideoTrack;
      video.srcObject = new MediaStream([rawVideoTrack]);
      await video.play().catch(() => {});
    }

    if (!outputStream || !outputTrack || outputTrack.readyState !== "live") {
      const vw = video.videoWidth || 640;
      const vh = video.videoHeight || 480;
      canvas.width = Math.min(1280, vw);
      canvas.height = Math.round(canvas.width * (vh / vw));
      outputStream = canvas.captureStream(30);
      outputTrack = outputStream.getVideoTracks()[0];
    }

    if (!running) {
      running = true;
      frameCount = 0;
      render();
    }

    return outputTrack;
  }

  return { apply, stop };
}
