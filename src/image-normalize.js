import {checkedImageFile,MAX_IMAGE_BYTES} from './image-upload.js';

export const TOKEN_IMAGE_SIZE=1024;
export const TOKEN_IMAGE_SAFE_RATIO=.8;
const MAX_SOURCE_DIMENSION=8192;
const MAX_SOURCE_PIXELS=40_000_000;

export function fitInsideTokenCanvas(width,height,{size=TOKEN_IMAGE_SIZE,safeRatio=TOKEN_IMAGE_SAFE_RATIO}={}){
  if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0)throw new Error('Image dimensions are invalid.');
  const limit=size*safeRatio,scale=Math.min(limit/width,limit/height);
  const fittedWidth=width*scale,fittedHeight=height*scale,clean=value=>Math.round(value*1_000_000)/1_000_000;
  return {x:clean((size-fittedWidth)/2),y:clean((size-fittedHeight)/2),width:clean(fittedWidth),height:clean(fittedHeight)};
}

async function decodeBrowserImage(file){
  if(typeof createImageBitmap!=='function')throw new Error('This browser cannot prepare a fitted token image.');
  let bitmap;try{bitmap=await createImageBitmap(file,{imageOrientation:'from-image'})}catch{throw new Error('The selected image could not be decoded. Choose another PNG, JPEG, or WebP.')}
  return {source:bitmap,width:bitmap.width,height:bitmap.height,close:()=>bitmap.close?.()};
}

function canvasBlob(canvas,type,quality){
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('The fitted token image could not be encoded.')),type,quality));
}

async function renderBrowserImage({source,rect,size}){
  const canvas=document.createElement('canvas');canvas.width=size;canvas.height=size;
  const context=canvas.getContext('2d',{alpha:true});if(!context)throw new Error('This browser cannot prepare a fitted token image.');
  context.clearRect(0,0,size,size);context.imageSmoothingEnabled=true;context.imageSmoothingQuality='high';
  context.drawImage(source,rect.x,rect.y,rect.width,rect.height);
  for(const quality of [.92,.86,.78,.68,.56]){
    const blob=await canvasBlob(canvas,'image/webp',quality);
    if(blob.type==='image/webp'&&blob.size<=MAX_IMAGE_BYTES)return blob;
  }
  throw new Error('The fitted token image is still larger than 1 MB. Choose a simpler or smaller image.');
}

function outputName(name){
  const stem=String(name||'token-image').replace(/\.[^.]*$/,'').replace(/[^A-Za-z0-9._-]+/g,'-').replace(/^[-.]+|[-.]+$/g,'').slice(0,80)||'token-image';
  return `${stem}-token.webp`;
}

export async function normalizeTokenImage(file,{decode=decodeBrowserImage,render=renderBrowserImage}={}){
  const input=checkedImageFile(file),decoded=await decode(input);
  try{
    if(!Number.isInteger(decoded.width)||!Number.isInteger(decoded.height)||decoded.width<=0||decoded.height<=0||decoded.width>MAX_SOURCE_DIMENSION||decoded.height>MAX_SOURCE_DIMENSION||decoded.width*decoded.height>MAX_SOURCE_PIXELS)throw new Error('Image dimensions are too large to process safely.');
    const rect=fitInsideTokenCanvas(decoded.width,decoded.height);
    const blob=await render({source:decoded.source,rect,size:TOKEN_IMAGE_SIZE});
    if(!(blob instanceof Blob)||blob.type!=='image/webp'||blob.size<=0||blob.size>MAX_IMAGE_BYTES)throw new Error('The fitted token image output is invalid.');
    return checkedImageFile(new File([blob],outputName(input.name),{type:'image/webp',lastModified:Date.now()}));
  }finally{decoded.close?.()}
}
