const registration = require('../../../android/gmail-registration.json')

/** Validate public configuration, not an OAuth grant or signing certificate. */
function clientId(raw, platform, record = registration) {
  const value = typeof raw === 'string' ? raw.trim() : ''
  if (!value.startsWith(`${record.targetProject.number}-`) || !/^\d+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(value)
    || /-(example|placeholder)\.apps\./i.test(value)) return ''
  if (platform === 'android') return value === record.android.clientId ? value : ''
  return platform === 'web' && value === record.web.clientId && value !== record.android.clientId ? value : ''
}

module.exports = { registration, clientId }
