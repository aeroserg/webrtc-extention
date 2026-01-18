import { WindowSnapshotMessage } from "../injected/injected";

const MESSAGE_VERSION = 1 as const;


function isValidSnapshot(data: unknown): data is WindowSnapshotMessage {
  if (!data || typeof data !== 'object') {
    return false;
  }
  const msg = data as WindowSnapshotMessage;
  return (
    msg.cwpi === true &&
    msg.source === 'cwpi-injected' &&
    msg.version === MESSAGE_VERSION &&
    msg.type === 'CWPI_SNAPSHOT'
 );
}

let runtimeSendMessage: ((message: unknown, callback?: () => void) => void) | null = null;

const initRuntimeSender = () => {
  try {
    if (chrome?.runtime?.id && typeof chrome.runtime.sendMessage === 'function') {
      runtimeSendMessage = chrome.runtime.sendMessage.bind(chrome.runtime);
    }
  } catch {
    runtimeSendMessage = null;
  }
};

initRuntimeSender();

if (runtimeSendMessage) {
  try {
    runtimeSendMessage({
      type: 'CWPI_ENSURE_INJECTED_FRAME',
      version: MESSAGE_VERSION
    });
  } catch {
  }
}

const handleMessage = (event: MessageEvent) => {
  if (!runtimeSendMessage) {
    return;
  }

  try {
    if (event.source !== window) {
      return;
    }

    if (!isValidSnapshot(event.data)) {
      return;
    }

    runtimeSendMessage(event.data, () => {
      try {
        void chrome.runtime.lastError;
      } catch {
      }
    });
  } catch {
    runtimeSendMessage = null;
    window.removeEventListener('message', handleMessage);
  }
};

window.addEventListener('message', handleMessage);
