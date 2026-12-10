'use strict';
/* Step trace for Cloud Logging. One JSON line per step, keyed by the request ref the browser shows (and receives in the
 * X-Ref response header). Find a failed join with:  jsonPayload.ref="ABCD1234"  in Logs Explorer.
 * NEVER pass personal data here (ID, DOB, phone, names, tokens): booleans, codes and counts only. */
function tracer(ctx, name) {
  const t0 = Date.now();
  return (step, extra) => console.log(JSON.stringify({
    severity: 'INFO', message: `${name} ${ctx.ref} ${step}`, trace: name, ref: ctx.ref, uid: ctx.user ? ctx.user.uid : null, step, ms: Date.now() - t0, ...extra
  }));
}
function logLine(severity, message, extra) { console.log(JSON.stringify({ severity, message, ...extra })); }
module.exports = { tracer, logLine };
