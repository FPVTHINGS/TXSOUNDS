/* TXSounds — main application logic
 * Wires the upload queue, waveform editor, live preview playback and
 * WAV export together. Plain script, no build step, no bundler.
 */
(function () {
  'use strict';

  const { TXAudioEngine, TXWaveform, TXWavEncoder, TXFilename, TXZipWriter } = window;

  // ---------- DOM ----------
  const dropzone = document.getElementById('dropzone');
  const fileInput = document.getElementById('fileInput');
  const queueList = document.getElementById('queueList');

  const activeFileName = document.getElementById('activeFileName');
  const activeFileDuration = document.getElementById('activeFileDuration');
  const editorEmptyState = document.getElementById('editorEmptyState');
  const editorContent = document.getElementById('editorContent');

  const waveformCanvas = document.getElementById('waveformCanvas');
  const readoutStart = document.getElementById('readoutStart');
  const readoutEnd = document.getElementById('readoutEnd');
  const readoutPlayhead = document.getElementById('readoutPlayhead');
  const readoutSelection = document.getElementById('readoutSelection');

  const playPauseBtn = document.getElementById('playPauseBtn');
  const resetTrimBtn = document.getElementById('resetTrimBtn');
  const previewExportedToggle = document.getElementById('previewExportedToggle');
  const previewRenderStatus = document.getElementById('previewRenderStatus');
  const trimStartInput = document.getElementById('trimStartInput');
  const trimEndInput = document.getElementById('trimEndInput');

  const volumeSlider = document.getElementById('volumeSlider');
  const volumeValue = document.getElementById('volumeValue');
  const clipWarning = document.getElementById('clipWarning');

  const filenameInput = document.getElementById('filenameInput');
  const filenameHelp = document.getElementById('filenameHelp');
  const autoFixBtn = document.getElementById('autoFixBtn');

  const exportBtn = document.getElementById('exportBtn');
  const exportStatus = document.getElementById('exportStatus');
  const exportAllBtn = document.getElementById('exportAllBtn');
  const exportAllStatus = document.getElementById('exportAllStatus');

  // ---------- state ----------
  /** @type {Array<Object>} */
  const queue = [];
  let activeId = null;
  let nextId = 1;

  const playback = {
    isPlaying: false,
    manualStop: false,
    mode: 'original',    // 'original' | 'exported'
    source: null,
    gainNode: null,
    exportedBuffer: null, // cached decode of the just-rendered exported WAV bytes
    startCtxTime: 0,
    startOffsetSec: 0,   // position within whichever buffer timeline is currently playing
    position: 0,
    rafId: null
  };

  const waveformView = TXWaveform.create(waveformCanvas, {
    onTrimDrag(start, end) {
      const item = getActive();
      if (!item) return;
      item.trimStart = start;
      item.trimEnd = end;
      playback.position = start;
      syncTrimInputs(item);
      updateClipWarning(item);
      renderQueue();
    }
  });

  // ---------- helpers ----------
  function formatTime(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    const m = Math.floor(sec / 60);
    const s = sec - m * 60;
    return `${m}:${s.toFixed(3).padStart(6, '0')}`;
  }

  function getActive() {
    return queue.find((i) => i.id === activeId) || null;
  }

  function makeId() {
    return 'f' + (nextId++) + '_' + Date.now().toString(36);
  }

  function stopPlayback(resetPositionToStart) {
    if (playback.source) {
      playback.manualStop = true;
      try { playback.source.stop(); } catch (e) { /* already stopped */ }
    }
    playback.isPlaying = false;
    if (playback.rafId) cancelAnimationFrame(playback.rafId);
    playback.rafId = null;
    playPauseBtn.textContent = '▶';
    playPauseBtn.setAttribute('aria-label', 'Play selection');
    const item = getActive();
    if (resetPositionToStart && item) playback.position = item.trimStart;
  }

  // ---------- queue rendering ----------
  function renderQueue() {
    queueList.innerHTML = '';
    if (queue.length === 0) {
      const li = document.createElement('li');
      li.className = 'tx-queue__empty';
      li.textContent = 'No files uploaded yet.';
      queueList.appendChild(li);
      exportAllBtn.disabled = true;
      return;
    }

    const nameCounts = {};
    queue.forEach((i) => {
      if (i.status === 'ready') {
        const key = i.outName.toLowerCase();
        nameCounts[key] = (nameCounts[key] || 0) + 1;
      }
    });

    let anyExportable = false;

    queue.forEach((item) => {
      const li = document.createElement('li');
      li.className = 'tx-queue-item' + (item.id === activeId ? ' is-active' : '');

      const name = document.createElement('span');
      name.className = 'tx-queue-item__name';
      name.textContent = item.file.name;
      li.appendChild(name);

      const status = document.createElement('span');
      status.className = 'tx-queue-item__status' + (
        item.status === 'ready' ? ' is-ready' : item.status === 'error' ? ' is-error' : ''
      );
      status.textContent = item.status === 'decoding' ? 'Decoding…' : item.status === 'error' ? 'Error' : 'Ready';
      li.appendChild(status);

      if (item.status === 'ready') {
        const validation = TXFilename.validate(item.outName);
        const isDup = nameCounts[item.outName.toLowerCase()] > 1;
        const badge = document.createElement('span');
        badge.className = 'tx-queue-item__out' + (!validation.valid ? ' is-invalid' : isDup ? ' is-duplicate' : '');
        badge.textContent = (item.outName || '—') + '.wav';
        if (isDup && validation.valid) badge.title = 'Duplicate output filename in queue';
        li.appendChild(badge);
        if (validation.valid && !isDup) anyExportable = true;
      }

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'tx-queue-item__remove';
      removeBtn.setAttribute('aria-label', 'Remove file');
      removeBtn.textContent = '✕';
      removeBtn.addEventListener('click', (evt) => {
        evt.stopPropagation();
        removeItem(item.id);
      });
      li.appendChild(removeBtn);

      li.addEventListener('click', () => setActive(item.id));
      queueList.appendChild(li);
    });

    exportAllBtn.disabled = !anyExportable;
  }

  function removeItem(id) {
    const idx = queue.findIndex((i) => i.id === id);
    if (idx === -1) return;
    if (id === activeId) {
      stopPlayback(false);
      activeId = null;
    }
    queue.splice(idx, 1);
    if (!activeId && queue.length > 0) setActive(queue[0].id);
    else if (queue.length === 0) showEmptyEditor();
    renderQueue();
  }

  // ---------- editor ----------
  function showEmptyEditor() {
    activeFileName.textContent = 'No file selected';
    activeFileDuration.textContent = '';
    editorContent.hidden = true;
    editorEmptyState.hidden = false;
    editorEmptyState.textContent = 'Upload a file above, then select it from the list to start editing.';
  }

  function setActive(id) {
    stopPlayback(false);
    playback.mode = 'original';
    playback.exportedBuffer = null;
    previewExportedToggle.checked = false;
    previewRenderStatus.textContent = '';
    activeId = id;
    const item = getActive();
    renderQueue();
    if (!item) { showEmptyEditor(); return; }

    activeFileName.textContent = item.file.name;

    if (item.status === 'decoding') {
      activeFileDuration.textContent = '';
      editorContent.hidden = true;
      editorEmptyState.hidden = false;
      editorEmptyState.textContent = 'Decoding audio…';
      return;
    }
    if (item.status === 'error') {
      activeFileDuration.textContent = '';
      editorContent.hidden = true;
      editorEmptyState.hidden = false;
      editorEmptyState.textContent = item.errorMsg || 'Could not decode this file.';
      return;
    }

    editorEmptyState.hidden = true;
    editorContent.hidden = false;
    activeFileDuration.textContent = formatTime(item.duration);

    waveformView.setBuffer(item.audioBuffer);
    waveformView.setTrim(item.trimStart, item.trimEnd);
    waveformView.setPlayhead(item.trimStart);
    playback.position = item.trimStart;

    syncTrimInputs(item);
    volumeSlider.value = String(item.volumeDb);
    volumeValue.textContent = `${item.volumeDb >= 0 ? '+' : ''}${item.volumeDb.toFixed(1)} dB`;
    updateClipWarning(item);

    filenameInput.value = item.outName;
    runFilenameValidation(item);
    exportStatus.textContent = '';
    exportStatus.className = 'tx-status-line';
  }

  function syncTrimInputs(item) {
    trimStartInput.value = item.trimStart.toFixed(2);
    trimEndInput.value = item.trimEnd.toFixed(2);
    readoutStart.textContent = formatTime(item.trimStart);
    readoutEnd.textContent = formatTime(item.trimEnd);
    readoutSelection.textContent = formatTime(item.trimEnd - item.trimStart);
    readoutPlayhead.textContent = formatTime(item.trimStart);
  }

  function updateClipWarning(item) {
    const peak = TXAudioEngine.estimatePeak(item.audioBuffer, item.trimStart, item.trimEnd);
    const projected = peak * TXAudioEngine.dbToLinear(item.volumeDb);
    if (projected > 1.0) {
      clipWarning.textContent = '⚠ This volume level will likely clip (peaks hard-limited on export).';
      clipWarning.classList.add('is-error');
    } else {
      clipWarning.textContent = '\u00a0';
      clipWarning.classList.remove('is-error');
    }
  }

  function runFilenameValidation(item) {
    const { valid, errors } = TXFilename.validate(item.outName);
    filenameInput.classList.toggle('is-invalid', !valid);
    filenameHelp.textContent = valid
      ? 'Looks good — lowercase letters/numbers only, 6 characters or fewer.'
      : errors.join(' ');
    filenameHelp.classList.toggle('is-error', !valid);
    exportBtn.disabled = !valid;
    renderQueue();
  }

  // ---------- upload ----------
  function addFiles(fileList) {
    const files = Array.from(fileList).filter((f) => f.size > 0);
    files.forEach((file) => {
      const item = {
        id: makeId(),
        file,
        audioBuffer: null,
        duration: 0,
        trimStart: 0,
        trimEnd: 0,
        volumeDb: 0,
        outName: TXFilename.sanitizeSuggestion(file.name),
        status: 'decoding',
        errorMsg: ''
      };
      queue.push(item);

      TXAudioEngine.decodeFile(file).then((buffer) => {
        item.audioBuffer = buffer;
        item.duration = buffer.duration;
        item.trimStart = 0;
        item.trimEnd = buffer.duration;
        item.status = 'ready';
        if (!activeId) setActive(item.id);
        else if (activeId === item.id) setActive(item.id);
        renderQueue();
      }).catch(() => {
        item.status = 'error';
        item.errorMsg = 'Could not decode this file — try converting it to .wav or .mp3 first.';
        if (activeId === item.id) setActive(item.id);
        renderQueue();
      });
    });
    renderQueue();
    if (!activeId && queue.length > 0) setActive(queue[0].id);
  }

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (evt) => {
    if (evt.key === 'Enter' || evt.key === ' ') { evt.preventDefault(); fileInput.click(); }
  });
  fileInput.addEventListener('change', () => {
    if (fileInput.files.length) addFiles(fileInput.files);
    fileInput.value = '';
  });
  ['dragenter', 'dragover'].forEach((evtName) => {
    dropzone.addEventListener(evtName, (evt) => {
      evt.preventDefault();
      dropzone.classList.add('is-dragover');
    });
  });
  ['dragleave', 'drop'].forEach((evtName) => {
    dropzone.addEventListener(evtName, (evt) => {
      evt.preventDefault();
      dropzone.classList.remove('is-dragover');
    });
  });
  dropzone.addEventListener('drop', (evt) => {
    if (evt.dataTransfer && evt.dataTransfer.files.length) addFiles(evt.dataTransfer.files);
  });

  // ---------- trim controls ----------
  trimStartInput.addEventListener('change', () => {
    const item = getActive();
    if (!item) return;
    let v = parseFloat(trimStartInput.value);
    if (isNaN(v)) v = 0;
    v = Math.min(Math.max(0, v), item.trimEnd - 0.02);
    item.trimStart = v;
    playback.position = v;
    waveformView.setTrim(item.trimStart, item.trimEnd);
    syncTrimInputs(item);
    updateClipWarning(item);
  });
  trimEndInput.addEventListener('change', () => {
    const item = getActive();
    if (!item) return;
    let v = parseFloat(trimEndInput.value);
    if (isNaN(v)) v = item.duration;
    v = Math.max(Math.min(item.duration, v), item.trimStart + 0.02);
    item.trimEnd = v;
    waveformView.setTrim(item.trimStart, item.trimEnd);
    syncTrimInputs(item);
    updateClipWarning(item);
  });
  resetTrimBtn.addEventListener('click', () => {
    const item = getActive();
    if (!item) return;
    stopPlayback(true);
    item.trimStart = 0;
    item.trimEnd = item.duration;
    waveformView.setTrim(0, item.duration);
    waveformView.setPlayhead(0);
    syncTrimInputs(item);
    updateClipWarning(item);
  });

  const normalizeBtn = document.getElementById('normalizeBtn');
  const NORMALIZE_TARGET_DB = -1.0;

  function applyVolumeDb(item, db) {
    item.volumeDb = db;
    volumeSlider.value = String(db);
    volumeValue.textContent = `${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`;
    if (playback.gainNode) playback.gainNode.gain.value = TXAudioEngine.dbToLinear(db);
    updateClipWarning(item);
  }

  // ---------- volume ----------
  volumeSlider.addEventListener('input', () => {
    const item = getActive();
    if (!item) return;
    applyVolumeDb(item, parseFloat(volumeSlider.value));
  });

  normalizeBtn.addEventListener('click', () => {
    const item = getActive();
    if (!item) return;
    const peak = TXAudioEngine.computeExactPeak(item.audioBuffer, item.trimStart, item.trimEnd);
    if (peak < 1e-5) {
      clipWarning.textContent = 'Selection is silent — nothing to normalize.';
      clipWarning.classList.add('is-error');
      return;
    }
    const sliderMin = parseFloat(volumeSlider.min);
    const sliderMax = parseFloat(volumeSlider.max);
    const gainDb = NORMALIZE_TARGET_DB - 20 * Math.log10(peak);
    const clamped = Math.min(sliderMax, Math.max(sliderMin, gainDb));
    applyVolumeDb(item, Math.round(clamped * 10) / 10);
    clipWarning.textContent = clamped !== gainDb
      ? `Normalized as close to ${NORMALIZE_TARGET_DB} dBFS peak as the slider range allows.`
      : `Normalized — peak now sits at ${NORMALIZE_TARGET_DB} dBFS.`;
    clipWarning.classList.remove('is-error');
  });

  // ---------- filename ----------
  filenameInput.addEventListener('input', () => {
    const item = getActive();
    if (!item) return;
    item.outName = filenameInput.value.trim();
    runFilenameValidation(item);
  });
  autoFixBtn.addEventListener('click', () => {
    const item = getActive();
    if (!item) return;
    item.outName = TXFilename.sanitizeSuggestion(filenameInput.value || item.file.name);
    filenameInput.value = item.outName;
    runFilenameValidation(item);
  });

  // ---------- playback preview ----------
  function tick() {
    if (!playback.isPlaying) return;
    const ctx = TXAudioEngine.getContext();
    const item = getActive();
    const elapsed = ctx.currentTime - playback.startCtxTime;
    let pos;
    if (playback.mode === 'exported' && playback.exportedBuffer) {
      const localPos = Math.min(playback.exportedBuffer.duration, playback.startOffsetSec + elapsed);
      pos = (item ? item.trimStart : 0) + localPos;
    } else {
      pos = Math.min(item ? item.trimEnd : 0, playback.startOffsetSec + elapsed);
    }
    waveformView.setPlayhead(pos);
    readoutPlayhead.textContent = formatTime(pos);
    playback.rafId = requestAnimationFrame(tick);
  }

  previewExportedToggle.addEventListener('change', () => {
    const item = getActive();
    stopPlayback(false);
    playback.mode = previewExportedToggle.checked ? 'exported' : 'original';
    playback.exportedBuffer = null;
    playback.position = playback.mode === 'original' && item ? item.trimStart : 0;
    previewRenderStatus.textContent = '';
    if (item) {
      waveformView.setPlayhead(item.trimStart);
      readoutPlayhead.textContent = formatTime(item.trimStart);
    }
  });

  function startSource(source, offsetSec, durationSec) {
    playback.manualStop = false;
    const item = getActive();
    source.onended = () => {
      if (playback.manualStop) { playback.manualStop = false; return; }
      playback.isPlaying = false;
      playback.position = playback.mode === 'original' && item ? item.trimStart : 0;
      if (playback.rafId) cancelAnimationFrame(playback.rafId);
      playPauseBtn.textContent = '▶';
      playPauseBtn.setAttribute('aria-label', 'Play selection');
      const resetPoint = item ? item.trimStart : 0;
      waveformView.setPlayhead(resetPoint);
      readoutPlayhead.textContent = formatTime(resetPoint);
    };
    source.start(0, offsetSec, durationSec);
    playback.source = source;
    playback.startCtxTime = TXAudioEngine.getContext().currentTime;
    playback.startOffsetSec = offsetSec;
    playback.isPlaying = true;
    playPauseBtn.textContent = '❚❚';
    playPauseBtn.setAttribute('aria-label', 'Pause');
    tick();
  }

  playPauseBtn.addEventListener('click', async () => {
    const item = getActive();
    if (!item) return;
    const ctx = TXAudioEngine.getContext();
    if (ctx.state === 'suspended') await ctx.resume();

    if (playback.isPlaying) {
      const elapsed = ctx.currentTime - playback.startCtxTime;
      playback.position = playback.startOffsetSec + elapsed;
      stopPlayback(false);
      return;
    }

    if (playback.mode === 'exported') {
      playPauseBtn.disabled = true;
      previewRenderStatus.textContent = 'Rendering preview…';
      try {
        // Render + encode exactly like Export, then decode those literal
        // bytes back — guarantees the preview is bit-for-bit what the
        // exported file contains (16-bit quantization, mono, 32kHz).
        const samples = await TXAudioEngine.renderExportSamples(
          item.audioBuffer, item.trimStart, item.trimEnd, item.volumeDb
        );
        const { bytes } = TXWavEncoder.encodeMono16(samples, TXAudioEngine.TARGET_SAMPLE_RATE);
        playback.exportedBuffer = await ctx.decodeAudioData(bytes.buffer.slice(0));
      } catch (err) {
        previewRenderStatus.textContent = 'Could not render preview.';
        playPauseBtn.disabled = false;
        return;
      }
      previewRenderStatus.textContent = '';
      playPauseBtn.disabled = false;

      const buf = playback.exportedBuffer;
      if (playback.position >= buf.duration - 0.01) playback.position = 0;
      const duration = buf.duration - playback.position;
      if (duration <= 0) return;

      const source = ctx.createBufferSource();
      source.buffer = buf;
      source.connect(ctx.destination); // gain is already baked into the rendered samples
      playback.gainNode = null;
      startSource(source, playback.position, duration);
      return;
    }

    // ---- original (live) preview ----
    if (playback.position >= item.trimEnd - 0.01 || playback.position < item.trimStart) {
      playback.position = item.trimStart;
    }
    const duration = item.trimEnd - playback.position;
    if (duration <= 0) return;

    const source = ctx.createBufferSource();
    source.buffer = item.audioBuffer;
    const gainNode = ctx.createGain();
    gainNode.gain.value = TXAudioEngine.dbToLinear(item.volumeDb);
    source.connect(gainNode).connect(ctx.destination);
    playback.gainNode = gainNode;
    startSource(source, playback.position, duration);
  });

  // ---------- export ----------

  /** Render an item down to final WAV bytes (does not trigger any download). */
  async function renderWavBytes(item) {
    const samples = await TXAudioEngine.renderExportSamples(
      item.audioBuffer, item.trimStart, item.trimEnd, item.volumeDb
    );
    return TXWavEncoder.encodeMono16(samples, TXAudioEngine.TARGET_SAMPLE_RATE);
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  async function exportItem(item) {
    const { valid } = TXFilename.validate(item.outName);
    if (!valid || !item.audioBuffer) return { clipped: false };

    const { bytes, clipped } = await renderWavBytes(item);
    triggerDownload(new Blob([bytes], { type: 'audio/wav' }), `${item.outName}.wav`);
    return { clipped };
  }

  exportBtn.addEventListener('click', async () => {
    const item = getActive();
    if (!item) return;
    exportBtn.disabled = true;
    exportStatus.textContent = 'Rendering…';
    exportStatus.className = 'tx-status-line';
    try {
      const result = await exportItem(item);
      exportStatus.textContent = result.clipped
        ? `Exported ${item.outName}.wav — peaks were clipped at this volume.`
        : `Exported ${item.outName}.wav ✓`;
      exportStatus.className = 'tx-status-line ' + (result.clipped ? 'is-bad' : 'is-good');
    } catch (err) {
      exportStatus.textContent = 'Export failed: ' + (err && err.message ? err.message : err);
      exportStatus.className = 'tx-status-line is-bad';
    } finally {
      exportBtn.disabled = false;
    }
  });

  exportAllBtn.addEventListener('click', async () => {
    exportAllBtn.disabled = true;
    const seenNames = new Set();
    const zipEntries = [];
    let skipped = 0, anyClipped = false;
    exportAllStatus.textContent = 'Rendering…';
    exportAllStatus.className = 'tx-status-line';

    for (const item of queue) {
      if (item.status !== 'ready') { skipped++; continue; }
      const { valid } = TXFilename.validate(item.outName);
      const key = item.outName.toLowerCase();
      if (!valid || seenNames.has(key)) { skipped++; continue; }
      seenNames.add(key);
      try {
        const { bytes, clipped } = await renderWavBytes(item);
        if (clipped) anyClipped = true;
        zipEntries.push({ name: `${item.outName}.wav`, data: bytes });
      } catch (e) {
        skipped++;
      }
    }

    if (zipEntries.length > 0) {
      const zipBlob = TXZipWriter.createZip(zipEntries);
      triggerDownload(zipBlob, 'txsounds-export.zip');
    }

    exportAllStatus.textContent = zipEntries.length === 0
      ? 'Nothing to export — fix filenames above first.'
      : `Bundled ${zipEntries.length} file(s) into txsounds-export.zip` +
        (skipped ? ` (skipped ${skipped})` : '') +
        (anyClipped ? ' — some peaks were clipped.' : '.');
    exportAllStatus.className = 'tx-status-line ' + ((skipped || anyClipped) && zipEntries.length ? 'is-bad' : zipEntries.length ? 'is-good' : 'is-bad');
    renderQueue();
    exportAllBtn.disabled = false;
  });


  // ---------- init ----------
  renderQueue();
  showEmptyEditor();
})();
