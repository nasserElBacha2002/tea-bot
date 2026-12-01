/**
 * IP del cliente para rate limiting.
 * Usa req.ip (Express + trust proxy). No interpretar X-Forwarded-For manualmente.
 * @param {import('express').Request} req
 */
export function resolveClientIp(req) {
  if (req.ip) return normalizeIp(req.ip);
  const remote = req.socket?.remoteAddress;
  if (remote) return normalizeIp(remote);
  return 'unknown';
}

/**
 * @param {string} ip
 */
export function normalizeIp(ip) {
  const value = String(ip || '').trim();
  if (value.startsWith('::ffff:')) return value.slice(7);
  return value;
}