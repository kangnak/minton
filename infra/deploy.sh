#!/usr/bin/env bash
# Provisions the Azure resources and prints the deployment token used by CI.
#
#   ./infra/deploy.sh [resource-group] [location]
#
# Requires: az CLI, already logged in (`az login`).
#
# Microsoft and GitHub sign-in work out of the box on the Free plan. If Google
# sign-in has been enabled (`npm run google:enable`), this also needs a Google
# OAuth client; the secret is read from GOOGLE_CLIENT_SECRET or prompted for,
# so it never lands in a parameters file or your shell history.
set -euo pipefail

RESOURCE_GROUP="${1:-minton-rg}"
LOCATION="${2:-koreacentral}"
HERE="$(cd "$(dirname "$0")" && pwd)"
PARAMS="$HERE/main.parameters.json"
TEMPLATE="$HERE/main.bicep"

param() {
  python3 -c "
import json,sys
params = json.load(open('$PARAMS'))['parameters']
print(params.get('$1', {}).get('value', ''))
"
}

GOOGLE_ENABLED=$(param enableGoogleLogin)
EXTRA_PARAMS=()

if [[ "$GOOGLE_ENABLED" == "True" || "$GOOGLE_ENABLED" == "true" ]]; then
  CLIENT_ID=$(param googleClientId)
  if [[ -z "$CLIENT_ID" || "$CLIENT_ID" == REPLACE_WITH_* ]]; then
    echo "Google sign-in is enabled but googleClientId is not set in:" >&2
    echo "  $PARAMS" >&2
    echo "Create an OAuth client at https://console.cloud.google.com/apis/credentials" >&2
    echo "or run 'npm run google:disable' to deploy on the Free plan without it." >&2
    exit 1
  fi
  if [[ -z "${GOOGLE_CLIENT_SECRET:-}" ]]; then
    read -rsp "Google OAuth client secret: " GOOGLE_CLIENT_SECRET
    echo
  fi
  if [[ -z "$GOOGLE_CLIENT_SECRET" ]]; then
    echo "A Google client secret is required when Google sign-in is enabled." >&2
    exit 1
  fi
  EXTRA_PARAMS+=(--parameters "googleClientSecret=$GOOGLE_CLIENT_SECRET")
  echo "==> Google sign-in enabled — deploying on the Standard plan"
else
  echo "==> Microsoft and GitHub sign-in — deploying on the Free plan"
fi

echo "==> Resource group: $RESOURCE_GROUP ($LOCATION)"
az group create --name "$RESOURCE_GROUP" --location "$LOCATION" --output none

echo "==> Deploying infrastructure (this takes a few minutes)"
az deployment group create \
  --resource-group "$RESOURCE_GROUP" \
  --template-file "$TEMPLATE" \
  --parameters "@$PARAMS" \
  "${EXTRA_PARAMS[@]}" \
  --output none

output() {
  az deployment group show \
    --resource-group "$RESOURCE_GROUP" --name main \
    --query "properties.outputs.$1.value" -o tsv
}

SITE_NAME=$(output staticSiteName)
HOSTNAME=$(output staticSiteHostname)
REDIRECT=$(output googleRedirectUri)

cat <<SUMMARY

Static Web App : $SITE_NAME  ($(output staticSiteSku) plan)
URL            : https://$HOSTNAME
Sign-in with   : $(output signInProviders)
SUMMARY

if [[ -n "$REDIRECT" ]]; then
  cat <<GOOGLE

==> Finish the Google setup
Add this to your OAuth client's "Authorized redirect URIs":

    $REDIRECT
GOOGLE
fi

cat <<TOKEN

==> Deployment token (store as the AZURE_STATIC_WEB_APPS_API_TOKEN secret)
TOKEN

az staticwebapp secrets list \
  --name "$SITE_NAME" --resource-group "$RESOURCE_GROUP" \
  --query properties.apiKey -o tsv
