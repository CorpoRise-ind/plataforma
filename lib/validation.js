export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MIN_PASSWORD = 8;

export function validateUserInput({ email, password, full_name }, { partial = false } = {}) {
  const errors = {};
  if (!partial || full_name !== undefined) {
    if (!full_name || String(full_name).trim().length < 2) errors.full_name = 'Escribe el nombre completo.';
  }
  if (!partial || email !== undefined) {
    if (!EMAIL_RE.test(String(email || '').trim())) errors.email = 'Correo electrónico inválido.';
  }
  if (!partial || (password !== undefined && password !== '')) {
    if (!password || String(password).length < MIN_PASSWORD) {
      errors.password = `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.`;
    }
  }
  return errors;
}

/** Contraseña aleatoria legible (sin caracteres ambiguos). */
export function generatePassword(length = 12) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const symbols = '!@#$%*?';
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length - 1; i += 1) out += alphabet[bytes[i] % alphabet.length];
  return out + symbols[bytes[length - 1] % symbols.length];
}
