/* TXSounds — audio engine
 * Decoding, trimming, gain, resample-to-32kHz and mono downmix are all
 * performed with the native Web Audio API, so no external DSP library
 * is required. The browser's own high-quality resampler + down-mix
 * matrix (stereo -> mono averages L/R) are used via OfflineAudioContext.
 */
(function (global) {
  'use strict';

  const TARGET_SAMPLE_RATE = 32000;

  // A single shared context reused for decoding + live preview playback.
  let sharedCtx = null;
  function getContext() {
    if (!sharedCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      sharedCtx = new Ctx();
    }
    return sharedCtx;
  }

  function dbToLinear(db) {
    return Math.pow(10, db / 20);
  }

  /** Decode a File/Blob into an AudioBuffer (original channels + sample rate). */
  async function decodeFile(file) {
    const arrayBuffer = await file.arrayBuffer();
    const ctx = getContext();
    // decodeAudioData's callback form is used for older Safari compatibility.
    return new Promise((resolve, reject) => {
      ctx.decodeAudioData(arrayBuffer.slice(0), resolve, (err) => {
        reject(err || new Error('Could not decode audio file.'));
      });
    });
  }

  /** Copy out the [startSec, endSec) region of an AudioBuffer into a new one. */
  function sliceBuffer(audioBuffer, startSec, endSec) {
    const sr = audioBuffer.sampleRate;
    const startSample = Math.max(0, Math.floor(startSec * sr));
    const endSample = Math.min(audioBuffer.length, Math.ceil(endSec * sr));
    const frameCount = Math.max(1, endSample - startSample);

    const trimmed = new AudioBuffer({
      length: frameCount,
      numberOfChannels: audioBuffer.numberOfChannels,
      sampleRate: sr
    });
    for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
      const channelData = audioBuffer.getChannelData(ch).subarray(startSample, startSample + frameCount);
      trimmed.copyToChannel(channelData, ch);
    }
    return trimmed;
  }

  /**
   * Render the trimmed + gain-adjusted selection down to mono @ 32kHz.
   * Downmix and resampling are both handled by the OfflineAudioContext
   * per the Web Audio spec's channel-mixing + resampling rules.
   */
  async function renderExportSamples(audioBuffer, startSec, endSec, gainDb) {
    const trimmed = sliceBuffer(audioBuffer, startSec, endSec);
    const durationSec = trimmed.length / trimmed.sampleRate;
    const length = Math.max(1, Math.ceil(durationSec * TARGET_SAMPLE_RATE));

    const offlineCtx = new OfflineAudioContext(1, length, TARGET_SAMPLE_RATE);
    const source = offlineCtx.createBufferSource();
    source.buffer = trimmed;

    const gainNode = offlineCtx.createGain();
    gainNode.gain.value = dbToLinear(gainDb);

    source.connect(gainNode).connect(offlineCtx.destination);
    source.start(0);

    const rendered = await offlineCtx.startRendering();
    return rendered.getChannelData(0).slice(); // copy out of the detached buffer
  }

  /**
   * Fast approximate peak of the downmixed (averaged) signal within a time
   * range, used only to warn about likely clipping before export — sampled
   * at a stride rather than scanning every frame for performance on long clips.
   */
  function estimatePeak(audioBuffer, startSec, endSec, stride = 23) {
    const sr = audioBuffer.sampleRate;
    const startSample = Math.max(0, Math.floor(startSec * sr));
    const endSample = Math.min(audioBuffer.length, Math.ceil(endSec * sr));
    const channels = audioBuffer.numberOfChannels;
    const channelData = [];
    for (let c = 0; c < channels; c++) channelData.push(audioBuffer.getChannelData(c));

    let peak = 0;
    for (let i = startSample; i < endSample; i += stride) {
      let v = 0;
      for (let c = 0; c < channels; c++) v += channelData[c][i];
      v = Math.abs(v / channels);
      if (v > peak) peak = v;
    }
    return peak;
  }

  /**
   * Exact (full-scan) peak of the downmixed signal within a time range.
   * Used only by the Normalize action — an on-demand click, so an O(n)
   * scan (unlike the strided clip-warning estimate) is fine here.
   */
  function computeExactPeak(audioBuffer, startSec, endSec) {
    const sr = audioBuffer.sampleRate;
    const startSample = Math.max(0, Math.floor(startSec * sr));
    const endSample = Math.min(audioBuffer.length, Math.ceil(endSec * sr));
    const channels = audioBuffer.numberOfChannels;
    const channelData = [];
    for (let c = 0; c < channels; c++) channelData.push(audioBuffer.getChannelData(c));

    let peak = 0;
    for (let i = startSample; i < endSample; i++) {
      let v = 0;
      for (let c = 0; c < channels; c++) v += channelData[c][i];
      v = Math.abs(v / channels);
      if (v > peak) peak = v;
    }
    return peak;
  }

  global.TXAudioEngine = {
    TARGET_SAMPLE_RATE,
    getContext,
    dbToLinear,
    decodeFile,
    sliceBuffer,
    renderExportSamples,
    estimatePeak,
    computeExactPeak
  };
})(window);
