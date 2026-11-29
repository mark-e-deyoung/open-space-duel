// Run-specific exact-artifact qualification is not part of the canonical default test discovery.
module.exports = { ...require('./playwright.config.cjs'), testMatch: '**/exact-candidate-menu.rdte.cjs' };
