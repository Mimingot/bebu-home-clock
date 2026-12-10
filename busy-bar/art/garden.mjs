export function garden(g, active, time, hasTotal) {
  const ink = "#254438";
  const stem = "#5C9978";
  const sage = "#87B79A";
  const mint = "#BCDCC4";
  const sun = "#F3C868";
  const cream = "#FFF4C6";
  const peach = "#EE927D";
  const pollen = "#CA8842";
  const lavender = "#D7D0E9";
  const phase = ((time % 4) + 4) % 4;

  function stamp(x, y, rows, colors) {
    for (let row = 0; row < rows.length; row++) {
      for (let col = 0; col < rows[row].length; col++) {
        const color = colors[rows[row][col]];
        if (color) g.p(x + col, y + row, color);
      }
    }
  }

  // Two fleshy leaves, with mint along the edge nearest the light.
  g.rect(8, 8, 2, 7, stem);
  g.rect(8, 14, 4, 1, sage);
  stamp(2, 10, ["MMs....", ".mMss..", "..ssMss", "....sss"], { M: mint, m: sage, s: stem });
  stamp(10, 10, ["....mm", "..mMms", ".mMss.", "sss..."], { M: mint, m: sage, s: stem });
  g.rect(4, 15, 11, 1, "#467861");
  g.p(15, 15, sage);
  g.p(2, 15, "#467861");

  if (active) {
    // Eight cream petals around the golden disk. The lower edges are warm in shadow.
    stamp(2, 0, [
      ".....yy......",
      "..yc.ycc.cy..",
      ".yccycccyccy.",
      "..yccyyyccy..",
      ".yycyoOOOycy.",
      "ycccoOSOSOccy",
      ".yycoOOOOocyy",
      "...ycyooycy..",
      "..yccyccyccy.",
      "..cy.ycc.yc..",
      ".....yy......"
    ], { y: sun, c: cream, o: pollen, O: "#F7B154", S: ink });

    const hoverX = phase >= 1 && phase < 3 ? 16 : 17;
    const hoverY = phase >= 0.75 && phase < 2.5 ? 2 : 3;
    const raisedWing = Math.floor(time * 4) % 2 === 0;
    if (raisedWing) {
      stamp(hoverX + 2, hoverY - 2, ["ml.", ".lm"], { m: mint, l: "#E7F1E3" });
    } else {
      g.rect(hoverX + 3, hoverY - 1, 3, 1, mint);
    }
    stamp(hoverX, hoverY, [".ygoy.", "sygoys", ".ygo.."], {
      y: sun, g: "#62583C", o: "#FFD98B", s: "#9A7F4B"
    });
    // A grain of pollen leaves the bee as it approaches the flower.
    if (phase >= 1.5 && phase < 2.75) {
      g.p(hoverX - 1, hoverY + 3 + Math.floor((phase - 1.5) * 2), sun);
    }
  } else {
    // The furled flower hangs from a crook in its stem, closed eyelid on the coral petal.
    g.rect(8, 4, 2, 5, sage);
    g.rect(7, 3, 3, 1, mint);
    stamp(1, 4, [
      "..mmms...",
      ".msccms..",
      ".cCcPcms.",
      "cCccPPc..",
      "cCciicP..",
      ".cCccPP..",
      "..ccPP...",
      "...c....."
    ], { m: mint, s: stem, c: peach, C: "#FFD4BB", P: "#C8776D", i: ink });

    // A crescent with an open right edge. Its outline stays still as the dew catches light.
    stamp(17, 0, [".lll.", "ll...", "lc...", "lcl..", ".ccll", "..ll."], { l: lavender, c: "#FFF4D8" });
    const lit = phase >= 1 && phase < 2;
    g.p(14, 4, lit ? cream : "#80968F");
    g.p(21, 9, lit ? "#80968F" : mint);
    g.p(15, 11, phase < 1 ? "#FFFDF8" : "#98C8BD");
    if (hasTotal) g.p(17, 14, sage);
  }
}
