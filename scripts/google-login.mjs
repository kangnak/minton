#!/usr/bin/env node
/**
 * Switches Google sign-in on or off.
 *
 *   node scripts/google-login.mjs status
 *   node scripts/google-login.mjs enable
 *   node scripts/google-login.mjs disable
 *
 * Google is a *custom* OpenID Connect provider on Static Web Apps, which is a
 * Standard-plan feature — unlike Microsoft and GitHub, which are pre-configured
 * and work on the Free plan. Enabling it therefore changes both the site config
 * and the Bicep parameters, and moves the deployment to the Standard plan.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = join(root, 'web', 'public', 'staticwebapp.config.json');
const PARAMS = join(root, 'infra', 'main.parameters.json');

const GOOGLE_PROVIDER = {
  registration: {
    clientIdSettingName: 'GOOGLE_CLIENT_ID',
    clientCredential: { clientSecretSettingName: 'GOOGLE_CLIENT_SECRET' },
    openIdConnectConfiguration: {
      wellKnownOpenIdConfiguration: 'https://accounts.google.com/.well-known/openid-configuration',
    },
  },
  login: { nameClaimType: 'email', scopes: ['openid', 'profile', 'email'] },
};

const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const write = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

const isEnabled = (config) =>
  Boolean(config.auth?.identityProviders?.customOpenIdConnectProviders?.google);

function enable() {
  const config = read(CONFIG);
  config.auth = config.auth ?? {};
  config.auth.identityProviders = config.auth.identityProviders ?? {};
  config.auth.identityProviders.customOpenIdConnectProviders = {
    ...config.auth.identityProviders.customOpenIdConnectProviders,
    google: GOOGLE_PROVIDER,
  };
  write(CONFIG, config);

  const params = read(PARAMS);
  params.parameters.enableGoogleLogin = { value: true };
  params.parameters.staticSiteSku = { value: 'Standard' };
  params.parameters.googleClientId ??= { value: 'REPLACE_WITH_GOOGLE_CLIENT_ID' };
  write(PARAMS, params);

  const clientId = params.parameters.googleClientId.value;
  console.log('Google sign-in enabled.\n');
  console.log('Next steps:');
  if (String(clientId).startsWith('REPLACE_WITH_')) {
    console.log('  1. Create an OAuth client at https://console.cloud.google.com/apis/credentials');
    console.log('  2. Put its client ID in infra/main.parameters.json (googleClientId)');
    console.log('  3. export GOOGLE_CLIENT_SECRET=... && ./infra/deploy.sh');
  } else {
    console.log('  1. export GOOGLE_CLIENT_SECRET=... && ./infra/deploy.sh');
  }
  console.log('  Then add the redirect URI the deploy script prints to your OAuth client.\n');
  console.log('Note: this moves the site to the Standard plan ($9/month). Custom identity');
  console.log('providers are not available on the Free plan.');
}

function disable() {
  const config = read(CONFIG);
  const providers = config.auth?.identityProviders?.customOpenIdConnectProviders;
  if (providers) {
    delete providers.google;
    if (!Object.keys(providers).length) delete config.auth.identityProviders.customOpenIdConnectProviders;
    if (!Object.keys(config.auth.identityProviders).length) delete config.auth.identityProviders;
    if (!Object.keys(config.auth).length) delete config.auth;
  }
  write(CONFIG, config);

  const params = read(PARAMS);
  params.parameters.enableGoogleLogin = { value: false };
  params.parameters.staticSiteSku = { value: 'Free' };
  // Drop an unfilled placeholder so the parameters file stays tidy; a real
  // client ID is left in place in case Google is switched back on.
  if (String(params.parameters.googleClientId?.value ?? '').startsWith('REPLACE_WITH_')) {
    delete params.parameters.googleClientId;
  }
  write(PARAMS, params);

  console.log('Google sign-in disabled; back on the Free plan.');
  console.log('Microsoft and GitHub sign-in are unaffected.');
  console.log('Redeploy to apply: ./infra/deploy.sh');
}

function status() {
  const enabled = isEnabled(read(CONFIG));
  const params = read(PARAMS).parameters;
  console.log(`Google sign-in : ${enabled ? 'enabled' : 'disabled'}`);
  console.log(`Static Web Apps: ${params.staticSiteSku?.value ?? 'Free'} plan`);
  console.log('Always available: Microsoft (aad), GitHub');
}

const command = process.argv[2] ?? 'status';
const actions = { enable, disable, status };
if (!actions[command]) {
  console.error(`Usage: node scripts/google-login.mjs enable|disable|status`);
  process.exit(1);
}
actions[command]();
