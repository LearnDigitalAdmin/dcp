'use strict';
class AppError extends Error {
  constructor(status, code, message, extra) { super(message || code); this.status = status; this.code = code; this.extra = extra; }
}
const E = {
  badRequest: (m, extra) => new AppError(400, 'BAD_REQUEST', m, extra),
  unauthenticated: () => new AppError(401, 'UNAUTHENTICATED', 'Sign in required'),
  forbidden: m => new AppError(403, 'FORBIDDEN', m || 'Not allowed'),
  notFound: m => new AppError(404, 'NOT_FOUND', m || 'Not found'),
  conflict: (m, extra) => new AppError(409, 'CONFLICT', m, extra),
  tooMany: () => new AppError(429, 'RATE_LIMITED', 'Too many requests, slow down'),
  off: f => new AppError(503, 'FEATURE_OFF', `${f} is paused by HQ`),
  locked: () => new AppError(503, 'LOCKDOWN', 'System is in lockdown'),
  readOnly: () => new AppError(503, 'READ_ONLY', 'System is read-only right now'),
  notImpl: f => new AppError(501, 'NOT_IMPLEMENTED', `${f} ships in a later phase`)
};
module.exports = { AppError, E };
