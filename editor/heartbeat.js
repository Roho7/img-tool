// Chrome slows timers in a hidden window to as little as one a minute, and the server
// exits 15 s after the last /api/version request. A worker's timers keep their pace,
// so the poll is clocked from here.
setInterval(() => postMessage(0), 500);
