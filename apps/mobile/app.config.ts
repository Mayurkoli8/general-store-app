import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Extends app.json. ALLOW_HTTP=1 is for local test builds only (talking to a dev server over http).
 * Builds given to users must use an https API and leave cleartext traffic disabled.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const allowHttp = process.env.ALLOW_HTTP === '1';
  // Web build (iPhone "Add to Home Screen" app) is served from https://<server>/web — see scripts/build-web.mjs.
  const web = process.env.WEB_BUILD === '1';
  return {
    ...(config as ExpoConfig),
    web: { ...(config.web ?? {}), output: 'single', bundler: 'metro', name: 'BSL Store', shortName: 'BSL Store' },
    ...(web ? { experiments: { ...(config.experiments ?? {}), baseUrl: '/web' } } : {}),
    plugins: [...(config.plugins ?? []), [
        'expo-build-properties',
        {
          android: {
            usesCleartextTraffic: allowHttp,
            // R8 shrinking stripped WorkManager's reflectively-created database (crash on launch). Keep code intact.
            enableMinifyInReleaseBuilds: false,
            enableShrinkResourcesInReleaseBuilds: false,
          },
        },
      ], './plugins/withReleaseSigning'],
  };
};
