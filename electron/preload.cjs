// Narrow bridge from the sandboxed page to the main-process Groq client (electron/groq.cjs).
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("agriAI", {
  test: () => ipcRenderer.invoke("ai:test"),
  setKey: (key) => ipcRenderer.invoke("ai:setKey", key),
  clearKey: () => ipcRenderer.invoke("ai:clearKey"),
  setModel: (model) => ipcRenderer.invoke("ai:setModel", model),
  generate: (body) => ipcRenderer.invoke("ai:generate", body),
});
// Data cache and preferences, kept in a file in the app's data folder (src/services/store.ts).
contextBridge.exposeInMainWorld("agriStore", {
  get: (key) => ipcRenderer.sendSync("store:get", key),
  set: (key, value) => ipcRenderer.send("store:set", key, value),
});
contextBridge.exposeInMainWorld("agriChats", {
  load: () => ipcRenderer.invoke("chats:load"),
  save: (json) => ipcRenderer.invoke("chats:save", json),
});
