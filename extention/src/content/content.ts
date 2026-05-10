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

function safeSendMessage(message: unknown): boolean {
  try {
    if (!chrome?.runtime?.id || typeof chrome.runtime.sendMessage !== 'function') {
      return false;
    }
    chrome.runtime.sendMessage(message, () => {
      try {
        void chrome.runtime.lastError;
      } catch {
      }
    });
    return true;
  } catch {
    return false;
  }
}

void safeSendMessage({
  type: 'CWPI_ENSURE_INJECTED_FRAME',
  version: MESSAGE_VERSION
});

const handleMessage = (event: MessageEvent) => {
  try {
    if (event.source !== window) {
      return;
    }

    if (!isValidSnapshot(event.data)) {
      return;
    }

    if (!safeSendMessage(event.data)) {
      window.removeEventListener('message', handleMessage);
    }
  } catch {
    window.removeEventListener('message', handleMessage);
  }
};

window.addEventListener('message', handleMessage);
