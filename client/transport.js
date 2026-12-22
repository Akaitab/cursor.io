// The one transport implementation used by the browser.
// This is the only frontend file that creates a WebSocket.
//
// Transport interface used by the room controller:
//   connect()
//   send(message)          -> boolean
//   onOpen(handler)
//   onMessage(handler)     -> unsubscribe
//   onClose(handler)       -> unsubscribe
//   onError(handler)       -> unsubscribe
//   disconnect(code, reason)
//   isOpen()
//
// A future phone-host transport can implement the same methods with a
// different network layer. Room code only talks to this interface.

export function createWebSocketTransport(url, options = {}) {
  const WebSocketImpl = options.WebSocket || globalThis.WebSocket;

  let socket = null;
  const listeners = {
    open: [],
    message: [],
    close: [],
    error: [],
  };

  function on(type, handler) {
    if (typeof handler !== "function") throw new TypeError("Handler must be a function.");
    listeners[type].push(handler);
    return () => {
      const index = listeners[type].indexOf(handler);
      if (index !== -1) listeners[type].splice(index, 1);
    };
  }

  function emit(type, payload) {
    for (const handler of [...listeners[type]]) handler(payload);
  }

  return {
    connect() {
      if (socket) return;

      if (!WebSocketImpl) {
        queueMicrotask(() => {
          emit("error", new Error("WebSockets are not supported in this browser."));
          emit("close", { code: 1006, reason: "WebSockets are not supported.", wasClean: false });
        });
        return;
      }

      let ws;
      try {
        ws = new WebSocketImpl(url);
      } catch (error) {
        queueMicrotask(() => {
          emit("error", error);
          emit("close", { code: 1006, reason: "Could not open the connection.", wasClean: false });
        });
        return;
      }
      socket = ws;

      ws.addEventListener("open", () => {
        if (socket !== ws) return;
        emit("open", {});
      });

      ws.addEventListener("message", (event) => {
        if (socket !== ws) return;
        if (typeof event.data !== "string") return;
        let message;
        try {
          message = JSON.parse(event.data);
        } catch {
          emit("error", new Error("The server sent invalid JSON."));
          return;
        }
        emit("message", message);
      });

      ws.addEventListener("error", () => {
        if (socket !== ws) return;
        emit("error", new Error("Connection error."));
      });

      ws.addEventListener("close", (event) => {
        if (socket !== ws) return;
        socket = null;
        emit("close", {
          code: Number.isFinite(event.code) ? event.code : 1006,
          reason: typeof event.reason === "string" ? event.reason : "",
          wasClean: Boolean(event.wasClean),
        });
      });
    },

    send(message) {
      if (!socket || socket.readyState !== 1) return false;
      try {
        socket.send(JSON.stringify(message));
        return true;
      } catch {
        return false;
      }
    },

    onOpen(handler) {
      return on("open", handler);
    },

    onMessage(handler) {
      return on("message", handler);
    },

    onClose(handler) {
      return on("close", handler);
    },

    onError(handler) {
      return on("error", handler);
    },

    disconnect(code = 1000, reason = "") {
      const ws = socket;
      if (!ws) return;
      socket = null;
      try {
        ws.close(code, reason);
      } catch {
        // The socket may still be connecting. The close event is ignored
        // because socket no longer points at this instance.
      }
    },

    isOpen() {
      return Boolean(socket && socket.readyState === 1);
    },

    get url() {
      return url;
    },
  };
}
