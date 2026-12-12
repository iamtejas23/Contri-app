import process from 'node:process'

const fingerprintPattern = /^(?:[A-Fa-f0-9]{2}:){31}[A-Fa-f0-9]{2}$/

const readFingerprints = () => [...new Set(
  String(process.env.ANDROID_APP_LINK_SHA256_CERT_FINGERPRINTS || '')
    .split(',')
    .map((value) => value.trim().toUpperCase())
    .filter((value) => fingerprintPattern.test(value)),
)]

export default function handler(request, response) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'public, max-age=300')

  const fingerprints = readFingerprints()
  if (!fingerprints.length) {
    return response.status(503).json({ error: 'Android App Links signing fingerprints are not configured.' })
  }

  return response.status(200).json([{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: {
      namespace: 'android_app',
      package_name: 'com.contriapp.mobile',
      sha256_cert_fingerprints: fingerprints,
    },
  }])
}
