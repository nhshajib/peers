/**
 * Server clock offset. Hold expiry and booking windows compare against
 * serverNow(), never the raw device clock, so a wrong device clock cannot
 * open a closed window or keep an expired hold alive.
 */
let offsetMs = 0;

/** Record the server's time. Uses the midpoint of the request to cancel latency. */
export function setServerTime(serverIso: string, requestStartedAt: number, responseAt = Date.now()) {
  const server = Date.parse(serverIso);
  if (Number.isNaN(server)) return;
  const midpoint = requestStartedAt + (responseAt - requestStartedAt) / 2;
  offsetMs = server - midpoint;
}

export function serverNow(): number {
  return Date.now() + offsetMs;
}

export function getServerOffsetMs(): number {
  return offsetMs;
}

/** Test helper. */
export function _resetServerClock(value = 0) {
  offsetMs = value;
}
