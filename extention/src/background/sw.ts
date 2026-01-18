import {
  MESSAGE_VERSION,
  type IcePath,
  type PcSummary,
  type RuntimeMessage,
  type SnapshotMessage,
  type StateResponse
} from '../shared/types';
import { computeCwpiBase, uxPenaltyForFreezes, verdictForCwpi } from '../shared/cwpi';
import { getUxEnabled, setUxEnabled } from '../shared/storage';

type Sample = {
  ts: number;
  rttMs?: number;
  jitterMs?: number;
  lossRate?: number;
  bitrateBps?: number;
  icePath: IcePath;
  freeze: boolean;
};

type PcState = {
  samples: Sample[];
  lastUpdated: number;
  lastIcePath: IcePath;
  lastLocalCandidateType?: string;
  lastRemoteCandidateType?: string;
  lastBackendSentAt?: number;
};

type TabState = {
  pcs: Map<string, PcState>;
};

const SAMPLE_WINDOW = 10;
const STALE_THRESHOLD_MS = 15_000;
const BACKEND_SEND_ENABLED = false;
const BACKEND_MOCK_RESPONSE = true;
const BACKEND_ENDPOINT = 'https://example.com/cwpi';

type BackendMetricType =
  | 'rttMs'
  | 'jitterMs'
  | 'lossRate'
  | 'bitrateBps'
  | 'cwpiBase'
  | 'cwpiExperience'
  | 'freezeCount';

type BackendMetricSample = {
  timestamp: number;
  type: BackendMetricType;
  value: number;
  tabId: number;
  pcId: string;
};

type BackendPayload = {
  timestamp: number;
  tabId: number;
  pcId: string;
  metrics: BackendMetricSample[];
  meta: {
    icePath: IcePath;
    localCandidateType?: string;
    remoteCandidateType?: string;
  };
};

const tabState = new Map<number, TabState>();
const armedTabs = new Set<number>();
let uxEnabledCache = false;

void getUxEnabled().then((enabled) => {
  uxEnabledCache = enabled;
});

async function ensureInjected(tabId: number): Promise<void> {
  await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    files: ['assets/injected.js'],
    world: 'MAIN',
    injectImmediately: true
  });
}

async function ensureInjectedFrame(tabId: number, frameId: number): Promise<void> {
  await chrome.scripting.executeScript({
    target: { tabId, frameIds: [frameId] },
    files: ['assets/injected.js'],
    world: 'MAIN'
  });
}

function getOrCreateTab(tabId: number): TabState {
  let state = tabState.get(tabId);
  if (!state) {
    state = { pcs: new Map() };
    tabState.set(tabId, state);
  }
  return state;
}

function getOrCreatePc(state: TabState, pcId: string): PcState {
  let pc = state.pcs.get(pcId);
  if (!pc) {
    pc = { samples: [], lastUpdated: 0, lastIcePath: 'unknown' };
    state.pcs.set(pcId, pc);
  }
  return pc;
}

function pushSample(pc: PcState, sample: Sample): void {
  pc.samples.push(sample);
  if (pc.samples.length > SAMPLE_WINDOW) {
    pc.samples.shift();
  }
  pc.lastUpdated = sample.ts;
  pc.lastIcePath = sample.icePath;
}

function average(values: Array<number | undefined>): number | undefined {
  const filtered = values.filter((value): value is number => typeof value === 'number');
  if (filtered.length === 0) {
    return undefined;
  }
  const total = filtered.reduce((sum, value) => sum + value, 0);
  return total / filtered.length;
}

function aggregate(pc: PcState): {
  rttMs?: number;
  jitterMs?: number;
  lossRate?: number;
  bitrateBps?: number;
  freezeCount: number;
} {
  return {
    rttMs: average(pc.samples.map((sample) => sample.rttMs)),
    jitterMs: average(pc.samples.map((sample) => sample.jitterMs)),
    lossRate: average(pc.samples.map((sample) => sample.lossRate)),
    bitrateBps: average(pc.samples.map((sample) => sample.bitrateBps)),
    freezeCount: pc.samples.filter((sample) => sample.freeze).length
  };
}

function buildPcSummary(pcId: string, pc: PcState): PcSummary {
  const { rttMs, jitterMs, lossRate, bitrateBps, freezeCount } = aggregate(pc);
  const cwpiBase = computeCwpiBase({ rttMs, jitterMs, lossRate, bitrateBps });
  const penalty = uxPenaltyForFreezes(freezeCount);
  const cwpiExperience = cwpiBase === undefined ? undefined : cwpiBase * penalty;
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

function buildBackendPayload(tabId: number, summary: PcSummary): BackendPayload {
  const timestamp = summary.lastUpdated || Date.now();
  const metrics: BackendMetricSample[] = [];

  const pushMetric = (type: BackendMetricType, value: number | undefined) => {
    if (typeof value !== 'number' || Number.isNaN(value)) {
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

  pushMetric('rttMs', summary.rttMs);
  pushMetric('jitterMs', summary.jitterMs);
  pushMetric('lossRate', summary.lossRate);
  pushMetric('bitrateBps', summary.bitrateBps);
  pushMetric('cwpiBase', summary.cwpiBase);
  if (uxEnabledCache) {
    pushMetric('cwpiExperience', summary.cwpiExperience);
  }
  pushMetric('freezeCount', summary.freezeCount);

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

function sendToBackend(payload: BackendPayload): void {
  if (!BACKEND_SEND_ENABLED) {
    if (BACKEND_MOCK_RESPONSE) {
    }
    return;
  }
  void fetch(BACKEND_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    keepalive: true
  }).then(() => {
  });
}

function pickWorstPcId(pcs: PcSummary[], useExperience: boolean): string | undefined {
  let worst: PcSummary | undefined;
  let worstValue = Infinity;

  for (const pc of pcs) {
    const value = useExperience ? pc.cwpiExperience : pc.cwpiBase;
    if (value === undefined) {
      continue;
    }
    if (value < worstValue) {
      worstValue = value;
      worst = pc;
    }
  }

  return worst?.pcId ?? pcs[0]?.pcId;
}

function buildState(tabId: number): StateResponse {
  const state = tabState.get(tabId);
  const now = Date.now();
  if (!state) {
    return {
      type: 'CWPI_STATE',
      version: MESSAGE_VERSION,
      tabId,
      uxEnabled: uxEnabledCache,
      pcs: [],
      worstPcId: undefined
    };
  }

  const pcs: PcSummary[] = [];
  state.pcs.forEach((pc, pcId) => {
    if (now - pc.lastUpdated > STALE_THRESHOLD_MS) {
      return;
    }
    pcs.push(buildPcSummary(pcId, pc));
  });

  return {
    type: 'CWPI_STATE',
    version: MESSAGE_VERSION,
    tabId,
    uxEnabled: uxEnabledCache,
    pcs,
    worstPcId: pickWorstPcId(pcs, uxEnabledCache)
  };
}

function handleSnapshot(tabId: number, message: SnapshotMessage): void {
  const state = getOrCreateTab(tabId);
  const pc = getOrCreatePc(state, message.pcId);

  pushSample(pc, {
    ts: message.ts,
    rttMs: message.rttMs,
    jitterMs: message.jitterMs,
    lossRate: message.lossRate,
    bitrateBps: message.bitrateBps,
    icePath: message.icePath ?? 'unknown',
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
    const payload = buildBackendPayload(tabId, summary);
    sendToBackend(payload);
  }
}

chrome.runtime.onMessage.addListener((message: RuntimeMessage, sender, sendResponse) => {
  if (!message || message.version !== MESSAGE_VERSION) {
    return;
  }

  if (message.type === 'CWPI_SNAPSHOT') {
    const tabId = sender.tab?.id;
    if (typeof tabId !== 'number') {
      return;
    }
    handleSnapshot(tabId, message);
    return;
  }

  if (message.type === 'CWPI_GET_STATE') {
    sendResponse(buildState(message.tabId));
    return;
  }

  if (message.type === 'CWPI_SET_UX') {
    uxEnabledCache = message.enabled;
    void setUxEnabled(uxEnabledCache);
    sendResponse({ ok: true });
    return;
  }

  if (message.type === 'CWPI_ENSURE_INJECTED') {
    armedTabs.add(message.tabId);
    void ensureInjected(message.tabId)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: String(error) }));
    return true;
  }

  if (message.type === 'CWPI_ENSURE_INJECTED_FRAME') {
    const tabId = sender.tab?.id;
    const frameId = sender.frameId;
    if (typeof tabId !== 'number' || typeof frameId !== 'number') {
      return;
    }
    void ensureInjectedFrame(tabId, frameId)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: String(error) }));
    return true;
  }
});

chrome.action.onClicked.addListener((tab) => {
  if (typeof tab.id === 'number') {
    armedTabs.add(tab.id);
    void ensureInjected(tab.id);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  tabState.delete(tabId);
  armedTabs.delete(tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'loading') {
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
