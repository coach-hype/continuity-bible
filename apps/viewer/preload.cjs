/**
 * What this is: the small bridge between the window and the main process.
 * Why it exists: the window has no file access of its own. These seven calls are all it can ask for.
 * How to use it: the window calls window.bibler.<name>. Electron loads this file by itself.
 * Next step: a new call needs a handler of the same name in main.mjs.
 */
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("bibler", {
  state: () => ipcRenderer.invoke("state"),
  open: () => ipcRenderer.invoke("open"),
  judge: (file, verdict, note) => ipcRenderer.invoke("judge", { file, verdict, note }),
  check: () => ipcRenderer.invoke("check"),
  copy: (text) => ipcRenderer.invoke("copy", text),
  credit: () => ipcRenderer.invoke("credit"),
  onState: (fn) => ipcRenderer.on("state", (_, s) => fn(s)),
});
