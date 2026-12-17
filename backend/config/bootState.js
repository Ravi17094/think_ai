/*
 * Shared startup state (TC-001).
 *
 * server.js opens the HTTP port first and then loads the application and its
 * background services. This module records that progress so /api/health can
 * answer immediately (status "starting") and report each service as it comes
 * up. It must stay dependency-free so it loads instantly.
 */

const startedAt = Date.now();

const services = {
    http: "pending",               // TCP port accepting connections
    app: "pending",                // Express app + routes loaded
    sockets: "pending",            // Socket.IO namespaces attached
    notificationWorker: "pending", // background notification queue
};

let lastError = null;

function set(service, status) {
    services[service] = status;
}

function fail(service, error) {
    services[service] = "error";
    lastError = { service, message: error && error.message ? error.message : String(error) };
}

function isReady() {
    return services.http === "up" && services.app === "ready";
}

/** Health payload shared by the boot handler and the Express route. */
function health() {
    const failed = Object.values(services).includes("error");
    return {
        status: failed ? "error" : isReady() ? "healthy" : "starting",
        service: "think-ai-backend",
        ready: isReady(),
        uptimeMs: Date.now() - startedAt,
        services: { ...services },
        ...(lastError ? { error: lastError } : {}),
        timestamp: new Date().toISOString(),
    };
}

module.exports = { set, fail, isReady, health, startedAt };
