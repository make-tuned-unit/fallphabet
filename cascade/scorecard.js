// Messaging apps decide where plain text wraps. The card keeps all 26
// positions aligned even at large text sizes, without any played words.
async function shareScorecard(game, heading, rank, url) {
  const canvas = document.createElement('canvas');
  canvas.width = 1560;
  canvas.height = 756;
  const ctx = canvas.getContext('2d');
  const ink = '#191917', paper = '#fcfbf8', muted = '#65665f';
  function label(text,x,y,font,color = ink,align = 'left') {
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.font = font;
    ctx.fillText(text,x,y);
  }
  function box(x,y,width,height,radius,color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x,y,width,height,radius);
    ctx.fill();
  }
  ctx.fillStyle = paper;
  ctx.fillRect(0,0,canvas.width,canvas.height);
  const logo = document.querySelector('h1 img');
  const showLogo = location.protocol !== 'file:' && logo?.naturalWidth;
  if (showLogo) ctx.drawImage(logo,78,54,100,100);
  label('Fallphabet',showLogo ? 197 : 78,133,'bold 94px Georgia, serif');
  label(heading,1482,121,'700 48px Inter, sans-serif',ink,'right');
  box(78,189,1404,3,1,'#d5d5cc');
  const totals = [[game.collected.length + '/26','Letters'],[game.score,'Points'],
    [game.words,'Words'],[game.chain + '×','Best chain']];
  totals.forEach(([value,title],i) => {
    const x = 78 + (i + .5) * 351;
    if (i) box(x - 177,251,3,146,1,'#d5d5cc');
    label(value,x,332,'780 97px Inter, sans-serif',i ? ink : '#076549','center');
    label(title,x,401,'560 40px Inter, sans-serif',muted,'center');
  });

  for (const [i,letter] of [...Cascade.AZ].entries()) {
    const x = 80 + 54 * i;
    const caught = game.collected.includes(letter);
    box(x,472,50,66,9,caught ? ink : '#c6c6be');
    box(x+3,475,44,57,6,caught ? '#98e0c2' : paper);
    if (caught) label(letter,x+25,516,'780 36px Inter, sans-serif',ink,'center');
  }
  box(78,600,1404,3,1,'#d5d5cc');
  label(rank || 'Catch all 26 in 90 seconds',78,697,'650 39px Inter, sans-serif');
  label('fallphabet.com',1482,697,'640 39px Inter, sans-serif',muted,'right');

  // Keep the native share call in the button's tap handler, before any await.
  const png = canvas.toDataURL('image/png');
  const bytes = Uint8Array.from(atob(png.split(',')[1]), c => c.charCodeAt(0));
  const date = new URL(url).searchParams.get('puzzle');
  const file = new File([bytes], 'Fallphabet-' + date + '.png', {type:'image/png'});
  const payload = {files:[file], text:url};
  if (navigator.share && navigator.canShare?.(payload)) {
    try { await navigator.share(payload); return ''; }
    catch (error) { if (error.name === 'AbortError') return ''; }
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href),30000);
  return 'Scorecard saved as an image.';
}
