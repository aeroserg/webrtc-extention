import { M as MESSAGE_VERSION, c as computeCwpiBase, v as verdictForCwpi, u as uxPenaltyForFreezes } from "./chunks/types.js";
const UX_KEY = "cwpiUxEnabled";
const EXPERIMENT_CONFIG_KEY = "cwpiExperimentConfig";
async function getUxEnabled() {
  const result = await chrome.storage.local.get(UX_KEY);
  return Boolean(result[UX_KEY]);
}
async function setUxEnabled(enabled) {
  await chrome.storage.local.set({ [UX_KEY]: enabled });
}
async function getExperimentConfig() {
  const result = await chrome.storage.local.get(EXPERIMENT_CONFIG_KEY);
  const config = result[EXPERIMENT_CONFIG_KEY];
  if (!config || typeof config !== "object") {
    return {};
  }
  return config;
}
async function setExperimentConfig(config) {
  await chrome.storage.local.set({ [EXPERIMENT_CONFIG_KEY]: config });
}
const SAMPLE_WINDOW = 10;
const STALE_THRESHOLD_MS = 15e3;
const RUN_DURATION_SEC = 120;
const RUN_TICK_MS = 1e3;
const DEFAULT_EXPERIMENT_CONFIG = {
  scenarioId: "S0",
  runId: 1,
  platform: "Google Meet",
  browser: "Chrome",
  backendUrl: "http://localhost:3001"
};
const tabState = /* @__PURE__ */ new Map();
const armedTabs = /* @__PURE__ */ new Set();
let uxEnabledCache = false;
const experimentRuntime = {
  runActive: false,
  finishingPending: false,
  status: "idle",
  sampleCount: 0,
  ingestPending: false,
  config: DEFAULT_EXPERIMENT_CONFIG
};
void getUxEnabled().then((enabled) => {
  uxEnabledCache = enabled;
});
void getExperimentConfig().then((stored) => {
  experimentRuntime.config = {
    scenarioId: stored.scenarioId ?? DEFAULT_EXPERIMENT_CONFIG.scenarioId,
    runId: typeof stored.runId === "number" && Number.isFinite(stored.runId) && stored.runId > 0 ? Math.round(stored.runId) : DEFAULT_EXPERIMENT_CONFIG.runId,
    platform: stored.platform ?? DEFAULT_EXPERIMENT_CONFIG.platform,
    browser: stored.browser ?? DEFAULT_EXPERIMENT_CONFIG.browser,
    backendUrl: normalizeBackendUrl(stored.backendUrl ?? DEFAULT_EXPERIMENT_CONFIG.backendUrl)
  };
});
function isInjectableUrl(url) {
  if (!url) {
    return false;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}
async function ensureInjected(tabId, tabUrl) {
  let url = tabUrl;
  if (!url) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    url = tab == null ? void 0 : tab.url;
  }
  if (!isInjectableUrl(url)) {
    return false;
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      files: ["assets/injected.js"],
      world: "MAIN",
      injectImmediately: true
    });
    return true;
  } catch (error) {
    const text = String(error);
    if (text.includes("Cannot access a chrome:// URL")) {
      return false;
    }
    if (text.includes("Cannot access contents of url")) {
      return false;
    }
    throw error;
  }
}
async function ensureInjectedFrame(tabId, frameId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId, frameIds: [frameId] },
      files: ["assets/injected.js"],
      world: "MAIN"
    });
    return true;
  } catch (error) {
    const text = String(error);
    if (text.includes("Cannot access a chrome:// URL")) {
      return false;
    }
    if (text.includes("Cannot access contents of url")) {
      return false;
    }
    throw error;
  }
}
function normalizeBackendUrl(value) {
  const result = value.trim();
  if (!result.endsWith("/")) {
    return result;
  }
  let end = result.length;
  for (; end > 0; end -= 1) {
    if (result.charCodeAt(end - 1) !== 47) {
      break;
    }
  }
  return result.slice(0, end);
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
function getExperimentState() {
  const now = Date.now();
  const startedAtMs = experimentRuntime.startedAtMs;
  const endedAtMs = experimentRuntime.endedAtMs;
  const referenceNow = typeof endedAtMs === "number" ? endedAtMs : now;
  const elapsedSec = typeof startedAtMs === "number" ? Math.min(RUN_DURATION_SEC, Math.max(0, Math.floor((referenceNow - startedAtMs) / 1e3))) : 0;
  const remainingSec = Math.max(0, RUN_DURATION_SEC - elapsedSec);
  if (experimentRuntime.runActive && remainingSec === 0 && !experimentRuntime.finishingPending) {
    experimentRuntime.finishingPending = true;
    void stopExperiment().finally(() => {
      experimentRuntime.finishingPending = false;
    });
  }
  return {
    status: experimentRuntime.status,
    runDbId: experimentRuntime.runDbId,
    sampleCount: experimentRuntime.sampleCount,
    durationSec: RUN_DURATION_SEC,
    elapsedSec,
    remainingSec,
    startedAtMs,
    endedAtMs,
    lastError: experimentRuntime.lastError,
    config: experimentRuntime.config
  };
}
function setExperimentError(error) {
  const text = error instanceof Error ? error.message : String(error);
  experimentRuntime.lastError = text;
  experimentRuntime.status = "error";
  return text;
}
function clearExperimentError() {
  experimentRuntime.lastError = void 0;
  if (experimentRuntime.runActive) {
    experimentRuntime.status = "running";
  }
}
async function postJson(url, payload) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `HTTP ${response.status}`);
  }
  return await response.json();
}
function formatIcePath(path) {
  if (path === "p2p") {
    return "P2P";
  }
  if (path === "turn") {
    return "TURN";
  }
  return "UNKNOWN";
}
function buildCandidateType(local, remote) {
  if (!local && !remote) {
    return void 0;
  }
  const left = (remote ?? "unknown").toUpperCase();
  const right = (local ?? "unknown").toUpperCase();
  return `${left}/${right}`;
}
function stopRunTicker() {
  if (typeof experimentRuntime.tickerId === "number") {
    clearInterval(experimentRuntime.tickerId);
    experimentRuntime.tickerId = void 0;
  }
}
function startRunTicker() {
  stopRunTicker();
  experimentRuntime.tickerId = setInterval(() => {
    if (!experimentRuntime.runActive) {
      return;
    }
    if (typeof experimentRuntime.startedAtMs === "number" && Date.now() - experimentRuntime.startedAtMs >= RUN_DURATION_SEC * 1e3) {
      if (!experimentRuntime.finishingPending) {
        experimentRuntime.finishingPending = true;
        void stopExperiment().finally(() => {
          experimentRuntime.finishingPending = false;
        });
      }
      return;
    }
    if (experimentRuntime.latestSummary) {
      void ingestExperimentSample(experimentRuntime.latestSummary, Date.now());
    }
  }, RUN_TICK_MS);
}
async function startExperiment(tabId) {
  if (experimentRuntime.runActive) {
    return {
      ok: false,
      error: "Run is already active",
      state: getExperimentState()
    };
  }
  armedTabs.add(tabId);
  try {
    await ensureInjected(tabId);
  } catch {
  }
  try {
    const backendUrl = normalizeBackendUrl(experimentRuntime.config.backendUrl);
    experimentRuntime.config.backendUrl = backendUrl;
    const startResponse = await postJson(`${backendUrl}/runs/start`, {
      scenario_id: experimentRuntime.config.scenarioId,
      run_id: experimentRuntime.config.runId,
      platform: experimentRuntime.config.platform,
      browser: experimentRuntime.config.browser
    });
    if (typeof startResponse.run_db_id !== "number") {
      throw new Error("Invalid run_db_id from backend");
    }
    experimentRuntime.runActive = true;
    experimentRuntime.status = "running";
    experimentRuntime.runDbId = startResponse.run_db_id;
    experimentRuntime.sampleCount = 0;
    experimentRuntime.finishingPending = false;
    experimentRuntime.activePcId = void 0;
    experimentRuntime.lastIngestAtMs = void 0;
    experimentRuntime.startedAtMs = Date.now();
    experimentRuntime.endedAtMs = void 0;
    experimentRuntime.latestSummary = void 0;
    experimentRuntime.ingestPending = false;
    clearExperimentError();
    startRunTicker();
    await setExperimentConfig(experimentRuntime.config);
    return {
      ok: true,
      state: getExperimentState()
    };
  } catch (error) {
    const text = setExperimentError(error);
    experimentRuntime.runActive = false;
    experimentRuntime.runDbId = void 0;
    return {
      ok: false,
      error: text,
      state: getExperimentState()
    };
  }
}
async function stopExperiment() {
  const runDbId = experimentRuntime.runDbId;
  experimentRuntime.runActive = false;
  stopRunTicker();
  if (typeof runDbId !== "number") {
    experimentRuntime.status = "stopped";
    experimentRuntime.finishingPending = false;
    experimentRuntime.activePcId = void 0;
    experimentRuntime.ingestPending = false;
    experimentRuntime.latestSummary = void 0;
    if (typeof experimentRuntime.startedAtMs === "number") {
      experimentRuntime.endedAtMs = Date.now();
    }
    return {
      ok: true,
      run_db_id: void 0,
      ended_at: void 0,
      state: getExperimentState()
    };
  }
  try {
    const backendUrl = normalizeBackendUrl(experimentRuntime.config.backendUrl);
    const finishResponse = await postJson(`${backendUrl}/runs/finish`, {
      run_db_id: runDbId
    });
    experimentRuntime.status = "stopped";
    experimentRuntime.finishingPending = false;
    experimentRuntime.activePcId = void 0;
    experimentRuntime.ingestPending = false;
    experimentRuntime.lastIngestAtMs = void 0;
    experimentRuntime.latestSummary = void 0;
    experimentRuntime.endedAtMs = Date.now();
    clearExperimentError();
    return {
      ok: true,
      run_db_id: runDbId,
      ended_at: finishResponse.ended_at,
      state: getExperimentState()
    };
  } catch (error) {
    const text = setExperimentError(error);
    return {
      ok: false,
      error: text,
      run_db_id: runDbId,
      state: getExperimentState()
    };
  }
}
async function ingestExperimentSample(summary, timestampMs) {
  if (!experimentRuntime.runActive || typeof experimentRuntime.runDbId !== "number") {
    return;
  }
  if (experimentRuntime.ingestPending) {
    return;
  }
  const timestamp_s = experimentRuntime.sampleCount + 1;
  const payload = {
    run_db_id: experimentRuntime.runDbId,
    scenario_id: experimentRuntime.config.scenarioId,
    run_id: experimentRuntime.config.runId,
    timestamp_ms: timestampMs,
    timestamp_s,
    peer_connection_id: summary.pcId,
    rtt_ms: summary.rttMs,
    jitter_ms: summary.jitterMs,
    packet_loss_rate: summary.lossRate,
    bitrate_mbps: typeof summary.bitrateBps === "number" ? Number((summary.bitrateBps / 1e6).toFixed(6)) : void 0,
    cwpi_base: summary.cwpiBase,
    verdict: summary.verdict,
    ice_path: formatIcePath(summary.icePath),
    candidate_type: buildCandidateType(summary.localCandidateType, summary.remoteCandidateType)
  };
  experimentRuntime.ingestPending = true;
  try {
    const backendUrl = normalizeBackendUrl(experimentRuntime.config.backendUrl);
    await postJson(`${backendUrl}/metrics/ingest`, payload);
    experimentRuntime.lastIngestAtMs = timestampMs;
    experimentRuntime.sampleCount += 1;
    clearExperimentError();
  } catch (error) {
    setExperimentError(error);
  } finally {
    experimentRuntime.ingestPending = false;
  }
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
  const summary = buildPcSummary(message.pcId, pc);
  if (experimentRuntime.runActive) {
    if (!experimentRuntime.activePcId) {
      experimentRuntime.activePcId = message.pcId;
    }
    if (message.pcId === experimentRuntime.activePcId) {
      experimentRuntime.latestSummary = summary;
    }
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
  if (message.type === "CWPI_EXPERIMENT_GET_STATE") {
    sendResponse(getExperimentState());
    return;
  }
  if (message.type === "CWPI_EXPERIMENT_UPDATE_CONFIG") {
    experimentRuntime.config = {
      scenarioId: message.config.scenarioId,
      runId: Math.max(1, Math.round(message.config.runId)),
      platform: message.config.platform,
      browser: message.config.browser,
      backendUrl: normalizeBackendUrl(message.config.backendUrl)
    };
    void setExperimentConfig(experimentRuntime.config);
    sendResponse({ ok: true, state: getExperimentState() });
    return;
  }
  if (message.type === "CWPI_EXPERIMENT_START") {
    void startExperiment(message.tabId).then((result) => sendResponse(result));
    return true;
  }
  if (message.type === "CWPI_EXPERIMENT_STOP") {
    void stopExperiment().then((result) => sendResponse(result));
    return true;
  }
  if (message.type === "CWPI_ENSURE_INJECTED") {
    armedTabs.add(message.tabId);
    void ensureInjected(message.tabId).then((injected) => sendResponse({ ok: true, injected })).catch((error) => sendResponse({ ok: false, error: String(error) }));
    return true;
  }
  if (message.type === "CWPI_ENSURE_INJECTED_FRAME") {
    const tabId = (_b = sender.tab) == null ? void 0 : _b.id;
    const frameId = sender.frameId;
    if (typeof tabId !== "number" || typeof frameId !== "number") {
      return;
    }
    void ensureInjectedFrame(tabId, frameId).then((injected) => sendResponse({ ok: true, injected })).catch((error) => sendResponse({ ok: false, error: String(error) }));
    return true;
  }
});
chrome.action.onClicked.addListener((tab) => {
  if (typeof tab.id === "number") {
    armedTabs.add(tab.id);
    void ensureInjected(tab.id, tab.url).catch(() => {
    });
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
  void ensureInjected(tabId, tab.url).catch(() => {
  });
});
//# sourceMappingURL=background.js.map
