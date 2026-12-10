/* TXSounds — WAV encoder
 * Encodes a mono Float32Array of samples into a standard 44-byte-header
 * RIFF/WAVE file with signed 16-bit PCM data. No external dependencies.
 */
(function (global) {
  'use strict';

  function writeString(view, offset, str) {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  }

  /**
   * @param {Float32Array} samples mono samples in the range [-1, 1]
   * @param {number} sampleRate e.g. 32000
   * @returns {{blob: Blob, peak: number, clipped: boolean}}
   */
  function encodeMono16(samples, sampleRate) {
    const numSamples = samples.length;
    const bytesPerSample = 2;
    const blockAlign = bytesPerSample * 1;
    const byteRate = sampleRate * blockAlign;
    const dataSize = numSamples * bytesPerSample;

    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    writeString(view, 0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeString(view, 8, 'WAVE');
    writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true);       // fmt chunk size (PCM)
    view.setUint16(20, 1, true);        // audio format = 1 (PCM)
    view.setUint16(22, 1, true);        // channels = mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, byteRate, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, 16, true);       // bits per sample
    writeString(view, 36, 'data');
    view.setUint32(40, dataSize, true);

    let peak = 0;
    let clipped = false;
    let offset = 44;
    for (let i = 0; i < numSamples; i++) {
      let s = samples[i];
      const abs = Math.abs(s);
      if (abs > peak) peak = abs;
      if (s > 1) { s = 1; clipped = true; }
      else if (s < -1) { s = -1; clipped = true; }
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }

    return {
      bytes: new Uint8Array(buffer),
      peak,
      clipped
    };
  }

  global.TXWavEncoder = { encodeMono16 };
})(window);
