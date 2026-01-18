import type { PcSummary } from './types';

export const CWPI_CONFIG = {
  rttMaxMs: 300,
  jitterMaxMs: 30,
  lossMax: 0.05,
  bitrateTarget: 2_500_000,
  weights: {
    rtt: 0.3,
    jitter: 0.25,
    loss: 0.35,
    bitrate: 0.1
  }
} as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function normalizeMetrics(metrics: {
  rttMs?: number;
  jitterMs?: number;
  lossRate?: number;
  bitrateBps?: number;
}): {
  rttNorm?: number;
  jitterNorm?: number;
  lossNorm?: number;
  bitrateNorm?: number;
} {
  const { rttMs, jitterMs, lossRate, bitrateBps } = metrics;

  return {
    rttNorm:
      rttMs === undefined ? undefined : clamp(1 - rttMs / CWPI_CONFIG.rttMaxMs, 0, 1),
    jitterNorm:
      jitterMs === undefined
        ? undefined
        : clamp(1 - jitterMs / CWPI_CONFIG.jitterMaxMs, 0, 1),
    lossNorm:
      lossRate === undefined ? undefined : clamp(1 - lossRate / CWPI_CONFIG.lossMax, 0, 1),
    bitrateNorm:
      bitrateBps === undefined
        ? undefined
        : Math.min(bitrateBps / CWPI_CONFIG.bitrateTarget, 1)
  };
}

export function computeCwpiBase(metrics: {
  rttMs?: number;
  jitterMs?: number;
  lossRate?: number;
  bitrateBps?: number;
}): number | undefined {
  const { rttNorm, jitterNorm, lossNorm, bitrateNorm } = normalizeMetrics(metrics);
  if (
    rttNorm === undefined ||
    jitterNorm === undefined ||
    lossNorm === undefined ||
    bitrateNorm === undefined
  ) {
    return undefined;
  }

  return (
    CWPI_CONFIG.weights.rtt * rttNorm +
    CWPI_CONFIG.weights.jitter * jitterNorm +
    CWPI_CONFIG.weights.loss * lossNorm +
    CWPI_CONFIG.weights.bitrate * bitrateNorm
  );
}

export function verdictForCwpi(value: number | undefined): PcSummary['verdict'] {
  if (value === undefined) {
    return undefined;
  }
  if (value >= 0.75) {
    return 'OK';
  }
  if (value >= 0.6) {
    return 'Degraded';
  }
  return 'Bad';
}

export function uxPenaltyForFreezes(freezeCount: number): number {
  if (freezeCount === 0) {
    return 1.0;
  }
  if (freezeCount <= 2) {
    return 0.9;
  }
  if (freezeCount <= 5) {
    return 0.8;
  }
  return 0.7;
}
