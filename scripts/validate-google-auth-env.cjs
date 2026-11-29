const { loadEnvConfig } = require('@next/env')
const { registration, clientId } = require('../src/lib/sync/googleProject.cjs')

function configErrors(web, android, requireAndroid, record = registration) {
  const { targetProject, android: official } = record
  const problems = []
  if (web && !clientId(web, 'web', record)) problems.push(`NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID must be the registered Web client from ${targetProject.id}, not another client or secret.`)
  if (android || requireAndroid) {
    const prefix = official.clientId.split('-')[0]
    if (prefix !== targetProject.number) {
      problems.push(`Production registration for ${official.packageName}: client ID prefix ${prefix} does not match the supplied project ${targetProject.id} (${targetProject.number}). Confirm the project for this exact client in Google Cloud Console; do not edit the ID prefix.`)
    } else if (!android) {
      problems.push('The production registration is recorded but no Android ID is active. Set NEXT_PUBLIC_GOOGLE_ANDROID_CLIENT_ID for the connected build.')
    }
    if (android && android !== official.clientId) problems.push('NEXT_PUBLIC_GOOGLE_ANDROID_CLIENT_ID must be the exact registered Android client, not a Web client, preview client or project number.')
    else if (android && prefix === targetProject.number && !clientId(android, 'android', record)) problems.push('Invalid production Android OAuth client ID.')
  }
  return problems
}

if (require.main === module) {
  loadEnvConfig(process.cwd(), process.argv.includes('--dev'))
  const web = (process.env.NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID || '').trim()
  const android = (process.env.NEXT_PUBLIC_GOOGLE_ANDROID_CLIENT_ID || '').trim()
  const problems = configErrors(web, android, process.argv.includes('--require-android'))
  if (problems.length) {
    console.error(problems.join('\n'))
    console.error(`Check https://console.cloud.google.com/auth/clients?project=${registration.targetProject.id}`)
    process.exitCode = 1
  } else if (!android && !web) {
    console.log('Local-only build: Google Drive and Gmail connections are not configured.')
  } else {
    console.log(`OAuth configuration for ${registration.targetProject.id}: official Android Gmail ${android ? 'configured' : 'off'}; browser Gmail/Drive ${web ? 'configured' : 'off'}; Android Drive ${web && android ? 'configured' : 'off'}.`)
    console.log('Local configuration check only. Google API enablement, test-user access, installed signer and live consent are not verified.')
  }
}

module.exports = { configErrors }
