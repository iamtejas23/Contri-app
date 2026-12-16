#!/usr/bin/env bash
# Builds and publishes the official Contri APK from this machine.
#
#   bash scripts/release-android.sh build   vX.Y.Z   validate, build and verify; publishes nothing
#   bash scripts/release-android.sh publish vX.Y.Z   publish that exact file, then download and compare it
#
# Only the version tag is pushed. Pushing main also deploys the website, so that
# stays a separate decision.
set -Eeuo pipefail
trap 'echo "STOPPED at line $LINENO. Nothing further was done." >&2' ERR
die() { echo "STOPPED: $*" >&2; exit 1; }
step() { printf '\n==> %s\n' "$*"; }

cd "$(git rev-parse --show-toplevel)"
COMMAND="${1:-}"
TAG="${2:-}"
[[ "$COMMAND" =~ ^(build|publish)$ && "$TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] \
  || die "Usage: bash scripts/release-android.sh build|publish vX.Y.Z"
VERSION="${TAG#v}"
OUT="release-artifacts/$TAG"
APK="Contri-App-$TAG.apk"
SUMS="contri-$TAG-sha256.txt"
KEYSTORE="$HOME/.android/debug.keystore"
PREVIOUS_DIR="release-artifacts/previous-stable"

step "Checking the source and $TAG"
[[ -z "$(git status --porcelain)" ]] || die "Commit your changes first, so the tag matches what is built."
git fetch --quiet origin
[[ -z "$(git rev-list HEAD..origin/main)" ]] || die "origin/main has commits that are not in HEAD."
node scripts/check-version.mjs "$VERSION"
REMOTE_TAG="$(git ls-remote --tags origin "refs/tags/$TAG")"
[[ -z "$REMOTE_TAG" ]] || die "Tag $TAG is already on GitHub. Tags are never moved."
# Includes drafts, which "gh release view" can miss.
RELEASES="$(gh api --paginate "repos/{owner}/{repo}/releases" --jq '.[].tag_name')"
! grep -Fxq "$TAG" <<<"$RELEASES" || die "A release for $TAG already exists. Releases are never replaced."

previous_release() {
  PREVIOUS_TAG="$(gh api "repos/{owner}/{repo}/releases/latest" --jq .tag_name)"
  mkdir -p "$PREVIOUS_DIR/$PREVIOUS_TAG"
  gh release download "$PREVIOUS_TAG" --pattern "Contri-App-$PREVIOUS_TAG.apk" --dir "$PREVIOUS_DIR/$PREVIOUS_TAG" --skip-existing
  PREVIOUS_APK="$PREVIOUS_DIR/$PREVIOUS_TAG/Contri-App-$PREVIOUS_TAG.apk"
}

if [[ "$COMMAND" == build ]]; then
  [[ ! -e "$OUT" ]] || die "$OUT already exists. Move it away to build $TAG again."

  step "Checking the toolchain, signing key and app config"
  node scripts/check-toolchain.mjs
  # Gradle quietly creates a new debug key when this file is missing. Phones would
  # then refuse the update, so a missing or different key stops here.
  [[ -f "$KEYSTORE" ]] || die "The signing key $KEYSTORE is missing. Restore it from your backup; never create a new one."
  CERT="$(keytool -exportcert -keystore "$KEYSTORE" -storepass android -alias androiddebugkey | sha256sum | cut -d' ' -f1)"
  [[ "$CERT" == "$(node -p "require('./scripts/release-config.json').signingCertSha256")" ]] || die "The signing key is not the one used for earlier releases."
  [[ -s .env && -s android/app/google-services.json ]] || die ".env and android/app/google-services.json are both needed."
  # Either would override .env without anyone noticing.
  [[ -z "$(compgen -G '.env.*local' || true)" && ! -e .env.production ]] || die "Remove .env.local / .env.production: releases use .env only."

  step "Installing locked dependencies"
  npm ci
  npm audit --omit=dev --audit-level=moderate

  step "Lint and tests"
  npm run lint
  npm test

  step "Web build and Capacitor sync"
  npm run build
  npx --no-install cap sync android

  step "Gradle clean build"
  # Older APKs were kept inside the build folder, which clean deletes.
  if [[ -d android/app/build/outputs/apk/debug-previous ]]; then
    mkdir -p release-artifacts/previous-builds
    cp -a --update=none android/app/build/outputs/apk/debug-previous/. release-artifacts/previous-builds/
  fi
  (cd android && ./gradlew --no-daemon clean assembleDebug)
  [[ -z "$(git status --porcelain)" ]] || die "The build changed tracked files. Review and commit them, then build again."

  step "Verifying the APK"
  previous_release
  node scripts/verify-apk.mjs android/app/build/outputs/apk/debug/app-debug.apk --version "$VERSION" --previous "$PREVIOUS_APK"

  mkdir -p "$OUT"
  cp android/app/build/outputs/apk/debug/app-debug.apk "$OUT/$APK"
  (cd "$OUT" && sha256sum "$APK" > "$SUMS")
  git rev-parse HEAD > "$OUT/commit.txt"
  step "Ready: $OUT/$APK"
  cat "$OUT/$SUMS"
  exit 0
fi

step "Re-checking the built APK"
[[ -f "$OUT/$APK" && -f "$OUT/$SUMS" && -f "$OUT/commit.txt" ]] || die "Build $TAG first."
[[ "$(cat "$OUT/commit.txt")" == "$(git rev-parse HEAD)" ]] || die "The APK was built from another commit."
(cd "$OUT" && sha256sum -c "$SUMS")
previous_release
node scripts/verify-apk.mjs "$OUT/$APK" --version "$VERSION" --previous "$PREVIOUS_APK"

step "Pushing only the tag"
if git rev-parse -q --verify "refs/tags/$TAG" >/dev/null; then
  [[ "$(git rev-list -n 1 "$TAG")" == "$(git rev-parse HEAD)" ]] || die "Local tag $TAG points to another commit."
else
  git tag -a "$TAG" -m "Contri $TAG"
fi
git push origin "refs/tags/$TAG"

step "Uploading to a draft"
NOTES="$(mktemp)"
DOWNLOAD="$(mktemp -d)"
trap 'rm -rf "$NOTES" "$DOWNLOAD"' EXIT
node scripts/release-notes.mjs "$VERSION" "$(cut -d' ' -f1 "$OUT/$SUMS")" "$(stat -c %s "$OUT/$APK")" "$PREVIOUS_TAG" > "$NOTES"
gh release create "$TAG" "$OUT/$APK" "$OUT/$SUMS" --verify-tag --draft --title "Contri $TAG" --notes-file "$NOTES"
gh release download "$TAG" --dir "$DOWNLOAD/draft"
cmp "$OUT/$APK" "$DOWNLOAD/draft/$APK"
cmp "$OUT/$SUMS" "$DOWNLOAD/draft/$SUMS"

step "Publishing, then downloading it the way a user would"
gh release edit "$TAG" --draft=false --latest
URL="$(gh release view "$TAG" --json assets --jq ".assets[] | select(.name == \"$APK\") | .url")"
curl --fail --silent --show-error --location --retry 5 --retry-all-errors --output "$DOWNLOAD/$APK" "$URL"
cmp "$OUT/$APK" "$DOWNLOAD/$APK"
(cd "$DOWNLOAD" && sha256sum -c "$OLDPWD/$OUT/$SUMS")
[[ "$(gh api "repos/{owner}/{repo}/releases/latest" --jq .tag_name)" == "$TAG" ]] || die "$TAG is published, but GitHub does not show it as Latest."

step "Published: $(gh release view "$TAG" --json url --jq .url)"
echo "Local and downloaded APK are identical: $(stat -c %s "$OUT/$APK") and $(stat -c %s "$DOWNLOAD/$APK") bytes."
