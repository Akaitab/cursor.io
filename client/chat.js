// Chat view. Every message is rendered with textContent. No HTML strings.

import { PROTOCOL } from "../shared/protocol.js";

const timeFormatter = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
});

function formatTime(timestamp) {
  try {
    return timeFormatter.format(new Date(timestamp));
  } catch {
    return "";
  }
}

function setTimeAttribute(element, timestamp) {
  try {
    const date = new Date(timestamp);
    if (!Number.isNaN(date.getTime())) element.dateTime = date.toISOString();
  } catch {
    // Ignore an invalid time. It is only a display detail.
  }
}

function buildMessageElement(message, youId) {
  const item = document.createElement("li");

  if (message.kind === "system") {
    item.className = "chat-item chat-item--system";
    const text = document.createElement("span");
    text.className = "chat-system-text";
    text.textContent = message.text;
    item.append(text);
    return item;
  }

  const ownMessage = message.playerId === youId;
  item.className = ownMessage ? "chat-item chat-item--own" : "chat-item";

  const meta = document.createElement("div");
  meta.className = "chat-item-meta";

  const author = document.createElement("span");
  author.className = "chat-author";
  author.textContent = ownMessage ? "You" : (message.nickname || "Player");

  const time = document.createElement("time");
  time.className = "chat-time";
  if (typeof message.at === "number") {
    setTimeAttribute(time, message.at);
    time.textContent = formatTime(message.at);
  }

  meta.append(author, time);

  const text = document.createElement("p");
  text.className = "chat-text";
  text.textContent = message.text;

  item.append(meta, text);
  return item;
}

export function createChatView({ list, form, input, sendButton, counter, errorElement, onSend }) {
  let enabled = true;
  let currentYouId = null;

  function syncControls() {
    const length = input.value.length;
    const overLimit = length > PROTOCOL.MAX_CHAT_LENGTH;

    counter.textContent = `${length} / ${PROTOCOL.MAX_CHAT_LENGTH}`;
    counter.classList.toggle("is-over", overLimit);

    input.disabled = !enabled;
    sendButton.disabled = !enabled || input.value.trim().length === 0 || overLimit;
  }

  function clearError() {
    errorElement.textContent = "";
  }

  function showError(text) {
    errorElement.textContent = text;
  }

  function render(messages, youId) {
    currentYouId = youId;
    const fragment = document.createDocumentFragment();
    for (const message of Array.isArray(messages) ? messages : []) {
      fragment.append(buildMessageElement(message, currentYouId));
    }
    list.replaceChildren(fragment);
    list.scrollTop = list.scrollHeight;
  }

  function append(message, youId) {
    currentYouId = youId;
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 90;
    const element = buildMessageElement(message, currentYouId);
    list.append(element);
    if (nearBottom || (message.kind === "chat" && message.playerId === currentYouId)) {
      list.scrollTop = list.scrollHeight;
    }
  }

  function setEnabled(value) {
    enabled = Boolean(value);
    syncControls();
  }

  input.addEventListener("input", () => {
    clearError();
    syncControls();
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!enabled) return;

    const text = input.value;
    if (text.trim().length === 0) return;

    const sent = onSend(text);
    if (sent) {
      input.value = "";
      clearError();
      syncControls();
    }
  });

  syncControls();

  return {
    render,
    append,
    setEnabled,
    showError,
    clearError,
    refresh() {
      syncControls();
    },
  };
}
