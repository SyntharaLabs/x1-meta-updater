import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const root=new URL('../',import.meta.url);
const text=path=>readFile(new URL(path,root),'utf8');

test('beginner UI presents a guided, accurate X1 metadata update workflow',async()=>{
  const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
  assert.match(html,/Update your X1 token image\./);
  assert.match(html,/Upload a new image to IPFS and write its metadata URI to X1 Mainnet\./);
  assert.match(html,/class="progress-rail"/);
  assert.doesNotMatch(html,/Workspace preview/i);
  assert.match(html,/<span class="preview-chip"><i><\/i> X1 Mainnet<\/span>/);
  for(const label of ['Find token','Verify authority','Choose image'])assert.match(html,new RegExp(label));
  assert.match(html,/Review &amp; update/);
  for(const label of ['Finalized authority check','Public IPFS storage','One metadata instruction','Finalized on-chain readback'])assert.match(html,new RegExp(label));
  assert.match(html,/Upload authorization/);assert.match(html,/does not change the blockchain/);
  assert.match(html,/Metadata transaction/);assert.match(html,/writes the new IPFS metadata URI to X1 Mainnet/);
  assert.match(html,/Current token image/);assert.match(html,/Proposed token image/);
  assert.match(html,/Network<\/dt><dd>X1 Mainnet/);assert.match(html,/Token transfer<\/dt><dd>None/);
  assert.match(html,/Review update in X1 Wallet/);
});

test('beginner UI combines X1 Ninja discovery with direct on-chain metadata updates',async()=>{
  const [html,app,css,search]=await Promise.all([
    text('index.html'),text('src/app.js'),text('src/style.css'),text('src/token-search.js'),
  ]);
  assert.match(html,/X1 Meta Updater/);
  assert.match(html,/<span class="preview-chip"><i><\/i> X1 Mainnet<\/span>/);
  assert.doesNotMatch(html,/Workspace preview/);
  assert.doesNotMatch(html,/Local candidate/i);
  assert.match(html,/name="color-scheme" content="dark"/);assert.match(html,/Update your X1 token image/);
  assert.match(html,/From the X1 Ninja index/);assert.match(html,/id="token-suggestions"/);
  assert.match(html,/id="primary-workflow" class="primary-workflow liquid-glass" hidden/);
  assert.match(html,/Connect the update wallet/);assert.match(html,/Choose the new image/);assert.match(html,/upload the fitted image and generated token JSON to public IPFS/);
  assert.match(html,/Verify ownership &amp; upload to IPFS/);assert.match(html,/verification message/);
  assert.match(html,/Review update in X1 Wallet/);assert.match(html,/One metadata instruction/);assert.match(html,/View verified chain details/);
  assert.match(html,/X1 Ninja is used only to find indexed tokens/);
  for(const url of [
    'https://x1bench.vercel.app',
    'https://moltlab.vercel.app',
    'https://synthara-ai.vercel.app',
    'https://x1bees.vercel.app',
  ])assert.match(html,new RegExp(`href="${url.replaceAll('.','\\.')}"`));
  assert.match(html,/aria-label="X1 ecosystem websites"/);
  assert.doesNotMatch(html,/Continue on X1 Ninja|href="https:\/\/x1\.ninja\/profile\/submit|Sign & submit image/);
  const htmlWithoutFooter=html.replace(/<footer[\s\S]*?<\/footer>/,'');
  assert.doesNotMatch(htmlWithoutFooter,/BEE|BEES|bee/i);assert.doesNotMatch(app,/BEE|BEES|bee/i);
  assert.match(css,/\.current-logo,\.image-preview\{[^}]*aspect-ratio:1/);
  assert.match(css,/\.image-preview img\{[^}]*object-fit:contain/);
  assert.match(css,/backdrop-filter:blur/);assert.match(css,/-apple-system/);assert.match(css,/\.hero-orbit/);
  for(const id of ['token-search','search-token','connect-wallet','token-select','catalog-status','wallet-state','logo-file','upload-ipfs','sign','profile-receipt'])assert.match(html,new RegExp(`id="${id}"`));
  assert.match(app,/fetchOnchainMetadataProfile/);assert.match(app,/buildMetadataUpdateTransaction/);assert.match(app,/connectX1Wallet/);assert.match(app,/queryTokenIndex/);
  assert.match(app,/simulateTransaction/);assert.match(app,/signAndSendX1Transaction/);assert.match(app,/getSignatureStatuses/);
  assert.match(app,/https:\/\/x1bench\.vercel\.app\/#\$\{encodeURIComponent\(signature\)\}/);
  assert.doesNotMatch(app,/explorer\.mainnet\.x1\.xyz\/tx/);
  assert.match(app,/normalizeTokenImage/);assert.match(app,/const normalized=await normalizeTokenImage/);assert.match(app,/if\(sequence!==imageSequence\)return;selectedFile=normalized/);
  assert.match(html,/automatically center it on a square token canvas/);
  assert.match(app,/verifyAuthorityAndUpload\(\{provider:walletProvider,wallet:wallet\.address,mint:selected\.mint,file:selectedFile\}\)/);
  assert.match(app,/verifyAuthorityAndUpload/);assert.match(app,/profileUnchanged/);
  assert.doesNotMatch(app,/fetchProfileReference|checkProfileEligibility|signProfileOwnership|submitProfileImageUpdate|\/api\/profile-update/);
  assert.match(search,/\/api\/tokens\?/);assert.doesNotMatch(app,/indexMint\([^)]*DEFAULT|\nvoid indexMint/);
  const vite=await text('vite.config.js');assert.match(vite,/publicDir\s*:\s*false/);
});
