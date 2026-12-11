/*
 * scripts/diag.mjs asks usedtp Logger for its logger with UsedtpLogger.forModule (logger 1.9.0+). Older tests stub
 * game.modules.get("usedtp-logger").api.register instead; this hands forModule the first logger that stub returns and
 * keeps it, as the old adapter did. Import it once at the top of a test file that stubs the logger that way.
 */
let kept = null;
globalThis.UsedtpLogger = {
  ...(globalThis.UsedtpLogger ?? {}),
  forModule: (id, opts) => (kept ??= globalThis.game?.modules?.get?.("usedtp-logger")?.api?.register?.(id, opts) ?? null)
};
