"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {Button} from "@/components/ui/button";
import {Card,CardContent,CardDescription,CardHeader,CardTitle} from "@/components/ui/card";
import {Input,Select} from "@/components/ui/input";
import {PickerInput} from "@/components/ui/picker-input";
import {ExpenseFormModal} from "@/features/expenses/components/expense-form-modal";
import type {RoomDetailDTO} from "@/lib/dal/rooms";
import type {HouseholdToolsDTO,HouseholdToolInput,DepositKind} from "@/lib/rooms/household-tools-contract";
import {calculateMeter} from "@/lib/rooms/household-calculators";
import {formatINR} from "@/lib/money";
type Draft = HouseholdToolInput extends infer T ? T extends {requestKey:string}?Omit<T,"requestKey">:T:never;
function Caption({children}:{children:React.ReactNode}){return <span className="block mb-1 text-xs font-semibold text-ink-700">{children}</span>}
export function HouseholdTools({room}:{room:RoomDetailDTO}){
  const [section,setSection]=useState<"deposit"|"grocery"|"meter"|null>(null);
  const [data,setData]=useState<HouseholdToolsDTO|null>(null);
  const [loading,setLoading]=useState(false);
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const pendingKey=useRef<{fingerprint:string;key:string}|null>(null);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [target,setTarget]=useState("");
  const [kind,setKind]=useState<DepositKind>("DEPOSIT");
  const [amount,setAmount]=useState("");
  const [note,setNote]=useState("");
  const [title,setTitle]=useState("");
  const [quantity,setQuantity]=useState("");
  const [grocery,setGrocery]=useState<{id:string;title:string}|null>(null);
  const [date,setDate]=useState(new Date(Date.now()+330*60000).toISOString().slice(0,10));
  const [previous,setPrevious]=useState("");
  const [current,setCurrent]=useState("");
  const [rate,setRate]=useState("");
  const [fixed,setFixed]=useState("");
  const canManage=room.currentUserRole==="OWNER"||room.currentUserRole==="ADMIN";
  const endpoint="/api/v1/rooms/"+encodeURIComponent(room.id)+"/household-tools";
  const actor=room.members.find(m=>m.isCurrentUser)?.userId;
  const refresh=useCallback(async()=>{
    setLoading(true);
    try{
      const r=await fetch(endpoint,{cache:"no-store"});
      if(!r.ok)throw new Error("Could not load household tools.");
      setData(await r.json() as HouseholdToolsDTO);
    }catch(e){setError(e instanceof Error?e.message:"Could not load household tools.");}
    finally{setLoading(false)}
  },[endpoint]);
  useEffect(()=>{if(section)void refresh()},[section,refresh]);
  const send=async(draft:Draft,onSuccess?:()=>void)=>{
    if(lock.current||!actor)return;
    lock.current=true;setBusy(true);setError("");setMessage("");
    const fingerprint=JSON.stringify(draft);
    if(!pendingKey.current||pendingKey.current.fingerprint!==fingerprint)pendingKey.current={fingerprint,key:crypto.randomUUID()};
    try{
      const r=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...draft,requestKey:pendingKey.current.key,expectedActorUserId:actor})});
      const res=await r.json();
      if(!r.ok||!res.ok)throw new Error(res.message||"Could not save.");
      pendingKey.current=null;setMessage("Saved.");onSuccess?.();await refresh();
    }catch(e){setError((e instanceof Error?e.message:"Could not save.")+" Check the list before retrying the same details.");}
    finally{setBusy(false);lock.current=false}
  };
  const recordMeter=()=>{
    try{calculateMeter(previous,current,rate,fixed)}catch(e){setError((e as Error).message);return}
    void send({action:"meter",date,previous,current,rate,fixed},()=>{setCurrent("");setPrevious(current)});
  };
  return <Card>
    <CardHeader><div><CardTitle>Shared household tools</CardTitle><CardDescription>Deposit records, groceries and meter history in this room.</CardDescription></div></CardHeader>
    <CardContent className="space-y-4">
      <div className="flex flex-wrap gap-2">{(["deposit","grocery","meter"] as const).map(k=><Button key={k} variant={section===k?"primary":"outline"} disabled={busy} onClick={()=>{setError("");setMessage("");setSection(section===k?null:k)}}>{{deposit:"Security deposit",grocery:"Grocery checklist",meter:"Meter history"}[k]}</Button>)}</div>
      {section&&loading&&!data&&<p role="status" className="text-sm text-ink-600">Loading…</p>}
      {section&&error&&<p role="alert" className="text-sm text-danger-600">{error} <Button variant="ghost" size="sm" onClick={()=>void refresh()}>Refresh</Button></p>}
      {section&&message&&<p role="status" className="text-sm text-success-600">{message}</p>}
      {section==="deposit"&&data&&<div className="space-y-3">
        <p className="text-sm text-ink-600">Track money already received, refunded or deducted. No transfer or expense is made.</p>
        {data.deposits.length===0&&<p className="text-sm text-ink-500">No deposits recorded.</p>}
        {data.deposits.map(a=><div key={a.id} className="flex justify-between gap-2 rounded-xl bg-surface-subtle p-3"><span>{a.memberName}</span><strong>{formatINR(a.balancePaise)} held</strong></div>)}
        {canManage&&<div className="grid gap-3 rounded-xl border border-control-border p-3 sm:grid-cols-2">
          <label><Caption>Member / account</Caption><Select value={target} onChange={e=>setTarget(e.target.value)}><option value="">Choose member</option>{data.deposits.map(a=><option key={a.id} value={"account:"+a.id}>{a.memberName} (existing)</option>)}{room.members.filter(m=>!data.deposits.some(a=>a.memberUserId===m.userId)).map(m=><option key={m.userId} value={"member:"+m.userId}>{m.name} (new)</option>)}</Select></label>
          <label><Caption>Record type</Caption><Select value={kind} onChange={e=>setKind(e.target.value as DepositKind)}><option value="DEPOSIT">Deposit received</option><option value="DEDUCTION">Deduction</option><option value="REFUND">Refund paid</option></Select></label>
          <label><Caption>Amount (₹)</Caption><Input inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
          <label><Caption>Reason or payment reference</Caption><Input value={note} maxLength={180} onChange={e=>setNote(e.target.value)}/></label>
          <Button disabled={busy||!target||!amount||note.trim().length<2} onClick={()=>void send({action:"deposit",...(target.startsWith("account:")?{accountId:target.slice(8)}:{memberId:target.slice(7)}),kind,amount,note},()=>{setAmount("");setNote("")})}>Record deposit entry</Button>
        </div>}
        <div className="space-y-2"><h3 className="font-semibold">Recent ledger entries</h3>{data.depositHistory.slice(0,25).map(h=><div key={h.id} className="rounded-xl border border-control-border p-3 text-sm"><div className="flex justify-between"><span>{h.memberName} · {h.kind.toLowerCase()}</span><strong>{formatINR(h.amountPaise)}</strong></div><p className="text-ink-600">{h.note} · {h.createdAt.slice(0,10)}</p></div>)}</div>
      </div>}
      {section==="grocery"&&data&&<div className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-[2fr_1fr_auto] items-end"><label><Caption>Item</Caption><Input value={title} maxLength={100} onChange={e=>setTitle(e.target.value)} placeholder="Milk"/></label><label><Caption>Quantity (optional)</Caption><Input value={quantity} maxLength={60} onChange={e=>setQuantity(e.target.value)} placeholder="2 litres"/></label><Button disabled={busy||title.trim().length<2} onClick={()=>void send({action:"grocery-add",title,quantity},()=>{setTitle("");setQuantity("")})}>Add item</Button></div>
        {data.groceries.length===0&&<p className="text-sm text-ink-500">Checklist is empty.</p>}
        {data.groceries.slice(0,100).map(g=><div key={g.id} className="rounded-xl border border-control-border p-3 space-y-2"><div className="flex justify-between gap-2"><strong>{g.title}{g.quantity?" · "+g.quantity:""}</strong><span className="text-xs text-ink-600">{g.status==="CONVERTED"?"Expense logged":g.status==="PURCHASED"?"Purchased":"To buy"}</span></div>
          <div className="flex flex-wrap gap-2">{g.status==="OPEN"&&<Button size="sm" variant="outline" disabled={busy} onClick={()=>void send({action:"grocery-status",id:g.id,status:"PURCHASED"})}>Mark purchased</Button>}{g.status==="PURCHASED"&&<><Button size="sm" disabled={busy} onClick={()=>setGrocery({id:g.id,title:g.title})}>Log expense</Button><Button size="sm" variant="outline" disabled={busy} onClick={()=>void send({action:"grocery-status",id:g.id,status:"OPEN"})}>Move to list</Button></>}{g.status==="OPEN"&&<Button size="sm" variant="ghost" disabled={busy} onClick={()=>void send({action:"grocery-status",id:g.id,status:"REMOVED"})}>Remove item</Button>}</div>
        </div>)}
      </div>}
      {section==="meter"&&data&&<div className="space-y-3">
        <p className="text-sm text-ink-600">Save readings for next month's calculation. This is not a bill payment.</p>
        {data.meter[0]&&<Button variant="outline" size="sm" onClick={()=>{setPrevious(String(data.meter[0].currentMilli/1000));setRate(String(data.meter[0].tariffPaise/100));}}>Use last reading</Button>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label><Caption>Reading date</Caption><PickerInput type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
          <label><Caption>Previous (kWh)</Caption><Input inputMode="decimal" value={previous} onChange={e=>setPrevious(e.target.value)}/></label>
          <label><Caption>Current (kWh)</Caption><Input inputMode="decimal" value={current} onChange={e=>setCurrent(e.target.value)}/></label>
          <label><Caption>Rate per unit (₹)</Caption><Input inputMode="decimal" value={rate} onChange={e=>setRate(e.target.value)}/></label>
          <label><Caption>Fixed charges (₹)</Caption><Input inputMode="decimal" value={fixed} onChange={e=>setFixed(e.target.value)}/></label>
        </div>
        <Button disabled={busy||!previous||!current||!rate} onClick={recordMeter}>Save meter reading</Button>
        {data.meter.map(m=><div key={m.id} className="rounded-xl border border-control-border p-3 text-sm"><p className="font-semibold">{m.readingDate} · {formatINR(m.totalPaise)} estimated</p><p>{m.previousMilli/1000} → {m.currentMilli/1000} kWh · {(m.currentMilli-m.previousMilli)/1000} used</p></div>)}
      </div>}
      <ExpenseFormModal open={!!grocery} onClose={()=>{setGrocery(null);void refresh()}} roomId={room.id} roomName={room.name} members={room.members.map(m=>({...m,firstName:m.name.split(" ")[0]}))} groceryItem={grocery??undefined}/>
    </CardContent>
  </Card>
}
