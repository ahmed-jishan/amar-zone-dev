const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createElement } = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const { Coordinates, Qibla } = require('adhan')
const {
  cardinalIndex, compassPoint, compassQuality, followHeading, isFacingQibla, kaabaDistanceKm, normalizeDegrees,
  orientationMatrix, savedQiblaBearing, screenHeading, turnBetween,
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

const heading = (alpha, beta, gamma, angle) => screenHeading(orientationMatrix(alpha, beta, gamma), angle)
const near = (actual, expected, tolerance = 0.001) => assert.ok(Math.abs(turnBetween(expected, actual)) < tolerance, `Expected ${actual} to be close to ${expected}`)

test('heading is where the user faces, whether the phone lies flat, is tilted or is held upright', () => {
  for (const [alpha, expected] of [[0, 0], [270, 90], [180, 180], [90, 270], [82.43, 277.57]]) {
    for (const beta of [0, 20, 40, 44, 46, 60, 90]) near(heading(alpha, beta, 0), expected)
  }
  near(heading(0, 0, 30), 0) // Rolling a flat phone sideways does not turn it.
  // Turned a quarter left into landscape, the screen's top is the phone's right edge.
  near(heading(90, 0, 0, 90), 0)
  near(heading(270, 0, 0, 270), 0)
  near(heading(180, 0, 0, 180), 0)
})

test('incomplete or directionless samples never produce a heading', () => {
  assert.ok(Number.isNaN(screenHeading([])))
  assert.ok(Number.isNaN(heading(NaN, 0, 0)))
  // Standing on its side edge with the screen facing the sky line, neither axis lies on the horizon.
  assert.ok(Number.isNaN(screenHeading([1, 0, 0, 0, 0, 0, 0, 1, 1])))
})

test('turn guidance takes the short way and the dial never spins back across north', () => {
  assert.equal(turnBetween(350, 10), 20)
  assert.equal(turnBetween(10, 350), -20)
  assert.equal(turnBetween(0, 180), 180)
  assert.equal(turnBetween(725, 10), 5)
  let shown = followHeading(null, 350)
  for (let i = 0; i < 60; i++) {
    const next = followHeading(shown, 10)
    assert.ok(next >= shown && next <= 370)
    shown = next
  }
  close(normalizeDegrees(shown), 10, 0.1)
  assert.ok(followHeading(100, 101) - 100 < 0.3, 'Small jitter is damped')
  assert.ok(followHeading(100, 160) - 100 > 55, 'A real turn is followed at once')
})

test('alignment does not flicker, and bad magnetic readings are reported', () => {
  assert.equal(isFacingQibla(5, false), false)
  assert.equal(isFacingQibla(-4, false), true)
  assert.equal(isFacingQibla(6, true), true)
  assert.equal(isFacingQibla(8, true), false)
  assert.deepEqual([[3, 45], [-1, -1], [1, 45], [0, 45], [3, 120], [3, 5]].map(args => compassQuality(...args)),
    ['good', 'good', 'calibrate', 'calibrate', 'interference', 'interference'])
  close(kaabaDistanceKm(dhaka.latitude, dhaka.longitude), 5190, 60)
})

test('a live dial turns against the phone and keeps the Qibla marker on the Qibla', () => {
  const html = renderToStaticMarkup(createElement(QiblaCompass, { bearing: 278, heading: 278, facing: true, labels: ['N', 'E', 'S', 'W'] }))
  assert.match(html, /data-live="true" data-facing="true"/)
  assert.match(html, /class="qp-dial-rose" style="transform:rotate\(-278deg\)"/)
  assert.match(html, /qp-dial-pointer/)
  assert.doesNotMatch(renderToStaticMarkup(createElement(QiblaCompass, { bearing: 278, labels: ['N', 'E', 'S', 'W'] })), /qp-dial-pointer|data-live/)
})

test('the view offers a text fallback in both locales and never labels a saved GPS fix live', t => {
  let location = prefsStore.usePrefsStore.getInitialState().location
  t.mock.method(prefsStore, 'usePrefsStore', select => select({ location }))
  const render = (language, detecting = false) =>
    renderToStaticMarkup(createElement(QiblaView, { language, detecting, onConfigure: () => {} }))

  assert.match(render('en'), /Set a location to see the Qibla/)
  assert.match(render('en', true), /Waiting for a saved location/)
  assert.doesNotMatch(render('en'), /qp-dial|Starting the compass/)
  location = { ...dhaka, source: 'device' }
  const english = render('en')
  assert.match(english, /Calculated bearing to the Kaaba/)
  assert.match(english, /278°.*West/)
  assert.match(english, /Clockwise from true north/)
  assert.match(english, /Saved GPS location/)
  assert.match(english, /North-up diagram\. Not a device heading/)
  assert.match(english, /Starting the compass/)
  assert.match(english, /Distance to the Kaaba.*5,\d{3} km/)
  assert.doesNotMatch(english, /Live compass|You are facing|Turn (left|right)|<canvas/)
  assert.match(render('bn'), /lang="bn".*২৭৮°.*পশ্চিম/)

  location = { ...dhaka, latitude: 90 }
  assert.match(render('en'), /No unique bearing from this location/)
  assert.doesNotMatch(render('en'), /qp-dial|Starting the compass/)
})
