type MessageVersion = 1;
type IcePath = 'p2p' | 'turn' | 'unknown';

export type WindowSnapshotMessage = {
  cwpi: true;
  source: 'cwpi-injected';
  type: 'CWPI_SNAPSHOT';
  version: MessageVersion;
  pcId: string;
  ts: number;
  rttMs?: number;
  jitterMs?: number;
  lossRate?: number;
  bitrateBps?: number;
  icePath: IcePath;
  localCandidateType?: string;
  remoteCandidateType?: string;
  freeze: boolean;
};

(() => {
  const MESSAGE_VERSION: MessageVersion = 1;
  const GLOBAL_FLAG = '__cwpiInjected';
  const SAMPLE_INTERVAL_MS = 1000;
  if ((window as any)[GLOBAL_FLAG]) {
    return;
  }
  (window as any)[GLOBAL_FLAG] = true;

  type PrevCounters = {
    packetsLost?: number;
    packetsReceived?: number;
    bytesReceived?: number;
    bytesSent?: number;
    framesDecoded?: number;
    framesReceived?: number;
  };

  type PcMeta = {
    prevById: Map<string, PrevCounters>;
    lastSampleAt?: number;
    lastVideoFrames?: number;
    pending: boolean;
  };

  type IceCandidateStatLike = {
    id: string;
    candidateType?: string;
  };

  const pcs = new Map<string, RTCPeerConnection>();
  const metaByPc = new Map<string, PcMeta>();
  const pcIds = new WeakMap<RTCPeerConnection, string>();
  let idCounter = 0;

  function nextPcId(): string {
    idCounter += 1;
    return `pc-${Date.now()}-${idCounter}`;
  }

  function ensureTracked(pc: RTCPeerConnection): string {
    const existing = pcIds.get(pc);
    if (existing) {
      return existing;
    }

    const pcId = nextPcId();
    pcIds.set(pc, pcId);
    pcs.set(pcId, pc);
    metaByPc.set(pcId, { prevById: new Map(), pending: false });

    const cleanup = () => {
      pcs.delete(pcId);
      metaByPc.delete(pcId);
      pcIds.delete(pc);
    };

    pc.addEventListener('connectionstatechange', () => {
      if (pc.connectionState === 'closed') {
        cleanup();
      }
    });

    pc.addEventListener('iceconnectionstatechange', () => {
      if (pc.iceConnectionState === 'closed') {
        cleanup();
      }
    });

    return pcId;
  }

  function wrapPeerConnection(): void {
    const Original = window.RTCPeerConnection;
    if (!Original) {
      return;
    }

    const Wrapped = function (...args: ConstructorParameters<typeof RTCPeerConnection>) {
      const pc = new Original(...args);
      ensureTracked(pc);
      return pc;
    } as unknown as typeof RTCPeerConnection;

    Wrapped.prototype = Original.prototype;
    Object.setPrototypeOf(Wrapped, Original);

    window.RTCPeerConnection = Wrapped;
    if ('webkitRTCPeerConnection' in window) {
      (window as any).webkitRTCPeerConnection = Wrapped;
    }
  }

  function wrapPrototypeMethod(name: string): void {
    const proto = window.RTCPeerConnection?.prototype as unknown as Record<string, unknown>;
    if (!proto) {
      return;
    }
    const original = proto[name];
    if (typeof original !== 'function') {
      return;
    }
    if ((original as any).__cwpiWrapped) {
      return;
    }
    const wrapped = function (this: RTCPeerConnection, ...args: unknown[]) {
      try {
        ensureTracked(this);
      } catch {
      }
      return (original as (...inner: unknown[]) => unknown).apply(this, args);
    };
    (wrapped as any).__cwpiWrapped = true;
    proto[name] = wrapped;
  }

  function hookPrototypeMethods(): void {
    [
      'getStats',
      'createOffer',
      'createAnswer',
      'setLocalDescription',
      'setRemoteDescription',
      'addIceCandidate',
      'addTrack',
      'addTransceiver',
      'createDataChannel'
    ].forEach(wrapPrototypeMethod);
  }

  function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
  }

  function extractSnapshot(
    pcId: string,
    report: RTCStatsReport,
    meta: PcMeta
  ): WindowSnapshotMessage | null {
    const now = Date.now();
    const deltaSec = meta.lastSampleAt ? (now - meta.lastSampleAt) / 1000 : undefined;
    meta.lastSampleAt = now;

    let rttMs: number | undefined;
    let jitterMs: number | undefined;
    let lossRate: number | undefined;
    let icePath: IcePath = 'unknown';
    let localCandidateType: string | undefined;
    let remoteCandidateType: string | undefined;

    let totalLostDelta = 0;
    let totalRecvDelta = 0;
    let totalInboundBytesDelta = 0;
    let totalOutboundBytesDelta = 0;

    let videoFramesTotal = 0;
    let hasVideoFrames = false;

    const candidatePairs: RTCIceCandidatePairStats[] = [];
    const localCandidates = new Map<string, IceCandidateStatLike>();
    const remoteCandidates = new Map<string, IceCandidateStatLike>();

    report.forEach((stat) => {
      if (stat.type === 'candidate-pair') {
        candidatePairs.push(stat as RTCIceCandidatePairStats);
        return;
      }

      if (stat.type === 'local-candidate') {
        localCandidates.set(stat.id, stat as unknown as IceCandidateStatLike);
        return;
      }

      if (stat.type === 'remote-candidate') {
        remoteCandidates.set(stat.id, stat as unknown as IceCandidateStatLike);
        return;
      }

      if (stat.type === 'inbound-rtp') {
        const inbound = stat as RTCInboundRtpStreamStats;
        const kind = inbound.kind ?? (inbound as unknown as { mediaType?: string }).mediaType;
        if (kind !== 'audio' && kind !== 'video') {
          return;
        }

        if (typeof inbound.jitter === 'number') {
          const jitterCandidate = inbound.jitter * 1000;
          jitterMs = jitterMs === undefined ? jitterCandidate : Math.max(jitterMs, jitterCandidate);
        }

        const prev = meta.prevById.get(inbound.id);
        if (deltaSec && prev) {
          const lostDelta = (inbound.packetsLost ?? 0) - (prev.packetsLost ?? 0);
          const recvDelta = (inbound.packetsReceived ?? 0) - (prev.packetsReceived ?? 0);
          if (lostDelta >= 0 && recvDelta >= 0) {
            totalLostDelta += lostDelta;
            totalRecvDelta += recvDelta;
          }

          const bytesDelta = (inbound.bytesReceived ?? 0) - (prev.bytesReceived ?? 0);
          if (bytesDelta >= 0) {
            totalInboundBytesDelta += bytesDelta;
          }
        }

        const frames = inbound.framesDecoded ?? inbound.framesReceived;
        if (kind === 'video' && typeof frames === 'number') {
          hasVideoFrames = true;
          videoFramesTotal += frames;
        }

        meta.prevById.set(inbound.id, {
          packetsLost: inbound.packetsLost,
          packetsReceived: inbound.packetsReceived,
          bytesReceived: inbound.bytesReceived,
          framesDecoded: inbound.framesDecoded,
          framesReceived: inbound.framesReceived
        });
        return;
      }

      if (stat.type === 'remote-inbound-rtp') {
        const remoteInbound = stat as {
          kind?: string;
          mediaType?: string;
          jitter?: number;
          fractionLost?: number;
          roundTripTime?: number;
        };
        const kind = remoteInbound.kind ?? remoteInbound.mediaType;
        if (kind !== 'audio' && kind !== 'video') {
          return;
        }

        if (typeof remoteInbound.jitter === 'number') {
          const jitterCandidate = remoteInbound.jitter * 1000;
          jitterMs = jitterMs === undefined ? jitterCandidate : Math.max(jitterMs, jitterCandidate);
        }

        if (typeof remoteInbound.roundTripTime === 'number') {
          const rttCandidate = remoteInbound.roundTripTime * 1000;
          rttMs = rttMs === undefined ? rttCandidate : Math.min(rttMs, rttCandidate);
        }

        if (typeof remoteInbound.fractionLost === 'number') {
          const remoteLoss = clamp(remoteInbound.fractionLost, 0, 1);
          lossRate = lossRate === undefined ? remoteLoss : Math.max(lossRate, remoteLoss);
        }

        return;
      }

      if (stat.type === 'outbound-rtp') {
        const outbound = stat as RTCOutboundRtpStreamStats;
        const kind = outbound.kind ?? (outbound as unknown as { mediaType?: string }).mediaType;
        if (kind !== 'audio' && kind !== 'video') {
          return;
        }

        const prev = meta.prevById.get(outbound.id);
        if (deltaSec && prev) {
          const bytesDelta = (outbound.bytesSent ?? 0) - (prev.bytesSent ?? 0);
          if (bytesDelta >= 0) {
            totalOutboundBytesDelta += bytesDelta;
          }
        }

        meta.prevById.set(outbound.id, {
          bytesSent: outbound.bytesSent
        });
      }
    });

    const selectedPair =
      candidatePairs.find((pair) => Boolean((pair as RTCIceCandidatePairStats & { selected?: boolean }).selected)) ||
      candidatePairs.find((pair) => pair.nominated) ||
      candidatePairs.find((pair) => pair.state === 'succeeded');

    if (selectedPair && typeof selectedPair.currentRoundTripTime === 'number') {
      rttMs = selectedPair.currentRoundTripTime * 1000;
    }

    if (selectedPair) {
      const local = localCandidates.get(selectedPair.localCandidateId ?? '');
      const remote = remoteCandidates.get(selectedPair.remoteCandidateId ?? '');
      localCandidateType = local?.candidateType;
      remoteCandidateType = remote?.candidateType;
      const types = [localCandidateType, remoteCandidateType];
      if (types.includes('relay')) {
        icePath = 'turn';
      } else if (types.some(Boolean)) {
        icePath = 'p2p';
      }
    }

    if (deltaSec && totalLostDelta + totalRecvDelta > 0) {
      lossRate = totalLostDelta / (totalLostDelta + totalRecvDelta);
      lossRate = clamp(lossRate, 0, 1);
    }

    let bitrateBps: number | undefined;
    if (deltaSec && (totalInboundBytesDelta > 0 || totalOutboundBytesDelta > 0)) {
      const bytesDelta =
        totalInboundBytesDelta > 0 ? totalInboundBytesDelta : totalOutboundBytesDelta;
      bitrateBps = Math.max(0, (bytesDelta / deltaSec) * 8);
    }

    let freeze = false;
    if (hasVideoFrames) {
      if (meta.lastVideoFrames !== undefined && videoFramesTotal - meta.lastVideoFrames <= 0) {
        freeze = true;
      }
      meta.lastVideoFrames = videoFramesTotal;
    } else {
      meta.lastVideoFrames = undefined;
    }

    if (
      rttMs === undefined &&
      jitterMs === undefined &&
      lossRate === undefined &&
      bitrateBps === undefined &&
      !freeze
    ) {
      return null;
    }

    return {
      cwpi: true,
      source: 'cwpi-injected',
      type: 'CWPI_SNAPSHOT',
      version: MESSAGE_VERSION,
      pcId,
      ts: now,
      rttMs,
      jitterMs,
      lossRate,
      bitrateBps,
      icePath,
      localCandidateType,
      remoteCandidateType,
      freeze
    };
  }

  async function samplePc(pcId: string, pc: RTCPeerConnection): Promise<void> {
    const meta = metaByPc.get(pcId);
    if (!meta || meta.pending) {
      return;
    }
    meta.pending = true;

    try {
      const report = await pc.getStats();
      const snapshot = extractSnapshot(pcId, report, meta);
      if (snapshot) {
        window.postMessage(snapshot, '*');
      }
    } catch {
    } finally {
      meta.pending = false;
    }
  }

  function startSampling(): void {
    window.setInterval(() => {
      pcs.forEach((pc, pcId) => {
        if (pc.connectionState === 'closed') {
          pcs.delete(pcId);
          metaByPc.delete(pcId);
          return;
        }
        void samplePc(pcId, pc);
      });
    }, SAMPLE_INTERVAL_MS);
  }

  wrapPeerConnection();
  hookPrototypeMethods();
  startSampling();
})();
