// Render only the pattern of filled cells so the scorecard is safe to share.
async function scorecard(result) {
  const { dayNumber, isVertical, letterAt } = Fallphabet;
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext('2d');
  const ink = '#191917';
  const daily = result.mode === 'daily';

  function label(string, y, font) {
    ctx.textAlign = 'center';
    ctx.fillStyle = ink;
    ctx.font = font;
    ctx.fillText(string, 540, y, 840);
  }
  function box(x, y, w, h, radius, fill) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fill();
  }

  ctx.fillStyle = '#c5b1f6';
  ctx.fillRect(0, 0, 1080, 1350);
  let illustrated = false;
  // Files opened directly from disk may taint the canvas in some browsers.
  if (location.protocol !== 'file:') {
    try {
      const background = new Image(), title = new Image();
      background.src = 'assets/valley.webp';
      title.src = 'assets/fallphabet.webp';
      await Promise.all([background.decode(), title.decode()]);
      ctx.drawImage(background, -657, 0, 2394, 1350);
      ctx.drawImage(title, 130, 48, 820, 275);
      illustrated = true;
    } catch { /* Keep a plain card if the illustration is unavailable. */ }
  }
  if (!illustrated) label('Fallphabet', 220, 'bold 130px Georgia, serif');
  box(107, 345, 866, 814, 48, ink);
  box(111, 349, 858, 798, 44, '#fcfbf8');
  label(daily ? 'DAILY PUZZLE  #' + dayNumber(result.date) : 'ARCADE', 432, '700 35px Inter, sans-serif');
  label(result.score + ' pts', 565, 'bold 128px Georgia, serif');
  if (daily) {
    result.rows.forEach((row, r) => {
      for (let c = 0; c < 5; c++) {
        const fill = isVertical(result.bonuses, r, c) ? '#ffda65' : letterAt(row, c) ? '#99dfbf' : '#e3e2db';
        box(356 + c * 76, 625 + r * 76, 64, 64, 9, fill);
      }
    });
    const {across, time, down} = Fallphabet.totals(result);
    label(across + ' across · ' + down + ' down · ' + time + ' time', 1077, '650 38px Inter, sans-serif');
  } else {
    label(result.rows.length + ' words', 775, '700 80px Inter, sans-serif');
    label(result.chain + '× best chain', 922, '600 55px Inter, sans-serif');
  }
  box(228, 1200, 624, 88, 44, ink);
  ctx.fillStyle = '#fff';
  ctx.font = '650 38px Inter, sans-serif';
  ctx.fillText('Beat me at fallphabet.com', 540, 1258, 530);
  const link = document.createElement('a');
  link.download = 'fallphabet-' + (daily ? result.date : 'arcade') + '.png';
  link.href = canvas.toDataURL('image/png');
  link.click();
}
