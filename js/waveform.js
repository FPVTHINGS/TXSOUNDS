/* TXSounds — waveform view
 * Renders a min/max peak waveform to a <canvas> and provides draggable
 * trim handles (start/end) plus a live playhead line. No dependencies.
 */
(function (global) {
  'use strict';

  const HANDLE_HIT_PX = 14;
  const rootStyle = getComputedStyle(document.documentElement);
  const ACCENT = rootStyle.getPropertyValue('--tx-accent').trim() || '#39ff14';
  const ACCENT_HI = rootStyle.getPropertyValue('--tx-accent-hi').trim() || '#6dff4d';
  const DIM = '#3a3f44';
  const MID = '#55606a';

  function create(canvas, { onTrimDrag } = {}) {
    const ctx = canvas.getContext('2d');

    let audioBuffer = null;
    let duration = 0;
    let trimStart = 0;
    let trimEnd = 0;
    let playhead = 0;
    let peaksCache = null;
    let peaksForWidth = -1;
    let dragging = null; // 'start' | 'end' | null

    function cssWidth() { return canvas.clientWidth || canvas.width; }
    function cssHeight() { return canvas.clientHeight || canvas.height; }

    function fitCanvasResolution() {
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(cssWidth() * dpr));
      const h = Math.max(1, Math.round(cssHeight() * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    }

    function computePeaks(numBuckets) {
      const channels = audioBuffer.numberOfChannels;
      const length = audioBuffer.length;
      const perBucket = Math.max(1, Math.floor(length / numBuckets));
      const channelData = [];
      for (let c = 0; c < channels; c++) channelData.push(audioBuffer.getChannelData(c));

      const peaks = new Float32Array(numBuckets * 2);
      for (let b = 0; b < numBuckets; b++) {
        const start = b * perBucket;
        const end = Math.min(length, start + perBucket);
        let min = 0, max = 0;
        if (start < end) {
          min = 1; max = -1;
          for (let i = start; i < end; i++) {
            let v = 0;
            for (let c = 0; c < channels; c++) v += channelData[c][i];
            v /= channels;
            if (v < min) min = v;
            if (v > max) max = v;
          }
        }
        peaks[b * 2] = min;
        peaks[b * 2 + 1] = max;
      }
      return peaks;
    }

    function timeToX(t) {
      if (!duration) return 0;
      return (t / duration) * cssWidth();
    }
    function xToTime(x) {
      if (!duration) return 0;
      const t = (x / cssWidth()) * duration;
      return Math.min(duration, Math.max(0, t));
    }

    function draw() {
      fitCanvasResolution();
      const dpr = window.devicePixelRatio || 1;
      const w = cssWidth();
      const h = cssHeight();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      if (!audioBuffer) return;

      const bucketCount = Math.min(2000, Math.max(1, Math.round(w)));
      if (peaksForWidth !== bucketCount || !peaksCache) {
        peaksCache = computePeaks(bucketCount);
        peaksForWidth = bucketCount;
      }

      const midY = h / 2;
      const startX = timeToX(trimStart);
      const endX = timeToX(trimEnd);

      // Peaks
      for (let i = 0; i < bucketCount; i++) {
        const x = (i / bucketCount) * w;
        const min = peaksCache[i * 2];
        const max = peaksCache[i * 2 + 1];
        const yTop = midY - max * (h / 2 - 4);
        const yBottom = midY - min * (h / 2 - 4);
        const inSelection = x >= startX && x <= endX;
        ctx.strokeStyle = inSelection ? ACCENT : MID;
        ctx.lineWidth = Math.max(1, w / bucketCount);
        ctx.beginPath();
        ctx.moveTo(x, yTop);
        ctx.lineTo(x, Math.max(yTop + 1, yBottom));
        ctx.stroke();
      }

      // Dim the excluded (trimmed-away) regions
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      if (startX > 0) ctx.fillRect(0, 0, startX, h);
      if (endX < w) ctx.fillRect(endX, 0, w - endX, h);

      // Handles
      ctx.fillStyle = ACCENT;
      ctx.fillRect(startX - 1.5, 0, 3, h);
      ctx.fillRect(endX - 1.5, 0, 3, h);
      ctx.fillRect(startX - 5, 0, 10, 8);
      ctx.fillRect(endX - 5, h - 8, 10, 8);

      // Playhead
      if (playhead > trimStart && playhead < trimEnd) {
        const px = timeToX(playhead);
        ctx.fillStyle = ACCENT_HI;
        ctx.fillRect(px - 1, 0, 2, h);
      }
    }

    function handleNear(x) {
      const startX = timeToX(trimStart);
      const endX = timeToX(trimEnd);
      if (Math.abs(x - startX) <= HANDLE_HIT_PX) return 'start';
      if (Math.abs(x - endX) <= HANDLE_HIT_PX) return 'end';
      return null;
    }

    function pointerX(evt) {
      const rect = canvas.getBoundingClientRect();
      return evt.clientX - rect.left;
    }

    canvas.addEventListener('pointerdown', (evt) => {
      if (!audioBuffer) return;
      const x = pointerX(evt);
      dragging = handleNear(x);
      if (dragging) {
        canvas.setPointerCapture(evt.pointerId);
        evt.preventDefault();
      }
    });

    canvas.addEventListener('pointermove', (evt) => {
      if (!dragging || !audioBuffer) return;
      const t = xToTime(pointerX(evt));
      const minGap = 0.02;
      if (dragging === 'start') {
        trimStart = Math.min(t, trimEnd - minGap);
        trimStart = Math.max(0, trimStart);
      } else {
        trimEnd = Math.max(t, trimStart + minGap);
        trimEnd = Math.min(duration, trimEnd);
      }
      draw();
      if (onTrimDrag) onTrimDrag(trimStart, trimEnd);
    });

    function endDrag(evt) {
      if (dragging) {
        try { canvas.releasePointerCapture(evt.pointerId); } catch (e) { /* noop */ }
      }
      dragging = null;
    }
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);

    window.addEventListener('resize', () => { if (audioBuffer) draw(); });

    return {
      setBuffer(buf) {
        audioBuffer = buf;
        duration = buf ? buf.length / buf.sampleRate : 0;
        peaksCache = null;
        peaksForWidth = -1;
        draw();
      },
      setTrim(start, end) {
        trimStart = start;
        trimEnd = end;
        draw();
      },
      setPlayhead(t) {
        playhead = t;
        draw();
      },
      redraw: draw
    };
  }

  global.TXWaveform = { create };
})(window);
