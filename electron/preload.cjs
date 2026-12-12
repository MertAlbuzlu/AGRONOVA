// Narrow bridge from the sandboxed page to the main-process Claude client (electron/claude.cjs).
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("agriAI", {
  test: () => ipcRenderer.invoke("ai:test"),
  setKey: (key) => ipcRenderer.invoke("ai:setKey", key),
  clearKey: () => ipcRenderer.invoke("ai:clearKey"),
  create: (params) => ipcRenderer.invoke("ai:create", params),
});
