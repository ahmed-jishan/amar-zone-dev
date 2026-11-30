const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { PNG } = require('pngjs')

const root = path.resolve(__dirname, '..')
const src = path.join(root, 'android/app/src')
const res = path.join(src, 'main/res')
const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }

test('legacy and round icons preserve the supplied JPEG at all five densities', async () => {
  const sharp = require('sharp')
  const source = sharp(path.join(root, 'slogo.jpeg'))
  for (const [dir, density] of Object.entries(densities)) {
    const size = 48 * density
    const rgb = await source.clone().resize(size).removeAlpha().raw().toBuffer()
    for (const name of ['ic_launcher', 'ic_launcher_round']) {
      const icon = PNG.sync.read(fs.readFileSync(path.join(res, `mipmap-${dir}`, `${name}.png`)))
      assert.deepEqual([icon.width, icon.height], [size, size])
      const diagonal = Math.floor(size * 0.16)
      assert.equal(icon.data[4 * (diagonal * size + diagonal) + 3], name === 'ic_launcher' ? 255 : 0)
      let error = 0, opaque = 0
      for (let i = 0; i < size * size; i++) {
        if (icon.data[4 * i + 3] !== 255) continue
        for (let c = 0; c < 3; c++) error += Math.abs(icon.data[4 * i + c] - rgb[3 * i + c])
        opaque++
      }
      assert.ok(opaque > size * size / 2 && error / (3 * opaque) < 1, `${dir}/${name} differs from slogo.jpeg`)
    }
  }
})

test('adaptive foregrounds are transparent between strokes and inside the 66dp circular safe zone', () => {
  for (const [dir, density] of Object.entries(densities)) {
    const icon = PNG.sync.read(fs.readFileSync(path.join(res, `mipmap-${dir}/ic_launcher_foreground.png`)))
    const size = 108 * density
    assert.deepEqual([icon.width, icon.height], [size, size])
    const alpha = (x, y) => icon.data[4 * (y * size + x) + 3]
    assert.equal(alpha(size / 2, size / 2), 255)
    assert.equal(alpha(size / 2, 42 * density), 0)
    let maxRadius = 0
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (alpha(x, y)) maxRadius = Math.max(maxRadius, Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2))
      }
    }
    assert.ok(maxRadius > 25 * density && maxRadius <= 33 * density, `${dir}: radius ${maxRadius / density}dp`)
  }
})

test('the main and preview launchers resolve to these legacy mipmaps and adaptive layers', () => {
  const baseManifest = fs.readFileSync(path.join(src, 'main/AndroidManifest.xml'), 'utf8')
  for (const variant of ['main', 'preview']) {
    const overlay = path.join(src, variant, 'AndroidManifest.xml')
    const manifest = fs.existsSync(overlay) ? fs.readFileSync(overlay, 'utf8') : ''
    const resource = relative => {
      const override = path.join(src, variant, 'res', relative)
      return fs.readFileSync(fs.existsSync(override) ? override : path.join(res, relative), 'utf8')
    }
    for (const [attr, name] of [['icon', 'ic_launcher'], ['roundIcon', 'ic_launcher_round']]) {
      const ref = new RegExp(`\\bandroid:${attr}="([^"]+)"`)
      const value = [manifest, baseManifest].map(xml => xml.match(/<application\b[^>]*>/)?.[0].match(ref)?.[1]).find(Boolean)
      assert.equal(value, `@mipmap/${name}`)
      const layers = resource(`mipmap-anydpi-v26/${name}.xml`)
      assert.match(layers, /<background\s+android:drawable="@color\/ic_launcher_background"/)
      assert.match(layers, /<foreground\s+android:drawable="@mipmap\/ic_launcher_foreground"/)
    }
    assert.match(resource('values/ic_launcher_background.xml'), /<color name="ic_launcher_background">#[\da-f]{6}<\/color>/i)
  }
})
