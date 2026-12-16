const production = require("./package.json").build;

module.exports = {
  ...production,
  forceCodeSigning: false,
  mac: {
    ...production.mac,
    identity: null,
    hardenedRuntime: false,
    notarize: false,
  },
};
