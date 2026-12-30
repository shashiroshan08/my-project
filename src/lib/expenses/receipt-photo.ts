import sharp from "sharp";
import { RECEIPT_MAX_BYTES, RECEIPT_MAX_BASE64 } from "./support-contract";
/** Reject invalid base64 and non-JPEG input, decode within bounded pixel budget,
 * and re-encode without EXIF/GPS or other metadata. */
export async function normalizeReceiptPhoto(value:string):Promise<{jpegBase64:string;byteLength:number}>{
  if(value.length>RECEIPT_MAX_BASE64||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value))throw new Error("Choose a valid JPEG photo.");
  const raw=Buffer.from(value,"base64");
  if(raw.length<8||raw.length>RECEIPT_MAX_BYTES||raw[0]!==0xff||raw[1]!==0xd8||raw[2]!==0xff||raw.at(-2)!==0xff||raw.at(-1)!==0xd9)throw new Error("Choose a JPEG photo up to 180 KB after compression.");
  const photo=sharp(raw,{limitInputPixels:8_000_000,failOn:"warning"});
  const metadata=await photo.metadata();
  if(metadata.format!=="jpeg"||!metadata.width||!metadata.height||metadata.width>3000||metadata.height>3000)throw new Error("Choose a smaller JPEG receipt.");
  for(const [size,quality] of [[1400,75],[1200,60],[1000,45]]){
    const bytes=await photo.clone().autoOrient().resize({width:size,height:size,fit:"inside",withoutEnlargement:true}).jpeg({quality,mozjpeg:true}).toBuffer();
    if(bytes.length<=RECEIPT_MAX_BYTES)return {jpegBase64:bytes.toString("base64"),byteLength:bytes.length};
  }
  throw new Error("Photo is too large. Crop it and try again.");
}
