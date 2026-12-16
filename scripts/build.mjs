import { mkdir, copyFile } from 'node:fs/promises';

// Only ship browser assets. Keep functions, tests and old database scripts off the public site.
for (const dir of ['dist/assets', 'dist/cascade']) await mkdir(dir, {recursive:true});
const files = [
  'index.html', 'engine.js',
  ...['inter.woff2','inter-license.txt','mark.svg','words.js','tessdata-license.txt','share-az.png']
    .map(file => 'assets/' + file),
  ...['index.html','app.webmanifest','icon.png','icon-192.png','rules.js','hints.js','play.js',
      'records.js','leaderboard.js','scorecard.js','style.css','leaderboard.css'].map(file => 'cascade/' + file)
];
for (const file of files) await copyFile(file, 'dist/' + file);
