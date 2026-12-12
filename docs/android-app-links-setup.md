# Android App Links deployment setup

The app-link statement is served by `api/assetlinks.js`, and `vercel.json` rewrites `/.well-known/assetlinks.json` to that handler before the SPA fallback. The handler returns the Digital Asset Links JSON with `Content-Type: application/json; charset=utf-8` only when it has at least one configured certificate fingerprint; without one it fails closed with HTTP 503.

Before deploying this code, configure the Vercel environment variable `ANDROID_APP_LINK_SHA256_CERT_FINGERPRINTS` for the intended deployment. Set it to the SHA-256 fingerprint of the **Play App Signing certificate** from Play Console → App integrity. For multiple active signing certificates, provide comma-separated fingerprints. Do not use a debug certificate. An upload-key fingerprint alone is not sufficient when Play App Signing signs the installed app with a different certificate.

Both `join.contri.cloudgrains.com` and the legacy `contri-app.vercel.app` host must continue to route to this Vercel project for the rewrite to apply. After a separately approved deployment, verify each host returns HTTP 200, `application/json`, and the configured package `com.contriapp.mobile` fingerprint. Android will verify each host independently.

This repository does not contain a release keystore or a Play App Signing certificate fingerprint, and the local Android signing environment is not configured. The actual association cannot be completed or verified until the Play certificate fingerprint is obtained and the Vercel environment variable is configured.
