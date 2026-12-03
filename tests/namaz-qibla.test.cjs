const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createElement } = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const { Coordinates, Qibla } = require('adhan')
const {
  cardinalIndex, compassPoint, ORIENTATION_FRESH_MS, readDeviceOrientation, savedQiblaBearing,
} = require('@/features/namaz/utils/qiblaDirection')
const QiblaCompass = require('@/features/namaz/components/QiblaView/QiblaCompass').default
const prefsStore = require('@/features/namaz/store/prefsStore')

require.extensions['.css'] ??= () => {}
const QiblaView = require('@/features/namaz/components/QiblaView').default

const dhaka = { latitude: 23.8103, longitude: 90.4125, source: 'manual', city: 'Dhaka' }
const close = (actual, expected, tolerance = 0.000001) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `Expected ${actual} to be close to ${expected}`)

test('saved Dhaka bearing is about 277.57 degrees clockwise from true north, in the west sector', () => {
  const { status, bearing } = savedQiblaBearing(dhaka)
  assert.equal(status, 'calculated')
  close(bearing, 277.57, 0.01)
  close(bearing, Qibla(new Coordinates(dhaka.latitude, dhaka.longitude)), 0.01)
  assert.equal(cardinalIndex(bearing), 6)
  const ray = compassPoint(bearing, 1)
  assert.ok(ray.x < -0.99 && ray.y < 0, 'Dhaka ray points slightly north of west')
  assert.equal(savedQiblaBearing({ ...dhaka, source: 'device' }).bearing, bearing)
})

test('only configured, valid, unambiguous coordinates can produce a saved bearing', () => {
  for (const invalid of [null, undefined, { ...dhaka, source: 'fallback' }, { ...dhaka, source: undefined },
    { ...dhaka, latitude: NaN }, { ...dhaka, latitude: 91 }, { ...dhaka, longitude: -181 },
    { ...dhaka, longitude: Infinity }, { ...dhaka, longitude: '90.4125' }]) {
    assert.deepEqual(savedQiblaBearing(invalid), { status: 'missing' })
  }
  for (const [latitude, longitude] of [[21.422487, 39.826206], [-21.422487, -140.173794],
    [21.4225, 39.8262], [-21.4225, -140.1738], [90, 0], [-90, 10]]) {
    assert.deepEqual(savedQiblaBearing({ ...dhaka, latitude, longitude }), { status: 'ambiguous' })
  }
  assert.equal(savedQiblaBearing({ ...dhaka, latitude: 0, longitude: 0 }).status, 'calculated')
  assert.equal(savedQiblaBearing({ ...dhaka, latitude: 1, longitude: 39.826206 }).bearing, 0)
})

test('reported GPS uncertainty cannot overlap the Kaaba, its antipode or a geographic pole', () => {
  for (const [latitude, longitude] of [[21.425487, 39.826206], [-21.425487, -140.173794], [89.997, 10]]) {
    const fix = { source: 'device', latitude, longitude }
    assert.equal(savedQiblaBearing({ ...fix, accuracy: 50 }).status, 'calculated')
    assert.equal(savedQiblaBearing({ ...fix, accuracy: 500 }).status, 'ambiguous')
  }
  assert.equal(savedQiblaBearing({ ...dhaka, source: 'device', accuracy: NaN }).status, 'ambiguous')
})

test('north and all three quarter turns share the same SVG coordinates for labels and bearing ray', () => {
  const labels = ['N', 'E', 'S', 'W']
  const points = [[0, -1], [1, 0], [0, 1], [-1, 0]]
  for (const [index, label] of labels.entries()) {
    const bearing = index * 90
    const point = compassPoint(bearing, 1)
    close(point.x, points[index][0])
    close(point.y, points[index][1])
    assert.equal(cardinalIndex(bearing), index * 2)

    const html = renderToStaticMarkup(createElement(QiblaCompass, { bearing, labels }))
    const cardinals = [...html.matchAll(/class="qp-dial-label" x="([^"]+)" y="([^"]+)"[^>]*>([NESW])<\/text>/g)]
    const [, x, y] = cardinals.find(entry => entry[3] === label)
    const [, rayX, rayY] = html.match(/class="qp-dial-ray" x1="0" y1="0" x2="([^"]+)" y2="([^"]+)"/)
    close(Number(x) / 100, point.x)
    close(Number(y) / 100, point.y)
    close(Number(rayX) / 83, point.x)
    close(Number(rayY) / 83, point.y)
    assert.match(html, /aria-hidden="true" focusable="false"/)
  }
  assert.equal(cardinalIndex(359.9), 0)
})

const event = {
  type: 'deviceorientationabsolute', isTrusted: true, absolute: true,
  alpha: 0, beta: 0, gamma: 0, timeStamp: 2800,
}
const context = { now: 3000, since: 500, visible: true, screenAngle: 0, screenType: 'portrait-primary' }

test('only a second consistent absolute sample confirms orientation and alpha is counterclockwise', () => {
  for (const [alpha, expected] of [[0, 0], [270, 90], [180, 180], [90, 270]]) {
    const first = readDeviceOrientation({ ...event, alpha }, context, null)
    assert.deepEqual(first, { heading: expected, timeStamp: event.timeStamp, confirmed: false })
    const second = readDeviceOrientation({ ...event, alpha, timeStamp: 2900 }, context, first)
    assert.deepEqual(second, { heading: expected, timeStamp: 2900, confirmed: true })
  }
  const from359 = readDeviceOrientation({ ...event, alpha: 1 }, context, null)
  assert.equal(readDeviceOrientation({ ...event, alpha: 359, timeStamp: 2900 }, context, from359).confirmed, true)
  assert.equal(readDeviceOrientation({ ...event, alpha: 55, timeStamp: 2900 }, context, from359).confirmed, false)
})

test('relative, synthetic, incomplete, implausible and low-quality events do not qualify', () => {
  const first = readDeviceOrientation({ ...event, timeStamp: 2700 }, context, null)
  for (const invalid of [
    { type: 'deviceorientation' }, { absolute: false, webkitCompassHeading: 91 }, { isTrusted: false },
    { alpha: null }, { alpha: NaN }, { alpha: Infinity }, { alpha: '0' }, { alpha: -1 }, { alpha: 360 },
    { beta: null }, { beta: 180 }, { beta: 16 }, { gamma: null }, { gamma: -16 }, { gamma: NaN },
    { webkitCompassAccuracy: -1 }, { webkitCompassAccuracy: 25 }, { webkitCompassAccuracy: NaN },
  ]) {
    assert.equal(readDeviceOrientation({ ...event, ...invalid }, context, first), null, JSON.stringify(invalid))
  }
})

test('old, out-of-order, hidden or rotated screen samples cannot keep orientation live', () => {
  const first = readDeviceOrientation(event, context, null)
  assert.equal(readDeviceOrientation(event, context, first), null)
  assert.equal(readDeviceOrientation({ ...event, timeStamp: 2700 }, context, first), null)
  for (const timeStamp of [0, NaN, 500, context.now - ORIENTATION_FRESH_MS, context.now + 1]) {
    assert.equal(readDeviceOrientation({ ...event, timeStamp }, context, null), null)
  }
  for (const invalid of [{ visible: false }, { since: event.timeStamp }, { screenType: 'landscape-primary' },
    { screenType: undefined }, ...[90, 180, 270, undefined].map(screenAngle => ({ screenAngle }))]) {
    assert.equal(readDeviceOrientation(event, { ...context, ...invalid }, null), null)
  }
  const later = event.timeStamp + ORIENTATION_FRESH_MS
  assert.equal(readDeviceOrientation({ ...event, timeStamp: later }, { ...context, now: later }, first).confirmed, false)
})

test('the view offers a text fallback in both locales and never labels a saved GPS fix live', t => {
  let location = prefsStore.usePrefsStore.getInitialState().location
  t.mock.method(prefsStore, 'usePrefsStore', select => select({ location }))
  const render = (language, detecting = false) =>
    renderToStaticMarkup(createElement(QiblaView, { language, detecting, onConfigure: () => {} }))

  assert.match(render('en'), /Set a location to see the Qibla/)
  assert.match(render('en', true), /Waiting for a saved location/)
  assert.doesNotMatch(render('en'), /qp-dial|Check device orientation/)
  location = { ...dhaka, source: 'device' }
  const english = render('en')
  assert.match(english, /Calculated bearing to the Kaaba/)
  assert.match(english, /278°.*West/)
  assert.match(english, /Clockwise from true north/)
  assert.match(english, /Saved GPS location/)
  assert.match(english, /North-up diagram\. Not a device heading/)
  assert.match(english, /Sensor is off/)
  assert.doesNotMatch(english, /Live device orientation|<canvas/)
  assert.match(render('bn'), /lang="bn".*২৭৮°.*পশ্চিম/)

  location = { ...dhaka, latitude: 90 }
  assert.match(render('en'), /No unique bearing from this location/)
  assert.doesNotMatch(render('en'), /qp-dial|Check device orientation/)
})
