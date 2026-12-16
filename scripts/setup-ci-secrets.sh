#!/usr/bin/env bash
# Puts what GitHub Actions needs to build official APKs into this repository's
# encrypted Actions secrets. Run by the maintainer, on the machine that has the key.
#
#   bash scripts/setup-ci-secrets.sh --dry-run   check everything, upload nothing
#   bash scripts/setup-ci-secrets.sh --upload    set the six secrets
#
# It never creates a signing key. It copies the existing one into a container with a
# strong random password, because ~/.android/debug.keystore uses the public Android
# default. The key and certificate stay the same, and the original is not changed.
set -Eeuo pipefail
umask 077
die() { echo "STOPPED: $*" >&2; exit 1; }
cd "$(dirname "${BASH_SOURCE[0]}")/.."
[[ "${1:-}" == --dry-run || "${1:-}" == --upload ]] || die "Use --dry-run or --upload."

KEYSTORE="$HOME/.android/debug.keystore"
[[ -f "$KEYSTORE" ]] || die "The signing key $KEYSTORE is missing. Restore it from your backup; never create a new one."
[[ -s .env && -s android/app/google-services.json ]] || die ".env and android/app/google-services.json are both needed."

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

ANDROID_KEYSTORE_PASSWORD="$(openssl rand -hex 32)"
ANDROID_KEY_PASSWORD="$ANDROID_KEYSTORE_PASSWORD" # PKCS12 uses one password for both.
ANDROID_KEY_ALIAS=contri-official-signing
export ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_PASSWORD ANDROID_KEY_ALIAS
keytool -importkeystore -noprompt \
  -srckeystore "$KEYSTORE" -srcstorepass android -srcalias androiddebugkey -srckeypass android \
  -destkeystore "$WORK/key.p12" -deststoretype PKCS12 -destalias "$ANDROID_KEY_ALIAS" \
  -deststorepass:env ANDROID_KEYSTORE_PASSWORD 2>/dev/null || die "The signing key could not be copied."

ANDROID_KEYSTORE_BASE64="$(base64 < "$WORK/key.p12" | tr -d '\n')"
# Only public client settings: everything here is readable inside the APK.
ANDROID_WEB_ENV_BASE64="$(grep '^VITE_' .env | base64 | tr -d '\n')"
ANDROID_GOOGLE_SERVICES_BASE64="$(base64 < android/app/google-services.json | tr -d '\n')"
export ANDROID_KEYSTORE_BASE64 ANDROID_WEB_ENV_BASE64 ANDROID_GOOGLE_SERVICES_BASE64

# The same checks CI runs, on the exact values that would be uploaded.
node scripts/ci-config.mjs signing "$WORK/check.p12"
node --input-type=module -e "
  import { decode, parseWebEnv, servicesProblems, webEnvProblems } from './scripts/ci-config.mjs'
  const read = (name) => decode(name, process.env[name]).toString('utf8')
  const env = parseWebEnv(read('ANDROID_WEB_ENV_BASE64'))
  const problems = [...webEnvProblems(env), ...servicesProblems(JSON.parse(read('ANDROID_GOOGLE_SERVICES_BASE64')), env)]
  if (problems.length) { console.error('REFUSED:\n- ' + problems.join('\n- ')); process.exit(1) }
  console.log('App configuration is complete and holds client settings only.')
"

SECRETS=(ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS ANDROID_KEY_PASSWORD ANDROID_WEB_ENV_BASE64 ANDROID_GOOGLE_SERVICES_BASE64)
if [[ "$1" == --dry-run ]]; then
  printf 'Ready to set, nothing uploaded:\n'; printf -- '- %s\n' "${SECRETS[@]}"
  exit 0
fi
REPO="$(gh repo view --json nameWithOwner --jq .nameWithOwner)"
for name in "${SECRETS[@]}"; do
  printf '%s' "${!name}" | gh secret set "$name" --app actions --repo "$REPO"
done
echo "All six secrets are set for $REPO. Keep your own backup of $KEYSTORE: GitHub never shows a secret again."
