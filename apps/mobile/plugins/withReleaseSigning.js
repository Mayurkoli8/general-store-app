/**
 * Signs release builds with the provider's own upload key when MM_UPLOAD_* Gradle properties are given
 * (see scripts/build-android-apk.ps1). Without them it falls back to the debug key, so local test builds still work.
 * Keeping this in a config plugin means it survives `expo prebuild` (android/ is generated, never hand-edited).
 */
const { withAppBuildGradle } = require('expo/config-plugins');

const SIGNING = `
        release {
            if (project.hasProperty('MM_UPLOAD_STORE_FILE')) {
                storeFile file(MM_UPLOAD_STORE_FILE)
                storePassword MM_UPLOAD_STORE_PASSWORD
                keyAlias MM_UPLOAD_KEY_ALIAS
                keyPassword MM_UPLOAD_KEY_PASSWORD
            }
        }`;

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let g = cfg.modResults.contents;
    if (!g.includes('MM_UPLOAD_STORE_FILE')) {
      g = g.replace(/(signingConfigs \{\s*debug \{[^}]*\})/, `$1${SIGNING}`);
      g = g.replace(
        /(release \{\s*\/\/ Caution![^\n]*\n[^\n]*\n\s*)signingConfig signingConfigs\.debug/,
        "$1signingConfig project.hasProperty('MM_UPLOAD_STORE_FILE') ? signingConfigs.release : signingConfigs.debug",
      );
      if (!g.includes("signingConfigs.release : signingConfigs.debug")) {
        throw new Error('withReleaseSigning: build.gradle template changed; update the plugin');
      }
    }
    cfg.modResults.contents = g;
    return cfg;
  });
};
