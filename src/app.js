import {createSolanaRpc} from '@solana/kit';
import {X1_CONFIG,buildMetadataUpdateTransaction} from './updater.js';
import {fetchOnchainMetadataProfile,upsertCatalogEntry} from './catalog.js';
import {queryTokenIndex,mergeTokenChoices,rankTokenChoices} from './token-search.js';
import {getX1WalletProvider,connectX1Wallet,signAndSendX1Transaction,classifyAccountChange} from './wallet.js';
import {checkedImageFile,verifyAuthorityAndUpload} from './image-upload.js';
import {normalizeTokenImage} from './image-normalize.js';
import {safeUrlText} from './url-display.js';

const byId=id=>document.getElementById(id);
const rpc=createSolanaRpc(X1_CONFIG.rpcUrl);
const CATALOG_KEY='x1-meta-updater.catalog.v3';
let catalog=loadCatalog(),searchResults=[],initialSuggestions=[];
let wallet=null,walletProvider=null,selected=null,currentDocument=null,proposedDocument=null,selectedFile=null,previewObjectUrl=null;
let searchTimer=null,searchSequence=0,profileSequence=0,imageSequence=0;

const elements={
  mint:byId('mint'),authority:byId('authority'),program:byId('program'),metadataAccount:byId('metadata-account'),visual:byId('token-visual'),
  selectedToken:byId('selected-token'),selectedAddress:byId('selected-address'),updateMethod:byId('update-method'),
  workflow:byId('primary-workflow'),suggestions:byId('token-suggestions'),title:byId('selected-title'),lead:byId('selected-lead'),
  search:byId('token-search'),searchButton:byId('search-token'),select:byId('token-select'),catalogStatus:byId('catalog-status'),
  currentLogoImage:byId('current-logo-image'),currentLogoPlaceholder:byId('current-logo-placeholder'),currentMetadataTitle:byId('current-metadata-title'),currentMetadataCopy:byId('current-metadata-copy'),
  connectButton:byId('connect-wallet'),walletState:byId('wallet-state'),
  logoFile:byId('logo-file'),uploadIpfs:byId('upload-ipfs'),uriStatus:byId('uri-status'),logoPreview:byId('logo-preview'),newImagePlaceholder:byId('new-image-placeholder'),
  sign:byId('sign'),reviewCopy:byId('review-copy'),uploadReview:byId('upload-review'),oldUri:byId('old-uri'),newUri:byId('new-uri'),
  receipt:byId('profile-receipt'),receiptLabel:byId('receipt-label'),receiptTitle:byId('receipt-title'),receiptMessage:byId('receipt-message'),receiptId:byId('receipt-id'),receiptLink:byId('receipt-link'),
  progress:[...document.querySelectorAll('[data-progress]')],
};

function loadCatalog(){try{const value=JSON.parse(localStorage.getItem(CATALOG_KEY)||'[]');return Array.isArray(value)?value:[]}catch{return []}}
function saveCatalog(){try{localStorage.setItem(CATALOG_KEY,JSON.stringify(catalog))}catch{}}
function short(value){return value?`${value.slice(0,6)}…${value.slice(-4)}`:'—'}
function looksLikeAddress(value){return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(String(value||'').trim())}
function setStatus(element,message,kind=''){element.textContent=message;element.dataset.kind=kind}
function setCatalogStatus(message,kind=''){setStatus(elements.catalogStatus,message,kind)}
function choices(){return mergeTokenChoices(searchResults,catalog)}

function renderCatalog(preferredMint=selected?.mint||''){
  const entries=rankTokenChoices(choices(),elements.search.value);
  elements.select.replaceChildren(new Option(entries.length?'Choose a matching token':'Start typing to find your token',''));
  elements.suggestions.replaceChildren();
  for(const entry of entries)elements.select.add(new Option(`${entry.symbol} — ${entry.name} (${short(entry.mint)})`,entry.mint));
  for(const entry of entries.slice(0,12)){
    const button=document.createElement('button');button.type='button';button.className='token-option';button.dataset.mint=entry.mint;
    button.setAttribute('role','option');button.setAttribute('aria-selected',String(entry.mint===preferredMint));
    const mark=document.createElement('span');mark.className='option-mark';mark.textContent=String(entry.symbol||'X1').slice(0,4).toUpperCase();
    const copy=document.createElement('span');copy.className='option-copy';
    const name=document.createElement('strong');name.textContent=`${entry.symbol} — ${entry.name}`;
    const code=document.createElement('code');code.textContent=`Mint ${short(entry.mint)}`;copy.append(name,code);
    const choose=document.createElement('span');choose.className='option-arrow';choose.textContent='Select';button.append(mark,copy,choose);
    button.addEventListener('click',async()=>{elements.select.value=entry.mint;await indexMint(entry.mint,{announce:true})});
    elements.suggestions.append(button);
  }
  elements.suggestions.hidden=entries.length===0;
  if(entries.some(entry=>entry.mint===preferredMint))elements.select.value=preferredMint;
}

function checkedHttpsUrl(value,label){
  if(typeof value!=='string'||value.length<12||value.length>500)throw new Error(`${label} length is invalid`);
  let parsed;try{parsed=new URL(value)}catch{throw new Error(`${label} is invalid`)}
  if(parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.hash)throw new Error(`${label} must be a plain HTTPS URL`);
  return parsed.href;
}

async function fetchMetadataDocument(uri){
  const canonical=checkedHttpsUrl(uri,'Metadata URL');
  const response=await fetch(`/api/metadata-preview?uri=${encodeURIComponent(canonical)}`,{cache:'no-store',headers:{accept:'application/json'}});
  let data;try{data=await response.json()}catch{throw new Error('Metadata preview service returned an invalid response')}
  if(!response.ok)throw new Error(data?.error||`Metadata preview returned HTTP ${response.status}`);
  if(!data||Array.isArray(data)||typeof data!=='object')throw new Error('Metadata preview response is invalid');
  return Object.freeze({
    uri:checkedHttpsUrl(data.uri,'Metadata URL'),
    imageUrl:checkedHttpsUrl(data.imageUrl,'Image URL'),
    name:String(data.name||''),symbol:String(data.symbol||''),
  });
}

function setImage(image,placeholder,url){
  image.hidden=true;placeholder.hidden=false;image.removeAttribute('src');
  if(!url)return;
  image.onload=()=>{image.hidden=false;placeholder.hidden=true};
  image.onerror=()=>{image.hidden=true;placeholder.hidden=false};
  image.src=url;
}

function resetReceipt(){
  elements.receipt.hidden=true;elements.receiptMessage.textContent='';elements.receiptId.textContent='';elements.receiptLink.textContent='';elements.receiptLink.removeAttribute('href');
}

function resetProposal(){
  imageSequence+=1;proposedDocument=null;selectedFile=null;if(previewObjectUrl){URL.revokeObjectURL(previewObjectUrl);previewObjectUrl=null}
  elements.logoFile.value='';setImage(elements.logoPreview,elements.newImagePlaceholder,null);
  elements.uploadReview.hidden=true;elements.oldUri.textContent='';elements.newUri.textContent='';
  setStatus(elements.uriStatus,'Choose an image. Nothing uploads until the authority signs the verification message.');
}

function canUpdate(){return Boolean(selected&&wallet?.address===selected.updateAuthority&&proposedDocument&&proposedDocument.uri!==selected.uri)}
function progressStep(){
  if(!selected)return 1;
  if(wallet?.address!==selected.updateAuthority)return 2;
  if(!proposedDocument)return 3;
  return 4;
}
function refreshProgress(){
  const active=progressStep();
  for(const item of elements.progress){
    const step=Number(item.dataset.progress);item.classList.toggle('is-active',step===active);item.classList.toggle('is-complete',step<active);
    if(step===active)item.setAttribute('aria-current','step');else item.removeAttribute('aria-current');
  }
}
function refreshReview(){
  if(!selected)return;
  elements.authority.textContent=selected.updateAuthority;
  const authorized=wallet?.address===selected.updateAuthority;
  elements.sign.disabled=!canUpdate();
  elements.uploadIpfs.disabled=!(authorized&&selectedFile&&!proposedDocument);
  elements.uploadReview.hidden=!proposedDocument;
  elements.oldUri.textContent=safeUrlText(selected.uri);elements.newUri.textContent=safeUrlText(proposedDocument?.uri);
  if(!wallet)elements.reviewCopy.textContent='Connect the live metadata update authority.';
  else if(!authorized)elements.reviewCopy.textContent='This wallet is not the selected token’s metadata update authority.';
  else if(!proposedDocument)elements.reviewCopy.textContent=selectedFile?'Sign the ownership message and upload this image to IPFS.':'Choose the new image to continue.';
  else if(proposedDocument.uri===selected.uri)elements.reviewCopy.textContent='The new metadata URL is the same as the current on-chain URL.';
  else elements.reviewCopy.textContent=`One ${selected.metadataKind==='metaplex-v1'?'Metaplex UpdateV1':'Token-2022 URI update'} instruction will replace only the metadata URI.`;
  refreshProgress();
}

function updateWalletMessage(){
  if(!selected)return;
  const authorized=wallet?.address===selected.updateAuthority;
  if(!wallet){
    elements.lead.textContent='On-chain metadata verified. Connect its update authority below.';
    setStatus(elements.walletState,`Required authority: ${short(selected.updateAuthority)}.`);
  }else if(authorized){
    elements.lead.textContent='This wallet address matches the live metadata update authority.';
    setStatus(elements.walletState,`Connected: ${short(wallet.address)}. A verification signature is still required before IPFS upload.`,'valid');
  }else{
    elements.lead.textContent='The connected wallet cannot update this token.';
    setStatus(elements.walletState,`Connected: ${short(wallet.address)}. Required: ${short(selected.updateAuthority)}.`,'invalid');
  }
  refreshReview();
}

async function loadCurrentMetadata(profile){
  const sequence=++profileSequence;currentDocument=null;
  elements.currentMetadataTitle.textContent='Loading current image…';elements.currentMetadataCopy.textContent=safeUrlText(profile.uri);setImage(elements.currentLogoImage,elements.currentLogoPlaceholder,null);
  try{
    const document=await fetchMetadataDocument(profile.uri);
    if(sequence!==profileSequence||selected?.mint!==profile.mint)return;
    currentDocument=document;setImage(elements.currentLogoImage,elements.currentLogoPlaceholder,document.imageUrl);
    elements.currentMetadataTitle.textContent='Current image loaded from chain metadata';elements.currentMetadataCopy.textContent=safeUrlText(document.imageUrl);
  }catch(error){
    if(sequence!==profileSequence)return;
    elements.currentMetadataTitle.textContent='Current metadata verified on chain';elements.currentMetadataCopy.textContent=error?.message||'Its image preview could not be loaded in this browser.';
  }
}

function showProfile(profile){
  selected=profile;currentDocument=null;resetProposal();resetReceipt();
  elements.workflow.hidden=false;elements.selectedToken.hidden=false;elements.mint.textContent=profile.mint;elements.selectedAddress.textContent=profile.mint;
  elements.program.textContent=profile.tokenProgram;elements.metadataAccount.textContent=profile.metadataAddress||profile.mint;elements.visual.textContent=profile.symbol.slice(0,4).toUpperCase();
  elements.updateMethod.textContent=profile.metadataKind==='metaplex-v1'?'Metaplex on-chain':'Token-2022 on-chain';
  elements.title.textContent=`${profile.symbol} — ${profile.name}`;renderCatalog(profile.mint);updateWalletMessage();void loadCurrentMetadata(profile);
}

async function indexMint(mint,{announce=true}={}){
  const value=String(mint||'').trim();if(!value){setCatalogStatus('Choose a token first.','invalid');return null}
  elements.searchButton.disabled=true;if(announce)setCatalogStatus('Reading finalized metadata from X1…');
  try{
    const profile=await fetchOnchainMetadataProfile({rpc,mint:value});
    catalog=upsertCatalogEntry(catalog,profile);saveCatalog();showProfile(profile);
    setCatalogStatus('Token found. Its live on-chain update authority is verified.','valid');return profile;
  }catch(error){setCatalogStatus(`This indexed token cannot be updated here: ${error?.message||'on-chain metadata verification failed'}.`,'invalid');return null}
  finally{elements.searchButton.disabled=false}
}

async function loadInitialSuggestions(){
  try{initialSuggestions=(await queryTokenIndex('X1')).slice(0,8);searchResults=initialSuggestions;renderCatalog();setCatalogStatus('Choose a suggestion below, or type the token name you know.')}
  catch{initialSuggestions=[];searchResults=[];renderCatalog();setCatalogStatus('Type a token name, symbol, or exact token address to begin.')}
}

async function searchIndexedTokens(){
  const query=elements.search.value.trim();if(!query){setCatalogStatus('Enter a token name, symbol, or address.','invalid');return}
  const sequence=++searchSequence;elements.searchButton.disabled=true;setCatalogStatus('Searching the X1 Ninja token index…');
  try{
    const results=await queryTokenIndex(query);if(sequence!==searchSequence)return;searchResults=results;renderCatalog();
    if(results.length)setCatalogStatus(`${results.length} matching token${results.length===1?'':'s'} found. Choose the exact address.`,'valid');
    else if(looksLikeAddress(query)){setCatalogStatus('Reading that exact address from X1…');await indexMint(query,{announce:false})}
    else setCatalogStatus('No indexed token found. Try its exact symbol or address.','invalid');
  }catch(error){if(sequence!==searchSequence)return;searchResults=[];renderCatalog();if(looksLikeAddress(query))await indexMint(query,{announce:false});else setCatalogStatus(error?.message||'Token search is temporarily unavailable.','invalid')}
  finally{if(sequence===searchSequence)elements.searchButton.disabled=false}
}

async function connectWallet(){
  if(!selected){setCatalogStatus('Choose a token before connecting its update wallet.','invalid');return}
  elements.connectButton.disabled=true;setStatus(elements.walletState,'Connecting to X1 Wallet…');
  try{
    walletProvider=getX1WalletProvider(window);wallet=await connectX1Wallet(walletProvider);elements.connectButton.textContent='X1 Wallet connected';
    if(walletProvider?.on){
      walletProvider.on('accountChanged',value=>{
        let change;
        try{change=classifyAccountChange(value,wallet?.address)}catch{return clearWallet('Wallet account changed. Please reconnect.')}
        if(change.kind==='unchanged')return;
        clearWallet(change.kind==='disconnected'?'Wallet disconnected.':'Wallet account changed. Please reconnect.');
      });
      walletProvider.on('disconnect',()=>clearWallet('Wallet disconnected.'));
    }
    updateWalletMessage();
  }catch(error){wallet=null;walletProvider=null;setStatus(elements.walletState,error?.message||'Wallet connection failed.','invalid');refreshReview()}
  finally{elements.connectButton.disabled=false}
}
function clearWallet(message){wallet=null;walletProvider=null;elements.connectButton.textContent='Connect X1 Wallet';setStatus(elements.walletState,message,'invalid');refreshReview()}

async function chooseImage(){
  const sequence=++imageSequence;proposedDocument=null;selectedFile=null;elements.uploadReview.hidden=true;
  if(previewObjectUrl){URL.revokeObjectURL(previewObjectUrl);previewObjectUrl=null}
  try{
    const original=checkedImageFile(elements.logoFile.files?.[0]);setImage(elements.logoPreview,elements.newImagePlaceholder,null);
    setStatus(elements.uriStatus,'Centering the complete image on a square token canvas…');refreshReview();
    const normalized=await normalizeTokenImage(original);if(sequence!==imageSequence)return;selectedFile=normalized;
    previewObjectUrl=URL.createObjectURL(selectedFile);setImage(elements.logoPreview,elements.newImagePlaceholder,previewObjectUrl);
    setStatus(elements.uriStatus,'Fitted token image ready: square, centered, uncropped, with safe padding. These exact previewed bytes will be signed and uploaded.','valid');
  }catch(error){if(sequence!==imageSequence)return;selectedFile=null;setImage(elements.logoPreview,elements.newImagePlaceholder,null);setStatus(elements.uriStatus,error?.message||'Choose a valid image.','invalid')}
  refreshReview();
}

async function uploadSelectedImage(){
  if(!selected||!walletProvider||wallet?.address!==selected.updateAuthority||!selectedFile)return;
  elements.uploadIpfs.disabled=true;setStatus(elements.uriStatus,'Rechecking finalized authority before ownership verification…');
  try{
    const live=await fetchOnchainMetadataProfile({rpc,mint:selected.mint});
    if(!profileUnchanged(live,selected))throw new Error('On-chain metadata changed. Reselect the token and review again.');
    setStatus(elements.uriStatus,'Approve the readable ownership verification message in X1 Wallet.');
    const receipt=await verifyAuthorityAndUpload({provider:walletProvider,wallet:wallet.address,mint:selected.mint,file:selectedFile});
    setStatus(elements.uriStatus,'Ownership verified. Checking the public IPFS metadata receipt…');
    const document=await fetchMetadataDocument(receipt.metadataUri);
    if(document.imageUrl!==receipt.imageUri)throw new Error('IPFS metadata image does not match the upload receipt');
    proposedDocument=document;setImage(elements.logoPreview,elements.newImagePlaceholder,document.imageUrl);
    setStatus(elements.uriStatus,'Ownership verified. Image and metadata JSON are public on IPFS. Review before the final transaction.','valid');
  }catch(error){proposedDocument=null;setStatus(elements.uriStatus,error?.message||'Ownership verification or IPFS upload failed.','invalid')}
  finally{refreshReview()}
}

function profileUnchanged(live,reviewed){
  return live.mint===reviewed.mint&&live.tokenProgram===reviewed.tokenProgram&&live.metadataKind===reviewed.metadataKind&&
    live.updateAuthority===reviewed.updateAuthority&&live.uri===reviewed.uri&&(live.metadataAddress||live.mint)===(reviewed.metadataAddress||reviewed.mint);
}

async function waitForFinalized(signature,lastValidBlockHeight){
  for(let attempt=0;attempt<60;attempt+=1){
    const statusResponse=await rpc.getSignatureStatuses([signature],{searchTransactionHistory:true}).send();
    const status=statusResponse.value[0];
    if(status?.err)throw new Error('The transaction finalized with an on-chain error');
    if(status?.confirmationStatus==='finalized')return status;
    if(attempt%5===4){const height=await rpc.getBlockHeight({commitment:'finalized'}).send();if(BigInt(height)>BigInt(lastValidBlockHeight))throw new Error('The transaction blockhash expired before finalization')}
    await new Promise(resolve=>setTimeout(resolve,2000));
  }
  throw new Error('Transaction was submitted but finalization is still pending');
}

function showReceipt(signature,state,message){
  elements.receipt.hidden=false;elements.receiptLabel.textContent='TRANSACTION STATUS';elements.receiptTitle.textContent=state;elements.receiptMessage.textContent=message;elements.receiptId.textContent=signature;
  elements.receiptLink.href=`https://x1bench.vercel.app/#${encodeURIComponent(signature)}`;elements.receiptLink.textContent='View verified transaction on X1Bench';
}

async function submitMetadataUpdate(){
  if(!canUpdate()||!walletProvider)return;
  elements.sign.disabled=true;resetReceipt();let signature=null;
  try{
    setStatus(elements.uriStatus,'Rechecking finalized authority and metadata…');
    const live=await fetchOnchainMetadataProfile({rpc,mint:selected.mint});
    if(!profileUnchanged(live,selected))throw new Error('On-chain metadata changed after review. Reselect the token and review again.');
    const checkedDocument=await fetchMetadataDocument(proposedDocument.uri);
    if(checkedDocument.imageUrl!==proposedDocument.imageUrl)throw new Error('The proposed metadata image changed after review');
    const latest=await rpc.getLatestBlockhash({commitment:'finalized'}).send();
    const prepared=buildMetadataUpdateTransaction({
      profile:live,authority:wallet.address,metadataUri:checkedDocument.uri,
      recentBlockhash:latest.value.blockhash,lastValidBlockHeight:latest.value.lastValidBlockHeight,enabled:true,
    });
    setStatus(elements.uriStatus,'Simulating the exact one-instruction transaction…');
    const simulation=await rpc.simulateTransaction(prepared.wireTransactionBase64,{encoding:'base64',commitment:'confirmed',sigVerify:false}).send();
    if(simulation.value.err)throw new Error(`Transaction simulation failed: ${JSON.stringify(simulation.value.err)}`);
    setStatus(elements.uriStatus,'Simulation passed. Approve the metadata update in X1 Wallet.','valid');
    signature=await signAndSendX1Transaction(walletProvider,prepared.wireTransactionBase64);
    showReceipt(signature,'Submitted — waiting for finalization','X1 Wallet broadcast the transaction. Do not submit it again.');
    setStatus(elements.uriStatus,'Transaction submitted. Waiting for finalized confirmation…');
    await waitForFinalized(signature,latest.value.lastValidBlockHeight);
    const finalized=await fetchOnchainMetadataProfile({rpc,mint:selected.mint});
    if(finalized.uri!==checkedDocument.uri)throw new Error('Transaction finalized, but the metadata URI readback does not match');
    selected=finalized;catalog=upsertCatalogEntry(catalog,finalized);saveCatalog();
    showReceipt(signature,'Finalized','The exact new metadata URI is finalized on X1 and was verified by readback.');
    setStatus(elements.uriStatus,'On-chain metadata updated and verified. Downstream apps may refresh on their own schedule.','valid');
    refreshReview();
  }catch(error){
    const message=error?.message||'Metadata update failed.';
    if(signature){showReceipt(signature,'Submitted — status needs review',message);setStatus(elements.uriStatus,`${message} Do not resubmit until the signature is checked.`,'invalid')}
    else setStatus(elements.uriStatus,message,'invalid');
  }finally{refreshReview()}
}

elements.searchButton.addEventListener('click',searchIndexedTokens);
elements.search.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();void searchIndexedTokens()}});
elements.search.addEventListener('input',()=>{clearTimeout(searchTimer);const value=elements.search.value.trim();if(value.length<2){searchResults=initialSuggestions;renderCatalog();setCatalogStatus(value?'Type one more character to search.':'Choose a suggestion below, or type the token name you know.');return}searchTimer=setTimeout(()=>void searchIndexedTokens(),300)});
elements.connectButton.addEventListener('click',connectWallet);elements.select.addEventListener('change',async()=>{if(elements.select.value)await indexMint(elements.select.value,{announce:true})});
elements.logoFile.addEventListener('change',()=>void chooseImage());elements.uploadIpfs.addEventListener('click',uploadSelectedImage);elements.sign.addEventListener('click',submitMetadataUpdate);

async function initialize(){
  renderCatalog();await loadInitialSuggestions();
  const deepLinkedMint=new URLSearchParams(window.location.search).get('mint')?.trim();
  if(deepLinkedMint){elements.search.value=deepLinkedMint;await indexMint(deepLinkedMint,{announce:false})}
}

void initialize();
