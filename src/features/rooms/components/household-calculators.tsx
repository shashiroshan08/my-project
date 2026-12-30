"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PickerInput } from "@/components/ui/picker-input";
import { formatINR } from "@/lib/money";
import { calculateMeter, monthBounds, prorateRent, type Occupant } from "@/lib/rooms/household-calculators";

export function HouseholdCalculators({ members }: { members: {userId: string; name: string}[] }) {
  const [tool, setTool] = useState<"rent" | "meter" | null>(null);
  const [month, setMonth] = useState(() => new Date(Date.now()+330*60000).toISOString().slice(0,7));
  const [rent, setRent] = useState("");
  const [occupants, setOccupants] = useState<Occupant[]>(() => members.map(m => ({id:m.userId,name:m.name,...monthBounds(month)})));
  const [previous,setPrevious] = useState("");
  const [current,setCurrent] = useState("");
  const [rate,setRate] = useState("");
  const [fixed,setFixed] = useState("");
  const [error,setError] = useState("");
  const [rentResult,setRentResult] = useState<ReturnType<typeof prorateRent>|null>(null);
  const [meterResult,setMeterResult] = useState<ReturnType<typeof calculateMeter>|null>(null);

  function setOccupant(id:string, patch:Partial<Occupant>) {
    setOccupants(rows=>rows.map(row=>row.id===id?{...row,...patch}:row)); setRentResult(null); setError("");
  }
  function calc() {
    setError("");
    try {
      if(tool==="rent") setRentResult(prorateRent(month,rent,occupants));
      else setMeterResult(calculateMeter(previous,current,rate,fixed));
    } catch(e) {setError(e instanceof Error?e.message:"Check the entered values.");}
  }
  return <Card>
    <CardHeader><div><CardTitle>Household calculators</CardTitle><CardDescription>Fair rent and electricity estimates, without touching existing bills.</CardDescription></div></CardHeader>
    <CardContent className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button variant={tool==="rent"?"primary":"outline"} onClick={()=>{setError("");setTool(tool==="rent"?null:"rent");}}>Prorate rent</Button>
        <Button variant={tool==="meter"?"primary":"outline"} onClick={()=>{setError("");setTool(tool==="meter"?null:"meter");}}>Electricity meter</Button>
      </div>
      {tool==="rent" && <div className="space-y-3">
        <p className="text-sm text-ink-600">Enter actual stay dates (inclusive), not the date someone joined the app. Add former occupants if needed, or remove anyone who did not stay this month.</p>
        <div className="grid gap-3 sm:grid-cols-2"><label><span className="block mb-1.5 text-xs font-semibold text-ink-700">Billing month</span><PickerInput aria-label="Billing month" type="month" value={month} onChange={e=>{try {const b=monthBounds(e.target.value);setMonth(e.target.value);setOccupants(rows=>rows.map(row=>({...row,...b})));setRentResult(null);setError("");} catch {setError("Choose a valid month.");}}}/></label>
          <label><span className="block mb-1.5 text-xs font-semibold text-ink-700">Monthly rent (₹)</span><Input type="text" inputMode="decimal" value={rent} onChange={e=>{setRent(e.target.value);setRentResult(null)}} placeholder="9000"/></label></div>
        {occupants.map((o,i)=><div key={o.id} className="space-y-2 rounded-xl border border-control-border p-3">
          <div className="flex items-center gap-2"><Input aria-label={`Occupant ${i+1} name`} value={o.name} maxLength={80} onChange={e=>setOccupant(o.id,{name:e.target.value})}/><Button variant="ghost" size="sm" onClick={()=>{setOccupants(rows=>rows.filter(row=>row.id!==o.id));setRentResult(null)}}>Remove</Button></div>
          <div className="grid gap-2 sm:grid-cols-2"><label><span className="block mb-1.5 text-xs font-semibold text-ink-700">Move-in / first day</span><PickerInput type="date" value={o.start} onChange={e=>setOccupant(o.id,{start:e.target.value})}/></label><label><span className="block mb-1.5 text-xs font-semibold text-ink-700">Move-out / last day</span><PickerInput type="date" value={o.end} onChange={e=>setOccupant(o.id,{end:e.target.value})}/></label></div>
        </div>)}
        <Button variant="outline" disabled={occupants.length>=50} onClick={()=>{setOccupants(rows=>[...rows,{id:crypto.randomUUID(),name:"",...monthBounds(month)}]);setRentResult(null)}}>Add occupant</Button>
        <Button onClick={calc}>Calculate exact shares</Button>
        {rentResult && <div aria-live="polite" className="space-y-2 rounded-xl bg-surface-subtle p-3 text-sm">
          {rentResult.shares.map(s=><div key={s.id} className="flex justify-between gap-2"><span>{s.name} · {s.days} days</span><strong>{formatINR(s.paise)}</strong></div>)}
          {rentResult.vacantDays>0&&<p>Unallocated vacant days ({rentResult.vacantDays}): <strong>{formatINR(rentResult.vacantPaise)}</strong></p>}
          <div className="flex justify-between border-t border-control-border pt-2"><span>Total</span><strong>{formatINR(rentResult.totalPaise)}</strong></div>
          <p className="text-ink-600">Estimate only. If needed, enter these shares in an Exact split expense after checking any existing rent bill. Nothing has been charged.</p>
        </div>}
      </div>}
      {tool==="meter" && <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label><span className="block mb-1.5 text-xs font-semibold text-ink-700">Previous reading (kWh)</span><Input inputMode="decimal" value={previous} onChange={e=>{setPrevious(e.target.value);setMeterResult(null)}} /></label>
          <label><span className="block mb-1.5 text-xs font-semibold text-ink-700">Current reading (kWh)</span><Input inputMode="decimal" value={current} onChange={e=>{setCurrent(e.target.value);setMeterResult(null)}} /></label>
          <label><span className="block mb-1.5 text-xs font-semibold text-ink-700">Rate per unit (₹)</span><Input inputMode="decimal" value={rate} onChange={e=>{setRate(e.target.value);setMeterResult(null)}} /></label>
          <label><span className="block mb-1.5 text-xs font-semibold text-ink-700">Fixed charges (₹, optional)</span><Input inputMode="decimal" value={fixed} onChange={e=>{setFixed(e.target.value);setMeterResult(null)}} /></label>
        </div>
        <Button onClick={calc}>Calculate electricity cost</Button>
        {meterResult && <div aria-live="polite" className="space-y-2 rounded-xl bg-surface-subtle p-3 text-sm">
          <p>Usage: <strong>{meterResult.unitsMilli/1000} kWh</strong></p><p>Energy: {formatINR(meterResult.energyPaise)} · Fixed: {formatINR(meterResult.fixedPaise)}</p>
          <p className="font-bold">Estimated total: {formatINR(meterResult.totalPaise)}</p><p className="text-ink-600">Flat tariff estimate, not an official bill. Confirm taxes/slabs separately. No expense has been created.</p>
        </div>}
      </div>}
      {error&&<p role="alert" className="text-sm text-danger-600">{error}</p>}
    </CardContent>
  </Card>;
}
