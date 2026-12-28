#!/bin/sh
# Builds an unsigned IPA for sideloading with SideStore or AltStore, which re-sign it with the
# user's Apple ID. Usage: sh apps/client/scripts/build-ipa.sh
set -eu
cd "$(dirname "$0")/.."
export LANG=en_US.UTF-8

pnpm exec expo prebuild --platform ios --clean --no-install
(cd ios && pod install)

ARCHIVE="build/Forkcast.xcarchive"
rm -rf build dist
xcodebuild -workspace ios/Forkcast.xcworkspace -scheme Forkcast -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$ARCHIVE" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" archive

mkdir -p build/ipa/Payload dist
APP="build/ipa/Payload/Forkcast.app"
cp -R "$ARCHIVE/Products/Applications/Forkcast.app" build/ipa/Payload/

# Sideloaders read the entitlements from the binaries when they re-sign. Without this ad-hoc
# signature the app group is dropped and the share extension cannot reach the app.
codesign --force --sign - --entitlements ios/ShareExtension/ShareExtension.entitlements "$APP/PlugIns/ShareExtension.appex"
codesign --force --sign - --entitlements ios/Forkcast/Forkcast.entitlements "$APP"

(cd build/ipa && zip -qry ../../dist/Forkcast-unsigned.ipa Payload)
echo "IPA: $(pwd)/dist/Forkcast-unsigned.ipa"
