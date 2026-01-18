import { M as MESSAGE_VERSION, c as computeCwpiBase, v as verdictForCwpi, u as uxPenaltyForFreezes } from "./chunks/types.js";
const UX_KEY = "cwpiUxEnabled";
async function getUxEnabled() {
  const result = await chrome.storage.local.get(UX_KEY);
  return Boolean(result[UX_KEY]);
}
async function setUxEnabled(enabled) {
  await chrome.storage.local.set({ [UX_KEY]: enabled });
}
const SAMPLE_WINDOW = 10;
const STALE_THRESHOLD_MS = 15e3;
const tabState = /* @__PURE__ */ new Map();
const armedTabs = /* @__PURE__ */ new Set();
let uxEnabledCache = false;
void getUxEnabled().then((enabled) => {
  uxEnabledCache = enabled;
});
async function ensureInjected(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    files: ["assets/injected.js"],
    world: "MAIN",
    injectImmediately: true
  });
}
async function ensureInjectedFrame(tabId, frameId) {
  await chrome.scripting.executeScript({
    target: { tabId, frameIds: [frameId] },
    files: ["assets/injected.js"],
    world: "MAIN"
  });
}
function getOrCreateTab(tabId) {
  let state = tabState.get(tabId);
  if (!state) {
    state = { pcs: /* @__PURE__ */ new Map() };
    tabState.set(tabId, state);
  }
  return state;
}
function getOrCreatePc(state, pcId) {
  let pc = state.pcs.get(pcId);
  if (!pc) {
    pc = { samples: [], lastUpdated: 0, lastIcePath: "unknown" };
    state.pcs.set(pcId, pc);
  }
  return pc;
}
function pushSample(pc, sample) {
  pc.samples.push(sample);
  if (pc.samples.length > SAMPLE_WINDOW) {
    pc.samples.shift();
  }
  pc.lastUpdated = sample.ts;
  pc.lastIcePath = sample.icePath;
}
function average(values) {
  const filtered = values.filter((value) => typeof value === "number");
  if (filtered.length === 0) {
    return void 0;
  }
  const total = filtered.reduce((sum, value) => sum + value, 0);
  return total / filtered.length;
}
function aggregate(pc) {
  return {
    rttMs: average(pc.samples.map((sample) => sample.rttMs)),
    jitterMs: average(pc.samples.map((sample) => sample.jitterMs)),
    lossRate: average(pc.samples.map((sample) => sample.lossRate)),
    bitrateBps: average(pc.samples.map((sample) => sample.bitrateBps)),
    freezeCount: pc.samples.filter((sample) => sample.freeze).length
  };
}
function buildPcSummary(pcId, pc) {
  const { rttMs, jitterMs, lossRate, bitrateBps, freezeCount } = aggregate(pc);
  const cwpiBase = computeCwpiBase({ rttMs, jitterMs, lossRate, bitrateBps });
  const penalty = uxPenaltyForFreezes(freezeCount);
  const cwpiExperience = cwpiBase === void 0 ? void 0 : cwpiBase * penalty;
  const verdict = verdictForCwpi(uxEnabledCache ? cwpiExperience : cwpiBase);
  return {
    pcId,
    rttMs,
    jitterMs,
    lossRate,
    bitrateBps,
    icePath: pc.lastIcePath,
    localCandidateType: pc.lastLocalCandidateType,
    remoteCandidateType: pc.lastRemoteCandidateType,
    freezeCount,
    cwpiBase,
    cwpiExperience,
    verdict,
    lastUpdated: pc.lastUpdated
  };
}
function buildBackendPayload(tabId, summary) {
  const timestamp = summary.lastUpdated || Date.now();
  const metrics = [];
  const pushMetric = (type, value) => {
    if (typeof value !== "number" || Number.isNaN(value)) {
      return;
    }
    metrics.push({
      timestamp,
      type,
      value,
      tabId,
      pcId: summary.pcId
    });
  };
  pushMetric("rttMs", summary.rttMs);
  pushMetric("jitterMs", summary.jitterMs);
  pushMetric("lossRate", summary.lossRate);
  pushMetric("bitrateBps", summary.bitrateBps);
  pushMetric("cwpiBase", summary.cwpiBase);
  if (uxEnabledCache) {
    pushMetric("cwpiExperience", summary.cwpiExperience);
  }
  pushMetric("freezeCount", summary.freezeCount);
  return {
    timestamp,
    tabId,
    pcId: summary.pcId,
    metrics,
    meta: {
      icePath: summary.icePath,
      localCandidateType: summary.localCandidateType,
      remoteCandidateType: summary.remoteCandidateType
    }
  };
}
function pickWorstPcId(pcs, useExperience) {
  var _a;
  let worst;
  let worstValue = Infinity;
  for (const pc of pcs) {
    const value = useExperience ? pc.cwpiExperience : pc.cwpiBase;
    if (value === void 0) {
      continue;
    }
    if (value < worstValue) {
      worstValue = value;
      worst = pc;
    }
  }
  return (worst == null ? void 0 : worst.pcId) ?? ((_a = pcs[0]) == null ? void 0 : _a.pcId);
}
function buildState(tabId) {
  const state = tabState.get(tabId);
  const now = Date.now();
  if (!state) {
    return {
      type: "CWPI_STATE",
      version: MESSAGE_VERSION,
      tabId,
      uxEnabled: uxEnabledCache,
      pcs: [],
      worstPcId: void 0
    };
  }
  const pcs = [];
  state.pcs.forEach((pc, pcId) => {
    if (now - pc.lastUpdated > STALE_THRESHOLD_MS) {
      return;
    }
    pcs.push(buildPcSummary(pcId, pc));
  });
  return {
    type: "CWPI_STATE",
    version: MESSAGE_VERSION,
    tabId,
    uxEnabled: uxEnabledCache,
    pcs,
    worstPcId: pickWorstPcId(pcs, uxEnabledCache)
  };
}
function handleSnapshot(tabId, message) {
  const state = getOrCreateTab(tabId);
  const pc = getOrCreatePc(state, message.pcId);
  pushSample(pc, {
    ts: message.ts,
    rttMs: message.rttMs,
    jitterMs: message.jitterMs,
    lossRate: message.lossRate,
    bitrateBps: message.bitrateBps,
    icePath: message.icePath ?? "unknown",
    freeze: message.freeze
  });
  if (message.localCandidateType) {
    pc.lastLocalCandidateType = message.localCandidateType;
  }
  if (message.remoteCandidateType) {
    pc.lastRemoteCandidateType = message.remoteCandidateType;
  }
  const now = message.ts;
  if (!pc.lastBackendSentAt || now - pc.lastBackendSentAt >= 900) {
    pc.lastBackendSentAt = now;
    const summary = buildPcSummary(message.pcId, pc);
    buildBackendPayload(tabId, summary);
  }
}
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  var _a, _b;
  if (!message || message.version !== MESSAGE_VERSION) {
    return;
  }
  if (message.type === "CWPI_SNAPSHOT") {
    const tabId = (_a = sender.tab) == null ? void 0 : _a.id;
    if (typeof tabId !== "number") {
      return;
    }
    handleSnapshot(tabId, message);
    return;
  }
  if (message.type === "CWPI_GET_STATE") {
    sendResponse(buildState(message.tabId));
    return;
  }
  if (message.type === "CWPI_SET_UX") {
    uxEnabledCache = message.enabled;
    void setUxEnabled(uxEnabledCache);
    sendResponse({ ok: true });
    return;
  }
  if (message.type === "CWPI_ENSURE_INJECTED") {
    armedTabs.add(message.tabId);
    void ensureInjected(message.tabId).then(() => sendResponse({ ok: true })).catch((error) => sendResponse({ ok: false, error: String(error) }));
    return true;
  }
  if (message.type === "CWPI_ENSURE_INJECTED_FRAME") {
    const tabId = (_b = sender.tab) == null ? void 0 : _b.id;
    const frameId = sender.frameId;
    if (typeof tabId !== "number" || typeof frameId !== "number") {
      return;
    }
    void ensureInjectedFrame(tabId, frameId).then(() => sendResponse({ ok: true })).catch((error) => sendResponse({ ok: false, error: String(error) }));
    return true;
  }
});
chrome.action.onClicked.addListener((tab) => {
  if (typeof tab.id === "number") {
    armedTabs.add(tab.id);
    void ensureInjected(tab.id);
  }
});
chrome.tabs.onRemoved.addListener((tabId) => {
  tabState.delete(tabId);
  armedTabs.delete(tabId);
});
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== "loading") {
    return;
  }
  if (!armedTabs.has(tabId)) {
    return;
  }
  if (!tab.url) {
    return;
  }
  void ensureInjected(tabId);
});
//# sourceMappingURL=background.js.map
