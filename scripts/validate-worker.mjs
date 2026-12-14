import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source=await readFile(new URL('../dist/server/index.js',import.meta.url),'utf8');
const manifest=JSON.parse(await readFile(new URL('../dist/.openai/hosting.json',import.meta.url),'utf8'));
assert.equal(typeof manifest.project_id,'string');
assert.equal(manifest.d1,'DB');
assert.equal(manifest.r2,'BUCKET');
assert.equal(manifest.static,undefined);
assert.doesNotMatch(source,/__APP_PAGE__/);
assert.doesNotMatch(source,/__COUNTY_CATALOG__/);
const module=await import('../dist/server/index.js');
assert.equal(typeof module.default?.fetch,'function');
const origin='https://market.example';
const home=await module.default.fetch(new Request(origin),{});
assert.equal(home.status,200);
assert.match(home.headers.get('strict-transport-security'),/max-age=/);
const html=await home.text();
assert.match(html,/<link rel="canonical" href="https:\/\/market\.example\/">/);
assert.match(html,/<h1>Find it\. Own it\./);
for(const [path,type] of [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(js|css|webp))"/g)].map(([,path,extension])=>[path,{js:'javascript',css:'css',webp:'webp'}[extension]])){
  const asset=await module.default.fetch(new Request(origin+path),{});
  assert.equal(asset.status,200);
  assert.match(asset.headers.get('content-type'),new RegExp(type));
  assert.match(asset.headers.get('cache-control'),/immutable/);
}
const missing=await module.default.fetch(new Request(`${origin}/unavailable-page`),{});
assert.equal(missing.status,404);
assert.match(missing.headers.get('x-robots-tag'),/noindex/);
const staged=await module.default.fetch(new Request(origin),{SITE_NOINDEX:'true'});
assert.match(staged.headers.get('x-robots-tag'),/noindex/);
const robots=await module.default.fetch(new Request(`${origin}/robots.txt`),{PUBLIC_ORIGIN:'https://properties.example'});
assert.match(await robots.text(),/Sitemap: https:\/\/properties\.example\/sitemap\.xml/);
const paused=await module.default.fetch(new Request(`${origin}/api/contact`,{method:'POST'}),{WRITE_PAUSED:'true'});
assert.equal(paused.status,503);
assert.equal(paused.headers.get('retry-after'),'300');
console.log('Worker artifact is valid ESM and includes the TAFTAF D1 binding.');
