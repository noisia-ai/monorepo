// Hosted WebKit uses software rendering. Keep every sample, but require
// two breaches in the 30-snap walk before calling 80 ms a recurring stall.
// Hardware WebKit and Chromium retain their original maximum.
export function frameStats(engine, frames, hostedCpu = false) {
  const maximum = Math.max(...frames);
  const slow = frames.filter(ms => ms > 34).length;
  const breaches = frames.filter(ms => engine === "webkit" ? ms >= 80 : ms > 100).length;
  const valid = frames.length >= 90 && frames.every(ms => Number.isFinite(ms) && ms >= 0);
  const smooth = valid && slow <= frames.length * 0.1 && breaches <= (engine === "webkit" && hostedCpu ? 1 : 0);
  return { maximum, slow, breaches, smooth };
}
