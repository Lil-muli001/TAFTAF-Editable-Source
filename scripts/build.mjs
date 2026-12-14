import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=(name)=>readFile(path.join(root,name),'utf8');
const logoPath=path.join(root,'src/assets/taftaf-logo.webp');
const [template,html,theme,css,js,hosting,logo,counties,heroImage,appQr]=await Promise.all([
  read('worker/index.js'),read('src/index.html'),read('src/theme.css'),read('src/styles.css'),read('src/app.js'),read('.openai/hosting.json'),readFile(logoPath),read('src/counties.json'),readFile(path.join(root,'src/assets/taftaf-hero.webp')),readFile(path.join(root,'src/assets/taftaf-app-qr.png'))
]);
const assetPath=(name,ext,contents)=>`/assets/${name}-${createHash('sha256').update(contents).digest('hex').slice(0,16)}.${ext}`;
const heroPath=assetPath('taftaf-hero','webp',heroImage);
const countyCatalog=JSON.stringify(JSON.parse(counties));
const includeCounties=(source)=>source.replace('__COUNTY_CATALOG__',()=>countyCatalog);
const logoMime={'.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg'}[path.extname(logoPath).toLowerCase()];
if(!logoMime)throw new Error('The TAFTAF logo must be a WebP, PNG, or JPEG image.');
const logoUrl=assetPath('taftaf-logo','webp',logo);
const appScript=includeCounties(js)
  .replaceAll('__TAFTAF_LOGO_DATA__',logoUrl)
  .replace('__TAFTAF_APP_QR__',()=>`data:image/png;base64,${appQr.toString('base64')}`);
const appStyles=`${theme}\n${css.replace('__HERO_IMAGE_URL__',heroPath)}`;
const appPath=assetPath('taftaf-app','js',appScript);
const stylePath=assetPath('taftaf-style','css',appStyles);
const assets={
  [heroPath]:{type:'image/webp',data:heroImage.toString('base64'),binary:true},
  [logoUrl]:{type:logoMime,data:logo.toString('base64'),binary:true},
  [appPath]:{type:'text/javascript; charset=utf-8',data:appScript},
  [stylePath]:{type:'text/css; charset=utf-8',data:appStyles}
};
const page=html
  .replace('__TAFTAF_LOGO_URL__',logoUrl)
  .replace('./styles.css',stylePath)
  .replace('<script type="module" src="./app.js"></script>',`<script nonce="__NONCE__" src="${appPath}" defer></script>`);
if(page.includes('./styles.css')||page.includes('./app.js'))throw new Error('A browser asset reference was not packaged.');
const pageLiteral=JSON.stringify(page);
const worker=includeCounties(template)
  .replace('__APP_PAGE__',()=>pageLiteral)
  .replace('__PAGE_ASSETS__',()=>JSON.stringify(assets))
  .replace('__HERO_IMAGE_PATH__',()=>JSON.stringify(heroPath))
  .replace('__LOGO_IMAGE_PATH__',()=>JSON.stringify(logoUrl));
if(worker.includes('__APP_PAGE__'))throw new Error('A Worker build placeholder remains unresolved.');
const dist=path.join(root,'dist');
await rm(dist,{recursive:true,force:true});
await mkdir(path.join(dist,'server'),{recursive:true});
await mkdir(path.join(dist,'.openai'),{recursive:true});
await writeFile(path.join(dist,'server/index.js'),worker);
await writeFile(path.join(dist,'.openai/hosting.json'),hosting);
console.log('Built TAFTAF Worker at dist/server/index.js');
