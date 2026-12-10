/* TXSounds — output filename rules
 * Radio requirement: lowercase letters/numbers only, no symbols,
 * 6 characters or fewer before ".wav".
 */
(function (global) {
  'use strict';

  const MAX_LEN = 6;
  const VALID_RE = /^[a-z0-9]{1,6}$/;

  /** Strict validation used to gate the Export button. */
  function validate(name) {
    const errors = [];
    if (!name) {
      errors.push('Filename is required.');
      return { valid: false, errors };
    }
    if (/[A-Z]/.test(name)) errors.push('Use lowercase letters only.');
    if (/[^a-z0-9]/i.test(name)) errors.push('Letters and numbers only — no symbols or spaces.');
    if (name.length > MAX_LEN) errors.push(`Max ${MAX_LEN} characters (currently ${name.length}).`);

    return { valid: VALID_RE.test(name), errors };
  }

  /** Best-effort auto-fix used only when the user clicks "Auto-fix". */
  function sanitizeSuggestion(rawName) {
    const base = rawName.replace(/\.[^/.]+$/, ''); // strip extension
    const cleaned = base.toLowerCase().replace(/[^a-z0-9]/g, '');
    return cleaned.slice(0, MAX_LEN) || 'snd';
  }

  global.TXFilename = { validate, sanitizeSuggestion, MAX_LEN };
})(window);
