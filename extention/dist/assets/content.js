const MESSAGE_VERSION = 1;
function isValidSnapshot(data) {
  if (!data || typeof data !== "object") {
    return false;
  }
  const msg = data;
  return msg.cwpi === true && msg.source === "cwpi-injected" && msg.version === MESSAGE_VERSION && msg.type === "CWPI_SNAPSHOT";
}
let runtimeSendMessage = null;
const initRuntimeSender = () => {
  var _a;
  try {
    if (((_a = chrome == null ? void 0 : chrome.runtime) == null ? void 0 : _a.id) && typeof chrome.runtime.sendMessage === "function") {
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
      type: "CWPI_ENSURE_INJECTED_FRAME",
      version: MESSAGE_VERSION
    });
  } catch {
  }
}
const handleMessage = (event) => {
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
    window.removeEventListener("message", handleMessage);
  }
};
window.addEventListener("message", handleMessage);
//# sourceMappingURL=content.js.map
