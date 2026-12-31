(function configurePressPlayRuntime(global) {
  "use strict";

  const PRODUCTION_PROFILES = Object.freeze({
    "event.pressplay.cc": Object.freeze({
      environment: "production",
      gatewayOrigin: "https://event-gate.pressplay.cc",
      servicePrefixes: Object.freeze({ member: "/og" }),
    }),
  });

  const host = global.location.hostname;
  const productionProfile = PRODUCTION_PROFILES[host];
  const isLocal = host === "127.0.0.1" || host === "localhost";

  global.PPA_RUNTIME_CONFIG = Object.freeze(
    productionProfile ||
      (isLocal
        ? {
            environment: "development",
            gatewayOrigin: "http://127.0.0.1:8787",
            servicePrefixes: Object.freeze({ member: "/og" }),
          }
        : {
            environment: "unsupported",
            gatewayOrigin: "",
            servicePrefixes: Object.freeze({}),
          }),
  );
})(globalThis);
