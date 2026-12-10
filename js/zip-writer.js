/* TXSounds — minimal ZIP writer
 * Builds a valid .zip archive (STORE / no compression — appropriate here
 * since WAV/PCM audio doesn't compress well anyway) from a list of
 * {name, data} entries, using only the DataView/Blob APIs. No dependency
 * on a 3rd-party zip library.
 *
 * Implements just enough of the PKZIP APPNOTE format: local file headers,
 * central directory headers and the end-of-central-directory record.
 */
(function (global) {
  'use strict';

  // Standard CRC-32 (used by the ZIP format to verify each stored entry).
  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function dosDateTime(date) {
    const dosTime = ((date.getHours() & 0x1f) << 11) | ((date.getMinutes() & 0x3f) << 5) | ((date.getSeconds() >> 1) & 0x1f);
    const dosDate = (((date.getFullYear() - 1980) & 0x7f) << 9) | (((date.getMonth() + 1) & 0xf) << 5) | (date.getDate() & 0x1f);
    return { dosTime, dosDate };
  }

  /**
   * @param {Array<{name: string, data: Uint8Array}>} entries
   * @returns {Blob} application/zip
   */
  function createZip(entries) {
    const { dosTime, dosDate } = dosDateTime(new Date());
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    entries.forEach(({ name, data }) => {
      const nameBytes = encoder.encode(name);
      const crc = crc32(data);
      const size = data.length;

      const localHeader = new DataView(new ArrayBuffer(30));
      localHeader.setUint32(0, 0x04034b50, true);
      localHeader.setUint16(4, 20, true);        // version needed
      localHeader.setUint16(6, 0, true);         // flags
      localHeader.setUint16(8, 0, true);         // method = store
      localHeader.setUint16(10, dosTime, true);
      localHeader.setUint16(12, dosDate, true);
      localHeader.setUint32(14, crc, true);
      localHeader.setUint32(18, size, true);     // compressed size
      localHeader.setUint32(22, size, true);     // uncompressed size
      localHeader.setUint16(26, nameBytes.length, true);
      localHeader.setUint16(28, 0, true);        // extra field length

      localParts.push(new Uint8Array(localHeader.buffer), nameBytes, data);

      const centralHeader = new DataView(new ArrayBuffer(46));
      centralHeader.setUint32(0, 0x02014b50, true);
      centralHeader.setUint16(4, 20, true);      // version made by
      centralHeader.setUint16(6, 20, true);      // version needed
      centralHeader.setUint16(8, 0, true);       // flags
      centralHeader.setUint16(10, 0, true);      // method = store
      centralHeader.setUint16(12, dosTime, true);
      centralHeader.setUint16(14, dosDate, true);
      centralHeader.setUint32(16, crc, true);
      centralHeader.setUint32(20, size, true);
      centralHeader.setUint32(24, size, true);
      centralHeader.setUint16(28, nameBytes.length, true);
      centralHeader.setUint16(30, 0, true);      // extra field length
      centralHeader.setUint16(32, 0, true);      // comment length
      centralHeader.setUint16(34, 0, true);      // disk number start
      centralHeader.setUint16(36, 0, true);      // internal attrs
      centralHeader.setUint32(38, 0, true);      // external attrs
      centralHeader.setUint32(42, offset, true); // local header offset

      centralParts.push(new Uint8Array(centralHeader.buffer), nameBytes);

      offset += localHeader.byteLength + nameBytes.length + size;
    });

    const centralDirSize = centralParts.reduce((sum, part) => sum + part.length, 0);
    const centralDirOffset = offset;

    const eocd = new DataView(new ArrayBuffer(22));
    eocd.setUint32(0, 0x06054b50, true);
    eocd.setUint16(4, 0, true);
    eocd.setUint16(6, 0, true);
    eocd.setUint16(8, entries.length, true);
    eocd.setUint16(10, entries.length, true);
    eocd.setUint32(12, centralDirSize, true);
    eocd.setUint32(16, centralDirOffset, true);
    eocd.setUint16(20, 0, true); // comment length

    return new Blob([...localParts, ...centralParts, new Uint8Array(eocd.buffer)], {
      type: 'application/zip'
    });
  }

  global.TXZipWriter = { createZip };
})(window);
