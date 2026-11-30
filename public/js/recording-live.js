(() => {
    const script = document.currentScript;
    const recordingId = script && script.dataset.recordingId;
    if (!recordingId || typeof io !== "function") return;

    const socket = io({ withCredentials: true });
    let connectedBefore = false;

    function setBadge(text) {
        const badge = document.querySelector("[data-live-badge]");
        if (!badge) return;
        badge.hidden = false;
        badge.textContent = text;
    }

    async function refresh(sections) {
        const response = await fetch(window.location.pathname, { credentials: "same-origin", headers: { Accept: "text/html" } });
        if (!response.ok) return;
        const next = new DOMParser().parseFromString(await response.text(), "text/html");
        for (const name of sections) {
            const current = document.querySelector(`[data-live="${name}"]`);
            const fresh = next.querySelector(`[data-live="${name}"]`);
            if (!current || !fresh) continue;
            current.innerHTML = fresh.innerHTML;
            current.classList.remove("live-flash");
            void current.offsetWidth;
            current.classList.add("live-flash");
        }
        setBadge(socket.connected ? "· en vivo" : "· sin conexión");
    }

    socket.on("connect", () => {
        socket.emit("recording:join", { recordingId }, (ack) => {
            setBadge(ack && ack.ok ? "· en vivo" : "· sin actualizaciones en vivo");
        });
        if (connectedBefore) refresh(["status", "meta", "audio", "transcription", "summaries"]);
        connectedBefore = true;
    });
    socket.on("disconnect", () => setBadge("· sin conexión"));
    socket.on("connect_error", () => setBadge("· sin conexión"));

    socket.on("recording:status", (event) => {
        if (event.recordingId === recordingId) refresh(["status", "meta", "transcription"]);
    });
    socket.on("summary:created", (event) => {
        if (event.recordingId === recordingId) refresh(["summaries"]);
    });
    socket.on("recording:file", (event) => {
        if (event.recordingId === recordingId) refresh(["status", "meta", "audio", "transcription"]);
    });
})();
