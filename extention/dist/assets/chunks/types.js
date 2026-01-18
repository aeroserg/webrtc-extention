const CWPI_CONFIG = {
  rttMaxMs: 300,
  jitterMaxMs: 30,
  lossMax: 0.05,
  bitrateTarget: 25e5,
  weights: {
    rtt: 0.3,
    jitter: 0.25,
    loss: 0.35,
    bitrate: 0.1
  }
};
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
function normalizeMetrics(metrics) {
  const { rttMs, jitterMs, lossRate, bitrateBps } = metrics;
  return {
    rttNorm: rttMs === void 0 ? void 0 : clamp(1 - rttMs / CWPI_CONFIG.rttMaxMs, 0, 1),
    jitterNorm: jitterMs === void 0 ? void 0 : clamp(1 - jitterMs / CWPI_CONFIG.jitterMaxMs, 0, 1),
    lossNorm: lossRate === void 0 ? void 0 : clamp(1 - lossRate / CWPI_CONFIG.lossMax, 0, 1),
    bitrateNorm: bitrateBps === void 0 ? void 0 : Math.min(bitrateBps / CWPI_CONFIG.bitrateTarget, 1)
  };
}
function computeCwpiBase(metrics) {
  const { rttNorm, jitterNorm, lossNorm, bitrateNorm } = normalizeMetrics(metrics);
  if (rttNorm === void 0 || jitterNorm === void 0 || lossNorm === void 0 || bitrateNorm === void 0) {
    return void 0;
  }
  return CWPI_CONFIG.weights.rtt * rttNorm + CWPI_CONFIG.weights.jitter * jitterNorm + CWPI_CONFIG.weights.loss * lossNorm + CWPI_CONFIG.weights.bitrate * bitrateNorm;
}
function verdictForCwpi(value) {
  if (value === void 0) {
    return void 0;
  }
  if (value >= 0.75) {
    return "OK";
  }
  if (value >= 0.6) {
    return "Degraded";
  }
  return "Bad";
}
function uxPenaltyForFreezes(freezeCount) {
  if (freezeCount === 0) {
    return 1;
  }
  if (freezeCount <= 2) {
    return 0.9;
  }
  if (freezeCount <= 5) {
    return 0.8;
  }
  return 0.7;
}
const MESSAGE_VERSION = 1;
export {
  CWPI_CONFIG as C,
  MESSAGE_VERSION as M,
  computeCwpiBase as c,
  normalizeMetrics as n,
  uxPenaltyForFreezes as u,
  verdictForCwpi as v
};
//# sourceMappingURL=types.js.map
