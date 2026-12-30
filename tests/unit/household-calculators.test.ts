import { describe, it, expect } from "vitest";
import { calculateMeter, monthBounds, prorateRent } from "@/lib/rooms/household-calculators";
describe("household calculators", () => {
  it("uses actual leap year dates and exactly conserves money", () => {
    expect(monthBounds("2028-02").end).toBe("2028-02-29");
    const r=prorateRent("2028-02","9000.01",[
      {id:"a",name:"A",start:"2028-02-01",end:"2028-02-29"},
      {id:"b",name:"B",start:"2028-02-15",end:"2028-02-29"}
    ]);
    expect(r.shares[1].days).toBe(15);
    expect(r.shares[0].paise).toBeGreaterThan(r.shares[1].paise);
    expect(r.shares.reduce((s,x)=>s+x.paise,0)+r.vacantPaise).toBe(900001);
  });
  it("explicitly leaves vacant days unallocated", () => {
    const r=prorateRent("2027-01","3100",[{id:"a",name:"A",start:"2027-01-11",end:"2027-01-31"}]);
    expect(r.vacantDays).toBe(10); expect(r.vacantPaise).toBe(100000);
    expect(r.shares[0].paise).toBe(210000);
  });
  it("rejects impossible dates, duplicate rows and invalid money",()=>{
    const a={id:"a",name:"A",start:"2027-02-30",end:"2027-03-01"};
    expect(()=>prorateRent("2027-02","500",[a])).toThrow();
    expect(()=>prorateRent("2027-02","500",[a,a])).toThrow();
    expect(()=>prorateRent("2027-02","1.001",[a])).toThrow();
  });
  it("rounds meter tariff to paise and rejects reversed or malformed readings",()=>{
    expect(calculateMeter("123.125","134.375","8.50","45.25")).toMatchObject({unitsMilli:11250,energyPaise:9563,totalPaise:14088});
    expect(()=>calculateMeter("10","9","8","0")).toThrow();
    expect(()=>calculateMeter("NaN","9","8","0")).toThrow();
  });
});
