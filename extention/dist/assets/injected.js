(() => {
  const MESSAGE_VERSION = 1;
  const GLOBAL_FLAG = "__cwpiInjected";
  const SAMPLE_INTERVAL_MS = 1e3;
  if (window[GLOBAL_FLAG]) {
    return;
  }
  window[GLOBAL_FLAG] = true;
  const pcs = /* @__PURE__ */ new Map();
  const metaByPc = /* @__PURE__ */ new Map();
  const pcIds = /* @__PURE__ */ new WeakMap();
  let idCounter = 0;
  function nextPcId() {
    idCounter += 1;
    return `pc-${Date.now()}-${idCounter}`;
  }
  function ensureTracked(pc) {
    const existing = pcIds.get(pc);
    if (existing) {
      return existing;
    }
    const pcId = nextPcId();
    pcIds.set(pc, pcId);
    pcs.set(pcId, pc);
    metaByPc.set(pcId, { prevById: /* @__PURE__ */ new Map(), pending: false });
    const cleanup = () => {
      pcs.delete(pcId);
      metaByPc.delete(pcId);
      pcIds.delete(pc);
    };
    pc.addEventListener("connectionstatechange", () => {
      if (pc.connectionState === "closed") {
        cleanup();
      }
    });
    pc.addEventListener("iceconnectionstatechange", () => {
      if (pc.iceConnectionState === "closed") {
        cleanup();
      }
    });
    return pcId;
  }
  function wrapPeerConnection() {
    const Original = window.RTCPeerConnection;
    if (!Original) {
      return;
    }
    const Wrapped = function(...args) {
      const pc = new Original(...args);
      ensureTracked(pc);
      return pc;
    };
    Wrapped.prototype = Original.prototype;
    Object.setPrototypeOf(Wrapped, Original);
    window.RTCPeerConnection = Wrapped;
    if ("webkitRTCPeerConnection" in window) {
      window.webkitRTCPeerConnection = Wrapped;
    }
  }
  function wrapPrototypeMethod(name) {
    var _a;
    const proto = (_a = window.RTCPeerConnection) == null ? void 0 : _a.prototype;
    if (!proto) {
      return;
    }
    const original = proto[name];
    if (typeof original !== "function") {
      return;
    }
    if (original.__cwpiWrapped) {
      return;
    }
    const wrapped = function(...args) {
      try {
        ensureTracked(this);
      } catch {
      }
      return original.apply(this, args);
    };
    wrapped.__cwpiWrapped = true;
    proto[name] = wrapped;
  }
  function hookPrototypeMethods() {
    [
      "getStats",
      "createOffer",
      "createAnswer",
      "setLocalDescription",
      "setRemoteDescription",
      "addIceCandidate",
      "addTrack",
      "addTransceiver",
      "createDataChannel"
    ].forEach(wrapPrototypeMethod);
  }
  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }
  function extractSnapshot(pcId, report, meta) {
    const now = Date.now();
    const deltaSec = meta.lastSampleAt ? (now - meta.lastSampleAt) / 1e3 : void 0;
    meta.lastSampleAt = now;
    let rttMs;
    let jitterMs;
    let lossRate;
    let icePath = "unknown";
    let localCandidateType;
    let remoteCandidateType;
    let totalLostDelta = 0;
    let totalRecvDelta = 0;
    let totalInboundBytesDelta = 0;
    let totalOutboundBytesDelta = 0;
    let videoFramesTotal = 0;
    let hasVideoFrames = false;
    const candidatePairs = [];
    const localCandidates = /* @__PURE__ */ new Map();
    const remoteCandidates = /* @__PURE__ */ new Map();
    report.forEach((stat) => {
      if (stat.type === "candidate-pair") {
        candidatePairs.push(stat);
        return;
      }
      if (stat.type === "local-candidate") {
        localCandidates.set(stat.id, stat);
        return;
      }
      if (stat.type === "remote-candidate") {
        remoteCandidates.set(stat.id, stat);
        return;
      }
      if (stat.type === "inbound-rtp") {
        const inbound = stat;
        const kind = inbound.kind ?? inbound.mediaType;
        if (kind !== "audio" && kind !== "video") {
          return;
        }
        if (typeof inbound.jitter === "number") {
          const jitterCandidate = inbound.jitter * 1e3;
          jitterMs = jitterMs === void 0 ? jitterCandidate : Math.max(jitterMs, jitterCandidate);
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
        if (kind === "video" && typeof frames === "number") {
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
      if (stat.type === "remote-inbound-rtp") {
        const remoteInbound = stat;
        const kind = remoteInbound.kind ?? remoteInbound.mediaType;
        if (kind !== "audio" && kind !== "video") {
          return;
        }
        if (typeof remoteInbound.jitter === "number") {
          const jitterCandidate = remoteInbound.jitter * 1e3;
          jitterMs = jitterMs === void 0 ? jitterCandidate : Math.max(jitterMs, jitterCandidate);
        }
        if (typeof remoteInbound.roundTripTime === "number") {
          const rttCandidate = remoteInbound.roundTripTime * 1e3;
          rttMs = rttMs === void 0 ? rttCandidate : Math.min(rttMs, rttCandidate);
        }
        if (typeof remoteInbound.fractionLost === "number") {
          const remoteLoss = clamp(remoteInbound.fractionLost, 0, 1);
          lossRate = lossRate === void 0 ? remoteLoss : Math.max(lossRate, remoteLoss);
        }
        return;
      }
      if (stat.type === "outbound-rtp") {
        const outbound = stat;
        const kind = outbound.kind ?? outbound.mediaType;
        if (kind !== "audio" && kind !== "video") {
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
    const selectedPair = candidatePairs.find((pair) => Boolean(pair.selected)) || candidatePairs.find((pair) => pair.nominated) || candidatePairs.find((pair) => pair.state === "succeeded");
    if (selectedPair && typeof selectedPair.currentRoundTripTime === "number") {
      rttMs = selectedPair.currentRoundTripTime * 1e3;
    }
    if (selectedPair) {
      const local = localCandidates.get(selectedPair.localCandidateId ?? "");
      const remote = remoteCandidates.get(selectedPair.remoteCandidateId ?? "");
      localCandidateType = local == null ? void 0 : local.candidateType;
      remoteCandidateType = remote == null ? void 0 : remote.candidateType;
      const types = [localCandidateType, remoteCandidateType];
      if (types.includes("relay")) {
        icePath = "turn";
      } else if (types.some(Boolean)) {
        icePath = "p2p";
      }
    }
    if (deltaSec && totalLostDelta + totalRecvDelta > 0) {
      lossRate = totalLostDelta / (totalLostDelta + totalRecvDelta);
      lossRate = clamp(lossRate, 0, 1);
    }
    let bitrateBps;
    if (deltaSec && (totalInboundBytesDelta > 0 || totalOutboundBytesDelta > 0)) {
      const bytesDelta = totalInboundBytesDelta > 0 ? totalInboundBytesDelta : totalOutboundBytesDelta;
      bitrateBps = Math.max(0, bytesDelta / deltaSec * 8);
    }
    let freeze = false;
    if (hasVideoFrames) {
      if (meta.lastVideoFrames !== void 0 && videoFramesTotal - meta.lastVideoFrames <= 0) {
        freeze = true;
      }
      meta.lastVideoFrames = videoFramesTotal;
    } else {
      meta.lastVideoFrames = void 0;
    }
    if (rttMs === void 0 && jitterMs === void 0 && lossRate === void 0 && bitrateBps === void 0 && !freeze) {
      return null;
    }
    return {
      cwpi: true,
      source: "cwpi-injected",
      type: "CWPI_SNAPSHOT",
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
  async function samplePc(pcId, pc) {
    const meta = metaByPc.get(pcId);
    if (!meta || meta.pending) {
      return;
    }
    meta.pending = true;
    try {
      const report = await pc.getStats();
      const snapshot = extractSnapshot(pcId, report, meta);
      if (snapshot) {
        window.postMessage(snapshot, "*");
      }
    } catch {
    } finally {
      meta.pending = false;
    }
  }
  function startSampling() {
    window.setInterval(() => {
      pcs.forEach((pc, pcId) => {
        if (pc.connectionState === "closed") {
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
//# sourceMappingURL=injected.js.map
