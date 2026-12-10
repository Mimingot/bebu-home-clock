// Pre-render the pixel artwork for the device's native animation player.
import { mkdirSync, writeFileSync } from 'node:fs';
import { encodeAnimation } from './encode-animation.mjs';
import { mascot } from './mascot.mjs';
import { ember } from './ember.mjs';
import { garden } from './garden.mjs';

const scenes = [
  { name: 'clock', draw: mascot, dim: '#648278', light: '#bcdcc4' },
  { name: 'ember', draw: ember, dim: '#937365', light: '#f4b889' },
  { name: 'garden', draw: garden, dim: '#65937c', light: '#bcdcc4' }
];

function nightSky(g, scene, time) {
  const stars = [[3,9], [8,3], [17,5], [20,2], [48,5], [55,9], [62,3], [68,7]];
  stars.forEach(([x, y], i) => {
    const glint = Math.floor(time / 1.6 + i) % 5 === 0;
    g.p(x, y, glint ? scene.light : scene.dim);
    if (glint && i % 2 === 0) {
      g.p(x - 1, y, scene.dim);
      g.p(x + 1, y, scene.dim);
      g.p(x, y - 1, scene.dim);
      g.p(x, y + 1, scene.dim);
    }
  });
  if (scene.name === 'clock') {
    const gold = '#e7b96b';
    g.rect(7, 1, 3, 1, gold);
    g.rect(6, 2, 2, 3, gold);
    g.rect(7, 5, 3, 1, gold);
    g.p(10, 4, gold);
  } else if (scene.name === 'ember') {
    for (const [x, y] of [[8,9], [58,8], [63,11]]) {
      for (let row = 0; row < 4; row++) g.rect(x - row, y + row, row * 2 + 1, 1, '#416656');
      g.rect(x, y + 4, 1, 2, '#66574b');
    }
  } else {
    for (const x of [5, 14, 52, 63]) {
      g.rect(x, 12, 1, 3, '#467861');
      g.p(x - 1, 12, '#76a483');
      g.p(x + 1, 11, '#76a483');
    }
  }
}

const output = new URL('../src/animations/', import.meta.url);
mkdirSync(output, { recursive: true });
const fps = 8;
const height = 16;
for (const scene of scenes) {
  for (const state of ['idle', 'total', 'active']) {
    const wide = state === 'idle';
    const width = wide ? 72 : 24;
    const frames = Array.from({ length: fps * 8 }, (_, i) => {
      const rgb = new Uint8Array(width * height * 3);
      const time = i / fps;
      let offset = 0;
      const canvas = {
        p(x, y, color) {
          const col = x + offset;
          if (col < 0 || col >= width || y < 0 || y >= height) return;
          const value = parseInt(color.slice(1), 16);
          const pos = (y * width + col) * 3;
          rgb[pos] = value >> 16;
          rgb[pos + 1] = value >> 8;
          rgb[pos + 2] = value;
        },
        rect(x, y, w, h, color) {
          for (let row = 0; row < h; row++) {
            for (let col = 0; col < w; col++) this.p(x + col, y + row, color);
          }
        }
      };
      if (wide) {
        nightSky(canvas, scene, time);
        offset = 24;
      }
      scene.draw(canvas, state === 'active', time, state === 'total');
      return rgb;
    });
    writeFileSync(new URL(scene.name + '-' + state + '.anim', output),
      encodeAnimation(width, height, frames, fps));
  }
}
