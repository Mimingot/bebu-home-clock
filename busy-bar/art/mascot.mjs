export function mascot(g, active, time, hasTotal) {
  const ink = '#245641', shell = '#39785f', light = '#69ad88';
  const face = '#fff9e9', pin = '#ee927d', cheek = '#f4b2a1', gold = '#f3c868';
  const beat = Math.floor(time * 3.5) % 8;
  const kickLeft = active && beat < 3;
  const kickRight = active && beat >= 4 && beat < 7;
  const hop = active && (beat === 1 || beat === 5);
  const ox = 3 + (kickRight ? 1 : 0);
  const oy = hop ? -1 : 0;
  const pt = (x, y, c) => g.p(ox + x, oy + y, c);
  const bar = (x, y, w, h, c) => g.rect(ox + x, oy + y, w, h, c);

  // Twin alarm bells and the forest-green bezel from the dashboard illustration.
  const pixels = [
    '                 ',
    '   LL       LL   ',
    '  LSSK     KSSL  ',
    ' SKKSSKKKKKSSKKS ',
    '    KLLLLLSSK    ',
    '   KLSFFFFFSSK   ',
    '  KLSFFFFFFFSSK  ',
    '  LSFFFFFFFFFSK  ',
    '  LSFFFFFFFFFSK  ',
    '  SSFFFFFFFFFSK  ',
    '  KSFFFFFFFFFSK  ',
    '   KSFFFFFFFSK   ',
    '    KSSSSSSSK    ',
    '      KKKKK      '
  ];
  const colors = {K: ink, S: shell, L: light, F: face};
  for (let y = 1; y < pixels.length; y++) {
    for (let x = 0; x < pixels[y].length; x++) {
      const c = colors[pixels[y][x]];
      if (c) pt(x, y, c);
    }
  }

  // Short outward feet; each foot kicks on a different beat.
  if (kickLeft) {
    bar(2, 12, 2, 1, light);
    bar(3, 13, 3, 1, shell);
  } else {
    pt(5, 13, shell);
    bar(3, 14, 3, 1, light);
  }
  if (kickRight) {
    bar(13, 12, 2, 1, light);
    bar(11, 13, 3, 1, shell);
  } else {
    pt(11, 13, shell);
    bar(11, 14, 3, 1, light);
  }

  // The hands, peach pin and blush are visible in both poses.
  bar(8, 5, 1, 3, ink);
  pt(9, 8, ink);
  pt(8, 7, pin);
  pt(4, 9, cheek);
  pt(12, 9, cheek);
  if (active) {
    pt(5, 8, ink);
    pt(11, 8, ink);
    pt(7, 9, ink);
    pt(10, 9, ink);
    bar(8, 10, 2, 1, ink);
    const flecks = [[1, 0, gold], [21, 3, pin], [15, 1, light], [0, 5, pin]];
    for (let i = 0; i < flecks.length; i++) {
      const [x, phase, c] = flecks[i];
      const fall = (Math.floor(time * 2.5) + phase) % 8;
      if (fall < 5) g.p(x + (fall >= 3 ? 1 : 0), fall, c);
    }
  } else {
    bar(5, 8, 2, 1, ink);
    bar(11, 8, 2, 1, ink);
    bar(8, 10, 2, 1, ink);
    const phase = Math.floor(time * 1.35) % 4;
    // One tiny, stepped Z drifts up as the next one appears beside its cheek.
    const z = (x, y, c) => {
      g.rect(x, y, 3, 1, c);
      g.p(x + 1, y + 1, c);
      g.rect(x, y + 2, 3, 1, c);
    };
    z(18 + Math.floor(phase / 2), 6 - phase, phase === 0 ? '#a49bb9' : '#d7d0e9');
    if (phase <= 2) z(20 + (phase === 2 ? 1 : 0), 2 - phase, phase === 2 ? '#8b83a1' : '#b5accf');
  }
}
