const {sessionKey}=require("./api");
const {apiOrigin} = require("./config");

function watchScores(path, refresh) {
  let task;
  let stopped = false;
  let connected = false;
  let syncing = false;
  let dirty = false;
  let lastRefresh = Date.now();
  let retryAt = 0;
  let failures = 0;
  let handshakeTimer;
  let refreshTimer;

  function queueRefresh() {
    if (stopped || syncing || refreshTimer) return;
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      tick();
    },120);
  }

  function tick() {
    if (stopped) return;
    if (!task && typeof wx.connectSocket === "function" && /^https:\/\//.test(apiOrigin) && Date.now() >= retryAt) {
      const socket = wx.connectSocket({
        url:apiOrigin.replace(/^https:/,"wss:").replace(/\/$/,"")+"/ws"+path+"/scores",
        complete() {}
      });
      task = socket;
      const disconnect = () => {
        if (task !== socket) return;
        clearTimeout(handshakeTimer);
        connected = false;
        task = null;
        dirty = true;
        retryAt = Date.now()+Math.min(30000,2000*2**Math.min(failures++,4));
        socket.close();
        queueRefresh();
      };
      handshakeTimer=setTimeout(disconnect,6000);
      socket.onOpen(() => {
        if (task !== socket || stopped) return;
        socket.send({data:wx.getStorageSync(sessionKey),fail:()=>socket.close()});
      });
      socket.onMessage(({data}) => {
        if (task !== socket || stopped) return;
        if(data==="ready") {
          clearTimeout(handshakeTimer);
          connected=true;
        } else if (!connected || data!=="scores-changed") return;
        failures = 0;
        dirty = true;
        queueRefresh();
      });
      socket.onClose(disconnect);
      socket.onError(disconnect);
    }
    if (syncing || (!dirty && Date.now()-lastRefresh < (connected ? 8000 : 2000))) return;
    const pushed = dirty;
    dirty = false;
    syncing = true;
    let needsFollowup = false;
    Promise.resolve().then(() => refresh(pushed)).then(refreshed => {
      if (refreshed===false) {
        dirty = true;
        return;
      }
      if (dirty) needsFollowup = true;
    }).catch(() => { dirty = true; }).finally(() => {
      lastRefresh = Date.now();
      syncing = false;
      if (needsFollowup) queueRefresh();
    });
  }

  const timer = setInterval(tick,1800);
  tick();
  return () => {
    stopped = true;
    clearInterval(timer);
    clearTimeout(handshakeTimer);
    clearTimeout(refreshTimer);
    const oldTask = task;
    task = null;
    if (oldTask) oldTask.close();
  };
}

function versionedRefresh(readVersion, refresh) {
  let lastVersion;
  let lastFullRefresh = 0;
  let supportsVersion = true;

  return async pushed => {
    let version;
    if (supportsVersion) {
      try {
        const state = await readVersion();
        version = JSON.stringify(state);
      } catch (error) {
        if (error.status !== 404 && error.status !== 405) throw error;
        supportsVersion = false;
      }
    }
    if (supportsVersion && !pushed && version===lastVersion && Date.now()-lastFullRefresh<30000) return true;
    if (await refresh() === false) return false;
    lastVersion = version;
    lastFullRefresh = Date.now();
    return true;
  };
}

module.exports = {watchScores, versionedRefresh};
