(function configurePressPlayAnalytics(global) {
  "use strict";

  const PROFILES = Object.freeze({
    development: Object.freeze({
      gaMeasurementId: "G-MTJ2B57SCM",
      gtmContainerId: "GTM-KKR3PN4",
    }),
    production: Object.freeze({
      gaMeasurementId: "G-87C1S5NE8H",
      gtmContainerId: "GTM-WMWMWQM",
    }),
  });

  const host = global.location.hostname;
  const environment =
    host === "event.pressplay.cc"
      ? "production"
      : host === "127.0.0.1" || host === "localhost"
        ? "development"
        : "disabled";
  const profile = PROFILES[environment];

  global.PPA_ANALYTICS_CONFIG = Object.freeze({
    environment,
    enabled: Boolean(profile),
    gaMeasurementId: profile?.gaMeasurementId || "",
    gtmContainerId: profile?.gtmContainerId || "",
    loadGoogleAnalyticsDirectly: true,
  });
})(globalThis);
