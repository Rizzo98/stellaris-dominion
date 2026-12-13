/* ============================================================
   TOAST — short-lived feedback message
   A turn resolves several things at once (a refusal, a battle, a raid). The
   queue keeps the earlier message from being overwritten before it is read;
   hideToast() clears both the visible message and anything waiting.
   ============================================================ */

let toastTimer = null;
let toastQueue = [];
const TOAST_QUEUE_LIMIT = 3;

function hideToast() {
  toastQueue = [];
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  if (els.toast) els.toast.classList.remove("show");
}

function showNextToast() {
  if (!els.toast) return;
  if (!toastQueue.length) {
    els.toast.classList.remove("show");
    toastTimer = null;
    return;
  }
  const message = toastQueue.shift();
  els.toast.textContent = message;
  els.toast.classList.add("show");
  toastTimer = setTimeout(function () {
    toastTimer = null;
    showNextToast();
  }, 2100);
}

function toast(message) {
  if (!els.toast) return;
  const text = String(message == null ? "" : message);
  if (!text) return;
  if (toastQueue[toastQueue.length - 1] === text) return;
  toastQueue.push(text);
  if (toastQueue.length > TOAST_QUEUE_LIMIT) toastQueue.shift();
  if (!toastTimer) showNextToast();
}
