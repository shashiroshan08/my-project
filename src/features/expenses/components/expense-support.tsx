"use client";
import {useRef,useState} from "react";
import {Button} from "@/components/ui/button";
import {Card,CardContent,CardDescription,CardHeader,CardTitle} from "@/components/ui/card";
import {Input} from "@/components/ui/input";
import type {ExpenseSupportDTO,ExpenseSupportInput} from "@/lib/expenses/support-contract";
import {RECEIPT_MAX_BYTES} from "@/lib/expenses/support-contract";
import type {ExpenseDetailDTO} from "@/lib/dal/expenses";

async function compressReceipt(file:File){
  if(!file.type.startsWith("image/")||file.size>15*1024*1024)throw new Error("Choose an image under 15 MB.");
  const bitmap=await createImageBitmap(file);
  try{
    for(const [size,quality] of [[1400,0.72],[1200,0.55],[1000,0.42]]){
      const canvas=document.createElement("canvas"),scale=Math.min(1,size/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      const ctx=canvas.getContext("2d");if(!ctx)throw new Error("Could not process this photo.");
      ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
      const uri=canvas.toDataURL("image/jpeg",quality);
      if(uri.startsWith("data:image/jpeg;base64,")&&uri.slice(23).length<=Math.floor(RECEIPT_MAX_BYTES/3)*4)return uri.slice(23);
    }
    throw new Error("Photo is too large. Crop it and try again.");
  }finally{bitmap.close()}
}
type Draft=ExpenseSupportInput extends infer T?T extends {expectedActorUserId:string}?Omit<T,"expectedActorUserId">:never:never;
export function ExpenseSupport({expense}:{expense:ExpenseDetailDTO}){
  const actor=expense.members.find(m=>m.isCurrentUser)?.userId;
  const endpoint="/api/v1/expenses/"+encodeURIComponent(expense.id)+"/support?roomId="+encodeURIComponent(expense.roomId);
  const [open,setOpen]=useState(false),[data,setData]=useState<ExpenseSupportDTO|null>(null);
  const [photo,setPhoto]=useState<string|null>(null);
  const [loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
  const [reason,setReason]=useState(""),[resolution,setResolution]=useState("");
  const [confirmRemove,setConfirmRemove]=useState(false);
  const [pendingPhoto,setPendingPhoto]=useState<string|null>(null);
  const lock=useRef(false),disputeRequest=useRef<{reason:string;key:string}|null>(null);
  const refresh=async()=>{
    setLoading(true);setError("");
    try{const r=await fetch(endpoint,{cache:"no-store"});if(!r.ok)throw new Error("Could not load receipt and concerns.");setData(await r.json() as ExpenseSupportDTO);}
    catch(e){setError(e instanceof Error?e.message:"Could not load.");}
    finally{setLoading(false)}
  };
  const send=async(draft:Draft,done?:()=>void)=>{
    if(lock.current||!actor)return;
    lock.current=true;setBusy(true);setError("");setMessage("");
    try{
      const r=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...draft,expectedActorUserId:actor})});
      const result=await r.json();if(!r.ok||!result.ok)throw new Error(result.message||"Could not save.");
      done?.();setMessage("Saved.");await refresh();
    }catch(e){setError((e instanceof Error?e.message:"Could not save.")+" Refresh before retrying.")}
    finally{setBusy(false);lock.current=false}
  };
  const showPhoto=async()=>{
    if(photo){setPhoto(null);return;}
    if(lock.current)return;
    lock.current=true;setBusy(true);setError("");
    try{
      const r=await fetch(endpoint+"&photo=1",{cache:"no-store"});if(!r.ok)throw new Error("Could not load receipt.");
      const p=await r.json();if(typeof p.jpegBase64!=="string")throw new Error("Invalid photo.");
      setPhoto("data:image/jpeg;base64,"+p.jpegBase64);
    }catch(e){setError(e instanceof Error?e.message:"Could not load photo.");}
    finally{setBusy(false);lock.current=false}
  };
  const selectPhoto=async(file:File)=>{
    if(lock.current)return;
    lock.current=true;setBusy(true);setError("");
    try{setPendingPhoto(await compressReceipt(file));}catch(e){setError(e instanceof Error?e.message:"Could not process photo.");}
    finally{setBusy(false);lock.current=false;}
  };
  const close=()=>{setOpen(false);setPhoto(null);setPendingPhoto(null);setData(null);setConfirmRemove(false);setReason("");setResolution("");setMessage("");setError("");};
  const unresolved=data?.disputes.find(d=>d.status==="OPEN");
  return <Card>
    <CardHeader><div><CardTitle>Receipt &amp; expense concerns</CardTitle><CardDescription>Private to current room members. No payment or balance changes here.</CardDescription></div></CardHeader>
    <CardContent className="space-y-3">
      <Button variant="outline" disabled={busy||loading} onClick={()=>{if(open)close();else{setOpen(true);void refresh();}}}>{open?"Close receipt & concerns":"Open receipt & concerns"}</Button>
      {open&&<>
        {loading&&<p role="status" className="text-xs text-ink-600">Loading…</p>}
        {error&&<p role="alert" className="text-sm text-danger-600">{error} <Button variant="ghost" size="sm" disabled={busy} onClick={()=>{setPhoto(null);setPendingPhoto(null);void refresh();}}>Refresh</Button></p>}
        {message&&<p role="status" className="text-sm text-success-600">{message}</p>}
        {data&&<>
          <div className="space-y-2 rounded-xl border border-control-border p-3">
            <h3 className="font-semibold">Receipt photo</h3>
            {data.receipt?<div className="flex flex-wrap items-center gap-2"><span className="text-xs text-ink-600">{Math.ceil(data.receipt.byteLength/1024)} KB</span><Button size="sm" variant="outline" disabled={busy} onClick={()=>void showPhoto()}>{photo?"Hide photo":"View photo"}</Button>{data.receipt.canModify&&<Button size="sm" variant="ghost" disabled={busy} onClick={()=>setConfirmRemove(true)}>Remove receipt</Button>}</div>:<p className="text-sm text-ink-600">No receipt attached.</p>}
            {confirmRemove&&data.receipt&&<div className="space-y-2"><p className="text-sm">Remove this shared receipt photo?</p><div className="flex gap-2"><Button variant="danger" disabled={busy} onClick={()=>void send({action:"remove",expectedReceiptVersion:data.receipt!.updatedAt},()=>{setConfirmRemove(false);setPhoto(null)})}>Remove</Button><Button variant="outline" onClick={()=>setConfirmRemove(false)}>Cancel</Button></div></div>}
            {/* eslint-disable-next-line @next/next/no-img-element -- private data URI is never sent to image optimization or a public URL */}
            {photo&&<img src={photo} alt="Shared expense receipt" className="max-h-[65vh] max-w-full rounded-lg object-contain"/>}
            {data.canUpload&&<div className="space-y-2">
              <label className="block text-xs font-semibold text-ink-700">{data.receipt?"Choose replacement photo":"Choose receipt photo"}<Input type="file" accept="image/*" disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void selectPhoto(file)}}/></label>
              {pendingPhoto&&<><p className="text-xs text-ink-600">Photo ready. Check that it contains no unnecessary bank or personal information.</p>
              {/* eslint-disable-next-line @next/next/no-img-element -- local private preview */}
              <img src={"data:image/jpeg;base64,"+pendingPhoto} alt="Receipt preview" className="max-h-48 max-w-full rounded-lg object-contain"/>
              <div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={()=>void send({action:"upload",jpegBase64:pendingPhoto,expectedReceiptVersion:data.receipt?.updatedAt??null},()=>{setPendingPhoto(null);setPhoto(null)})}>{data.receipt?"Replace shared receipt":"Attach shared receipt"}</Button><Button variant="outline" onClick={()=>setPendingPhoto(null)}>Cancel</Button></div></>}
              <p className="text-xs text-ink-500">Images are compressed and metadata removed. Free storage is limited.</p>
            </div>}
          </div>
          <div className="space-y-3 rounded-xl border border-control-border p-3">
            <h3 className="font-semibold">Expense concerns</h3>
            {!unresolved&&<div className="space-y-2"><label className="block text-xs font-semibold text-ink-700">What needs checking?<Input maxLength={300} value={reason} onChange={e=>setReason(e.target.value)} placeholder="e.g. Incorrect amount or missing split"/></label><Button disabled={busy||reason.trim().length<3} onClick={()=>{const value=reason.trim();if(disputeRequest.current?.reason!==value)disputeRequest.current={reason:value,key:crypto.randomUUID()};void send({action:"dispute",reason:value,requestKey:disputeRequest.current.key},()=>{setReason("");disputeRequest.current=null})}}>Raise concern</Button></div>}
            {data.disputes.map(d=><div key={d.id} className="space-y-1 rounded-xl bg-surface-subtle p-3 text-sm"><p className="font-bold">{d.status==="OPEN"?"Open":"Resolved"} · {d.reporterName}</p><p>{d.reason}</p>{d.resolution&&<p className="text-ink-600">Resolution: {d.resolution} ({d.resolvedByName||"Former member"})</p>}</div>)}
            {unresolved&&data.canResolve&&<div className="space-y-2"><p className="text-xs text-ink-600">If an actual correction is needed, edit the expense separately using the normal controls. Resolving this concern does not change any balance.</p><label className="block text-xs font-semibold text-ink-700">Resolution note<Input maxLength={300} value={resolution} onChange={e=>setResolution(e.target.value)} placeholder="What was checked or corrected?"/></label><Button disabled={busy||resolution.trim().length<3} onClick={()=>void send({action:"resolve",disputeId:unresolved.id,resolution},()=>setResolution(""))}>Mark resolved</Button></div>}
          </div>
        </>}
      </>}
    </CardContent>
  </Card>
}
