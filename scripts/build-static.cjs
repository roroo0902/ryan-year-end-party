'use strict';
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'gas','Index.html'),'utf8');
const bootstrap='<script id="bootstrap" type="application/json"><?!= bootstrapJson ?></script>';
if(source.split(bootstrap).length!==2)throw new Error('Expected exactly one Apps Script bootstrap template.');
if(!source.includes('<script data-app>'))throw new Error('App script marker missing.');
const output=source
  .replace('  <base target="_top">\n','')
  .replace(bootstrap,'<script id="bootstrap" type="application/json">{"token":""}</script>')
  .replace('<script data-app>','<script src="config.js?v=20261210-static-api-1"></script>\n<script data-app>');
if(/<\?!=|<iframe\b|location\.(?:replace|assign)\(/i.test(output))throw new Error('Static output must not contain server templates, iframes or navigation redirects.');
fs.writeFileSync(path.join(root,'index.html'),output);
console.log('Built static form from gas/Index.html; no embedded roster or credentials added.');
