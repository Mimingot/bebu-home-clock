export function ember(g, active, time, hasTotal) {
  // Coral shell, apricot flame, and the same deep-green eyes as the web mascot.
  var palette = {
    r:'#ce6957', o:'#ff9866', y:'#f3c868', f:'#fff2bd', i:'#254438',
    p:'#ec8882', e:'#885455', a:'#ae7670', c:'#e9a083', n:'#786074',
    l:'#d7d0e9', t:'#85554c', w:'#bd8067', b:'#684b4a', h:'#efb483'
  };
  function stamp(x, y, rows) {
    for (var j = 0; j < rows.length; j++) {
      for (var k = 0; k < rows[j].length; k++) {
        var color = palette[rows[j][k]];
        if (color) g.p(x+k, y+j, color);
      }
    }
  }
  // Two split logs, including their elliptical cut ends.
  stamp(3, 12, [
    'wwt..........wttt',
    'whhwwtt..ttwwhhwb',
    '.whbttwwwhhwwtbb.',
    '..bbbttttttbbb...'
  ]);
  if (active) {
    var frame = Math.floor(time * 3) % 4;
    var crowns = [
      ['........r......','.......ro.....r','......roy....rr','..r..royo...ror','..orroyyo..roo.','..ooyyfyorrroo.'],
      ['.......r.......','.......or......','......roy.....r','..r..royo....ro','..orroroyo..roo','..ooyyfyorrroo.'],
      ['......r........','......or.......','......royr...r.','....r.royo...or','...roroyyorrroo','..rooyfyorrroo.'],
      ['...............','.......or......','......roy...r..','.....royo...or.','...rrooyy..roo.','..rooyfyorrroo.']
    ];
    stamp(4, 0, crowns[frame]);
    stamp(4, 6, [
      '.royyffyyooooo.',
      'rooyyfffyyyyoor',
      'royyffffffyyyor',
      'royyiffffifyyor',
      'royyiffffifyyo.',
      '.rypffiffiffpo.',
      '..oyfffiiiffyr.',
      '...royyyyyorr..'
    ]);
    var spark = Math.floor(time*4) % 6;
    var sx = [2,2,1,2,2,3][spark];
    g.p(sx,7-spark,spark < 3 ? palette.o : palette.y);
    g.p(20+((spark+1)%3),6-((spark+3)%6),spark%2 ? palette.y : palette.r);
    if (spark < 2) g.p(21,9-spark,palette.o);
  } else {
    // The inside of the crescent is transparent, as is the night sky.
    stamp(1, 0, ['..lll','.ll..','ll...','ll...','.lll.','..lll']);
    var phase = Math.floor(time) % 4;
    g.p(19,2,phase === 2 ? palette.l : palette.n);
    g.p(22,6,palette.n);
    if (phase === 2) { g.p(19,1,palette.n); g.p(19,3,palette.n); }
    var rise = time % 3 < 1 ? 1 : 0;
    stamp(6, 5 + rise, [
      '......e.....',
      '.....ea..e..',
      '..e.eac.ea..',
      '.eaeeccraa..',
      '.eaccccccae.',
      'eaccccccccae',
      'eaccicccicce',
      '.eaiiccciiar',
      '..eacciiace.'
    ]);
    // A slow wisp coils away as the embers breathe.
    g.p(13,3-rise,palette.n);
    g.p(14,2-rise,palette.n);
  }
}
