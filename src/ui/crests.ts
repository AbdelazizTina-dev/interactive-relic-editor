/* A crest per Nightfarer, built from many small leaf-shaped cuts like an engraving, then worn down. */
type G = CanvasRenderingContext2D
const blade = (g: G, x: number, y: number, a: number, len: number, w: number, bend = 0) => { // a: direction in degrees, 0 is up
  g.save(); g.translate(x, y); g.rotate(a * Math.PI / 180); g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-w, -len * .25, -w * .8 + bend, -len * .7, bend, -len); g.bezierCurveTo(w * .7 + bend * .6, -len * .6, w, -len * .22, 0, 0); g.fill(); g.restore();
};
const cutout = (g: G, fn: () => void) => { g.globalCompositeOperation = 'destination-out'; fn(); g.globalCompositeOperation = 'source-over'; };
const fill = (g: G, d: string) => g.fill(new Path2D(d)), line = (g: G, d: string, w: number) => { g.lineWidth = w; g.stroke(new Path2D(d)); };
export const crests: Record<string, (g: G) => void> = {
  Wylder(g) { // greatsword over a wolf's ruff
    for (const s of [-1, 1]) { for (let i = 0; i < 5; i++) blade(g, 24 + s * (5 + i * 1.2), 15 + i * 2.4, s * (142 + i * 7), 17 - i * .8, 1.9, s * 2.6); for (let i = 0; i < 3; i++) blade(g, 24 + s * 5, 17 - i, s * (112 - i * 26), 14 - i * 2.5, 1.7, s * 2.2); }
    cutout(g, () => fill(g, 'M19.6 8h8.8v40h-8.8z')); fill(g, 'M21.2 14h5.6l-.5 27.5L24 47.5l-2.3-6z'); cutout(g, () => line(g, 'M24 17v23', .8));
    fill(g, 'M12 11.5q12 3 24 0l1.5 2.8q-13.5 2.6-27 0z'); fill(g, 'M22.7 4h2.6l.6 8h-3.8z'); fill(g, 'M24 0l2.8 2.6L24 5.2l-2.8-2.6z');
  },
  Guardian(g) { // a raised wing in three rows of feathers
    for (let i = 0; i < 9; i++) blade(g, 17 + i * 1.5, 21 - i * .9, 200 - i * 14.5, 26 - i * .9, 2.4, 2.4);
    for (let i = 0; i < 7; i++) blade(g, 16 + i * 1.6, 18 - i, 192 - i * 16, 15, 2, 1.6);
    cutout(g, () => { for (let i = 0; i < 9; i++) line(g, `M${17 + i * 1.5} ${21 - i * .9}l${Math.sin((200 - i * 14.5) / 57.3) * 21} ${-Math.cos((200 - i * 14.5) / 57.3) * 21}`, .5); });
    fill(g, 'M7 24Q9 9 25 5q10-2 17-2-6 3-7 6 4-.5 7 .5-7 2.5-11 5-12 3-16 10-1 4-4 6-5-2-4-6.5z'); cutout(g, () => line(g, 'M10 23q4-10 20-14M12 26q4-7 14-11', .8));
  },
  Ironeye(g) { // drawn bow, arrow fletched with feathers
    line(g, 'M11 3q6 2 12 9.5 5.5 11.5 0 23Q17 43 11 45', 2.6); line(g, 'M11.5 3.5L6 24l5.5 20.5', .55); blade(g, 12, 6, -28, 8, 1.7, 2); blade(g, 12, 42, 208, 8, 1.7, -2);
    line(g, 'M4 24h34', 1.15); fill(g, 'M47 24l-10-4.5 2.8 4.5-2.8 4.5z'); for (const s of [-1, 1]) for (let i = 0; i < 4; i++) blade(g, 6 + i * 2.6, 24, s < 0 ? -52 : 232, 6.4, 1);
    cutout(g, () => line(g, 'M22 14q4 10 0 20', .5)); for (const s of [-1, 1]) for (let i = 0; i < 3; i++) blade(g, 24.5, 24 + s * (3 + i * 3.6), 90 + s * 22, 8 - i * 1.4, .9);
  },
  Duchess(g) { // curved dagger wrapped in ribbon and plume
    fill(g, 'M44 2q1 14-10 25-3 3-6.5 4.5l-4-4.5Q28 13 44 2z'); cutout(g, () => line(g, 'M41 7q-3 11-13.5 19.5', .75));
    fill(g, 'M17.5 24.5q3 .5 4.8 2.8l3.7 4q1.8 2.4 1.5 5-3-1-5-3l-3-3.5q-2-2.5-2-5.3z'); fill(g, 'M20 31.5l2.5 2.7L11 45q-3 1.5-4.5 0t0-4z'); cutout(g, () => line(g, 'M17 33l3 3M14 36l3 3M11 38.7l3 3', .7));
    for (let i = 0; i < 6; i++) blade(g, 17 - i * .6, 24 - i * .8, -78 + i * 15, 16 + (i % 3) * 2.5, 1.7, 2.6); for (let i = 0; i < 4; i++) blade(g, 28, 34, 92 + i * 17, 15 - i * 2, 1.4, -2.4);
  },
  Raider(g) { // great axe with flame-cut beards
    for (const s of [-1, 1]) { g.save(); g.translate(24, 0); g.scale(s, 1); fill(g, 'M2 8q8-1 14-6 7 7 6 15t-7 13q-5-7-13-8z'); cutout(g, () => { line(g, 'M16.5 5.5q4.5 5.5 4 11.5t-5 9.5', .8); for (let i = 0; i < 4; i++) blade(g, 3, 12 + i * 2.4, 62 + i * 18, 12, .9, 1.4); }); for (let i = 0; i < 3; i++) blade(g, 3, 23 + i * 3, 148 - i * 6, 11 - i * 2, 1.3, 1.8); g.restore(); }
    fill(g, 'M24 1l2 4v38l-2 4-2-4V5z'); cutout(g, () => line(g, 'M22 30l4 2.5M22 34l4 2.5M22 38l4 2.5', .7));
  },
  Revenant(g) { // lyre grown from antlers
    for (const s of [-1, 1]) { g.save(); g.translate(24, 0); g.scale(s, 1); line(g, 'M3 41q13-3 12-14T11 13q-1-6 4-10', 2.5); [[14.5, 22, 62, 8], [12.5, 16, 74, 9], [11.5, 11, 58, 9], [15, 28, 84, 7], [12, 9, -20, 7]].forEach(([x, y, a, l]) => blade(g, x!, y!, a!, l!, 1.3, 1.2)); blade(g, 6, 39, 118, 10, 1.6); g.restore(); }
    fill(g, 'M11.5 13.5q12.5 3.2 25 0l.4 2.4q-13 3.2-25.8 0z'); for (let i = -2; i < 3; i++) line(g, `M${24 + i * 3.2} 16v${22 - Math.abs(i) * 1.6}`, .65); fill(g, 'M17 38q7 4 14 0l-2 5.5-5 3.5-5-3.5z');
  },
  Recluse(g) { // tall crooked hat over strands of hair
    fill(g, 'M13 28Q15 13 26 6q6-4 14-3-5 1-6 5 3 1 4 4-4-1-5 1l3 15q-12 5-23 0z'); cutout(g, () => { line(g, 'M17 26q3-11 11-17M23 27.5q1-9 6-14M29 27.5q0-6 1.5-10', .75); });
    fill(g, 'M1 34q7-5 12-5 11 4 23 0 6 0 11 5-23 9-46 0z'); cutout(g, () => line(g, 'M6 34q18 5.5 36 0', .7)); for (let i = 0; i < 9; i++) blade(g, 11 + i * 3.2, 37 + Math.sin(i * .39) * 1.2, 196 - i * 4, 9.5 - Math.abs(i - 4) * .5, 1.3, (i % 2 ? 1 : -1) * 1.5);
  },
  Executor(g) { // curved blade through falling petals
    fill(g, 'M45 2q0 19-16 31l-4.5 3-2.3-3Q40 21 45 2z'); cutout(g, () => line(g, 'M43 9q-3 13-16.5 23.5', .6)); fill(g, 'M19 30q4 .5 6 3.2t2.5 6q-4-.5-6.2-3.3T19 30z'); fill(g, 'M20 36l2 2.5L9.5 47l-2.3-3z'); cutout(g, () => line(g, 'M17 37.5l2.5 3M13.5 40l2.5 3.2', .8));
    for (const [x, y, k] of [[14, 13, 1], [31, 41, .55], [29, 6, .42]] as [number, number, number][]) { for (let i = 0; i < 5; i++) { g.save(); g.translate(x, y); g.scale(k, k); blade(g, 0, 0, i * 72 + 12, 11.5, 4.3); cutout(g, () => line(g, `M0 0L${Math.sin((i * 72 + 12) / 57.3) * 7} ${-Math.cos((i * 72 + 12) / 57.3) * 7}`, .7)); g.restore(); } }
  },
  Scholar(g) { // open book, quill rising from it
    for (const s of [-1, 1]) { g.save(); g.translate(24, 0); g.scale(s, 1); fill(g, 'M1 24q8-6 21-4l1 19q-13-2-22 4z'); cutout(g, () => { for (let i = 0; i < 5; i++) line(g, `M4 ${27 + i * 3}q7-4 15.5-3`, .75); }); fill(g, 'M1 44.5q9-6 23-4l.3 1.7q-14-1.5-23.3 4z'); g.restore(); }
    cutout(g, () => fill(g, 'M21 26L38 0h8l-4 14-18 14z')); for (let i = 0; i < 8; i++) { blade(g, 26 + i * 1.7, 21 - i * 2.2, -14 + i * 4, 9.5 - i * .4, 1.3, 1.5); blade(g, 26 + i * 1.7, 21 - i * 2.2, 84 - i * 4, 8.5 - i * .4, 1.3, -1.5); } line(g, 'M22.5 28Q29 14 41 1.5', .9);
  },
  Undertaker(g) { // funeral hammer and lilies
    fill(g, 'M9 5l5-2h18l3 3 8 2.5-8 3-3 3H14l-5-2z'); cutout(g, () => { line(g, 'M14 4v10M17 4v10M31 4.5v9', .8); line(g, 'M20 9h8', 1); blade(g, 24, 13, 0, 8, 1); }); fill(g, 'M22 15h4l.7 28L24 47l-2.7-4z'); cutout(g, () => line(g, 'M21.5 30l5 3M21.5 34l5 3M21.5 38l5 3', .7));
    for (const s of [-1, 1]) { for (let i = 0; i < 5; i++) blade(g, 24 + s * 10, 31, s * (-38 + i * 30), 10.5, 1.8, s * 1.8); line(g, `M24 44q${s * 9}-2 ${s * 10}-14`, 1); blade(g, 24 + s * 5, 42, s * 74, 11, 1.6, -s * 2); }
  }
};
