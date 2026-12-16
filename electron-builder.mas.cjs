const production = require("./package.json").build;

const provisioningProfile =
  process.env.JIDU_MAS_PROVISIONING_PROFILE || undefined;
const entitlements = "build/entitlements.mas.plist";
const entitlementsInherit = "build/entitlements.mas.inherit.plist";
const shared = {
  category: production.mac.category,
  icon: production.mac.icon,
  electronLanguages: production.mac.electronLanguages,
  entitlements,
  entitlementsInherit,
  provisioningProfile,
  hardenedRuntime: false,
  notarize: false,
  binaries: [
    "Contents/Resources/readhop-copy",
    "Contents/Resources/readhop-eject",
  ],
};

module.exports = {
  ...production,
  artifactName: "ReadHop-Mac-App-Store-${version}-${arch}.${ext}",
  extraResources: [
    {
      from: "build/bin/readhop-copy",
      to: "readhop-copy",
    },
    {
      from: "build/bin/readhop-eject",
      to: "readhop-eject",
    },
  ],
  mac: {
    ...production.mac,
    target: undefined,
    hardenedRuntime: false,
    notarize: false,
  },
  mas: {
    ...shared,
    identity: process.env.JIDU_MAS_DISTRIBUTION_IDENTITY || undefined,
  },
  masDev: {
    ...shared,
    identity: process.env.JIDU_MAS_DEVELOPMENT_IDENTITY || "Apple Development",
  },
};
